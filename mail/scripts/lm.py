"""A small client for listmonk's HTTP API, shared by the scripts in this folder.

Settings come from mail/.env (or the environment): LISTMONK_URL, and for the
one-time bootstrap, LISTMONK_ADMIN_USER and LISTMONK_ADMIN_PASSWORD. The API
token bootstrap.py creates is kept in mail/.listmonk-token.
"""

from __future__ import annotations

import os
import time
from pathlib import Path

import requests

MAIL_DIR = Path(__file__).resolve().parent.parent
TOKEN_FILE = MAIL_DIR / ".listmonk-token"
API_USER = "mailer"

NEWSLETTER_LIST = "Neurosynth newsletter"
TEAM_LIST = "Team (test sends)"
NEWSLETTER_TEMPLATE = "Neurosynth newsletter"


def load_env():
    """Fill os.environ from mail/.env without overriding what is already set."""
    env_file = MAIL_DIR / ".env"
    if not env_file.exists():
        return
    for line in env_file.read_text().splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        os.environ.setdefault(key.strip(), value.strip())


load_env()
BASE_URL = os.environ.get("LISTMONK_URL", "http://localhost:9000").rstrip("/")


class ListmonkError(RuntimeError):
    pass


class Listmonk:
    def __init__(self, session: requests.Session | None = None, token: str | None = None):
        self.session = session or requests.Session()
        if token:
            self.session.headers["Authorization"] = f"token {token}"

    @classmethod
    def from_token_file(cls):
        if not TOKEN_FILE.exists():
            raise SystemExit(f"No API token at {TOKEN_FILE}: run scripts/bootstrap.py first.")
        return cls(token=TOKEN_FILE.read_text().strip())

    def request(self, method, path, **kwargs):
        response = self.session.request(method, f"{BASE_URL}{path}", timeout=60, **kwargs)
        if response.status_code >= 400:
            try:
                message = response.json().get("message", response.text)
            except ValueError:
                message = response.text
            raise ListmonkError(f"{method} {path} -> {response.status_code}: {message}")
        if not response.content:
            return None
        return response.json().get("data")

    def get(self, path, **kwargs):
        return self.request("GET", path, **kwargs)

    def post(self, path, **kwargs):
        return self.request("POST", path, **kwargs)

    def put(self, path, **kwargs):
        return self.request("PUT", path, **kwargs)

    def delete(self, path, **kwargs):
        return self.request("DELETE", path, **kwargs)

    # Lookups by name, since names are what the scripts and front matter use.

    def lists_by_name(self):
        data = self.get("/api/lists", params={"per_page": "all", "minimal": "true"})
        results = data if isinstance(data, list) else data.get("results", [])
        return {item["name"]: item for item in results}

    def list_ids(self, names):
        by_name = self.lists_by_name()
        missing = [name for name in names if name not in by_name]
        if missing:
            raise ListmonkError(f"no such list: {', '.join(missing)}")
        return [by_name[name]["id"] for name in names]

    def template_by_name(self, name):
        for template in self.get("/api/templates") or []:
            if template["name"] == name:
                return template
        return None

    def campaign_by_name(self, name):
        data = self.get("/api/campaigns", params={"query": name, "per_page": "all"})
        for campaign in data.get("results", []):
            if campaign["name"] == name:
                return campaign
        return None


def wait_until_up(seconds=90, settle=0):
    """Wait for listmonk to answer; it restarts itself after settings change.

    /api/health needs auth in v6, so the public login page is the probe.
    """
    time.sleep(settle)
    deadline = time.time() + seconds
    while time.time() < deadline:
        try:
            if requests.get(f"{BASE_URL}/admin/login", timeout=3).status_code == 200:
                return
        except requests.RequestException:
            # Not listening yet, or mid-restart after a settings change: retry
            # until the deadline.
            pass
        time.sleep(1)
    raise SystemExit(f"listmonk did not come up at {BASE_URL}")
