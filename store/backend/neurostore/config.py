"""This is an EXAMPLE config file
Rename this file to config.py and set variables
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
DEV_ENVS = {"dev", "development"}
TEST_ENVS = {"test", "testing", "docker_test", "docker-test"}
PRODLIKE_ENVS = {"stage", "staging", "prod", "production"}


def resolve_dev_database_name():
    return os.environ.get("DEV_DB_NAME") or "store_dev_db"


def resolve_test_database_name():
    return os.environ.get("TEST_DB_NAME") or "store_test_db"


def _normalize_app_env(value):
    return (value or "").strip().lower()


def resolve_config_object():
    app_env = _normalize_app_env(os.environ.get("APP_ENV", "development"))
    config_name = ENV_TO_CONFIG.get(app_env)
    if not config_name:
        raise RuntimeError(
            f"Unsupported APP_ENV={app_env!r}. Expected one of: {', '.join(sorted(ENV_TO_CONFIG))}"
        )
    return f"{__name__}.{config_name}"


def resolve_database_name(default_db_name, config_env):
    app_env = _normalize_app_env(os.environ.get("APP_ENV", config_env))
    if app_env in DEV_ENVS:
        return resolve_dev_database_name()
    if app_env in TEST_ENVS:
        return resolve_test_database_name()
    if app_env in PRODLIKE_ENVS:
        return default_db_name

    raise RuntimeError(
        f"Unsupported APP_ENV={app_env!r}. Expected one of: {', '.join(sorted(ENV_TO_CONFIG))}"
    )


def require_env_var(name):
    value = os.environ.get(name)
    if value in (None, ""):
        raise RuntimeError(f"Environment variable '{name}' is required but not set.")
    return value


class Config(object):
    # SERVER_NAME = 'localhost'  # Set to external server name in production

    MIGRATIONS_DIR = "/migrations"
    SQLALCHEMY_TRACK_MODIFICATIONS = False
    WTF_CSRF_ENABLED = False

    FILE_DIR = Path("/file-data")
    NEUROSTORE_STUDYSET_RELEASE_DIR = os.environ.get("NEUROSTORE_STUDYSET_RELEASE_DIR")
    CACHE_TYPE = "RedisCache"
    CACHE_REDIS_URL = require_env_var("CACHE_REDIS_URL")
    CACHE_KEY_PREFIX = None
    ASGI_THREAD_TOKENS = int(os.environ.get("ASGI_THREAD_TOKENS", "16"))
    POSTGRES_HOST = os.environ.get("POSTGRES_HOST")
    POSTGRES_PASSWORD = os.environ.get("POSTGRES_PASSWORD", "")
    DB_NAME = resolve_database_name("neurostore", "production")
    SQLALCHEMY_DATABASE_URI = (
        f"postgresql+psycopg2://postgres:"
        f"{POSTGRES_PASSWORD}@{POSTGRES_HOST}:5432/{DB_NAME}"
    )
    BASE_STUDY_FLAGS_ASYNC = os.environ.get(
        "BASE_STUDY_FLAGS_ASYNC", "true"
    ).lower() in (
        "1",
        "true",
        "yes",
        "on",
    )
    BASE_STUDY_METADATA_ASYNC = os.environ.get(
        "BASE_STUDY_METADATA_ASYNC", "true"
    ).lower() in (
        "1",
        "true",
        "yes",
        "on",
    )
    BASE_STUDY_METADATA_REQUEST_TIMEOUT_SECONDS = os.environ.get(
        "BASE_STUDY_METADATA_REQUEST_TIMEOUT_SECONDS", "10"
    )
    BASE_STUDY_METADATA_RETRY_DELAY_SECONDS = os.environ.get(
        "BASE_STUDY_METADATA_RETRY_DELAY_SECONDS", "30"
    )
    EMAIL = os.environ.get("EMAIL")
    SEMANTIC_SCHOLAR_API_KEY = os.environ.get("SEMANTIC_SCHOLAR_API_KEY")
    PUBMED_TOOL_API_KEY = os.environ.get("PUBMED_TOOL_API_KEY")
    PUBMED_TOOL = "neurostore"
    ADMIN_USERNAME = os.environ.get("ADMIN_USERNAME")
    ADMIN_PASSWORD = os.environ.get("ADMIN_PASSWORD")
    # A Fernet key (`Fernet.generate_key()`); corresponding author emails are kept under it.
    CONTACT_EMAIL_KEY = os.environ.get("CONTACT_EMAIL_KEY")
    # The Auth0 subs allowed into outreach's admin API, comma-separated.
    OUTREACH_ADMINS = os.environ.get("OUTREACH_ADMINS", "")
    # A shared password for outreach's admin API, honoured only in development and tests.
    OUTREACH_DEV_PASSWORD = os.environ.get("OUTREACH_DEV_PASSWORD")
    # Where an author's link opens; the token is appended, after a "#" so no server logs it.
    OUTREACH_SHARE_URL = os.environ.get("OUTREACH_SHARE_URL", "https://neurostore.org/share/#")
    # Where authors' uploaded maps are kept; FILE_DIR/outreach-uploads when unset.
    OUTREACH_UPLOAD_DIR = os.environ.get("OUTREACH_UPLOAD_DIR")
    # How outreach emails are signed (\n for new lines).
    OUTREACH_SIGNATURE = os.environ.get("OUTREACH_SIGNATURE")
    # Tokens for this second Auth0 API are agents acting for a user; empty disables them.
    AUTH0_AGENT_AUDIENCE = os.environ.get("AUTH0_AGENT_AUDIENCE")
    BEARERINFO_FUNC = os.environ.get(
        "BEARERINFO_FUNC", "neurostore.resources.auth.decode_token"
    )
    PROPAGATE_EXCEPTIONS = True

    # Logging. LOG_LEVEL is this application's; ROOT_LOG_LEVEL is everything
    # else in the process. ERROR_LOG_FILE writes errors to disk; unset disables
    # the file. ERROR_LOG_ROTATION defaults to one file per worker when
    # WEB_CONCURRENCY is above 1; see .env.example for the alternatives.
    LOG_LEVEL = os.environ.get("LOG_LEVEL", "INFO")
    ROOT_LOG_LEVEL = os.environ.get("ROOT_LOG_LEVEL", "WARNING")
    LOG_FORMAT = os.environ.get("LOG_FORMAT")
    ERROR_LOG_FILE = os.environ.get("ERROR_LOG_FILE")
    ERROR_LOG_ROTATION = os.environ.get("ERROR_LOG_ROTATION", "auto")
    ERROR_LOG_MAX_BYTES = os.environ.get("ERROR_LOG_MAX_BYTES", 5 * 1024 * 1024)
    ERROR_LOG_BACKUP_COUNT = os.environ.get("ERROR_LOG_BACKUP_COUNT", 3)
    # gunicorn's worker count, read here because it decides how the error
    # log can safely be rotated
    WEB_CONCURRENCY = os.environ.get("WEB_CONCURRENCY", 1)

    # Error reporting; Sentry stays off unless a DSN is provided.
    SENTRY_DSN = os.environ.get("SENTRY_DSN")
    SENTRY_COMPONENT = os.environ.get("SENTRY_COMPONENT")
    SENTRY_RELEASE = os.environ.get("SENTRY_RELEASE")
    SENTRY_TRACES_SAMPLE_RATE = os.environ.get("SENTRY_TRACES_SAMPLE_RATE", "0")
    SENTRY_PROFILES_SAMPLE_RATE = os.environ.get("SENTRY_PROFILES_SAMPLE_RATE", "0")

    GITHUB_CLIENT_ID = "github-id"
    GITHUB_CLIENT_SECRET = "github-secret"
    DANCE_SECRET_KEY = "temporary"
    JWT_SECRET_KEY = "also_temporary"

    SECURITY_PASSWORD_HASH = "pbkdf2_sha512"
    SECURITY_PASSWORD_SALT = "A_SECRET"


class ProductionConfig(Config):
    ENV = "production"
    DB_NAME = resolve_database_name("neurostore", "production")
    SQLALCHEMY_DATABASE_URI = (
        f"postgresql+psycopg2://postgres:"
        f"{Config.POSTGRES_PASSWORD}@{Config.POSTGRES_HOST}:5432/{DB_NAME}"
    )

    AUTH0_CLIENT_ID = os.environ.get("AUTH0_CLIENT_ID")
    AUTH0_CLIENT_SECRET = os.environ.get("AUTH0_CLIENT_SECRET")
    AUTH0_BASE_URL = "https://neurosynth.us.auth0.com"
    AUTH0_ACCESS_TOKEN_URL = "https://neurosynth.us.auth0.com/oauth/token"
    AUTH0_AUTH_URL = "https://neurosynth.us.auth0.com/authorize"
    AUTH0_API_AUDIENCE = "https://neurostore.org/api/"
    AUTH0_AGENT_AUDIENCE = os.environ.get(
        "AUTH0_AGENT_AUDIENCE", "https://neurostore.org/agents/"
    )
    COMPOSE_AUTH0_CLIENT_ID = os.environ.get("COMPOSE_AUTH0_CLIENT_ID")


class StagingConfig(Config):
    ENV = "staging"
    DB_NAME = resolve_database_name("neurostore", "staging")
    SQLALCHEMY_DATABASE_URI = (
        f"postgresql+psycopg2://postgres:"
        f"{Config.POSTGRES_PASSWORD}@{Config.POSTGRES_HOST}:5432/{DB_NAME}"
    )

    AUTH0_CLIENT_ID = os.environ.get("AUTH0_CLIENT_ID")
    AUTH0_CLIENT_SECRET = os.environ.get("AUTH0_CLIENT_SECRET")
    AUTH0_BASE_URL = "https://neurosynth-staging.us.auth0.com"
    AUTH0_ACCESS_TOKEN_URL = "https://neurosynth-staging.us.auth0.com/oauth/token"
    AUTH0_AUTH_URL = "https://neurosynth-staging.us.auth0.com/authorize"
    AUTH0_API_AUDIENCE = "https://staging.synth.neurostore.xyz/api/"
    AUTH0_AGENT_AUDIENCE = os.environ.get(
        "AUTH0_AGENT_AUDIENCE", "https://staging.neurostore.xyz/agents/"
    )
    COMPOSE_AUTH0_CLIENT_ID = os.environ.get("COMPOSE_AUTH0_CLIENT_ID")


class DevelopmentConfig(Config):
    ENV = "development"

    AUTH0_CLIENT_ID = os.environ.get("AUTH0_CLIENT_ID")
    AUTH0_CLIENT_SECRET = os.environ.get("AUTH0_CLIENT_SECRET")
    AUTH0_BASE_URL = "https://dev-mui7zm42.us.auth0.com"
    AUTH0_ACCESS_TOKEN_URL = "https://dev-mui7zm42.us.auth0.com/oauth/token"
    AUTH0_AUTH_URL = "https://dev-mui7zm42.us.auth0.com/authorize"
    AUTH0_API_AUDIENCE = os.environ.get(
        "AUTH0_API_AUDIENCE", "https://dev.synth.neurostore.xyz/api/"
    )
    COMPOSE_AUTH0_CLIENT_ID = os.environ.get("COMPOSE_AUTH0_CLIENT_ID")
    DB_NAME = resolve_database_name("neurostore", "development")
    POSTGRES_HOST = os.environ.get("POSTGRES_HOST")
    POSTGRES_PASSWORD = os.environ.get("POSTGRES_PASSWORD", "")
    SQLALCHEMY_DATABASE_URI = (
        f"postgresql+psycopg2://postgres:"
        f"{POSTGRES_PASSWORD}@{POSTGRES_HOST}:5432/{DB_NAME}"
    )


class TestingConfig(Config):
    ENV = "testing"
    TESTING = True

    AUTH0_CLIENT_ID = os.environ.get("AUTH0_CLIENT_ID")
    AUTH0_CLIENT_SECRET = os.environ.get("AUTH0_CLIENT_SECRET")
    AUTH0_BASE_URL = "https://dev-mui7zm42.us.auth0.com"
    AUTH0_ACCESS_TOKEN_URL = "https://dev-mui7zm42.us.auth0.com/oauth/token"
    AUTH0_AUTH_URL = "https://dev-mui7zm42.us.auth0.com/authorize"
    AUTH0_API_AUDIENCE = "localhost"
    AUTH0_AGENT_AUDIENCE = "localhost-agents"
    COMPOSE_AUTH0_CLIENT_ID = os.environ.get("COMPOSE_AUTH0_CLIENT_ID")
    DB_NAME = resolve_database_name("neurostore", "testing")
    POSTGRES_HOST = os.environ.get("POSTGRES_HOST")
    POSTGRES_PASSWORD = os.environ.get("POSTGRES_PASSWORD", "")
    SQLALCHEMY_DATABASE_URI = (
        f"postgresql+psycopg2://postgres:"
        f"{POSTGRES_PASSWORD}@{POSTGRES_HOST}:5432/{DB_NAME}"
    )
    BASE_STUDY_FLAGS_ASYNC = False
    BASE_STUDY_METADATA_ASYNC = False
    # A fixed key, so tests need no secret; never this one anywhere else.
    CONTACT_EMAIL_KEY = "dGVzdC1rZXktZm9yLWNvbnRhY3QtZW1haWxzLW9ubHk="


class DockerTestConfig(TestingConfig):
    DB_NAME = resolve_database_name("neurostore", "docker_test")
    POSTGRES_HOST = os.environ.get("POSTGRES_HOST")
    POSTGRES_PASSWORD = os.environ.get("POSTGRES_PASSWORD", "")
    SQLALCHEMY_DATABASE_URI = (
        f"postgresql+psycopg2://postgres:"
        f"{POSTGRES_PASSWORD}@{POSTGRES_HOST}:5432/{DB_NAME}"
    )


class TravisConfig(TestingConfig):
    SQLALCHEMY_DATABASE_URI = "postgresql+psycopg2://postgres@localhost/travis_ci_test"
