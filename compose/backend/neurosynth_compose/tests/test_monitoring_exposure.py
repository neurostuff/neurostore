"""What the stack exposes: pgHero and Grafana stay off the public site and away from the
app's secrets and superuser."""

import re
from pathlib import Path

import pytest
import yaml

ROOT = Path(__file__).resolve().parents[3]
SERVICES = yaml.safe_load((ROOT / "docker-compose.yml").read_text())["services"]
POSTGRES, ROLES = "compose-pgsql17", "compose-monitoring-roles"
CONSOLES = ["compose-pghero", "compose-grafana"]


@pytest.mark.parametrize("name", ["nginx.conf", "nginx.dev.conf"])
def test_nginx_refuses_the_monitoring_consoles(name):
    conf = (ROOT / "nginx" / name).read_text()

    assert not re.search(r"proxy_pass\s+\S*(pghero|grafana)", conf)
    assert re.search(r"location ~ \^/\(pghero\|grafana\)\(/\|\$\) \{\s*return 404;", conf)


@pytest.mark.parametrize("name", CONSOLES)
def test_a_console_is_opt_in_and_on_loopback_only(name):
    service = SERVICES[name]

    assert service["profiles"] == ["monitoring"]
    assert service["ports"] and all(p.startswith("127.0.0.1:") for p in service["ports"])
    assert "networks" not in service
    assert ROLES in service["depends_on"]


@pytest.mark.parametrize("name", CONSOLES)
def test_a_console_has_no_superuser_credential(name):
    service = SERVICES[name]

    assert "env_file" not in service
    assert "POSTGRES_PASSWORD" not in str(service)


def test_postgres_gets_only_the_variables_it_needs():
    service = SERVICES[POSTGRES]

    assert "env_file" not in service
    assert not [v for v in service["environment"] if re.search("AUTH0|JWT|OPENAI|GRAFANA", v)]


def test_pghero_cannot_explain_or_kill():
    config = yaml.safe_load((ROOT / "postgres/pghero.yml").read_text())

    assert config["explain"] is False
    assert config["disable_kill"] is True
