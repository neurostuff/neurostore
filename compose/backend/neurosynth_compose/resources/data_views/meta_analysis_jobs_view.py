import hashlib
import json
import logging
import re
import time
from datetime import datetime, timezone
from typing import Optional

import requests
from connexion import request
from marshmallow import ValidationError
from redis import Redis
from sqlalchemy import select

from neurosynth_compose.asgi_requests import raise_http_error, read_json
from neurosynth_compose.database import db
from neurosynth_compose.models import MetaAnalysis
from neurosynth_compose.resources.common import (
    get_current_user,
    is_user_admin,
    make_json_response,
)
from neurosynth_compose.schemas import MetaAnalysisJobRequestSchema

logger = logging.getLogger(__name__)

JOB_CACHE_PREFIX = "compose:jobs"
USER_JOB_INDEX_PREFIX = "compose:user-jobs"
META_ANALYSIS_JOB_INDEX_PREFIX = "compose:meta-analysis-jobs"
STATUS_CACHE_PREFIX = "compose:job-status"
JOB_CACHE_TTL_SECONDS = 60 * 60 * 24 * 3  # 3 days
STATUS_CACHE_TTL_SECONDS = 15  # throttle Lambda status polls to at most 1 per 15 s
LOG_TIME_PADDING_MS = 5 * 60 * 1000  # pad log queries by 5 minutes on each side

# Step Functions execution statuses that will never change again.
TERMINAL_STATUSES = frozenset({"SUCCEEDED", "FAILED", "TIMED_OUT", "ABORTED"})

# Transient compose runner responses (Lambda throttling / unavailability).
RETRYABLE_STATUS_CODES = frozenset({429, 503})
LAMBDA_MAX_RETRIES = 2
LAMBDA_RETRY_BACKOFF_SECONDS = 0.5
LAMBDA_MAX_RETRY_DELAY_SECONDS = 2.0


# --- What a job response may contain -----------------------------------------
#
# The compose runner returns the raw AWS Step Functions execution: its ARN
# (which names the AWS account) and its output, which holds the full ECS task
# description (account id, subnet, ENI, private IP, container environment
# variable names, image registry path) and the S3 results bucket. None of that
# may reach API clients, so a job response is built from PUBLIC_JOB_FIELDS:
#
# - the execution ARN stays in the job store, for the server's calls to the
#   runner; clients see the execution's UUID name as the job id;
# - from the execution output only the failure explanation is read (the ECS
#   task's StopCode/StoppedReason, each container's ExitCode/Reason, a Step
#   Functions Error/Cause), scrubbed, and shown in ``error``;
# - every runner log line is kept, plain text and tracebacks included, with
#   infrastructure values redacted (see _scrub) and the ``bucket``/``prefix``
#   keys dropped from JSON event lines.
PUBLIC_JOB_FIELDS = (
    "job_id",
    "meta_analysis_id",
    "status",
    "status_url",
    "start_time",
    "stop_time",
    "created_at",
    "updated_at",
    "error",
    "logs",
)

# Fields kept in the job store beside the public ones: never returned.
INTERNAL_JOB_FIELDS = (
    "execution_arn",
    "artifact_prefix",
    "user_id",
    "environment",
    "no_upload",
    # Scrubbed failure explanations read from the execution output.
    "failure_details",
    # Literal values to redact from log text (the results bucket name).
    "redact_values",
)

# Status fields read from the runner's status response.
RUNNER_STATUS_FIELDS = ("status", "start_time", "stop_time", "artifact_prefix")

# Keys dropped from JSON runner log lines: where results are stored.
DROPPED_LOG_KEYS = frozenset(
    {
        "bucket",
        "prefix",
        "execution_arn",
        "artifacts_bucket",
        "artifacts_prefix",
        "metadata_key",
    }
)
# Keys of JSON runner log lines and outputs that name the results bucket.
BUCKET_KEYS = ("bucket", "artifacts_bucket")

MAX_LOG_LINE_LENGTH = 8000  # generous: traceback lines and NiMARE messages fit
MAX_DETAIL_LENGTH = 1000
MAX_ERROR_LENGTH = 4000

FAILURE_MESSAGES = {
    "FAILED": "The meta-analysis run failed.",
    "TIMED_OUT": "The meta-analysis run took too long and was stopped.",
    "ABORTED": "The meta-analysis run was cancelled.",
}

PUBLIC_JOB_ID = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$")

# "INFO:compose_runner.ecs_task:{...}": a JSON event behind a logging prefix.
_LOGGER_PREFIXED = re.compile(r"^(?P<prefix>[A-Z]+:[\w.]+:)(?P<body>\{.*\})$", re.S)

REDACTED = "[redacted]"
_REDACTIONS = (
    re.compile(r"arn:aws[a-z-]*:[^\s\"',]*"),
    re.compile(r"s3://[^\s\"',]*"),
    re.compile(r"\b[\w.-]+\.amazonaws\.com\b"),
    re.compile(r"\b(?:\d{1,3}\.){3}\d{1,3}\b"),
    re.compile(r"\b\d{12}\b"),
    re.compile(r"\b(?:subnet|eni|sg|vpc)-[0-9a-f]{6,}\b"),
    # The results bucket's generated name, for when its value is not known.
    re.compile(r"\b[\w.-]*resultsbucket[\w.-]*\b", re.I),
)


def _truncate(text: str, limit: int) -> str:
    if len(text) > limit:
        return text[: limit - 1] + "…"
    return text


def _scrub(text, redact_values=(), limit=MAX_LOG_LINE_LENGTH) -> Optional[str]:
    """Redact infrastructure values from free text; keep everything else."""
    if text is None:
        return None
    text = str(text)
    for pattern in _REDACTIONS:
        text = pattern.sub(REDACTED, text)
    for value in redact_values or ():
        if value:
            text = text.replace(value, REDACTED)
    return _truncate(text, limit)


def _scrub_value(value, redact_values=()):
    if isinstance(value, str):
        return _scrub(value, redact_values)
    if isinstance(value, dict):
        return {
            key: _scrub_value(item, redact_values)
            for key, item in value.items()
            if key not in DROPPED_LOG_KEYS
        }
    if isinstance(value, list):
        return [_scrub_value(item, redact_values) for item in value]
    return value


def _public_job_id(execution_arn: str, artifact_prefix: Optional[str]) -> str:
    """The id clients see for a job: never the execution ARN.

    The runner names each execution after its artifact prefix (a UUID), so
    that is used when it is a plain token; otherwise a digest of the ARN.
    """
    if artifact_prefix and PUBLIC_JOB_ID.match(artifact_prefix):
        return artifact_prefix
    return hashlib.sha256(execution_arn.encode("utf-8")).hexdigest()[:32]


def _split_log_message(message):
    """Return (logging prefix, JSON event dict) for a JSON runner line, else None."""
    if isinstance(message, dict):
        return "", message
    if not isinstance(message, str):
        return None
    body = message.strip()
    prefix = ""
    match = _LOGGER_PREFIXED.match(body)
    if match:
        prefix, body = match.group("prefix"), match.group("body")
    if not body.startswith("{"):
        return None
    try:
        data = json.loads(body)
    except ValueError:
        return None
    return (prefix, data) if isinstance(data, dict) else None


def _bucket_names(*sources) -> list:
    """Results bucket names found in runner payloads and JSON log lines."""
    names = []

    def visit(value):
        if isinstance(value, dict):
            for key, item in value.items():
                if key in BUCKET_KEYS and isinstance(item, str) and item:
                    names.append(item)
                else:
                    visit(item)
        elif isinstance(value, list):
            for item in value:
                visit(item)

    for source in sources:
        visit(source)
    return names


def _merge_values(*groups) -> list:
    merged = []
    for group in groups:
        for value in group or ():
            if value and value not in merged:
                merged.append(value)
    # Longest first, so a name is never left half-redacted by a shorter one.
    return sorted(merged, key=len, reverse=True)


def _log_events_buckets(events) -> list:
    found = []
    for event in events if isinstance(events, list) else ():
        if isinstance(event, dict):
            split = _split_log_message(event.get("message"))
            if split:
                found += _bucket_names(split[1])
    return found


def _sanitize_log_event(event, redact_values=()) -> Optional[dict]:
    """Keep a runner log line's text, with infrastructure values redacted.

    JSON event lines (bare, or behind a ``LEVEL:logger:`` prefix) lose the keys
    that say where results are stored and have their values scrubbed; any
    other line (library logs, tracebacks) is kept as text, scrubbed.
    """
    if not isinstance(event, dict):
        return None
    timestamp = event.get("timestamp")
    if not isinstance(timestamp, (int, float)) or isinstance(timestamp, bool):
        timestamp = None
    message = event.get("message")
    split = _split_log_message(message)
    if split:
        prefix, data = split
        text = prefix + json.dumps(_scrub_value(data, redact_values))
    elif isinstance(message, str) and message:
        text = _scrub(message, redact_values)
    else:
        return None
    return {"timestamp": timestamp, "message": text}


def _sanitize_logs(events, redact_values=()) -> list:
    if not isinstance(events, list):
        return []
    redact_values = _merge_values(redact_values, _log_events_buckets(events))
    return [
        clean
        for clean in (_sanitize_log_event(event, redact_values) for event in events)
        if clean
    ]


def _field(mapping, name):
    """Look a key up whatever its case (Step Functions output is PascalCase)."""
    if not isinstance(mapping, dict):
        return None
    wanted = name.lower()
    for key, value in mapping.items():
        if isinstance(key, str) and key.lower() == wanted:
            return value
    return None


def _task_failure_details(task) -> tuple:
    """(task stop reasons, container exit reasons) from an ECS task: nothing else.

    Reads the task's StopCode/StoppedReason and each container's
    Name/ExitCode/Reason, from a full ECS task description or from
    compose-runner's summary of one (same keys).
    """
    stops, containers = [], []
    stop_code = _field(task, "StopCode")
    stopped_reason = _field(task, "StoppedReason")
    if stop_code and stopped_reason:
        stops.append(f"Task stopped ({stop_code}): {stopped_reason}")
    elif stop_code or stopped_reason:
        stops.append(f"Task stopped: {stop_code or stopped_reason}")
    for container in _field(task, "Containers") or []:
        name = _field(container, "Name") or "Container"
        exit_code = _field(container, "ExitCode")
        reason = _field(container, "Reason")
        if exit_code is not None and reason:
            containers.append(f"{name} exited with code {exit_code}: {reason}")
        elif reason:
            containers.append(f"{name} stopped: {reason}")
        elif exit_code not in (None, 0):
            containers.append(f"{name} exited with code {exit_code}")
    return stops, containers


def _parse_task(value):
    """An ECS task (description or summary) given as a dict or a JSON string."""
    if isinstance(value, str) and value.lstrip().startswith("{"):
        try:
            value = json.loads(value)
        except ValueError:
            return None
    if isinstance(value, dict) and any(
        _field(value, key) is not None
        for key in ("StopCode", "StoppedReason", "Containers", "TaskArn")
    ):
        return value
    return None


def _readable_cause(cause):
    """A cause as text: a Lambda error's type and message, other JSON dropped."""
    if isinstance(cause, str) and cause.lstrip().startswith("{"):
        try:
            cause = json.loads(cause)
        except ValueError:
            return cause
    if isinstance(cause, dict):
        text = ": ".join(
            str(part)
            for part in (_field(cause, "errorType"), _field(cause, "errorMessage"))
            if part
        )
        return text or None
    return cause


def _failure_details(status_response: dict, redact_values=()) -> dict:
    """Allowlisted failure explanations from a runner status response, scrubbed.

    ``task`` and ``containers`` come from the ECS task (in the execution
    output, or as a Step Functions cause); ``sfn`` holds each Step Functions
    Error/Cause, and the status endpoint's own error, with the cause split into
    its "; "-joined parts. _failure_message decides what of it to show.
    """
    output = status_response.get("output")
    output = output if isinstance(output, dict) else {}
    tasks = [_parse_task(_field(output, "ecs"))]
    # The old runner's output put its error under a lowercase "error" key; the
    # case-insensitive _field would also match a summary's "Error" code.
    failures = [output, output.get("error"), status_response.get("error")]

    sfn = []
    for failure in failures:
        if isinstance(failure, str):
            failure = {"Cause": failure}
        if not isinstance(failure, dict):
            continue
        error = _field(failure, "Error")
        cause = _field(failure, "Cause")
        cause_task = _parse_task(cause)
        if cause_task is not None:
            # An ECS failure's cause is the task description: read it through
            # the task allowlist, never pass it on.
            tasks.append(cause_task)
            cause = None
        else:
            cause = _readable_cause(cause)
        if error is None and cause is None:
            continue
        segments = [
            _scrub(part, redact_values, MAX_DETAIL_LENGTH).strip()
            for part in str(cause).split("; ")
        ] if cause is not None else []
        sfn.append(
            {
                "error": _scrub(error, redact_values, MAX_DETAIL_LENGTH)
                if error is not None
                else None,
                "cause": [segment for segment in segments if segment],
            }
        )

    task_parts, container_parts = [], []
    for task in tasks:
        stops, containers = _task_failure_details(task)
        task_parts += [_scrub(s, redact_values, MAX_DETAIL_LENGTH) for s in stops]
        container_parts += [
            _scrub(c, redact_values, MAX_DETAIL_LENGTH) for c in containers
        ]
    details = {"task": task_parts, "containers": container_parts, "sfn": sfn}
    return details if any(details.values()) else {}


# Step Functions errors that only say "the run failed": never shown, since the
# fixed sentence says as much (their cause is shown if it adds something).
GENERIC_FAILURE_ERRORS = frozenset(
    {"ComposeRunnerFailed", "ComposeRunnerTaskFailed", "States.TaskFailed"}
)


def _comparable(text: str) -> str:
    return " ".join(str(text).split()).strip(" .;").casefold()


def _is_generic_cause(text: str) -> bool:
    comparable = _comparable(text)
    return (
        not comparable
        or "see the job logs" in comparable
        or any(comparable == _comparable(m) for m in FAILURE_MESSAGES.values())
    )


def _contained(text: str, parts: list) -> bool:
    comparable = _comparable(text)
    return any(comparable in _comparable(part) for part in parts)


def _dedupe(parts: list) -> list:
    """Each reason once: drop repeats and any part contained in a longer one."""
    kept = []
    for index, part in enumerate(parts):
        comparable = _comparable(part)
        if not comparable or any(_comparable(k) == comparable for k in kept):
            continue
        others = parts[:index] + parts[index + 1:]
        if any(
            comparable in _comparable(other) and len(_comparable(other)) > len(comparable)
            for other in others
        ):
            continue
        kept.append(part)
    return kept


def _runner_error_from_logs(logs: list) -> Optional[str]:
    for event in reversed(logs or []):
        split = _split_log_message(event.get("message"))
        if split and split[1].get("message") == "workflow.failed":
            error = split[1].get("error")
            if error:
                return str(error)
    return None


def _failure_message(status: Optional[str], logs: list, details=None) -> Optional[str]:
    """A user-facing message for a job that did not succeed, else None.

    In order, each reason once: the fixed sentence, the runner's
    workflow.failed error, the task's stop reason, each container's exit code
    and reason, then any Step Functions Error/Cause that adds something new.
    """
    message = FAILURE_MESSAGES.get(status or "")
    if message is None:
        return None
    details = details if isinstance(details, dict) else {}
    parts = []
    runner_error = _runner_error_from_logs(logs)
    if runner_error:
        parts.append(runner_error)
    parts += details.get("task") or []
    parts += details.get("containers") or []

    for failure in details.get("sfn") or []:
        error = failure.get("error")
        new = [
            segment
            for segment in failure.get("cause") or []
            if not _is_generic_cause(segment) and not _contained(segment, parts)
        ]
        generic_error = not error or error in GENERIC_FAILURE_ERRORS
        if new:
            text = "; ".join(new)
            parts.append(text if generic_error else f"{error}: {text}")
        elif not generic_error and not _contained(error, parts):
            parts.append(error)

    parts = _dedupe(parts)
    if not parts:
        return message
    return _truncate(f"{message[:-1]}: " + "; ".join(parts), MAX_ERROR_LENGTH)


def _runner_status(status_response: dict) -> dict:
    """Reduce a runner status response to what the server keeps of it."""
    status_response = status_response if isinstance(status_response, dict) else {}
    redact_values = _merge_values(_bucket_names(status_response))
    normalized = {field: status_response.get(field) for field in RUNNER_STATUS_FIELDS}
    normalized["redact_values"] = redact_values
    normalized["failure_details"] = (
        _failure_details(status_response, redact_values)
        if status_response.get("status") in FAILURE_MESSAGES
        else {}
    )
    return normalized


def _public_job(job: dict) -> dict:
    """Build a job response from the allowlist: nothing else is returned."""
    logs = _sanitize_logs(job.get("logs") or [], job.get("redact_values"))
    payload = {field: job.get(field) for field in PUBLIC_JOB_FIELDS}
    payload["logs"] = logs
    payload["error"] = _failure_message(
        job.get("status"), logs, job.get("failure_details")
    )
    if job.get("stale"):
        payload["stale"] = True
    return payload


def _stored_job(job: dict) -> dict:
    """The record kept in the job store: public fields plus internal ones."""
    record = {
        field: job.get(field) for field in PUBLIC_JOB_FIELDS + INTERNAL_JOB_FIELDS
    }
    record["logs"] = _sanitize_logs(job.get("logs") or [], job.get("redact_values"))
    record["error"] = _failure_message(
        job.get("status"), record["logs"], job.get("failure_details")
    )
    return record


class JobStoreError(RuntimeError):
    """Raised when the job cache cannot be accessed."""


class ComposeRunnerError(RuntimeError):
    """Raised when the external compose runner call fails."""


class ComposeRunnerThrottledError(ComposeRunnerError):
    """Raised when the compose runner keeps returning a transient error."""


def get_job_store() -> Redis:
    """Return a Redis client configured from the Celery result backend."""
    redis_url = request.state.settings.get("CELERY_RESULT_BACKEND")
    if not redis_url:
        raise JobStoreError("CELERY_RESULT_BACKEND is not configured.")

    try:
        client = Redis.from_url(redis_url)
        client.ping()
    except Exception as exc:  # noqa: BLE001
        raise JobStoreError("unable to reach redis job store") from exc

    return client


def _job_cache_key(job_id: str) -> str:
    return f"{JOB_CACHE_PREFIX}:{job_id}"


def _user_job_index_key(user_id: str) -> str:
    return f"{USER_JOB_INDEX_PREFIX}:{user_id}"


def _meta_analysis_job_index_key(meta_analysis_id: str) -> str:
    return f"{META_ANALYSIS_JOB_INDEX_PREFIX}:{meta_analysis_id}"


def _iso_to_epoch_millis(value: Optional[str]) -> Optional[int]:
    """Convert an ISO 8601 timestamp to epoch milliseconds."""
    if not value:
        return None
    try:
        dt = datetime.fromisoformat(value)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return int(dt.timestamp() * 1000)
    except ValueError:
        logger.warning("Invalid ISO timestamp when querying logs: %s", value)
        return None


def _store_job(job_id: str, payload: dict) -> None:
    """Cache a job record: only allowlisted fields are written (_stored_job)."""
    payload = _stored_job(payload)
    try:
        client = get_job_store()
        client.setex(_job_cache_key(job_id), JOB_CACHE_TTL_SECONDS, json.dumps(payload))
        user_id = payload.get("user_id")
        if user_id:
            client.sadd(_user_job_index_key(user_id), job_id)
            client.expire(_user_job_index_key(user_id), JOB_CACHE_TTL_SECONDS)
        meta_analysis_id = payload.get("meta_analysis_id")
        if meta_analysis_id:
            client.sadd(_meta_analysis_job_index_key(meta_analysis_id), job_id)
            client.expire(
                _meta_analysis_job_index_key(meta_analysis_id), JOB_CACHE_TTL_SECONDS
            )
    except JobStoreError:
        raise
    except Exception as exc:  # noqa: BLE001
        raise JobStoreError("failed to cache job state") from exc


def _status_cache_key(job_id: str) -> str:
    return f"{STATUS_CACHE_PREFIX}:{job_id}"


def _get_cached_status(client: Redis, job_id: str) -> Optional[dict]:
    """Return the cached Lambda status response for *job_id*, or None on miss."""
    try:
        raw = client.get(_status_cache_key(job_id))
    except Exception:  # noqa: BLE001
        return None
    if not raw:
        return None
    if isinstance(raw, bytes):
        raw = raw.decode("utf-8")
    try:
        return json.loads(raw)
    except ValueError:
        return None


def _set_cached_status(client: Redis, job_id: str, data: dict) -> None:
    """Cache a normalized status (_runner_status) for *job_id* with a short TTL."""
    try:
        client.setex(
            _status_cache_key(job_id),
            STATUS_CACHE_TTL_SECONDS,
            json.dumps(data),
        )
    except Exception:  # noqa: BLE001
        pass  # cache failures are non-fatal


def _read_job(job_id: str) -> Optional[dict]:
    try:
        client = get_job_store()
        cached = client.get(_job_cache_key(job_id))
    except JobStoreError:
        raise
    except Exception as exc:  # noqa: BLE001
        raise JobStoreError("failed to read job state") from exc

    if not cached:
        return None
    if isinstance(cached, bytes):
        cached = cached.decode("utf-8")
    return json.loads(cached)


def _load_job(job_id: str) -> Optional[dict]:
    job = _read_job(job_id)
    if job is None:
        return None
    moved_to = job.get("moved_to")
    if moved_to:
        return _read_job(moved_to)
    if not job.get("execution_arn"):
        job = _migrate_legacy_job(job_id, job)
    return job


def _migrate_legacy_job(stored_key: str, job: dict) -> dict:
    """Re-key a job cached before job ids stopped being execution ARNs.

    Such records use the execution ARN as their id and may hold the raw
    runner output. The record is rewritten under its public id, without the
    output; the old key keeps only a pointer to the new one until it expires,
    so clients still polling with the old id keep working.
    """
    execution_arn = job.get("job_id") or stored_key
    public_id = _public_job_id(execution_arn, job.get("artifact_prefix"))
    # Read the failure explanation and bucket name out of the raw output
    # before it is dropped.
    runner = _runner_status({"status": job.get("status"), "output": job.get("output")})
    migrated = dict(job)
    migrated.pop("output", None)
    migrated.update(
        {
            "job_id": public_id,
            "execution_arn": execution_arn,
            "status_url": f"/meta-analysis-jobs/{public_id}",
            "redact_values": _merge_values(
                runner["redact_values"], _log_events_buckets(job.get("logs"))
            ),
            "failure_details": runner["failure_details"],
        }
    )
    if public_id == stored_key:
        return migrated
    try:
        _store_job(public_id, migrated)
        client = get_job_store()
        client.setex(
            _job_cache_key(stored_key),
            JOB_CACHE_TTL_SECONDS,
            json.dumps({"moved_to": public_id}),
        )
        if job.get("user_id"):
            client.srem(_user_job_index_key(job["user_id"]), stored_key)
        if job.get("meta_analysis_id"):
            client.srem(
                _meta_analysis_job_index_key(job["meta_analysis_id"]), stored_key
            )
        client.delete(_status_cache_key(stored_key))
    except Exception:  # noqa: BLE001
        # The response is built from the allowlist either way; retry next read.
        logger.warning("Could not migrate cached job %s", public_id, exc_info=True)
    return migrated


def _retry_delay(response, attempt: int) -> float:
    """Return the delay before retrying, honoring Retry-After when present."""
    retry_after = response.headers.get("Retry-After") if response is not None else None
    if retry_after:
        try:
            return min(max(float(retry_after), 0.0), LAMBDA_MAX_RETRY_DELAY_SECONDS)
        except ValueError:
            pass
    return min(
        LAMBDA_RETRY_BACKOFF_SECONDS * (2**attempt), LAMBDA_MAX_RETRY_DELAY_SECONDS
    )


def call_lambda(url: Optional[str], payload: dict) -> dict:
    """Call an external AWS Lambda-style HTTPS endpoint."""
    if not url:
        raise ComposeRunnerError("compose runner url is not configured")

    attempt = 0
    while True:
        try:
            response = requests.post(url, json=payload, timeout=30)
        except requests.RequestException as exc:  # noqa: PERF203
            raise ComposeRunnerError("compose runner request failed") from exc

        if response.status_code not in RETRYABLE_STATUS_CODES:
            break
        if attempt >= LAMBDA_MAX_RETRIES:
            raise ComposeRunnerThrottledError(
                f"compose runner returned HTTP {response.status_code}"
            )
        time.sleep(_retry_delay(response, attempt))
        attempt += 1

    if response.status_code >= 400:
        raise ComposeRunnerError(f"compose runner returned HTTP {response.status_code}")

    try:
        return response.json()
    except ValueError as exc:  # noqa: BLE001
        raise ComposeRunnerError("invalid compose runner response") from exc


def _abort_with_runner_error(exc: Exception) -> None:
    logger.exception("Compose runner call failed", exc_info=exc)
    raise_http_error(502, "compose runner unavailable")


def _abort_with_job_store_error(exc: Exception) -> None:
    logger.exception("Job store error", exc_info=exc)
    raise_http_error(503, "job store unavailable")


def _ensure_authenticated_user():
    user = get_current_user()
    if not user:
        raise_http_error(401, "authentication required")
    return user


def submit_job():
    schema = MetaAnalysisJobRequestSchema()
    try:
        request_data = read_json(request)
    except Exception:  # noqa: BLE001
        raise_http_error(400, "invalid JSON payload")

    try:
        data = schema.load(request_data or {})
    except ValidationError as exc:
        raise_http_error(422, f"input does not conform to specification: {exc}")

    current_user = _ensure_authenticated_user()

    meta_analysis = (
        db.session.execute(
            select(MetaAnalysis).where(MetaAnalysis.id == data["meta_analysis_id"])
        )
        .scalars()
        .first()
    )
    if meta_analysis is None:
        raise_http_error(404, "meta-analysis not found")

    is_admin = is_user_admin(current_user)
    if meta_analysis.user_id != current_user.external_id and not is_admin:
        raise_http_error(
            403,
            (
                "user is not authorized to submit jobs for this "
                "meta-analysis. Must be the owner or an admin."
            ),
        )

    config = request.state.settings
    submit_url = config.get("COMPOSE_RUNNER_SUBMIT_URL")
    environment = config.get("ENV", "production")

    submission_payload = {
        "meta_analysis_id": meta_analysis.id,
        "environment": environment,
        "no_upload": data.get("no_upload", False),
    }

    try:
        submission_response = call_lambda(submit_url, submission_payload)
    except (ComposeRunnerError, Exception) as exc:  # noqa: BLE001
        _abort_with_runner_error(exc)

    # The runner's job_id is the Step Functions execution ARN: kept server-side.
    execution_arn = submission_response.get("job_id")
    artifact_prefix = submission_response.get("artifact_prefix")
    status = submission_response.get("status", "SUBMITTED")

    if not execution_arn:
        raise_http_error(502, "compose runner returned an invalid response")

    job_id = _public_job_id(execution_arn, artifact_prefix)
    logger.info(
        "Submitted compose job %s for meta-analysis %s (execution %s)",
        job_id,
        meta_analysis.id,
        execution_arn,
    )

    now = datetime.now(timezone.utc).isoformat()
    status_url = f"/meta-analysis-jobs/{job_id}"
    cached_payload = {
        "job_id": job_id,
        "execution_arn": execution_arn,
        "meta_analysis_id": meta_analysis.id,
        "artifact_prefix": artifact_prefix,
        "status": status,
        "environment": environment,
        "no_upload": data.get("no_upload", False),
        "user_id": current_user.external_id,
        "status_url": status_url,
        "created_at": now,
        "updated_at": now,
        "start_time": submission_response.get("start_time"),
        "stop_time": submission_response.get("stop_time"),
        "logs": [],
    }

    try:
        _store_job(job_id, cached_payload)
    except JobStoreError as exc:
        _abort_with_job_store_error(exc)

    return make_json_response(_public_job(cached_payload), status=202)


def get_job_status(job_id: str):
    try:
        cached_job = _load_job(job_id)
    except JobStoreError as exc:
        _abort_with_job_store_error(exc)

    if cached_job is None:
        raise_http_error(404, "job not found")
    # A legacy id (an execution ARN) resolves to the job's public id.
    job_id = cached_job["job_id"]

    # Finished executions never change; serve them from the cache instead of
    # invoking the compose runner Lambdas on every poll.
    if cached_job.get("status") in TERMINAL_STATUSES:
        return make_json_response(_public_job(cached_job))

    config = request.state.settings
    status_url = config.get("COMPOSE_RUNNER_STATUS_URL")
    logs_url = config.get("COMPOSE_RUNNER_LOGS_URL")

    try:
        job_store_client = get_job_store()
    except JobStoreError as exc:
        _abort_with_job_store_error(exc)

    try:
        # Use a short-TTL cache so rapid polls don't each hit the Lambda.
        status_response = _get_cached_status(job_store_client, job_id)
        if status_response is None:
            status_response = _runner_status(
                call_lambda(status_url, {"job_id": cached_job["execution_arn"]})
            )
            _set_cached_status(job_store_client, job_id, status_response)
    except ComposeRunnerThrottledError as exc:
        # Transient throttling: return the last known state rather than a 502.
        logger.warning(
            "Compose runner throttled; returning cached job state for %s: %s",
            job_id,
            exc,
        )
        stale_job = cached_job.copy()
        stale_job["stale"] = True
        return make_json_response(_public_job(stale_job))
    except (ComposeRunnerError, Exception) as exc:  # noqa: BLE001
        _abort_with_runner_error(exc)

    artifact_prefix = status_response.get("artifact_prefix") or cached_job.get(
        "artifact_prefix"
    )
    start_time_iso = status_response.get("start_time") or cached_job.get("start_time")
    stop_time_iso = status_response.get("stop_time") or cached_job.get("stop_time")

    new_status = status_response.get("status") or cached_job.get("status")
    redact_values = _merge_values(
        cached_job.get("redact_values"), status_response.get("redact_values")
    )
    cached_job["redact_values"] = redact_values
    if status_response.get("failure_details"):
        cached_job["failure_details"] = status_response["failure_details"]
    logs = cached_job.get("logs") or []
    logs_refreshed = True
    if artifact_prefix:
        logs_request = {"artifact_prefix": artifact_prefix}
        start_ms = _iso_to_epoch_millis(start_time_iso)
        stop_ms = _iso_to_epoch_millis(stop_time_iso)
        if start_ms is not None:
            logs_request["start_time"] = max(0, start_ms - LOG_TIME_PADDING_MS)
        if stop_ms is not None:
            logs_request["end_time"] = stop_ms + LOG_TIME_PADDING_MS
        try:
            logs_payload = call_lambda(logs_url, logs_request)
            events = logs_payload.get("events", []) or []
            redact_values = _merge_values(redact_values, _log_events_buckets(events))
            cached_job["redact_values"] = redact_values
            logs = _sanitize_logs(events, redact_values)
        except ComposeRunnerThrottledError as exc:
            # Keep the fresh status; reuse previously cached logs.
            logger.warning(
                "Compose runner log poller throttled for %s; reusing cached logs: %s",
                job_id,
                exc,
            )
            logs_refreshed = False
        except (ComposeRunnerError, Exception) as exc:  # noqa: BLE001
            _abort_with_runner_error(exc)

    previous_status = cached_job.get("status")
    now = datetime.now(timezone.utc).isoformat()
    cached_job.update(
        {
            "status": new_status,
            "artifact_prefix": artifact_prefix,
            "start_time": start_time_iso,
            "stop_time": stop_time_iso,
            "updated_at": now,
        }
    )
    cached_job["logs"] = logs

    if new_status in TERMINAL_STATUSES and new_status != "SUCCEEDED":
        # Operators look the execution up by ARN; its raw output is not kept.
        logger.warning(
            "Compose job %s ended with %s (execution %s)",
            job_id,
            new_status,
            cached_job.get("execution_arn"),
        )

    if not logs_refreshed:
        cached_job["stale"] = True
        stored_job = cached_job.copy()
        stored_job.pop("stale", None)
        if new_status in TERMINAL_STATUSES:
            # Don't cache a terminal status with incomplete logs, otherwise the
            # terminal short-circuit above would freeze the stale logs forever.
            stored_job["status"] = previous_status
    else:
        cached_job.pop("stale", None)
        stored_job = cached_job

    try:
        _store_job(job_id, stored_job)
    except JobStoreError as exc:
        _abort_with_job_store_error(exc)

    return make_json_response(_public_job(cached_job))


def list_jobs():
    current_user = _ensure_authenticated_user()
    try:
        client = get_job_store()
        job_ids = client.smembers(_user_job_index_key(current_user.external_id))
    except JobStoreError as exc:
        _abort_with_job_store_error(exc)
    except Exception as exc:  # noqa: BLE001
        error = JobStoreError("failed to list indexed jobs")
        error.__cause__ = exc
        _abort_with_job_store_error(error)

    jobs = {}
    for job_id in job_ids:
        if isinstance(job_id, bytes):
            job_id = job_id.decode("utf-8")
        try:
            job = _load_job(job_id)
        except JobStoreError as exc:
            _abort_with_job_store_error(exc)
        if not job:
            try:
                client.srem(_user_job_index_key(current_user.external_id), job_id)
            except Exception:
                pass
            continue
        public = _public_job(job)
        jobs[public["job_id"]] = public

    jobs = sorted(
        jobs.values(),
        key=lambda job: job.get("updated_at") or job.get("created_at") or "",
        reverse=True,
    )
    payload = {"results": jobs, "metadata": {"count": len(jobs)}}
    return make_json_response(payload)


class MetaAnalysisJobsView:
    @classmethod
    def post(cls):
        return submit_job()

    @classmethod
    def get(cls, job_id: str | None = None):
        if job_id is None:
            return list_jobs()
        return get_job_status(job_id)

    @classmethod
    def search(cls):
        return cls.get()
