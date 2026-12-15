"""Turn a Markdown issue into a listmonk draft campaign, and send it to the team.

An issue is a Markdown file with YAML front matter:

    ---
    subject: Neurosynth Compose, January 2027        # required
    preheader: Faster meta-analyses and a new import  # inbox preview text
    lists: [Neurosynth newsletter]                    # default: the newsletter list
    tags: [newsletter]
    ---
    # Heading
    Body in Markdown. Inline HTML works, e.g. <a class="button" href="...">Try it</a>.

    python3 scripts/newsletter.py push newsletters/2027-01.md          # create or update the draft
    python3 scripts/newsletter.py push newsletters/2027-01.md --test   # ...and send it to the team list
    python3 scripts/newsletter.py test newsletters/2027-01.md --to me@example.org

The campaign is named after the file, so pushing again updates the same draft.
This script never schedules or starts a campaign: a person does that in the
admin UI after reading the test email.
"""

from __future__ import annotations

import argparse
import html
import re
import sys
from pathlib import Path

import yaml

from lm import BASE_URL, NEWSLETTER_LIST, NEWSLETTER_TEMPLATE, TEAM_LIST, Listmonk, ListmonkError


def read_issue(path: Path):
    text = path.read_text()
    if not text.startswith("---"):
        raise SystemExit(f"{path}: needs YAML front matter between --- lines")
    _, front, body = text.split("---", 2)
    meta = yaml.safe_load(front) or {}
    if not meta.get("subject"):
        raise SystemExit(f"{path}: front matter needs a subject")
    return meta, body.strip() + "\n"


def plain_text(body):
    """The plain-text part sent alongside the HTML: the Markdown, minus its HTML.

    Spam filters prefer messages with both parts, and Markdown already reads
    well as text. Links written as HTML become "label: url"; tables and
    Markdown links are left as written. Go template tags are kept, so the
    greeting is personalised in both parts.
    """
    text = re.sub(r'<a\b[^>]*href="([^"]+)"[^>]*>(.*?)</a>', r"\2: \1", body, flags=re.S)
    text = re.sub(r"<[^>{}]+>", "", text)
    return html.unescape(text).strip() + "\n\n--\nUnsubscribe: {{ UnsubscribeURL }}\n"


def campaign_payload(lm: Listmonk, path: Path, meta, body):
    template = lm.template_by_name(NEWSLETTER_TEMPLATE)
    if template is None:
        raise SystemExit(f"No '{NEWSLETTER_TEMPLATE}' template: run scripts/bootstrap.py")
    payload = {
        "name": meta.get("name") or path.stem,
        "subject": meta["subject"],
        "lists": lm.list_ids(meta.get("lists") or [NEWSLETTER_LIST]),
        "type": "regular",
        "content_type": "markdown",
        "body": body,
        "altbody": plain_text(body),
        "template_id": template["id"],
        "messenger": "email",
        "tags": meta.get("tags") or ["newsletter"],
        "attribs": {"preheader": meta.get("preheader", "")},
        # Set it every time: a draft keeps its sender otherwise, even after the
        # default in Settings changes.
        "from_email": meta.get("from_email") or lm.get("/api/settings")["app.from_email"],
    }
    return payload


def push(lm: Listmonk, path: Path):
    meta, body = read_issue(path)
    payload = campaign_payload(lm, path, meta, body)
    existing = lm.campaign_by_name(payload["name"])
    if existing is None:
        campaign = lm.post("/api/campaigns", json=payload)
        print(f"created draft '{payload['name']}' (campaign {campaign['id']})")
    elif existing["status"] == "draft":
        campaign = lm.put(f"/api/campaigns/{existing['id']}", json=payload)
        print(f"updated draft '{payload['name']}' (campaign {campaign['id']})")
    else:
        raise SystemExit(
            f"Campaign '{payload['name']}' is {existing['status']}, not a draft; "
            "rename the file or set `name:` to start a new one."
        )
    return campaign, payload


def team_emails(lm: Listmonk):
    team_id = lm.list_ids([TEAM_LIST])[0]
    data = lm.get("/api/subscribers", params={"list_id": team_id, "per_page": "all"})
    return [s["email"] for s in data["results"]]


def send_test(lm: Listmonk, campaign, payload, to):
    recipients = to or team_emails(lm)
    if not recipients:
        raise SystemExit(f"No test recipients: pass --to or add addresses to '{TEAM_LIST}'")
    # Test recipients must already be subscribers; bootstrap.py adds TEST_EMAILS.
    lm.post(f"/api/campaigns/{campaign['id']}/test", json={**payload, "subscribers": recipients})
    print(f"test sent to {', '.join(recipients)}")


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("command", choices=["push", "test"])
    parser.add_argument("issue", type=Path)
    parser.add_argument("--test", action="store_true", help="with push: also send a test")
    parser.add_argument("--to", nargs="+", help="test recipients (default: the team list)")
    args = parser.parse_args(argv)

    lm = Listmonk.from_token_file()
    try:
        campaign, payload = push(lm, args.issue)
        if args.command == "test" or args.test:
            send_test(lm, campaign, payload, args.to)
    except ListmonkError as error:
        raise SystemExit(str(error))
    print(f"review and schedule it at {BASE_URL}/admin/campaigns/{campaign['id']}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
