# GigRadar social

Instagram posts for @gigradar.ie, made from the public gig list
(`https://gigradar-ie.github.io/gigradar-data/gigs.json`). Nothing here touches the website.

| Workflow | When (Dublin time) | What |
|---|---|---|
| Nightly Story | every day about 08:07 | tonight's gigs under a headline picked daily from `social/hooks.json` (never the same two days running; "Tonight in Dublin" if the file is missing or broken), 6 to 8 gigs; none if fewer than 3, or if today's gig list is not out yet |
| Weekly carousel | Saturday 10:15 | the FOLLOWING Monday to Sunday: cover, one slide per night with gigs, then a tip slide |
| Tests | each push | `npm test` |

Each workflow has crons for summer and winter time, plus backup crons in case GitHub skips or delays a scheduled run
(Story tries at 08:07, 08:23, 08:41 and 08:53, off the busy :00/:30 minutes; carousel backups at 10:45, 11:15, 12:15 and 13:15). A scheduled run goes ahead only inside its
Dublin-time window (Story 08:00–08:59, carousel Saturday 10:15–15:59); manual runs skip the window. `social/posted.json`
stops a second post: the Story is keyed by its date (`story:2026-12-14`), the carousel by the Monday it covers
(`carousel:2026-12-21`), so a backup or a manual re-run in the same week stops. A live run also checks the account
itself for a post of that kind on the run date.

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

## What goes on an image

- Skipped: genres theatre, comedy, panto; status cancelled, rescheduled, offsale. Rows without a status are kept.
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
