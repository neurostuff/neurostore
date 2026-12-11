"""Configuration module for Neurosynth Compose.

Rename this file to config.py and set variables as needed.
"""

import os
from pathlib import Path

ENV_TO_CONFIG = {
    "dev": "DevelopmentConfig",
    "development": "DevelopmentConfig",
    "stage": "StagingConfig",
    "staging": "StagingConfig",
    "prod": "ProductionConfig",
    "production": "ProductionConfig",
    "test": "TestingConfig",
    "testing": "TestingConfig",
    "docker_test": "DockerTestConfig",
    "docker-test": "DockerTestConfig",
}
DEVLIKE_ENVS = {"dev", "development", "test", "testing", "docker_test", "docker-test"}
PRODLIKE_ENVS = {"stage", "staging", "prod", "production"}


def resolve_test_database_name():
    return "compose_test_db"


def get_env_var(name, default=None, required=False):
    """Fetch env vars with optional default and required flag."""
    value = os.environ.get(name, default)
    if required and value is None:
        raise RuntimeError(f"Environment variable '{name}' is required but not set.")
    return value


def _normalize_app_env(value):
    return (value or "").strip().lower()


def resolve_config_object():
    app_env = _normalize_app_env(get_env_var("APP_ENV", "development"))
    config_name = ENV_TO_CONFIG.get(app_env)
    if not config_name:
        raise RuntimeError(
            f"Unsupported APP_ENV={app_env!r}. Expected one of: {', '.join(sorted(ENV_TO_CONFIG))}"
        )
    return f"{__name__}.{config_name}"


def resolve_database_name(default_db_name, config_env):
    app_env = _normalize_app_env(get_env_var("APP_ENV", config_env))
    if app_env in DEVLIKE_ENVS:
        return resolve_test_database_name()
    if app_env in PRODLIKE_ENVS:
        return default_db_name

    raise RuntimeError(
        f"Unsupported APP_ENV={app_env!r}. Expected one of: {', '.join(sorted(ENV_TO_CONFIG))}"
    )


class Config:
    """Base configuration."""

    MIGRATIONS_DIR = "/migrations"
    SQLALCHEMY_TRACK_MODIFICATIONS = False
    WTF_CSRF_ENABLED = False

    CELERY_BROKER_URL = get_env_var("CELERY_BROKER_URL", required=True)
    CELERY_RESULT_BACKEND = get_env_var("CELERY_RESULT_BACKEND", required=True)
    CELERY_CONFIG = {
        "broker_url": CELERY_BROKER_URL,
        "result_backend": CELERY_RESULT_BACKEND,
    }

    FILE_DIR = Path("/file-data")
    ASGI_THREAD_TOKENS = int(get_env_var("ASGI_THREAD_TOKENS", "16"))
    POSTGRES_HOST = get_env_var("POSTGRES_HOST", required=True)
    POSTGRES_PASSWORD = get_env_var("POSTGRES_PASSWORD", "")
    DB_NAME = resolve_database_name("compose", "production")
    SQLALCHEMY_DATABASE_URI = (
        f"postgresql+psycopg2://postgres:{POSTGRES_PASSWORD}"
        f"@{POSTGRES_HOST}:5432/{DB_NAME}"
    )
    PROPAGATE_EXCEPTIONS = True

    GITHUB_CLIENT_ID = get_env_var("GITHUB_CLIENT_ID", "github-id")
    GITHUB_CLIENT_SECRET = get_env_var("GITHUB_CLIENT_SECRET", "github-secret")
    DANCE_SECRET_KEY = get_env_var("DANCE_SECRET_KEY", "temporary")
    JWT_SECRET_KEY = get_env_var("JWT_SECRET_KEY", "also_temporary")

    SECURITY_PASSWORD_HASH = "pbkdf2_sha512"
    SECURITY_PASSWORD_SALT = get_env_var("SECURITY_PASSWORD_SALT", "A_SECRET")
    NEUROVAULT_ACCESS_TOKEN = get_env_var("NEUROVAULT_ACCESS_TOKEN")
    # A Neurostore API key (nsk_...) owned by Compose's client user; when set, Compose
    # writes to Neurostore with it instead of an Auth0 client-credentials token.
    NEUROSTORE_API_KEY = get_env_var("NEUROSTORE_API_KEY")
    # Give an unlisted meta-analysis an unlisted NeuroVault collection. Off until NeuroVault
    # returns a private token its own lookup accepts for a collection made through its API
    # (docs/neurovault-unlisted-collections.md).
    NEUROVAULT_UNLISTED_COLLECTIONS = str(
        get_env_var("NEUROVAULT_UNLISTED_COLLECTIONS", "")
    ).strip().lower() in {"1", "true", "yes", "on"}
    NEUROVAULT_COLLECTION_NAME_MAX_LEN = 200
    NEUROVAULT_COLLECTION_CREATE_MAX_SUFFIX = 25
    # Keep NeuroVault calls well below the nginx proxy_read_timeout (300s).
    NEUROVAULT_REQUEST_TIMEOUT_SECONDS = 20
    NEUROVAULT_COLLECTION_CREATE_DEADLINE_SECONDS = 60
    COMPOSE_RUNNER_SUBMIT_URL = get_env_var("COMPOSE_RUNNER_SUBMIT_URL")
    COMPOSE_RUNNER_STATUS_URL = get_env_var("COMPOSE_RUNNER_STATUS_URL")
    COMPOSE_RUNNER_LOGS_URL = get_env_var("COMPOSE_RUNNER_LOGS_URL")
    COMPOSE_RUNNER_ARTIFACTS_URL = get_env_var("COMPOSE_RUNNER_ARTIFACTS_URL")
    ADMIN_USERNAME = get_env_var("ADMIN_USERNAME")
    ADMIN_PASSWORD = get_env_var("ADMIN_PASSWORD")
    # Tokens for this second Auth0 API are agents acting for a user; empty disables them.
    AUTH0_AGENT_AUDIENCE = get_env_var("AUTH0_AGENT_AUDIENCE")
    BEARERINFO_FUNC = get_env_var(
        "BEARERINFO_FUNC", "neurosynth_compose.resources.auth.decode_token"
    )
    APIKEYINFO_FUNC = get_env_var(
        "APIKEYINFO_FUNC", "neurosynth_compose.resources.auth.verify_key"
    )

    # Logging. LOG_LEVEL is this application's; ROOT_LOG_LEVEL is everything
    # else in the process. ERROR_LOG_FILE writes errors to disk; unset disables
    # the file. ERROR_LOG_ROTATION defaults to one file per worker when
    # WEB_CONCURRENCY is above 1; see .env.example for the alternatives.
    LOG_LEVEL = get_env_var("LOG_LEVEL", "INFO")
    ROOT_LOG_LEVEL = get_env_var("ROOT_LOG_LEVEL", "WARNING")
    LOG_FORMAT = get_env_var("LOG_FORMAT")
    ERROR_LOG_FILE = get_env_var("ERROR_LOG_FILE")
    ERROR_LOG_ROTATION = get_env_var("ERROR_LOG_ROTATION", "auto")
    ERROR_LOG_MAX_BYTES = get_env_var("ERROR_LOG_MAX_BYTES", 5 * 1024 * 1024)
    ERROR_LOG_BACKUP_COUNT = get_env_var("ERROR_LOG_BACKUP_COUNT", 3)
    # gunicorn's worker count, read here because it decides how the error
    # log can safely be rotated
    WEB_CONCURRENCY = get_env_var("WEB_CONCURRENCY", 1)

    # Error reporting; Sentry stays off unless a DSN is provided.
    SENTRY_DSN = get_env_var("SENTRY_DSN")
    SENTRY_COMPONENT = get_env_var("SENTRY_COMPONENT")
    SENTRY_RELEASE = get_env_var("SENTRY_RELEASE")
    SENTRY_TRACES_SAMPLE_RATE = get_env_var("SENTRY_TRACES_SAMPLE_RATE", "0")
    SENTRY_PROFILES_SAMPLE_RATE = get_env_var("SENTRY_PROFILES_SAMPLE_RATE", "0")


class ProductionConfig(Config):
    ENV = "production"
    DB_NAME = resolve_database_name("compose", "production")
    SQLALCHEMY_DATABASE_URI = (
        f"postgresql+psycopg2://postgres:{Config.POSTGRES_PASSWORD}"
        f"@{Config.POSTGRES_HOST}:5432/{DB_NAME}"
    )

    AUTH0_CLIENT_ID = get_env_var("AUTH0_CLIENT_ID", required=True)
    AUTH0_CLIENT_SECRET = get_env_var("AUTH0_CLIENT_SECRET", required=True)
    AUTH0_BASE_URL = "https://neurosynth.us.auth0.com"
    AUTH0_ACCESS_TOKEN_URL = f"{AUTH0_BASE_URL}/oauth/token"
    AUTH0_AUTH_URL = f"{AUTH0_BASE_URL}/authorize"
    AUTH0_API_AUDIENCE = "https://neurostore.org/api/"
    AUTH0_AGENT_AUDIENCE = get_env_var(
        "AUTH0_AGENT_AUDIENCE", "https://neurostore.org/agents/"
    )
    NEUROSTORE_API_URL = get_env_var("NEUROSTORE_API_URL", "https://neurostore.org/api")


class StagingConfig(Config):
    ENV = "staging"
    DB_NAME = resolve_database_name("compose", "staging")
    SQLALCHEMY_DATABASE_URI = (
        f"postgresql+psycopg2://postgres:{Config.POSTGRES_PASSWORD}"
        f"@{Config.POSTGRES_HOST}:5432/{DB_NAME}"
    )

    AUTH0_CLIENT_ID = get_env_var("AUTH0_CLIENT_ID", required=True)
    AUTH0_CLIENT_SECRET = get_env_var("AUTH0_CLIENT_SECRET", required=True)
    AUTH0_BASE_URL = "https://neurosynth-staging.us.auth0.com"
    AUTH0_ACCESS_TOKEN_URL = f"{AUTH0_BASE_URL}/oauth/token"
    AUTH0_AUTH_URL = f"{AUTH0_BASE_URL}/authorize"
    AUTH0_API_AUDIENCE = get_env_var(
        "AUTH0_API_AUDIENCE", "https://staging.synth.neurostore.xyz/api/"
    )
    AUTH0_AGENT_AUDIENCE = get_env_var(
        "AUTH0_AGENT_AUDIENCE", "https://staging.neurostore.xyz/agents/"
    )
    NEUROSTORE_API_URL = get_env_var(
        "NEUROSTORE_API_URL", "https://staging.neurostore.xyz/api"
    )


class DevelopmentConfig(Config):
    ENV = "development"
    DB_NAME = resolve_database_name("compose", "development")

    POSTGRES_HOST = get_env_var("POSTGRES_HOST", required=True)
    POSTGRES_PASSWORD = get_env_var("POSTGRES_PASSWORD", "")
    SQLALCHEMY_DATABASE_URI = (
        f"postgresql+psycopg2://postgres:{POSTGRES_PASSWORD}"
        f"@{POSTGRES_HOST}:5432/{DB_NAME}"
    )

    AUTH0_CLIENT_ID = get_env_var("AUTH0_CLIENT_ID", required=True)
    AUTH0_CLIENT_SECRET = get_env_var("AUTH0_CLIENT_SECRET", required=True)
    AUTH0_BASE_URL = "https://dev-mui7zm42.us.auth0.com"
    AUTH0_ACCESS_TOKEN_URL = f"{AUTH0_BASE_URL}/oauth/token"
    AUTH0_AUTH_URL = f"{AUTH0_BASE_URL}/authorize"
    AUTH0_API_AUDIENCE = get_env_var(
        "AUTH0_API_AUDIENCE", "https://dev.synth.neurostore.xyz/api/"
    )
    NEUROSTORE_API_URL = get_env_var(
        "NEUROSTORE_API_URL", "https://dev.neurostore.xyz/api"
    )


class TestingConfig(Config):
    ENV = "testing"
    TESTING = True
    DB_NAME = resolve_database_name("compose", "testing")

    POSTGRES_HOST = get_env_var("POSTGRES_HOST", required=True)
    POSTGRES_PASSWORD = get_env_var("POSTGRES_PASSWORD", "")
    SQLALCHEMY_DATABASE_URI = (
        f"postgresql+psycopg2://postgres:{POSTGRES_PASSWORD}"
        f"@{POSTGRES_HOST}:5432/{DB_NAME}"
    )

    AUTH0_CLIENT_ID = get_env_var("AUTH0_CLIENT_ID", required=True)
    AUTH0_CLIENT_SECRET = get_env_var("AUTH0_CLIENT_SECRET", required=True)
    AUTH0_BASE_URL = "https://dev-mui7zm42.us.auth0.com"
    AUTH0_ACCESS_TOKEN_URL = f"{AUTH0_BASE_URL}/oauth/token"
    AUTH0_AUTH_URL = f"{AUTH0_BASE_URL}/authorize"
    AUTH0_API_AUDIENCE = "localhost"
    AUTH0_AGENT_AUDIENCE = "localhost-agents"
    NEUROSTORE_API_URL = get_env_var("NEUROSTORE_API_URL", "http://172.17.0.1/api")


class DockerTestConfig(TestingConfig):
    DB_NAME = resolve_database_name("compose", "docker_test")
    POSTGRES_HOST = get_env_var("POSTGRES_HOST", required=True)
    POSTGRES_PASSWORD = get_env_var("POSTGRES_PASSWORD", "")
    SQLALCHEMY_DATABASE_URI = (
        f"postgresql+psycopg2://postgres:{POSTGRES_PASSWORD}"
        f"@{POSTGRES_HOST}:5432/{DB_NAME}"
    )


class TravisConfig(TestingConfig):
    SQLALCHEMY_DATABASE_URI = "postgresql+psycopg2://postgres@localhost/travis_ci_test"
