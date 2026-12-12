# GigRadar social

Instagram posts for @gigradar.ie, made from the public gig list
(`https://gigradar-ie.github.io/gigradar-data/gigs.json`). Nothing here touches the website.

| Workflow | When (Dublin time) | What |
|---|---|---|
| Nightly Story | every day 17:15 | "Tonight in Dublin", 6 to 8 gigs; none if fewer than 3 |
| Weekly carousel | Monday 09:15 | cover + one slide per night to Sunday |
| Tests | each push | `npm test` |

Each workflow has two crons (summer and winter time); the script goes ahead only inside its Dublin-time window
(Story 17:00–20:59, carousel Monday 09:00–13:59), and `social/posted.json` plus a check of the account itself stop a
second post on the same day.

## Dry run and the switch

- **Dry run (default):** renders the images, commits them to `social/YYYY-MM-DD/`, waits until GitHub Pages serves
  them, and lists in the run summary what it would post. No publishing call is made.
- **Posting:** only when the repo variable `IG_POSTING_ENABLED` is exactly `true`. A manual run with `dry_run`
  ticked never posts. To stop posting, delete the variable or set it to anything else.
- Secrets: `IG_PAGE_TOKEN`, `IG_USER_ID`. They are never printed.

## What goes on an image

- Skipped: genres theatre, comedy, panto; status cancelled, rescheduled, offsale. Rows without a status are kept.
- Up to 8 gigs a night, sorted by time, with a fair mix of venues (one per venue before any venue gets a second;
  the venue order changes from night to night).
- Image folders older than 14 days are deleted on each run.

## Handles and tags

`social/handles.json` maps act and venue names (exactly as in gigs.json; venue without ", Dublin") to **verified**
Instagram handles. Never add a guessed handle. Handles go in the carousel caption and as tags on the carousel slides
(not on Stories). A handle Instagram refuses as a tag is dropped from that slide with a warning in the run.

## Local

```
npm ci && npx playwright install chromium
npm test
node bin/story.js --local                     # render only, into social/<today>/
node bin/carousel.js --local --date 2026-12-14
node bin/story.js --local --gigs path/to/gigs.json
```

Fonts: Barlow and Barlow Condensed (SIL Open Font License, see `fonts/`).
