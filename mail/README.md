# Neurosynth mail (prototype)

Newsletters and user email for Neurosynth, replacing Mailjet. Status: **local
prototype**. Nothing here sends real email: listmonk's only mail server is
Mailpit, which catches every message.

| Piece | Role |
|---|---|
| [listmonk](https://listmonk.app) v6.2.0 | Lists, newsletters (campaigns), unsubscribe and preference pages, one-click unsubscribe, bounce handling, archive |
| Postgres 17 | listmonk's own database |
| Mailpit | Local stand-in for Amazon SES: shows every email sent |
| `scripts/` | Setup, Markdown newsletters, the Mailjet import |

In production, listmonk's SMTP setting points at Amazon SES, and product
emails (job finished, reminders) come from compose's Celery tasks through
listmonk's transactional API.

## Run it

```bash
cd mail
cp .env.example .env            # set LISTMONK_ADMIN_PASSWORD (8+ characters)
docker compose up -d
python3 scripts/bootstrap.py    # API user, settings, lists, template; safe to re-run
```

- listmonk admin: http://localhost:9000/admin (log in with the user and password in `.env`)
- Mailpit: http://localhost:8025

The scripts need `requests` and `PyYAML`.

## Write and send a newsletter

1. Write `newsletters/<yyyy-mm>.md`: YAML front matter with `subject`,
   `preheader` (the inbox preview text) and optionally `lists` and `tags`,
   then the issue in Markdown. See `newsletters/2027-01-sample.md`.
2. Push it as a draft and send it to the team:

   ```bash
   python3 scripts/newsletter.py push newsletters/2027-01.md --test
   ```

   Pushing again updates the same draft (the campaign is named after the file).
3. Read the test email, then schedule or start the campaign in the admin UI.
   The script never sends to a list itself.

Markdown notes:

- Inline HTML works. A call-to-action button is
  `<a class="button" href="https://...">Label</a>`. Tables work too.
- Greet people with `{{ with .Subscriber.Attribs.first_name }}Hi {{ . }},{{ else }}Hi,{{ end }}`.
  Don't use `.Subscriber.FirstName`: imported contacts have no names, so listmonk
  falls back to the email's local part ("Hi jsmith,").
- The script also sends a plain-text version, made from the Markdown.

The look lives in `templates/newsletter.html` (Neurosynth Compose colours,
logo, footer with unsubscribe link and postal address). Edit it and re-run
`bootstrap.py` to upload it.

## Mailjet import

The Mailjet export is personal data: keep it outside the repo.

```bash
python3 scripts/import_mailjet.py ~/Downloads/mailjet_contacts           # dry run, counts only
python3 scripts/import_mailjet.py ~/Downloads/mailjet_contacts --apply
```

| Group | Count (Dec 2026 export) | Becomes |
|---|---|---|
| Hard-bounced, blocked or spam complaint, in any file | 415 | Blocklisted: never mailed |
| Unsubscribed anywhere | 253 | Unsubscribed from the newsletter |
| Everyone else in `all_contacts.csv` or `ohbm-2026-contacts.csv` | 3,199 (2,485 ever opened or clicked; 54 new from OHBM) | Subscribed to the newsletter |
| In the stats file only, no bounce or unsubscribe | 5,621 | Not imported |

The OHBM 2026 sign-ups (names collected in June 2026) are merged into the
newsletter and carry an `ohbm_2026.signed_up_at` attribute. An unsubscribe or
bounce in any file wins over a sign-up, because the export has no unsubscribe
dates: one OHBM sign-up is held back that way (on the main list since November
2025, unsubscribed since).

The import never overwrites a subscriber listmonk already has, so re-running it
is safe and never undoes an unsubscribe made since. Each subscriber keeps their
Mailjet `subscribed_at`, `last_open` and `last_click` in attributes, to pick the
first, most active wave.

## Names

Mailjet had no names. They come from production once this is deployed:

- **One-time backfill.** The neurostore and compose `users` tables have names
  but no emails; both key users by Auth0 id (`external_id`). Get each user's
  email from Auth0, join on that id, and set `first_name` on the matching
  listmonk subscribers. Prefer Auth0's `given_name`; otherwise use the first
  word of `name` only when it looks like a real name, not a handle or an email
  (`create_user` already swaps in the nickname when `name` contains an `@`).
- **New users.** The sign-up sync sets `first_name` the same way when it creates
  the subscriber.

Templates greet by `Attribs.first_name` only (see above), so anyone without one
gets "Hi,".

## What the prototype checked

- A Markdown issue renders in the template; HTML and plain-text parts are both sent.
- Every campaign email carries `List-Unsubscribe` and
  `List-Unsubscribe-Post: List-Unsubscribe=One-Click`; a one-click POST
  unsubscribes the person from that campaign's lists.
- The Mailjet import gives the counts above, and a second run changes nothing.

## Gotchas found

- listmonk's transactional API (`/api/tx`) **does not skip blocklisted
  subscribers** (v6.2.0 `cmd/tx.go`). Code that sends product emails through it
  must check the subscriber's status first.
- `PUT /api/settings` must keep every field of an SMTP entry: dropping
  `msg_retry_delay` stops listmonk from starting. `bootstrap.py` edits the
  entry in place.
- `/api/health` needs auth in v6; `scripts/lm.py` waits on the login page instead.
- Test sends only reach addresses that are already subscribers; `bootstrap.py`
  adds `TEST_EMAILS` to the "Team (test sends)" list.

## Before real sends

- [ ] Sending domain `news.neurosynth.org`. neurosynth.org's DNS is hosted at
      DreamHost, and `mail.neurosynth.org` is already DreamHost's mail host for
      the domain, so leave that name alone. Whoever has the DreamHost account
      adds six records: SES's three DKIM CNAMEs, an MX and an SPF TXT for a
      custom MAIL FROM such as `bounce.news.neurosynth.org`, and a DMARC TXT at
      `_dmarc.news.neurosynth.org` (start with `p=none`). Alternatively, if
      DreamHost allows NS records, delegate `news.neurosynth.org` to a Route 53
      zone and add them there. Until then, test the same setup on a subdomain
      of `neurostore.xyz` (Namecheap), but don't send the real newsletter from
      `.xyz`.
- [ ] Replies: `news.neurosynth.org` receives no mail, so set a `Reply-To` to a
      real inbox (the SMTP entry's custom headers, or per campaign).
- [ ] Amazon SES: verify the domain, request production access, and set up an
      SNS topic for bounces and complaints pointed at `/webhooks/service/ses`
      (listmonk Settings → Bounces, with the topic ARN allowed).
- [ ] Point the SMTP settings at SES: host, port, SMTP credentials and TLS.
      `bootstrap.py` only knows Mailpit's no-auth, no-TLS settings today, so
      extend it or set them in the admin UI.
- [ ] Deploy listmonk behind nginx with HTTPS. The public pages (`/subscription`,
      `/campaign`, `/archive`, `/webhooks`) must be reachable; restrict `/admin`.
      Set `LISTMONK_PUBLIC_URL` to the public address so links in emails work.
- [ ] Add listmonk's database to the backups.
- [x] Postal address in the template footer (CAN-SPAM): UT Psychology,
      108 E Dean Keeton St, Austin, TX 78712.
- [ ] Sync Auth0 users who signed up since the Mailjet export (only verified
      emails; create missing subscribers with `first_name`, never change an
      existing one), and run the one-time name backfill (see Names).
- [ ] Remove or repoint any Auth0 Action that still posts sign-ups to Mailjet.
- [ ] First send in waves: the most active ~500 first, then the rest once the
      bounce rate is under ~2%.
