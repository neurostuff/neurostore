"""Set up a fresh listmonk for Neurosynth. Safe to run again: it updates what exists.

1. Logs in as the super admin from mail/.env and creates the API user the other
   scripts use, saving its token in mail/.listmonk-token.
2. Points listmonk's mail server at SMTP_HOST:SMTP_PORT (Mailpit by default; see
   .env.example for Amazon SES) and sets the sender, site name and privacy
   defaults.
3. Creates the lists, uploads templates/newsletter.html as the newsletter
   template, and adds TEST_EMAILS to the team list so test sends can reach them.

    python3 scripts/bootstrap.py
"""

from __future__ import annotations

import os
import sys

import requests

from lm import (
    API_USER,
    BASE_URL,
    MAIL_DIR,
    NEWSLETTER_LIST,
    NEWSLETTER_TEMPLATE,
    TEAM_LIST,
    TOKEN_FILE,
    Listmonk,
    ListmonkError,
    wait_until_up,
)

FROM_EMAIL = os.environ.get("FROM_EMAIL", "Neurosynth <hello@news.neurosynth.org>")
SMTP_HOST = os.environ.get("SMTP_HOST", "mailpit")
SMTP_PORT = int(os.environ.get("SMTP_PORT", "1025"))
SMTP_TLS = os.environ.get("SMTP_TLS", "none")  # none, STARTTLS or TLS
SMTP_USERNAME = os.environ.get("SMTP_USERNAME", "")
# Empty keeps the password listmonk already has stored.
SMTP_PASSWORD = os.environ.get("SMTP_PASSWORD", "")
REPLY_TO = os.environ.get("REPLY_TO", "")
ROOT_URL = os.environ.get("LISTMONK_PUBLIC_URL", BASE_URL)

# listmonk returns every stored secret as this character repeated, and on save
# keeps the stored secret only when the field comes back empty.
SECRET_MASK = "•"

LISTS = [
    {
        "name": NEWSLETTER_LIST,
        "type": "public",
        "optin": "single",
        "tags": ["newsletter"],
        "description": "News about Neurosynth Compose and NeuroStore.",
    },
    {
        "name": TEAM_LIST,
        "type": "private",
        "optin": "single",
        "tags": ["internal"],
        "description": "Team addresses that receive test sends.",
    },
]


def admin_session():
    user = os.environ.get("LISTMONK_ADMIN_USER")
    password = os.environ.get("LISTMONK_ADMIN_PASSWORD")
    if not user or not password:
        raise SystemExit("Set LISTMONK_ADMIN_USER and LISTMONK_ADMIN_PASSWORD in mail/.env")
    session = requests.Session()
    response = session.post(
        f"{BASE_URL}/admin/login",
        data={"username": user, "password": password, "next": "/admin"},
        allow_redirects=False,
        timeout=30,
    )
    if response.status_code != 302 or "session" not in session.cookies:
        raise SystemExit(f"Admin login failed ({response.status_code}); check mail/.env")
    return Listmonk(session=session)


def token_works(token):
    try:
        Listmonk(token=token).get("/api/lists", params={"per_page": 1})
        return True
    except ListmonkError:
        return False


def ensure_api_user():
    """Return a Listmonk client authenticated as the API user, creating it if needed."""
    if TOKEN_FILE.exists() and token_works(TOKEN_FILE.read_text().strip()):
        return Listmonk(token=TOKEN_FILE.read_text().strip())

    admin = admin_session()
    # A token can't be read back once issued, so a lost token means a new user.
    for user in admin.get("/api/users") or []:
        if user["username"] == API_USER:
            admin.delete(f"/api/users/{user['id']}")

    roles = admin.get("/api/roles/users") or []
    super_admin = next((r for r in roles if r["name"].lower() == "super admin"), None)
    if super_admin is None:
        raise SystemExit("No 'Super Admin' user role found")

    created = admin.post(
        "/api/users",
        json={
            "username": API_USER,
            "name": "Scripts in neurostore/mail",
            "type": "api",
            "status": "enabled",
            "user_role_id": super_admin["id"],
        },
    )
    token = created["password"]
    TOKEN_FILE.write_text(f"{API_USER}:{token}\n")
    TOKEN_FILE.chmod(0o600)
    print(f"created API user '{API_USER}', token saved to {TOKEN_FILE.relative_to(MAIL_DIR)}")
    return Listmonk(token=f"{API_USER}:{token}")


def blank_masked_secrets(value):
    """Turn listmonk's '•••' placeholders into empty strings.

    Sent back as they are, the placeholders would be saved as the secrets
    themselves, replacing the SES password, for one.
    """
    if isinstance(value, dict):
        return {key: blank_masked_secrets(item) for key, item in value.items()}
    if isinstance(value, list):
        return [blank_masked_secrets(item) for item in value]
    if isinstance(value, str) and value and set(value) == {SECRET_MASK}:
        return ""
    return value


def configure_settings(lm):
    settings = blank_masked_secrets(lm.get("/api/settings"))
    settings["app.site_name"] = "Neurosynth"
    settings["app.root_url"] = ROOT_URL
    settings["app.from_email"] = FROM_EMAIL
    settings["app.check_updates"] = False
    # Send gently: SES's default rate for new accounts is low, and a first
    # newsletter from a new domain should not arrive all at once.
    settings["app.concurrency"] = 2
    settings["app.message_rate"] = 5
    # One-click List-Unsubscribe headers, which Gmail and Yahoo expect.
    settings["privacy.unsubscribe_header"] = True
    # Count opens and clicks in aggregate only, never per person.
    settings["privacy.individual_tracking"] = False
    settings["privacy.allow_blocklist"] = True
    settings["privacy.allow_preferences"] = True
    settings["privacy.allow_export"] = True
    settings["privacy.allow_wipe"] = True
    # Edit the first SMTP entry in place rather than replacing it: listmonk
    # refuses to start if a field it expects (e.g. msg_retry_delay) is missing.
    smtp = settings["smtp"][0]
    smtp.update(
        {
            "enabled": True,
            "host": SMTP_HOST,
            "port": SMTP_PORT,
            # SES's SMTP interface takes AUTH LOGIN; Mailpit needs no auth.
            "auth_protocol": "login" if SMTP_USERNAME else "none",
            "username": SMTP_USERNAME,
            "password": SMTP_PASSWORD,
            "tls_type": SMTP_TLS,
            "email_headers": [{"Reply-To": REPLY_TO}] if REPLY_TO else [],
            "max_conns": 4,
            "max_msg_retries": 2,
        }
    )
    smtp["msg_retry_delay"] = smtp.get("msg_retry_delay") or "1s"
    settings["smtp"] = [smtp] + [{**s, "enabled": False} for s in settings["smtp"][1:]]
    lm.put("/api/settings", json=settings)
    auth = f", {SMTP_TLS}, as {SMTP_USERNAME}" if SMTP_USERNAME else ""
    reply = f", replies to {REPLY_TO}" if REPLY_TO else ""
    print(f"settings saved: mail goes to {SMTP_HOST}:{SMTP_PORT}{auth}, from {FROM_EMAIL}{reply}")
    # listmonk restarts itself to apply settings.
    wait_until_up(settle=3)


def ensure_lists(lm):
    existing = lm.lists_by_name()
    for spec in LISTS:
        if spec["name"] in existing:
            lm.put(f"/api/lists/{existing[spec['name']]['id']}", json=spec)
        else:
            lm.post("/api/lists", json=spec)
    print(f"lists: {', '.join(spec['name'] for spec in LISTS)}")


def ensure_template(lm):
    body = (MAIL_DIR / "templates" / "newsletter.html").read_text()
    payload = {"name": NEWSLETTER_TEMPLATE, "type": "campaign", "body": body}
    template = lm.template_by_name(NEWSLETTER_TEMPLATE)
    if template:
        lm.put(f"/api/templates/{template['id']}", json=payload)
    else:
        template = lm.post("/api/templates", json=payload)
    # Campaigns made in the admin UI start from it too.
    lm.put(f"/api/templates/{template['id']}/default")
    print(f"template '{NEWSLETTER_TEMPLATE}' uploaded (id {template['id']}) and made the default")


# What `listmonk --install` creates as examples. Removed by exact name only.
SAMPLE_CAMPAIGNS = {"Test campaign"}
SAMPLE_SUBSCRIBERS = {"john@example.com", "anon@example.com"}
SAMPLE_LISTS = {"Default list", "Opt-in list"}


def remove_install_samples(lm):
    removed = []
    for campaign in lm.get("/api/campaigns", params={"per_page": "all"})["results"]:
        if campaign["name"] in SAMPLE_CAMPAIGNS and campaign["status"] == "draft":
            lm.delete(f"/api/campaigns/{campaign['id']}")
            removed.append(f"campaign '{campaign['name']}'")
    for subscriber in lm.get("/api/subscribers", params={"per_page": "all"})["results"]:
        if subscriber["email"] in SAMPLE_SUBSCRIBERS:
            lm.delete(f"/api/subscribers/{subscriber['id']}")
            removed.append(subscriber["email"])
    for item in lm.get("/api/lists", params={"per_page": "all"})["results"]:
        if item["name"] in SAMPLE_LISTS and not item.get("subscriber_count"):
            lm.delete(f"/api/lists/{item['id']}")
            removed.append(f"list '{item['name']}'")
    if removed:
        print(f"removed install samples: {', '.join(removed)}")


def ensure_team(lm):
    emails = [e.strip().lower() for e in os.environ.get("TEST_EMAILS", "").split(",") if e.strip()]
    if not emails:
        return
    team_id = lm.list_ids([TEAM_LIST])[0]
    for email in emails:
        found = lm.get("/api/subscribers", params={"query": f"subscribers.email = '{email}'"})
        if found["results"]:
            subscriber_id = found["results"][0]["id"]
            lm.put(
                "/api/subscribers/lists",
                json={"ids": [subscriber_id], "action": "add", "target_list_ids": [team_id], "status": "confirmed"},
            )
        else:
            lm.post(
                "/api/subscribers",
                json={
                    "email": email,
                    "name": email.split("@")[0],
                    "status": "enabled",
                    "lists": [team_id],
                    "preconfirm_subscriptions": True,
                },
            )
    print(f"team test addresses: {', '.join(emails)}")


def main():
    wait_until_up()
    lm = ensure_api_user()
    configure_settings(lm)
    ensure_lists(lm)
    ensure_template(lm)
    remove_install_samples(lm)
    ensure_team(lm)
    print(f"\nlistmonk is ready: {BASE_URL}/admin")
    return 0


if __name__ == "__main__":
    sys.exit(main())
