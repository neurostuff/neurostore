import json
from copy import deepcopy
from datetime import datetime, timezone

import pytest
from sqlalchemy import select

from neurosynth_compose.models import MetaAnalysis, User
from neurosynth_compose.resources.data_views import (
    meta_analysis_jobs_view as meta_analysis_jobs_resource,
)


class FakeRedis:
    """Minimal Redis-like store for testing."""

    def __init__(self):
        self._store = {}
        self._ttl = {}
        self._sets = {}

    def setex(self, key, ttl, value):
        if isinstance(value, str):
            value = value.encode("utf-8")
        self._store[key] = value
        self._ttl[key] = ttl

    def get(self, key):
        return self._store.get(key)

    def delete(self, key):
        self._store.pop(key, None)
        self._ttl.pop(key, None)

    def flushall(self):
        self._store.clear()
        self._ttl.clear()
        self._sets.clear()

    def sadd(self, key, *values):
        bucket = self._sets.setdefault(key, set())
        bucket.update(values)

    def smembers(self, key):
        return set(self._sets.get(key, set()))

    def srem(self, key, *values):
        bucket = self._sets.get(key)
        if bucket is None:
            return
        for value in values:
            bucket.discard(value)

    def expire(self, key, ttl):
        self._ttl[key] = ttl

    def scan_iter(self, match=None):
        match = match or "*"
        if match.endswith("*"):
            prefix = match[:-1]
            for key in list(self._store.keys()):
                if key.startswith(prefix):
                    yield key
        else:
            if match in self._store:
                yield match


@pytest.fixture
def fake_job_store(monkeypatch):
    store = FakeRedis()
    monkeypatch.setattr(
        "neurosynth_compose.resources.meta_analysis_jobs_view.get_job_store",
        lambda: store,
    )
    return store


@pytest.fixture
def lambda_responses(monkeypatch):
    calls = []
    responses = {}

    def set_response(url, payload):
        responses[url] = payload

    def call_lambda(url, payload):
        calls.append({"url": url, "payload": deepcopy(payload)})
        result = responses.get(url)
        if isinstance(result, Exception):
            raise result
        return deepcopy(result)

    monkeypatch.setattr(
        "neurosynth_compose.resources.meta_analysis_jobs_view.call_lambda", call_lambda
    )
    return {"calls": calls, "set_response": set_response}


def _get_user_meta_analysis(db, auth_client):
    user = (
        db.session.execute(select(User).where(User.external_id == auth_client.username))
        .scalars()
        .one()
    )
    return (
        db.session.execute(select(MetaAnalysis).where(MetaAnalysis.user == user))
        .scalars()
        .first()
    )


def _store_job(payload):
    meta_analysis_jobs_resource._store_job(payload["job_id"], payload)


PUBLIC_FIELDS = set(meta_analysis_jobs_resource.PUBLIC_JOB_FIELDS) | {"stale"}


def test_submit_job_success(
    app,
    db,
    auth_client,
    fake_job_store,
    lambda_responses,
    mock_add_users,
    user_data,
):
    app.config.update(
        {
            "ENV": "production",
            "COMPOSE_RUNNER_SUBMIT_URL": "https://submit.example",
            "COMPOSE_RUNNER_STATUS_URL": "https://status.example",
            "COMPOSE_RUNNER_LOGS_URL": "https://logs.example",
        }
    )

    lambda_responses["set_response"](
        "https://submit.example",
        {
            "job_id": "arn:aws:states:us-east-1:123456789012:execution:StateMachine:job",
            "artifact_prefix": "job-prefix",
            "status": "SUBMITTED",
        },
    )

    meta_analysis = _get_user_meta_analysis(db, auth_client)

    response = auth_client.post(
        "/api/meta-analysis-jobs",
        data={"meta_analysis_id": meta_analysis.id},
    )
    assert response.status_code == 202, response.json()

    payload = response.json
    # The public id is the execution name, never the execution ARN.
    assert payload["job_id"] == "job-prefix"
    assert payload["status"] == "SUBMITTED"
    assert payload["status_url"] == "/meta-analysis-jobs/job-prefix"
    assert payload["meta_analysis_id"] == meta_analysis.id
    assert set(payload) <= PUBLIC_FIELDS

    cached = fake_job_store.get("compose:jobs:job-prefix")
    assert cached is not None
    cached_data = json.loads(cached.decode("utf-8"))
    assert cached_data["execution_arn"] == (
        "arn:aws:states:us-east-1:123456789012:execution:StateMachine:job"
    )
    assert cached_data["meta_analysis_id"] == meta_analysis.id
    assert cached_data["status"] == "SUBMITTED"
    assert cached_data["artifact_prefix"] == "job-prefix"
    assert cached_data["environment"] == "production"
    assert cached_data["no_upload"] is False

    submit_call = lambda_responses["calls"][0]
    assert submit_call["url"] == "https://submit.example"
    assert submit_call["payload"]["meta_analysis_id"] == meta_analysis.id
    assert submit_call["payload"]["environment"] == "production"
    assert submit_call["payload"]["no_upload"] is False


def test_submit_job_forbidden_for_non_owner(
    app, db, auth_clients, fake_job_store, lambda_responses, user_data
):
    app.config["COMPOSE_RUNNER_SUBMIT_URL"] = "https://submit.example"
    auth_client = auth_clients[1]
    other_client = auth_clients[0]
    meta_analysis = _get_user_meta_analysis(db, other_client)

    response = auth_client.post(
        "/api/meta-analysis-jobs",
        data={"meta_analysis_id": meta_analysis.id},
    )

    assert response.status_code == 403
    assert fake_job_store._store == {}
    assert lambda_responses["calls"] == []


def test_submit_job_propagates_lambda_errors(
    app, db, auth_client, fake_job_store, lambda_responses, user_data
):
    app.config["COMPOSE_RUNNER_SUBMIT_URL"] = "https://submit.example"
    lambda_responses["set_response"]("https://submit.example", RuntimeError("boom"))

    meta_analysis = _get_user_meta_analysis(db, auth_client)
    response = auth_client.post(
        "/api/meta-analysis-jobs",
        data={"meta_analysis_id": meta_analysis.id},
    )

    assert response.status_code == 502
    assert response.json.get("detail") == "compose runner unavailable"
    assert (
        fake_job_store.get(
            "compose:jobs:arn:aws:states:us-east-1:123456789012:execution:StateMachine:job"
        )
        is None
    )


def test_get_job_status_and_logs(
    app, db, auth_client, fake_job_store, lambda_responses, user_data
):
    job_id = "job-prefix"
    execution_arn = "arn:aws:states:us-east-1:123456789012:execution:StateMachine:job"
    app.config.update(
        {
            "COMPOSE_RUNNER_STATUS_URL": "https://status.example",
            "COMPOSE_RUNNER_LOGS_URL": "https://logs.example",
        }
    )
    _store_job(
        {
            "job_id": job_id,
            "execution_arn": execution_arn,
            "meta_analysis_id": "meta123",
            "artifact_prefix": "job-prefix",
            "status": "SUBMITTED",
            "environment": "production",
            "no_upload": False,
            "user_id": auth_client.username,
            "created_at": datetime.now(timezone.utc).isoformat(),
        }
    )

    lambda_responses["set_response"](
        "https://status.example",
        {
            "job_id": execution_arn,
            "status": "RUNNING",
            "start_time": "2025-10-21T01:32:05.920000+00:00",
            "output": {"result": "pending"},
            "artifact_prefix": "job-prefix",
        },
    )
    lambda_responses["set_response"](
        "https://logs.example",
        {
            "artifact_prefix": "job-prefix",
            "events": [
                {
                    "timestamp": 1761010403921,
                    "message": "workflow.start",
                },
                {
                    "timestamp": 1761010415502,
                    "message": "workflow.success",
                },
            ],
        },
    )

    response = auth_client.get(f"/api/meta-analysis-jobs/{job_id}")
    assert response.status_code == 200, response.json()

    payload = response.json
    assert payload["job_id"] == job_id
    assert payload["status"] == "RUNNING"
    assert payload["start_time"] == "2025-10-21T01:32:05.920000+00:00"
    assert payload["error"] is None
    assert "output" not in payload
    assert "artifact_prefix" not in payload
    assert set(payload) <= PUBLIC_FIELDS
    assert payload["logs"] == [
        {"timestamp": 1761010403921, "message": "workflow.start"},
        {"timestamp": 1761010415502, "message": "workflow.success"},
    ]

    cached = json.loads(fake_job_store.get(f"compose:jobs:{job_id}").decode("utf-8"))
    assert cached["status"] == "RUNNING"
    assert "output" not in cached
    assert cached["logs"] == payload["logs"]

    urls = {call["url"] for call in lambda_responses["calls"]}
    assert urls == {"https://status.example", "https://logs.example"}
    status_call = next(
        call
        for call in lambda_responses["calls"]
        if call["url"] == "https://status.example"
    )
    # The server still asks the runner about the execution by its ARN.
    assert status_call["payload"] == {"job_id": execution_arn}


def test_get_job_missing_returns_404(app, auth_client, fake_job_store, user_data):
    job_id = "arn:aws:states:us-east-1:missing"

    response = auth_client.get(f"/api/meta-analysis-jobs/{job_id}")
    assert response.status_code == 404


def test_get_job_lambda_error(
    app, auth_client, fake_job_store, lambda_responses, user_data
):
    job_id = "job-prefix"
    app.config["COMPOSE_RUNNER_STATUS_URL"] = "https://status.example"
    app.config["COMPOSE_RUNNER_LOGS_URL"] = "https://logs.example"
    _store_job(
        {
            "job_id": job_id,
            "execution_arn": (
                "arn:aws:states:us-east-1:123456789012:execution:StateMachine:job"
            ),
            "meta_analysis_id": "meta123",
            "artifact_prefix": "job-prefix",
            "status": "SUBMITTED",
            "user_id": auth_client.username,
        }
    )

    lambda_responses["set_response"]("https://status.example", RuntimeError("boom"))

    response = auth_client.get(f"/api/meta-analysis-jobs/{job_id}")
    assert response.status_code == 502
    assert response.json.get("detail") == "compose runner unavailable"


def test_list_jobs_returns_only_current_user_jobs(
    app, auth_clients, fake_job_store, user_data
):
    user_client = auth_clients[0]
    other_client = auth_clients[1]

    now = datetime.now(timezone.utc).isoformat()
    job_entries = [
        (
            "job1",
            {
                "job_id": "job1",
                "execution_arn": "arn:aws:states:us-east-1:execution:job1",
                "meta_analysis_id": "meta1",
                "user_id": user_client.username,
                "status": "SUBMITTED",
                "created_at": now,
            },
        ),
        (
            "job2",
            {
                "job_id": "job2",
                "execution_arn": "arn:aws:states:us-east-1:execution:job2",
                "meta_analysis_id": "meta2",
                "user_id": user_client.username,
                "status": "RUNNING",
                "created_at": now,
            },
        ),
        (
            "job3",
            {
                "job_id": "job3",
                "execution_arn": "arn:aws:states:us-east-1:execution:job3",
                "meta_analysis_id": "meta3",
                "user_id": other_client.username,
                "status": "SUBMITTED",
                "created_at": now,
            },
        ),
    ]
    for job_id, payload in job_entries:
        _store_job(payload)

    response = user_client.get("/api/meta-analysis-jobs")
    assert response.status_code == 200
    results = response.json["results"]
    assert len(results) == 2
    job_ids = {job["job_id"] for job in results}
    meta_ids = {job["meta_analysis_id"] for job in results}
    assert job_ids == {"job1", "job2"}
    for job in results:
        assert set(job) <= PUBLIC_FIELDS
    assert meta_ids == {"meta1", "meta2"}


JOB_ID = "job-prefix"
JOB_EXECUTION_ARN = "arn:aws:states:us-east-1:123456789012:execution:StateMachine:job"


def _configure_runner_urls(app):
    app.config.update(
        {
            "COMPOSE_RUNNER_STATUS_URL": "https://status.example",
            "COMPOSE_RUNNER_LOGS_URL": "https://logs.example",
        }
    )


def _store_running_job(username, **overrides):
    payload = {
        "job_id": JOB_ID,
        "execution_arn": JOB_EXECUTION_ARN,
        "meta_analysis_id": "meta123",
        "artifact_prefix": "job-prefix",
        "status": "RUNNING",
        "user_id": username,
        "logs": [{"timestamp": 1, "message": "cached"}],
    }
    payload.update(overrides)
    _store_job(payload)


@pytest.mark.parametrize("status", ["SUCCEEDED", "FAILED", "TIMED_OUT", "ABORTED"])
def test_get_job_terminal_status_skips_lambda(
    app, auth_client, fake_job_store, lambda_responses, user_data, status
):
    _configure_runner_urls(app)
    _store_running_job(auth_client.username, status=status)

    response = auth_client.get(f"/api/meta-analysis-jobs/{JOB_ID}")
    assert response.status_code == 200
    assert response.json["status"] == status
    assert lambda_responses["calls"] == []


def test_get_job_reuses_cached_status_response(
    app, auth_client, fake_job_store, lambda_responses, user_data
):
    _configure_runner_urls(app)
    _store_running_job(auth_client.username)
    lambda_responses["set_response"](
        "https://status.example", {"job_id": JOB_EXECUTION_ARN, "status": "RUNNING"}
    )
    lambda_responses["set_response"]("https://logs.example", {"events": []})

    for _ in range(3):
        response = auth_client.get(f"/api/meta-analysis-jobs/{JOB_ID}")
        assert response.status_code == 200

    status_calls = [
        call
        for call in lambda_responses["calls"]
        if call["url"] == "https://status.example"
    ]
    assert len(status_calls) == 1
    assert (
        fake_job_store._ttl[f"compose:job-status:{JOB_ID}"]
        == meta_analysis_jobs_resource.STATUS_CACHE_TTL_SECONDS
    )


def test_get_job_status_throttled_returns_stale_cached_job(
    app, auth_client, fake_job_store, lambda_responses, user_data
):
    _configure_runner_urls(app)
    _store_running_job(auth_client.username)
    lambda_responses["set_response"](
        "https://status.example",
        meta_analysis_jobs_resource.ComposeRunnerThrottledError("HTTP 429"),
    )

    response = auth_client.get(f"/api/meta-analysis-jobs/{JOB_ID}")
    assert response.status_code == 200
    assert response.json["status"] == "RUNNING"
    assert response.json["stale"] is True
    assert response.json["logs"] == [{"timestamp": 1, "message": "cached"}]

    cached = json.loads(fake_job_store.get(f"compose:jobs:{JOB_ID}").decode("utf-8"))
    assert "stale" not in cached


def test_get_job_logs_throttled_keeps_status_but_not_terminal(
    app, auth_client, fake_job_store, lambda_responses, user_data
):
    _configure_runner_urls(app)
    _store_running_job(auth_client.username)
    lambda_responses["set_response"](
        "https://status.example",
        {"job_id": JOB_EXECUTION_ARN, "status": "SUCCEEDED"},
    )
    lambda_responses["set_response"](
        "https://logs.example",
        meta_analysis_jobs_resource.ComposeRunnerThrottledError("HTTP 429"),
    )

    response = auth_client.get(f"/api/meta-analysis-jobs/{JOB_ID}")
    assert response.status_code == 200
    assert response.json["status"] == "SUCCEEDED"
    assert response.json["stale"] is True
    assert response.json["logs"] == [{"timestamp": 1, "message": "cached"}]

    # The terminal status is not persisted until logs are refreshed, so the
    # next poll fetches logs again instead of short-circuiting.
    cached = json.loads(fake_job_store.get(f"compose:jobs:{JOB_ID}").decode("utf-8"))
    assert cached["status"] == "RUNNING"

    lambda_responses["set_response"](
        "https://logs.example",
        {"events": [{"timestamp": 2, "message": "workflow.success"}]},
    )
    response = auth_client.get(f"/api/meta-analysis-jobs/{JOB_ID}")
    assert response.status_code == 200
    assert "stale" not in response.json
    assert response.json["logs"] == [{"timestamp": 2, "message": "workflow.success"}]

    cached = json.loads(fake_job_store.get(f"compose:jobs:{JOB_ID}").decode("utf-8"))
    assert cached["status"] == "SUCCEEDED"


class _FakeResponse:
    def __init__(self, status_code, payload=None, headers=None):
        self.status_code = status_code
        self._payload = payload or {}
        self.headers = headers or {}

    def json(self):
        return self._payload


def test_call_lambda_retries_throttled_responses(monkeypatch):
    responses = [
        _FakeResponse(429, headers={"Retry-After": "1"}),
        _FakeResponse(503),
        _FakeResponse(200, {"status": "RUNNING"}),
    ]
    sleeps = []
    monkeypatch.setattr(
        meta_analysis_jobs_resource.requests,
        "post",
        lambda *args, **kwargs: responses.pop(0),
    )
    monkeypatch.setattr(meta_analysis_jobs_resource.time, "sleep", sleeps.append)

    result = meta_analysis_jobs_resource.call_lambda("https://status.example", {})

    assert result == {"status": "RUNNING"}
    assert sleeps == [1.0, 1.0]


def test_call_lambda_raises_throttled_after_max_retries(monkeypatch):
    monkeypatch.setattr(
        meta_analysis_jobs_resource.requests,
        "post",
        lambda *args, **kwargs: _FakeResponse(429),
    )
    monkeypatch.setattr(meta_analysis_jobs_resource.time, "sleep", lambda _: None)

    with pytest.raises(meta_analysis_jobs_resource.ComposeRunnerThrottledError):
        meta_analysis_jobs_resource.call_lambda("https://status.example", {})


# --- No AWS/ECS infrastructure detail in any job response -------------------
#
# Shaped like what production returned: the runner's job_id is the Step
# Functions execution ARN, and the state machine's output carries the whole ECS
# RunTask result plus the S3 results location.

ACCOUNT_ID = "123456789012"
ARTIFACT_PREFIX = "3f1c2b9e-6d1a-4c5e-9f0a-2b7d8e4c1a55"
EXECUTION_ARN = (
    f"arn:aws:states:us-east-1:{ACCOUNT_ID}:execution:"
    f"ComposeRunnerStateMachine:{ARTIFACT_PREFIX}"
)
RESULTS_BUCKET = "composerunnerstack-composerunnerresultsbucket-1a2b3c4d5e6f"
RESULTS_PREFIX = "compose-runner/results"
SUBNET_ID = "subnet-0a1b2c3d4e5f67890"
ENI_ID = "eni-0123456789abcdef0"
SECURITY_GROUP_ID = "sg-0fedcba9876543210"
PRIVATE_IP = "10.0.12.34"
RESULT_URL = "https://compose.neurosynth.org/api/meta-analysis-results/abc123"

# Matched case-insensitively against the whole serialized response.
LEAKED = (
    ACCOUNT_ID,
    "arn:aws",
    "amazonaws.com",
    RESULTS_BUCKET,
    RESULTS_PREFIX,
    SUBNET_ID,
    ENI_ID,
    SECURITY_GROUP_ID,
    PRIVATE_IP,
    "NSC_KEY",
    "NV_KEY",
    "RESULTS_BUCKET",
    "taskArn",
    "clusterArn",
    "attachments",
    "networkInterfaceId",
    "privateIPv4Address",
    "subnetId",
    "containerOverrides",
    "execution_arn",
    ".dkr.ecr.",
)


def _ecs_execution_output(meta_analysis_id):
    task_arn = f"arn:aws:ecs:us-east-1:{ACCOUNT_ID}:task/ComposeRunner/0a1b2c3d"
    return {
        "artifact_prefix": ARTIFACT_PREFIX,
        "meta_analysis_id": meta_analysis_id,
        "environment": "production",
        "results": {"bucket": RESULTS_BUCKET, "prefix": RESULTS_PREFIX},
        "task_size": "standard",
        "ecs": {
            "Attachments": [
                {
                    "Type": "ElasticNetworkInterface",
                    "Details": [
                        {"Name": "subnetId", "Value": SUBNET_ID},
                        {"Name": "networkInterfaceId", "Value": ENI_ID},
                        {"Name": "privateIPv4Address", "Value": PRIVATE_IP},
                    ],
                }
            ],
            "ClusterArn": f"arn:aws:ecs:us-east-1:{ACCOUNT_ID}:cluster/ComposeRunner",
            "TaskArn": task_arn,
            "Containers": [
                {
                    "TaskArn": task_arn,
                    "NetworkInterfaces": [{"PrivateIpv4Address": PRIVATE_IP}],
                }
            ],
            "Overrides": {
                "ContainerOverrides": [
                    {
                        "Environment": [
                            {"Name": "NSC_KEY"},
                            {"Name": "NV_KEY"},
                            {"Name": "RESULTS_BUCKET", "Value": RESULTS_BUCKET},
                        ]
                    }
                ]
            },
            "SecurityGroups": [SECURITY_GROUP_ID],
        },
    }


def _runner_log_events(meta_analysis_id, failed=False):
    def line(timestamp, message, **details):
        payload = {"artifact_prefix": ARTIFACT_PREFIX, "message": message, **details}
        return {"timestamp": timestamp, "message": json.dumps(payload)}

    events = [
        line(1, "workflow.queued", execution_arn=EXECUTION_ARN),
        line(
            2,
            "workflow.start",
            meta_analysis_id=meta_analysis_id,
            environment="production",
            compose_runner_version="1.2.3",
        ),
        # Plain text: kept, with the IP redacted.
        {
            "timestamp": 3,
            "message": f"Traceback: /tmp/{ARTIFACT_PREFIX} via {PRIVATE_IP}",
        },
    ]
    if failed:
        events.append(
            line(
                4,
                "workflow.failed",
                error=(
                    f"upload to s3://{RESULTS_BUCKET}/{RESULTS_PREFIX} from "
                    f"{PRIVATE_IP} denied for arn:aws:iam::{ACCOUNT_ID}:role/task "
                    f"in {SUBNET_ID} at {RESULTS_BUCKET}.s3.amazonaws.com"
                ),
            )
        )
    else:
        events += [
            line(4, "artifacts.uploaded", bucket=RESULTS_BUCKET, prefix=RESULTS_PREFIX),
            line(5, "workflow.success", result_url=RESULT_URL),
        ]
    return events


def _as_data(payload):
    # The test client's response.json is an accessor: calling it gives the data.
    return payload() if callable(payload) else payload


def _assert_no_infrastructure(payload):
    body = json.dumps(_as_data(payload)).lower()
    for value in LEAKED:
        assert value.lower() not in body, f"{value!r} leaked in {body}"


def _assert_public_job(job):
    job = _as_data(job)
    assert set(job) <= PUBLIC_FIELDS
    _assert_no_infrastructure(job)


def _assert_job_store_clean(store):
    """Only execution_arn and the redaction list may name AWS resources."""
    for key, raw in store._store.items():
        record = json.loads(raw.decode("utf-8"))
        assert "output" not in record, key
        record.pop("execution_arn", None)
        record.pop("artifact_prefix", None)
        record.pop("redact_values", None)
        _assert_no_infrastructure(record)
        assert PLAIN_BUCKET not in json.dumps(record), key


def _set_runner_status(lambda_responses, status, meta_analysis_id, failed=False):
    output = _ecs_execution_output(meta_analysis_id)
    response = {
        "job_id": EXECUTION_ARN,
        "status": status,
        "start_time": "2026-12-11T10:00:00+00:00",
        "artifact_prefix": ARTIFACT_PREFIX,
        "output": output,
    }
    if status in meta_analysis_jobs_resource.TERMINAL_STATUSES:
        response["stop_time"] = "2026-12-11T10:05:00+00:00"
        response["result"] = {
            "artifacts_bucket": RESULTS_BUCKET,
            "artifacts_prefix": RESULTS_PREFIX,
        }
    if failed:
        response["error"] = {
            "Error": "States.TaskFailed",
            "Cause": json.dumps(output["ecs"]),
        }
    lambda_responses["set_response"]("https://status.example", response)
    lambda_responses["set_response"](
        "https://logs.example",
        {
            "artifact_prefix": ARTIFACT_PREFIX,
            "events": _runner_log_events(meta_analysis_id, failed=failed),
        },
    )


def _configure_all_runner_urls(app):
    app.config.update(
        {
            "ENV": "production",
            "COMPOSE_RUNNER_SUBMIT_URL": "https://submit.example",
            "COMPOSE_RUNNER_STATUS_URL": "https://status.example",
            "COMPOSE_RUNNER_LOGS_URL": "https://logs.example",
        }
    )


def test_job_responses_never_expose_infrastructure(
    app, db, auth_client, fake_job_store, lambda_responses, user_data
):
    _configure_all_runner_urls(app)
    meta_analysis = _get_user_meta_analysis(db, auth_client)
    lambda_responses["set_response"](
        "https://submit.example",
        {
            "job_id": EXECUTION_ARN,
            "artifact_prefix": ARTIFACT_PREFIX,
            "status": "SUBMITTED",
        },
    )

    submitted = auth_client.post(
        "/api/meta-analysis-jobs", data={"meta_analysis_id": meta_analysis.id}
    )
    assert submitted.status_code == 202, submitted.json
    _assert_public_job(submitted.json)
    job_id = submitted.json["job_id"]
    assert job_id == ARTIFACT_PREFIX

    _set_runner_status(lambda_responses, "RUNNING", meta_analysis.id)
    running = auth_client.get(f"/api/meta-analysis-jobs/{job_id}")
    assert running.status_code == 200, running.json
    _assert_public_job(running.json)
    assert running.json["status"] == "RUNNING"
    assert running.json["error"] is None

    fake_job_store.delete(f"compose:job-status:{job_id}")
    _set_runner_status(lambda_responses, "SUCCEEDED", meta_analysis.id)
    succeeded = auth_client.get(f"/api/meta-analysis-jobs/{job_id}")
    assert succeeded.status_code == 200, succeeded.json
    _assert_public_job(succeeded.json)
    assert succeeded.json["status"] == "SUCCEEDED"
    assert succeeded.json["stop_time"] == "2026-12-11T10:05:00+00:00"
    assert succeeded.json["error"] is None
    # Every runner line stays visible, without the infrastructure details.
    messages = [log["message"] for log in succeeded.json["logs"]]
    assert len(messages) == 5
    assert json.loads(messages[0]) == {
        "artifact_prefix": ARTIFACT_PREFIX,
        "message": "workflow.queued",
    }
    assert json.loads(messages[1]) == {
        "artifact_prefix": ARTIFACT_PREFIX,
        "message": "workflow.start",
        "meta_analysis_id": meta_analysis.id,
        "environment": "production",
        "compose_runner_version": "1.2.3",
    }
    assert messages[2] == f"Traceback: /tmp/{ARTIFACT_PREFIX} via [redacted]"
    assert json.loads(messages[3]) == {
        "artifact_prefix": ARTIFACT_PREFIX,
        "message": "artifacts.uploaded",
    }
    assert json.loads(messages[4])["result_url"] == RESULT_URL

    # Served from the cache once terminal.
    cached = auth_client.get(f"/api/meta-analysis-jobs/{job_id}")
    assert cached.status_code == 200
    _assert_public_job(cached.json)

    listed = auth_client.get("/api/meta-analysis-jobs")
    assert listed.status_code == 200
    assert [job["job_id"] for job in listed.json["results"]] == [job_id]
    _assert_no_infrastructure(listed.json)
    for job in listed.json["results"]:
        _assert_public_job(job)

    # The server still addresses the execution by ARN when it calls the runner.
    status_calls = [
        call["payload"]
        for call in lambda_responses["calls"]
        if call["url"] == "https://status.example"
    ]
    assert status_calls and all(
        call == {"job_id": EXECUTION_ARN} for call in status_calls
    )
    _assert_job_store_clean(fake_job_store)


def test_failed_job_returns_user_facing_error_only(
    app, auth_client, fake_job_store, lambda_responses, user_data
):
    _configure_all_runner_urls(app)
    _store_job(
        {
            "job_id": ARTIFACT_PREFIX,
            "execution_arn": EXECUTION_ARN,
            "artifact_prefix": ARTIFACT_PREFIX,
            "meta_analysis_id": "meta123",
            "status": "RUNNING",
            "user_id": auth_client.username,
        }
    )
    _set_runner_status(lambda_responses, "FAILED", "meta123", failed=True)

    response = auth_client.get(f"/api/meta-analysis-jobs/{ARTIFACT_PREFIX}")
    assert response.status_code == 200, response.json
    _assert_public_job(response.json)
    assert response.json["status"] == "FAILED"
    assert response.json["error"].startswith("The meta-analysis run failed: upload to")
    assert "[redacted]" in response.json["error"]
    _assert_job_store_clean(fake_job_store)


@pytest.mark.parametrize(
    "status,message",
    [
        ("FAILED", "The meta-analysis run failed."),
        ("TIMED_OUT", "The meta-analysis run took too long and was stopped."),
        ("ABORTED", "The meta-analysis run was cancelled."),
        ("SUCCEEDED", None),
    ],
)
def test_terminal_job_error_message(
    app, auth_client, fake_job_store, lambda_responses, user_data, status, message
):
    _store_running_job(auth_client.username, status=status)

    response = auth_client.get(f"/api/meta-analysis-jobs/{JOB_ID}")
    assert response.status_code == 200
    assert response.json["error"] == message


def test_legacy_cached_job_is_rekeyed_and_sanitized(
    app, auth_client, fake_job_store, lambda_responses, user_data
):
    """Jobs cached before this change: ARN ids and raw runner output."""
    _configure_all_runner_urls(app)
    legacy = {
        "job_id": EXECUTION_ARN,
        "meta_analysis_id": "meta123",
        "artifact_prefix": ARTIFACT_PREFIX,
        "status": "RUNNING",
        "environment": "production",
        "no_upload": False,
        "user_id": auth_client.username,
        "status_url": f"/meta-analysis-jobs/{EXECUTION_ARN}",
        "created_at": "2026-12-11T09:59:00+00:00",
        "updated_at": "2026-12-11T10:01:00+00:00",
        "output": _ecs_execution_output("meta123"),
        "logs": _runner_log_events("meta123"),
    }
    # Written the way the old code did: raw, no allowlist.
    fake_job_store.setex(f"compose:jobs:{EXECUTION_ARN}", 60, json.dumps(legacy))
    fake_job_store.sadd(f"compose:user-jobs:{auth_client.username}", EXECUTION_ARN)
    fake_job_store.sadd("compose:meta-analysis-jobs:meta123", EXECUTION_ARN)

    listed = auth_client.get("/api/meta-analysis-jobs")
    assert listed.status_code == 200
    assert [job["job_id"] for job in listed.json["results"]] == [ARTIFACT_PREFIX]
    _assert_no_infrastructure(listed.json)

    _set_runner_status(lambda_responses, "RUNNING", "meta123")
    # A client still polling with the old id is answered with the new one.
    by_old_id = auth_client.get(f"/api/meta-analysis-jobs/{EXECUTION_ARN}")
    assert by_old_id.status_code == 200, by_old_id.json
    _assert_public_job(by_old_id.json)
    assert by_old_id.json["job_id"] == ARTIFACT_PREFIX
    assert by_old_id.json["status_url"] == f"/meta-analysis-jobs/{ARTIFACT_PREFIX}"

    by_new_id = auth_client.get(f"/api/meta-analysis-jobs/{ARTIFACT_PREFIX}")
    assert by_new_id.status_code == 200
    _assert_public_job(by_new_id.json)

    assert fake_job_store.smembers(f"compose:user-jobs:{auth_client.username}") == {
        ARTIFACT_PREFIX
    }
    assert fake_job_store.smembers("compose:meta-analysis-jobs:meta123") == {
        ARTIFACT_PREFIX
    }
    pointer = json.loads(fake_job_store.get(f"compose:jobs:{EXECUTION_ARN}"))
    assert pointer == {"moved_to": ARTIFACT_PREFIX}
    status_calls = [
        call["payload"]
        for call in lambda_responses["calls"]
        if call["url"] == "https://status.example"
    ]
    assert status_calls == [{"job_id": EXECUTION_ARN}]
    for key, raw in fake_job_store._store.items():
        if key == f"compose:jobs:{EXECUTION_ARN}":
            continue  # the pointer is keyed by the old id, holds no data
        record = json.loads(raw.decode("utf-8"))
        record.pop("execution_arn", None)
        record.pop("artifact_prefix", None)
        record.pop("redact_values", None)
        _assert_no_infrastructure(record)


def test_legacy_job_without_safe_prefix_gets_opaque_id(fake_job_store):
    arn = f"arn:aws:states:us-east-1:{ACCOUNT_ID}:execution:Machine:job"
    meta_analysis_jobs_resource._store_job(arn, {"job_id": arn, "status": "RUNNING"})

    job = meta_analysis_jobs_resource._load_job(arn)

    assert job["execution_arn"] == arn
    assert ACCOUNT_ID not in job["job_id"]
    assert ":" not in job["job_id"]
    assert meta_analysis_jobs_resource._load_job(job["job_id"])["job_id"] == (
        job["job_id"]
    )


# --- Run logs and failure details are kept: only infrastructure is redacted --
#
# Log events shaped like a real production job: each is {timestamp, message},
# the message a bare JSON runner event, the same JSON behind the logging
# prefix, or plain library text (NiMARE, tracebacks).

PLAIN_BUCKET = "nsc-compose-results-prod"  # a name no generic pattern matches
IMAGE = f"{ACCOUNT_ID}.dkr.ecr.us-east-1.amazonaws.com/compose-runner:1.2.3"


def _event(timestamp, message, prefixed=False, **details):
    payload = json.dumps(
        {"artifact_prefix": ARTIFACT_PREFIX, "message": message, **details}
    )
    if prefixed:
        payload = f"INFO:compose_runner.ecs_task:{payload}"
    return {"timestamp": timestamp, "message": payload}


def _store_running(username):
    _store_job(
        {
            "job_id": ARTIFACT_PREFIX,
            "execution_arn": EXECUTION_ARN,
            "artifact_prefix": ARTIFACT_PREFIX,
            "meta_analysis_id": "meta123",
            "status": "RUNNING",
            "user_id": username,
        }
    )


def _set_runner(lambda_responses, status, events, output=None, error=None):
    response = {
        "job_id": EXECUTION_ARN,
        "status": status,
        "start_time": "2026-12-11T10:00:00+00:00",
        "stop_time": "2026-12-11T10:05:00+00:00",
        "artifact_prefix": ARTIFACT_PREFIX,
        "output": output or {},
    }
    if error is not None:
        response["error"] = error
    lambda_responses["set_response"]("https://status.example", response)
    lambda_responses["set_response"](
        "https://logs.example", {"artifact_prefix": ARTIFACT_PREFIX, "events": events}
    )


def _oom_task():
    return {
        "TaskArn": f"arn:aws:ecs:us-east-1:{ACCOUNT_ID}:task/ComposeRunner/0a1b",
        "StopCode": "EssentialContainerExited",
        "StoppedReason": "Essential container in task exited",
        "Attachments": [
            {"Details": [{"Name": "privateIPv4Address", "Value": PRIVATE_IP}]}
        ],
        "Containers": [
            {
                "Name": "ComposeRunnerContainer",
                "Image": IMAGE,
                "ExitCode": 137,
                "Reason": "OutOfMemoryError: Container killed due to memory usage",
                "NetworkInterfaces": [{"PrivateIpv4Address": PRIVATE_IP}],
            }
        ],
        "Overrides": {
            "ContainerOverrides": [
                {"Environment": [{"Name": "NSC_KEY", "Value": ""}]}
            ]
        },
    }


OOM_REASON = "OutOfMemoryError: Container killed due to memory usage"
OOM_ERROR = (
    "The meta-analysis run failed: Task stopped (EssentialContainerExited): "
    "Essential container in task exited; ComposeRunnerContainer exited with "
    f"code 137: {OOM_REASON}"
)
# Every reason an OOM kill gives, each of which must appear exactly once.
OOM_REASONS = (
    "The meta-analysis run failed",
    "Essential container in task exited",
    "exited with code 137",
    OOM_REASON,
    "EssentialContainerExited",
)


def _oom_summary():
    """compose-runner's run summary (neurostuff/compose-runner#68) of an OOM kill."""
    return {
        "artifact_prefix": ARTIFACT_PREFIX,
        "meta_analysis_id": "meta123",
        "ecs": {
            "StopCode": "EssentialContainerExited",
            "StoppedReason": "Essential container in task exited",
            "Containers": [
                {"Name": "ComposeRunnerContainer", "ExitCode": 137, "Reason": OOM_REASON}
            ],
        },
        "Error": "States.TaskFailed",
        "Cause": (
            "Essential container in task exited; ComposeRunnerContainer exited "
            f"with code 137: {OOM_REASON}"
        ),
    }


def _assert_each_once(error, reasons):
    for reason in reasons:
        assert error.count(reason) == 1, f"{reason!r} x{error.count(reason)}: {error}"


def test_successful_run_keeps_library_log_lines(
    app, auth_client, fake_job_store, lambda_responses, user_data
):
    _configure_all_runner_urls(app)
    _store_running(auth_client.username)
    nimare_line = (
        "INFO:nimare.workflows.base:Saving meta-analytic maps, tables and "
        f"boilerplate to /tmp/{ARTIFACT_PREFIX}..."
    )
    _set_runner(
        lambda_responses,
        "SUCCEEDED",
        [
            _event(1, "workflow.start", meta_analysis_id="meta123"),
            _event(2, "workflow.start", prefixed=True, meta_analysis_id="meta123"),
            {"timestamp": 3, "message": nimare_line},
            _event(4, "artifacts.uploaded", bucket=PLAIN_BUCKET, prefix=RESULTS_PREFIX),
            _event(
                5,
                "artifacts.uploaded",
                prefixed=True,
                bucket=PLAIN_BUCKET,
                prefix=RESULTS_PREFIX,
            ),
            _event(6, "workflow.success", result_url=RESULT_URL),
        ],
        output=_ecs_execution_output("meta123"),
    )

    response = auth_client.get(f"/api/meta-analysis-jobs/{ARTIFACT_PREFIX}")
    assert response.status_code == 200, response.json
    _assert_public_job(response.json)
    assert PLAIN_BUCKET not in json.dumps(response.json())
    assert response.json["error"] is None
    messages = [log["message"] for log in response.json["logs"]]
    assert [log["timestamp"] for log in response.json["logs"]] == [1, 2, 3, 4, 5, 6]
    assert messages[2] == nimare_line
    # The JSON behind a logging prefix is cleaned the same way, prefix kept.
    assert messages[1].startswith("INFO:compose_runner.ecs_task:{")
    prefixed = json.loads(messages[4].split(":", 2)[2])
    assert prefixed == {"artifact_prefix": ARTIFACT_PREFIX, "message": "artifacts.uploaded"}
    assert json.loads(messages[3]) == prefixed
    _assert_job_store_clean(fake_job_store)


def test_failed_run_keeps_traceback_with_infrastructure_redacted(
    app, auth_client, fake_job_store, lambda_responses, user_data
):
    _configure_all_runner_urls(app)
    _store_running(auth_client.username)
    long_frame = "    " + "x" * 3000  # longer than any old cap: kept whole
    traceback = [
        "Traceback (most recent call last):",
        '  File "/opt/compose_runner/ecs_task.py", line 140, in main',
        "    _upload_results(artifact_prefix, result_dir, bucket, prefix)",
        long_frame,
        "botocore.exceptions.ClientError: An error occurred (AccessDenied) when "
        "calling the PutObject operation: User: arn:aws:sts::"
        f"{ACCOUNT_ID}:assumed-role/ComposeRunnerTaskRole/abc is not authorized "
        f"on {PLAIN_BUCKET} from {PRIVATE_IP} via "
        f"{PLAIN_BUCKET}.s3.us-east-1.amazonaws.com in {SUBNET_ID}",
        "UserWarning: NiMARE: 3 studies have no coordinates and were dropped",
    ]
    events = [_event(1, "workflow.start", meta_analysis_id="meta123")]
    events += [
        {"timestamp": 2 + index, "message": line} for index, line in enumerate(traceback)
    ]
    events.append(
        _event(
            20,
            "workflow.failed",
            error=f"An error occurred (AccessDenied) uploading to s3://{PLAIN_BUCKET}/x",
        )
    )
    _set_runner(
        lambda_responses,
        "FAILED",
        events,
        output={"results": {"bucket": PLAIN_BUCKET, "prefix": RESULTS_PREFIX}},
    )

    response = auth_client.get(f"/api/meta-analysis-jobs/{ARTIFACT_PREFIX}")
    assert response.status_code == 200, response.json
    _assert_public_job(response.json)
    body = json.dumps(response.json())
    assert PLAIN_BUCKET not in body

    messages = [log["message"] for log in response.json["logs"]]
    assert messages[1:5] == traceback[:4]  # traceback text kept as it was
    assert messages[5] == (
        "botocore.exceptions.ClientError: An error occurred (AccessDenied) when "
        "calling the PutObject operation: User: [redacted] is not authorized "
        "on [redacted] from [redacted] via [redacted] in [redacted]"
    )
    assert messages[6] == traceback[5]
    assert response.json["error"] == (
        "The meta-analysis run failed: An error occurred (AccessDenied) "
        "uploading to [redacted]"
    )
    _assert_job_store_clean(fake_job_store)


@pytest.mark.parametrize(
    "shape",
    ["execution_output", "step_functions_cause", "compose_runner_summary"],
)
def test_oom_killed_run_reports_stopped_reason(
    app, auth_client, fake_job_store, lambda_responses, user_data, shape
):
    """The container dies without logging workflow.failed: ECS says why."""
    _configure_all_runner_urls(app)
    _store_running(auth_client.username)
    events = [
        _event(1, "workflow.start", meta_analysis_id="meta123"),
        {"timestamp": 2, "message": "INFO:nimare.meta.cbma.mkda:Fitting MKDA"},
    ]
    if shape == "execution_output":
        _set_runner(
            lambda_responses,
            "FAILED",
            events,
            output={**_ecs_execution_output("meta123"), "ecs": _oom_task()},
        )
    elif shape == "step_functions_cause":
        _set_runner(
            lambda_responses,
            "FAILED",
            events,
            error={"Error": "States.TaskFailed", "Cause": json.dumps(_oom_task())},
        )
    else:
        # compose-runner#68: the summary as output, its Cause as the error.
        summary = _oom_summary()
        _set_runner(
            lambda_responses, "FAILED", events, output=summary, error=summary["Cause"]
        )

    response = auth_client.get(f"/api/meta-analysis-jobs/{ARTIFACT_PREFIX}")
    assert response.status_code == 200, response.json
    _assert_public_job(response.json)
    expected = OOM_ERROR
    assert response.json["error"] == expected
    _assert_each_once(response.json["error"], OOM_REASONS)
    assert [log["message"] for log in response.json["logs"]][1] == (
        "INFO:nimare.meta.cbma.mkda:Fitting MKDA"
    )

    # Terminal now: served from the cache with the same explanation.
    again = auth_client.get(f"/api/meta-analysis-jobs/{ARTIFACT_PREFIX}")
    assert again.json["error"] == expected
    listed = auth_client.get("/api/meta-analysis-jobs")
    assert listed.json["results"][0]["error"] == expected
    _assert_no_infrastructure(listed.json)
    _assert_job_store_clean(fake_job_store)


def test_legacy_failed_job_keeps_failure_details(fake_job_store):
    legacy = {
        "job_id": EXECUTION_ARN,
        "artifact_prefix": ARTIFACT_PREFIX,
        "meta_analysis_id": "meta123",
        "status": "FAILED",
        "output": {**_ecs_execution_output("meta123"), "ecs": _oom_task()},
        "logs": [_event(1, "artifacts.uploaded", bucket=PLAIN_BUCKET)],
    }
    fake_job_store.setex(f"compose:jobs:{EXECUTION_ARN}", 60, json.dumps(legacy))

    job = meta_analysis_jobs_resource._load_job(EXECUTION_ARN)
    public = meta_analysis_jobs_resource._public_job(job)

    assert public["error"] == OOM_ERROR
    _assert_public_job(public)
    assert PLAIN_BUCKET not in json.dumps(public)
    _assert_job_store_clean(fake_job_store)


@pytest.mark.parametrize(
    "failure,expected",
    [
        # Old runner: a failed execution has no output and no error.
        ({"output": {}}, "The meta-analysis run failed."),
        # compose-runner#68, when summarizing the failure itself failed.
        (
            {
                "output": {
                    "Error": "ComposeRunnerFailed",
                    "Cause": "The meta-analysis run failed. See the job logs for the error.",
                },
                "error": "The meta-analysis run failed. See the job logs for the error.",
            },
            "The meta-analysis run failed.",
        ),
        # A Lambda step failed: its JSON cause is read for type and message.
        (
            {
                "error": {
                    "Error": "States.TaskFailed",
                    "Cause": json.dumps(
                        {
                            "errorType": "KeyError",
                            "errorMessage": "'meta_analysis_id'",
                            "stackTrace": ["  File /var/task/x.py"],
                        }
                    ),
                }
            },
            "The meta-analysis run failed: KeyError: 'meta_analysis_id'",
        ),
    ],
)
def test_generic_failure_reasons_are_not_shown(failure, expected):
    runner = meta_analysis_jobs_resource._runner_status({"status": "FAILED", **failure})
    error = meta_analysis_jobs_resource._failure_message(
        "FAILED", [], runner["failure_details"]
    )
    assert error == expected
    _assert_each_once(error, ["The meta-analysis run failed"])


def test_runner_error_repeated_in_cause_is_shown_once(
    app, auth_client, fake_job_store, lambda_responses, user_data
):
    _configure_all_runner_urls(app)
    _store_running(auth_client.username)
    runner_error = "ValueError: No analyses in the studyset pass the 'included' filter"
    events = [
        _event(1, "workflow.start", meta_analysis_id="meta123"),
        {"timestamp": 2, "message": "Traceback (most recent call last):"},
        {"timestamp": 3, "message": runner_error},
        _event(4, "workflow.failed", error=runner_error),
    ]
    summary = {
        "ecs": {
            "StopCode": "EssentialContainerExited",
            "StoppedReason": "Essential container in task exited",
            "Containers": [{"Name": "ComposeRunnerContainer", "ExitCode": 1}],
        },
        "Error": "ComposeRunnerTaskFailed",
        "Cause": (
            f"{runner_error}; Essential container in task exited; "
            "ComposeRunnerContainer exited with code 1"
        ),
    }
    _set_runner(
        lambda_responses, "FAILED", events, output=summary, error=summary["Cause"]
    )

    response = auth_client.get(f"/api/meta-analysis-jobs/{ARTIFACT_PREFIX}")
    assert response.status_code == 200, response.json
    assert response.json["error"] == (
        f"The meta-analysis run failed: {runner_error}; Task stopped "
        "(EssentialContainerExited): Essential container in task exited; "
        "ComposeRunnerContainer exited with code 1"
    )
    _assert_each_once(
        response.json["error"],
        [
            "The meta-analysis run failed",
            runner_error,
            "Essential container in task exited",
            "exited with code 1",
        ],
    )
    assert "ComposeRunnerTaskFailed" not in response.json["error"]
    # Logs are untouched by the error's deduplication.
    assert [log["message"] for log in response.json["logs"]][2] == runner_error


def test_step_functions_detail_that_adds_something_is_kept():
    details = meta_analysis_jobs_resource._failure_details(
        {
            "status": "FAILED",
            "output": {
                "ecs": {"StopCode": "TaskFailedToStart", "StoppedReason": "Timeout"},
                "Error": "States.Timeout",
                "Cause": "Timeout; Task did not reach RUNNING within 600 seconds",
            },
        }
    )
    error = meta_analysis_jobs_resource._failure_message("FAILED", [], details)
    assert error == (
        "The meta-analysis run failed: Task stopped (TaskFailedToStart): Timeout; "
        "States.Timeout: Task did not reach RUNNING within 600 seconds"
    )
