# GigRadar social

Instagram posts for @gigradar.ie, made from the public gig list
(`https://gigradar-ie.github.io/gigradar-data/gigs.json`). Nothing here touches the website.

| Workflow | When (Dublin time) | What |
|---|---|---|
| Nightly Story | every day about 08:07 | tonight's gigs under "N gigs in Dublin tonight" (N = all tonight's gigs, shown plus "+ N more"; "1 gig in Dublin tonight"; "Tonight in Dublin" only if it does not fit on one line), up to 6 main rows (large venues first, then medium, then small: `social/venue-sizes.json`) and up to 8 small-print lines (small venues first, then medium, then large); none if fewer than 3, or if today's gig list is not out yet |
| Weekly carousel | Saturday 10:15 | the FOLLOWING Monday to Sunday: cover, one slide per night with gigs, then a tip slide |
| Tests | each push | `npm test` |

Each workflow has crons for summer and winter time, plus backup crons in case GitHub skips or delays a scheduled run
(Story tries at 08:07, 08:23, 08:41 and 08:53, off the busy :00/:30 minutes; carousel backups at 10:45, 11:15, 12:15 and 13:15). A scheduled run goes ahead only inside its
Dublin-time window (Story 08:00–08:59, carousel Saturday 10:15–15:59); manual runs skip the window. `social/posted.json`
stops a second post: the Story is keyed by its date (`story:2026-12-14`), the carousel by the Monday it covers
(`carousel:2026-12-21`), so a backup or a manual re-run in the same week stops. If an earlier run left images but
no entry there, a live run also checks the account itself, counting only posts published after those images: a Story or
carousel shared by hand before that never blocks ours.

The carousel always covers the next Monday to Sunday after the run date (a run on a Monday covers the week after).

## Dry run and the switch

- **Dry run (default):** renders the images, commits them to `social/YYYY-MM-DD/`, waits until GitHub Pages serves
  them, and lists in the run summary what it would post. No publishing call is made.
- **Posting:** only when the repo variable `IG_POSTING_ENABLED` is exactly `true`. A manual run with `dry_run`
  ticked never posts. To stop posting, delete the variable or set it to anything else.
- Secrets: `IG_PAGE_TOKEN`, `IG_USER_ID`. They are never printed.

## Facebook Page (alongside Instagram)

After Instagram publishes, the same images go to the GigRadar.ie Facebook Page: the Story as a Page Story, the
carousel as one Page post with all the photos and the caption without the @handles line.

- **Switch:** repo variable `FB_POSTING_ENABLED` exactly `true` (and the Instagram run must be live). Off otherwise.
- **Secrets:** `FB_PAGE_ID`; `FB_PAGE_TOKEN` is optional (falls back to `IG_PAGE_TOKEN`). The token needs
  `pages_manage_posts` and `pages_read_engagement` on the Page.
- **Never fails the run:** a Facebook error is a warning; Instagram has already gone out. `social/posted.json`
  records `fb-story:<date>` / `fb-carousel:<Monday>` so Facebook is never posted twice.
- A day when Facebook failed is not retried; the next day's post goes out as normal.

## TikTok drafts (weekly carousel only)

After Instagram (and Facebook), the carousel images go to TikTok as a **draft** photo post (`MEDIA_UPLOAD`): it lands in
the GigRadar TikTok account's inbox and you tap Post in the app. Nothing is published directly.

- **Switch:** repo variable `TIKTOK_UPLOAD_ENABLED` exactly `true` (and the Instagram run must be live). Off otherwise.
- **Secrets:** `TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET`, `TIKTOK_REFRESH_TOKEN` (made by the sign-in below) and
  `TIKTOK_SECRET_WRITER`: a fine-grained GitHub token for this repo only, permission "Secrets: Read and write".
- **Why the writer:** TikTok gives a new refresh token on every refresh and the old one stops working at once. Each run
  saves the new one into `TIKTOK_REFRESH_TOKEN` (`gh secret set`, token on stdin). The workflow's own token cannot
  write secrets. Without `TIKTOK_SECRET_WRITER` the step does not start, so nothing is used up.
- **Never fails the run:** a TikTok error is a warning; Instagram has already gone out. `social/posted.json` records
  `tt-carousel:<Monday>` (publish_id and status) once TikTok has taken the upload, so it is never sent twice.
- **Images:** TikTok pulls them from `https://gigradar-ie.github.io/gigradar-social/`, which must be a verified URL prefix
  in the developer portal (URL properties). The signature file sits at the root of this repo.
- **Sign-in (once, and again if a warning says the refresh token no longer works):** `node bin/tiktok-auth.js` on your own
  computer, signed in to `gh`. Open the address it prints, approve, paste the address you land on
  (`https://gigradar.ie/tiktok-callback?code=...`, a "not found" page) and the client secret (hidden). It saves the refresh
  token to the secret and prints no token.

## What goes on an image

- Skipped: genres theatre, comedy, panto; status cancelled, postponed, offsale (sold out or off sale). Rescheduled gigs and rows
  without a status are kept.
- Up to 8 gigs a night, sorted by time, with a fair mix of venues (one per venue before any venue gets a second;
  the venue order changes from night to night).
- Image folders older than 14 days are deleted on each run.
- At most 10 carousel slides. The tip slide is never dropped; a night slide would go first (a full week is only
  9 slides: cover, 7 nights, tip).

## Tips

`social/tips.json` holds one-line tips (about 70 characters at most). Each carousel's last slide shows one, picked by
the ISO week number of the covered Monday modulo the number of tips, so they rotate in order with no stored state.
Adding or removing a tip shifts the rotation. If the file is missing, empty or not valid JSON, the carousel goes out
without a tip slide.

## Handles and tags

`social/handles.json` maps act and venue names (exactly as in gigs.json; venue without ", Dublin") to **verified**
Instagram handles. Never add a guessed handle. Handles go in the carousel caption and as tags on the carousel slides
(not on Stories). A handle Instagram refuses as a tag is dropped from that slide with a warning in the run.

## Local

```
npm ci && npx playwright install chromium
npm test
node bin/story.js --local                     # render only, into social/<today>/
node bin/carousel.js --local --date 2026-12-19     # a Saturday: renders 21-27 Dec
node bin/story.js --local --gigs path/to/gigs.json
```

Fonts: Barlow and Barlow Condensed (SIL Open Font License, see `fonts/`).
