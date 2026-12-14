"""Load the Mailjet export into listmonk, honouring every unsubscribe and bounce.

    python3 scripts/import_mailjet.py ~/Downloads/mailjet_contacts            # dry run: counts only
    python3 scripts/import_mailjet.py ~/Downloads/mailjet_contacts --apply    # import

The folder holds what Mailjet exported (never commit it):

    all_contacts.csv                 the newsletter list: email, lastopen, lastclick,
                                     unsubscribed (t/f), subscribedat
    ohbm-2026-contacts.csv           names collected at OHBM, June 2026, same columns
    neurosynth-compose-contacts.csv  per-address send stats: open, click, sent,
                                     hard_bounce, soft_bounce, blocked, spam, unsub, ...

Rules, applied in this order so nothing is subscribed that should not be:

1. Blocklisted (never mailed again, by any list): any address that hard-bounced,
   was blocked by Mailjet, or marked us as spam, in any file. Soft bounces are
   temporary and don't count.
2. Unsubscribed from the newsletter: unsubscribed=t in either contact list, or
   unsub > 0 in the stats file. They are created with an "unsubscribed"
   subscription, so a later sync from Auth0 finds them and leaves them alone.
   An unsubscribe always wins over a sign-up: the export has no unsubscribe
   dates, so an unsubscribe in any file is treated as the person's last word.
3. Subscribed to the newsletter: everyone else in all_contacts.csv or
   ohbm-2026-contacts.csv (merged into the newsletter, Alejandro 2026-12-14).
   OHBM sign-ups carry an `ohbm_2026` attribute recording when they signed up.

Addresses that only appear in the stats file with no bounce or unsubscribe are
not imported. Imports never overwrite a subscriber listmonk already has, so the
script can be re-run safely and never undoes an unsubscribe made since.
"""

from __future__ import annotations

import argparse
import csv
import io
import json
import sys
import time
from pathlib import Path

from lm import NEWSLETTER_LIST, Listmonk

ALL = "all_contacts.csv"
OHBM = "ohbm-2026-contacts.csv"
STATS = "neurosynth-compose-contacts.csv"


def read_csv(path: Path):
    if not path.exists():
        return []
    with path.open(newline="", encoding="utf-8-sig") as handle:
        return list(csv.DictReader(handle))


def norm(email):
    return (email or "").strip().lower()


def positive(value):
    try:
        return int(value or 0) > 0
    except ValueError:
        return False


def plan(folder: Path):
    contacts = read_csv(folder / ALL)
    if not contacts:
        raise SystemExit(f"{folder / ALL} is missing or empty")
    ohbm = read_csv(folder / OHBM)
    stats = read_csv(folder / STATS)

    blocked = {
        norm(r["email"])
        for r in stats
        if positive(r.get("hard_bounce")) or positive(r.get("blocked")) or positive(r.get("spam"))
    }
    unsubscribed = (
        {norm(r["email"]) for r in contacts if r.get("unsubscribed") == "t"}
        | {norm(r["email"]) for r in ohbm if r.get("unsubscribed") == "t"}
        | {norm(r["email"]) for r in stats if positive(r.get("unsub"))}
    ) - blocked

    def attributes(row):
        mailjet = {
            "subscribed_at": row.get("subscribedat") or None,
            "last_open": row.get("lastopen") or None,
            "last_click": row.get("lastclick") or None,
        }
        return {"source": "mailjet", "mailjet": {k: v for k, v in mailjet.items() if v}}

    newsletter = {}
    for row in contacts:
        email = norm(row["email"])
        if email and email not in blocked and email not in unsubscribed:
            newsletter[email] = attributes(row)

    ohbm_emails = {norm(r["email"]) for r in ohbm if norm(r["email"])}
    for row in ohbm:
        email = norm(row["email"])
        if not email or email in blocked or email in unsubscribed:
            continue
        # Someone on both lists keeps their newsletter history (opens, clicks).
        entry = newsletter.setdefault(email, attributes(row))
        entry["ohbm_2026"] = {"signed_up_at": row.get("subscribedat") or None}

    stats_emails = {norm(r["email"]) for r in stats}
    known = {norm(r["email"]) for r in contacts} | ohbm_emails
    skipped = stats_emails - known - blocked - unsubscribed

    return {
        "blocklist": {email: {"source": "mailjet"} for email in sorted(blocked)},
        "unsubscribed": {email: {"source": "mailjet"} for email in sorted(unsubscribed)},
        "newsletter": newsletter,
        "skipped": skipped,
        "engaged": {e for e, a in newsletter.items() if a["mailjet"].get("last_open") or a["mailjet"].get("last_click")},
        "ohbm_added": {e for e, a in newsletter.items() if "ohbm_2026" in a} - {norm(r["email"]) for r in contacts},
        "ohbm_held_back": ohbm_emails & (blocked | unsubscribed),
    }


def to_csv(rows):
    out = io.StringIO()
    writer = csv.writer(out)
    writer.writerow(["email", "name", "attributes"])
    for email, attribs in rows.items():
        # Leave the name empty: listmonk falls back to the address's local part,
        # so templates greet by Attribs.first_name, which only a real source sets.
        writer.writerow([email, "", json.dumps(attribs)])
    return out.getvalue().encode()


def run_import(lm: Listmonk, label, rows, params):
    if not rows:
        print(f"  {label}: nothing to import")
        return
    lm.post(
        "/api/import/subscribers",
        data={"params": json.dumps({"delim": ",", "overwrite_userinfo": False,
                                    "overwrite_subscription_status": False, **params})},
        files={"file": (f"{label}.csv", to_csv(rows), "text/csv")},
    )
    while True:
        stats = lm.get("/api/import/subscribers")
        if stats["status"] != "importing":
            break
        time.sleep(0.5)
    print(f"  {label}: {stats['status']}, {stats['imported']} of {stats['total']} rows")
    if stats["status"] != "finished":
        raise SystemExit(lm.get("/api/import/subscribers/logs"))


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("folder", type=Path, help="folder with the Mailjet CSV exports")
    parser.add_argument("--apply", action="store_true", help="import (default: dry run)")
    args = parser.parse_args(argv)

    p = plan(args.folder.expanduser())
    print("Plan:")
    print(f"  blocklist (bounced, blocked or spam):  {len(p['blocklist'])}")
    print(f"  newsletter, unsubscribed:              {len(p['unsubscribed'])}")
    print(f"  newsletter, subscribed:                {len(p['newsletter'])}"
          f"  ({len(p['engaged'])} ever opened or clicked,"
          f" {len(p['ohbm_added'])} added from OHBM 2026)")
    print(f"  OHBM sign-ups held back by an unsubscribe or bounce: {len(p['ohbm_held_back'])}")
    print(f"  not imported (stats file only):        {len(p['skipped'])}")
    if not args.apply:
        print("\nDry run: nothing imported. Add --apply to import.")
        return 0

    lm = Listmonk.from_token_file()
    newsletter_id = lm.list_ids([NEWSLETTER_LIST])[0]
    print("\nImporting:")
    run_import(lm, "blocklist", p["blocklist"], {"mode": "blocklist"})
    run_import(lm, "unsubscribed", p["unsubscribed"],
               {"mode": "subscribe", "subscription_status": "unsubscribed", "lists": [newsletter_id]})
    run_import(lm, "newsletter", p["newsletter"],
               {"mode": "subscribe", "subscription_status": "confirmed", "lists": [newsletter_id]})
    return 0


if __name__ == "__main__":
    sys.exit(main())
