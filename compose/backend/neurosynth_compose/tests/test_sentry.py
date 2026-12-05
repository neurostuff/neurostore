"""Tests for Sentry error reporting."""

import neurosynth_compose.observability.request_id as request_id
import neurosynth_compose.observability.sentry as sentry


def _reset():
    sentry._initialized = False


def test_disabled_without_dsn():
    _reset()
    assert sentry.configure_sentry({"ENV": "production"}) is False
    assert sentry.is_enabled() is False
    # capture is a no-op rather than an error when Sentry never started
    assert sentry.capture_exception(RuntimeError("boom")) is None


def test_enabled_with_dsn(monkeypatch):
    _reset()
    captured = {}

    def fake_init(**kwargs):
        captured.update(kwargs)

    import sentry_sdk

    monkeypatch.setattr(sentry_sdk, "init", fake_init)
    monkeypatch.setattr(sentry_sdk, "set_tag", lambda *a, **k: None)

    enabled = sentry.configure_sentry(
        {
            "ENV": "staging",
            "SENTRY_DSN": "https://key@example.ingest.sentry.io/1",
            "SENTRY_TRACES_SAMPLE_RATE": "0.25",
            "SENTRY_RELEASE": "v1.2.3",
        },
        component="test",
    )
    _reset()

    assert enabled is True
    assert captured["environment"] == "staging"
    assert captured["release"] == "v1.2.3"
    assert captured["traces_sample_rate"] == 0.25
    # study payloads must not be shipped to a third party
    assert captured["data_collection"]["http_bodies"] == []
    assert captured["data_collection"]["user_info"] is False
    assert captured["profile_lifecycle"] == "trace"


def test_sample_rate_is_clamped_and_tolerates_junk():
    assert sentry._sample_rate({"R": "2.5"}, "R") == 1.0
    assert sentry._sample_rate({"R": "-1"}, "R") == 0.0
    assert sentry._sample_rate({"R": "not-a-number"}, "R") == 0.0
    assert sentry._sample_rate({}, "R", 0.1) == 0.1


def test_request_context_skips_missing_fields():
    assert sentry.request_context(None) == {}

    class Request:
        method = "GET"
        url = "http://example.test/api/studies"
        query_params = "search=memory"

    assert sentry.request_context(Request()) == {
        "method": "GET",
        "url": "http://example.test/api/studies",
        "query_string": "search=memory",
    }


def test_component_tag_identifies_the_process(monkeypatch):
    """Every process shares one DSN, so the component tag is what tells them apart."""
    _reset()
    captured = {}
    import sentry_sdk

    monkeypatch.setattr(sentry_sdk, "init", lambda **kw: None)
    monkeypatch.setattr(sentry_sdk, "set_tag", lambda k, v: captured.__setitem__(k, v))

    sentry.configure_sentry(
        {"ENV": "production", "SENTRY_DSN": "https://k@example.ingest.sentry.io/1"},
        component="a-worker",
    )
    _reset()
    assert captured["component"] == "a-worker"


def test_sentry_component_env_overrides_the_caller(monkeypatch):
    """docker-compose names each container; the caller's value is only a fallback."""
    _reset()
    captured = {}
    import sentry_sdk

    monkeypatch.setattr(sentry_sdk, "init", lambda **kw: None)
    monkeypatch.setattr(sentry_sdk, "set_tag", lambda k, v: captured.__setitem__(k, v))

    sentry.configure_sentry(
        {
            "ENV": "production",
            "SENTRY_DSN": "https://k@example.ingest.sentry.io/1",
            "SENTRY_COMPONENT": "neurostore-release-worker",
        },
        component="neurostore",
    )
    _reset()
    assert captured["component"] == "neurostore-release-worker"


def test_server_name_is_the_component_not_the_container_id(monkeypatch):
    """sentry_sdk defaults server_name to the container id, which is churn."""
    _reset()
    captured = {}
    import sentry_sdk

    monkeypatch.setattr(sentry_sdk, "init", lambda **kw: captured.update(kw))
    monkeypatch.setattr(sentry_sdk, "set_tag", lambda *a, **k: None)

    sentry.configure_sentry(
        {
            "ENV": "production",
            "SENTRY_DSN": "https://k@example.ingest.sentry.io/1",
            "SENTRY_COMPONENT": "neurostore-release-worker",
        },
        component="neurostore",
    )
    _reset()
    assert captured["server_name"] == "neurostore-release-worker"


def test_capture_tags_the_reported_exception_with_the_request_id(monkeypatch):
    """A user-reported id has to find the Sentry event, not just the log."""
    import sentry_sdk

    tags = {}

    class _Scope:
        def __enter__(self):
            return self

        def __exit__(self, *exc_info):
            return False

        def set_context(self, *args):
            pass

        def set_transaction_name(self, *args):
            pass

        def set_tag(self, key, value):
            tags[key] = value

    monkeypatch.setattr(sentry_sdk, "new_scope", _Scope)
    monkeypatch.setattr(sentry_sdk, "capture_exception", lambda exc: "event-id")

    sentry._initialized = True
    token = request_id.bind_request_id("trace-me")
    try:
        assert sentry.capture_exception(RuntimeError("boom")) == "event-id"
    finally:
        request_id.reset_request_id(token)
        _reset()

    assert tags["request_id"] == "trace-me"


def test_the_real_sentry_sdk_accepts_every_option_we_pass():
    """The test above replaces init, so it cannot catch an option the installed
    sentry-sdk no longer takes (3.0 dropped profiles_sample_rate and crashed every
    container at start), nor how it resolves the ones it does. Initialise the real
    client, which sends nothing until an event is captured, then close it."""
    import sentry_sdk

    _reset()
    try:
        assert sentry.configure_sentry(
            {
                "ENV": "testing",
                "SENTRY_DSN": "https://key@example.ingest.sentry.io/1",
                "SENTRY_TRACES_SAMPLE_RATE": "0.1",
                "SENTRY_PROFILES_SAMPLE_RATE": "0.1",
            },
            component="test",
        )
        options = sentry_sdk.get_client().options
        # as resolved by sentry-sdk, which collects bodies and user info by default
        collected = options["data_collection"]
        assert collected["http_bodies"] == []
        assert collected["user_info"] is False
        assert collected["cookies"]["mode"] == "off"
        assert collected["database_query_data"] is False
        assert collected["gen_ai"] == {"inputs": False, "outputs": False}
        assert options["profile_session_sample_rate"] == 0.1
    finally:
        sentry_sdk.get_client().close(timeout=0)
        sentry_sdk.init()  # an inactive client for the tests after this one
        _reset()
