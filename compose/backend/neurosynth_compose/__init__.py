import logging
import os
from contextlib import asynccontextmanager
from pathlib import Path
from typing import AsyncIterator, Mapping

import anyio
import connexion
import orjson
from connexion.exceptions import OAuthProblem, ProblemException
from connexion.jsonifier import Jsonifier
from connexion.resolver import MethodResolver
from starlette.applications import Starlette
from starlette.exceptions import HTTPException as StarletteHTTPException
from starlette.middleware.cors import CORSMiddleware

from neurosynth_compose.admin import init_admin
from neurosynth_compose.agent_activity import AgentActivityMiddleware
from neurosynth_compose.database import init_db
from neurosynth_compose.observability.logging_config import configure_logging
from neurosynth_compose.observability.request_id import (
    REQUEST_ID_HEADER_NAME,
    RequestIdMiddleware,
)
from neurosynth_compose.observability.sentry import configure_sentry
from neurosynth_compose.resources.auth import asgi_oauth_problem_handler
from neurosynth_compose.resources.errors import (
    general_exception_handler,
    http_exception_handler,
    problem_exception_handler,
)
from neurosynth_compose.settings import load_settings
from neurosynth_compose.validation import ReplayableMultiPartFormDataValidator


def _env_flag(name, default=False):
    value = os.getenv(name)
    if value is None:
        return default
    return value.strip().lower() in {"1", "true", "yes", "on"}


def _should_validate_responses(config):
    return config.get("ENV") == "development" and config.get("DEBUG", False)


class _DatabaseSessionMiddleware:
    """Create and dispose one synchronous SQLAlchemy session per ASGI request."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        from neurosynth_compose.database import db

        with db.request_scope():
            await self.app(scope, receive, send)


class _SettingsMiddleware:
    """Expose immutable process settings through the standard ASGI request state."""

    def __init__(self, app, settings, logger):
        self.app = app
        self.settings = settings
        self.logger = logger

    async def __call__(self, scope, receive, send):
        if scope["type"] == "http":
            state = scope.setdefault("state", {})
            state["settings"] = self.settings
            state["logger"] = self.logger
        await self.app(scope, receive, send)


class _OrjsonModule:
    @staticmethod
    def dumps(value, **kwargs):
        del kwargs
        return orjson.dumps(value).decode()

    @staticmethod
    def loads(value):
        return orjson.loads(value)


def initialize_application(
    settings: Mapping[str, object] | None = None, component: str = "compose"
):
    """Configure Compose's process-wide database and auth services."""
    settings = load_settings() if settings is None else settings
    # LOG_LEVEL is ours to spend; libraries stay at ROOT_LOG_LEVEL
    configure_logging(settings, app_loggers=("neurosynth_compose",))
    logger = logging.getLogger("neurosynth_compose")

    init_db(settings)
    configure_sentry(settings, component=component)
    os.environ["BEARERINFO_FUNC"] = str(settings["BEARERINFO_FUNC"])
    os.environ["APIKEYINFO_FUNC"] = str(settings["APIKEYINFO_FUNC"])
    return settings, logger


def _asgi_lifespan(settings: Mapping[str, object], database):
    @asynccontextmanager
    async def lifespan(app: Starlette) -> AsyncIterator[None]:
        """Bound sync compatibility work and release pooled resources on shutdown."""
        del app
        thread_limiter = anyio.to_thread.current_default_thread_limiter()
        previous_tokens = thread_limiter.total_tokens
        thread_limiter.total_tokens = int(settings["ASGI_THREAD_TOKENS"])
        try:
            yield
        finally:
            thread_limiter.total_tokens = previous_tokens
            database.dispose()

    return lifespan


def create_asgi_app(settings: Mapping[str, object] | None = None):
    """Create the framework-neutral Connexion ASGI Compose application."""
    settings, _logger = initialize_application(
        settings, component="compose-api"
    )
    disable_response_validation = _env_flag("CONNEXION_DISABLE_RESPONSE_VALIDATION")

    from neurosynth_compose.database import db

    connexion_app = connexion.AsyncApp(
        __name__, specification_dir=Path(__file__).parent / "openapi"
    )
    cors_kwargs = dict(
        allow_origins=["*"],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
        # without this a browser cannot read the correlation id off a failed
        # cross-origin request, which is most of the point of returning it
        expose_headers=[REQUEST_ID_HEADER_NAME],
    )
    connexion_app.add_error_handler(OAuthProblem, asgi_oauth_problem_handler)
    connexion_app.add_error_handler(ProblemException, problem_exception_handler)
    connexion_app.add_error_handler(StarletteHTTPException, http_exception_handler)
    connexion_app.add_error_handler(Exception, general_exception_handler)

    validate_mode = bool(settings.get("DEBUG") or settings.get("TESTING", False))
    connexion_app.add_api(
        "neurosynth-compose-openapi.yml",
        base_path="/api",
        options={"swagger_ui": True},
        arguments={"title": "NeuroSynth API"},
        resolver=MethodResolver("neurosynth_compose.resources"),
        jsonifier=Jsonifier(_OrjsonModule),
        strict_validation=validate_mode,
        validate_responses=(
            False
            if disable_response_validation
            else _should_validate_responses(settings)
        ),
        validator_map={
            "body": {"multipart/form-data": ReplayableMultiPartFormDataValidator}
        },
    )

    app = Starlette(lifespan=_asgi_lifespan(settings, db))
    init_admin(app, db, settings)
    app.mount("/", connexion_app)
    app = _SettingsMiddleware(
        _DatabaseSessionMiddleware(
            AgentActivityMiddleware(CORSMiddleware(app, **cors_kwargs))
        ),
        settings,
        _logger,
    )
    # outermost, so the id is bound before any other middleware runs and every
    # response they produce carries it. A failure above this point is the
    # server's own bare 500, which no application code can label.
    app = RequestIdMiddleware(app)
    return app
