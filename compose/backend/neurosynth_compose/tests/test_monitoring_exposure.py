"""What the stack exposes: pgHero and Grafana reach the UT Austin network only, and stay
away from the app's secrets and superuser."""

import re
from pathlib import Path

import pytest
import yaml

ROOT = Path(__file__).resolve().parents[3]
SERVICES = yaml.safe_load((ROOT / "docker-compose.yml").read_text())["services"]
POSTGRES, ROLES = "compose-pgsql17", "compose-monitoring-roles"
CONSOLES = ["compose-pghero", "compose-grafana"]


ACCESS = (ROOT / "nginx" / "monitoring-access.conf").read_text()
MAP = (ROOT / "nginx" / "monitoring-map.conf").read_text()


def geo_block(source, target):
    pattern = f"geo {re.escape(source)} {re.escape(target)} " + r"\{(.*?)\}"
    body = re.search(pattern, MAP, re.S).group(1)
    return [line.strip().rstrip(";").split() for line in body.strip().splitlines()]


@pytest.mark.parametrize("name", ["nginx.conf", "nginx.dev.conf"])
def test_nginx_serves_each_console_only_behind_the_allowlist(name):
    conf = (ROOT / "nginx" / name).read_text()
    blocks = re.findall(r"location (\S+) \{(.*?)\n\s*\}", conf, re.S)
    consoles = {path: body for path, body in blocks if re.search("pghero|grafana", body)}

    assert "include /etc/nginx/monitoring-map.conf;" in conf
    assert set(consoles) == {"/pghero/", "/grafana/"}
    for body in consoles.values():
        lines = [line.strip() for line in body.strip().splitlines()]
        assert lines[0] == "include /etc/nginx/monitoring-access.conf;"
        assert lines[-1].startswith("proxy_pass $")


def test_a_request_is_refused_unless_its_visitor_is_on_the_ut_network():
    assert re.search(r"^if \(\$monitoring_allowed = 0\) \{\s*return 403;\s*\}", ACCESS, re.M)
    assert "proxy_set_header X-Real-IP $monitoring_client;" in ACCESS
    assert "set_real_ip_from" not in ACCESS + MAP


def test_the_allowlist_is_ut_austins_prefixes_and_campus_10_only():
    entries = geo_block("$monitoring_client", "$monitoring_allowed")

    assert entries[0] == ["default", "0"]
    assert [net for net, value in entries[1:]] == [
        "128.62.0.0/16",
        "128.83.0.0/16",
        "129.116.0.0/16",
        "146.6.0.0/16",
        "198.213.192.0/18",
        "198.214.80.0/20",
        "198.214.250.0/23",
        "206.76.64.0/18",
        "10.0.0.0/8",
    ]
    assert all(value == "1" for _, value in entries[1:])


def test_cloudflares_header_is_believed_only_from_cloudflare():
    entries = geo_block("$http_x_real_ip", "$monitoring_via_cloudflare")
    trusted = [net for net, value in entries[1:]]

    assert entries[0] == ["default", "0"]
    assert "173.245.48.0/20" in trusted and "2606:4700::/32" in trusted
    private = ("0.", "::/", "10.", "172.16.", "192.168.")
    assert not [net for net in trusted if net.startswith(private)]
    assert re.search(
        r"map \$monitoring_via_cloudflare \$monitoring_client \{\s*"
        r"1 \$http_cf_connecting_ip;\s*default \$http_x_real_ip;\s*\}",
        MAP,
    )


@pytest.mark.parametrize("compose_file", ["docker-compose.yml", "docker-compose.dev.yml"])
def test_nginx_mounts_the_allowlist(compose_file):
    nginx = yaml.safe_load((ROOT / compose_file).read_text())["services"]["compose_nginx"]

    for name in ["monitoring-map.conf", "monitoring-access.conf"]:
        assert f"./nginx/{name}:/etc/nginx/{name}:ro" in nginx["volumes"]


@pytest.mark.parametrize("name", CONSOLES)
def test_a_console_is_in_the_monitoring_profile_with_host_ports_only_locally(name):
    service = SERVICES[name]
    dev = yaml.safe_load((ROOT / "docker-compose.dev.yml").read_text())["services"][name]

    assert service["profiles"] == ["monitoring"]
    assert "ports" not in service
    assert dev["ports"] and all(p.startswith("127.0.0.1:") for p in dev["ports"])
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
