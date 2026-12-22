# Song Bong — Jerome Baker × Kottonmouth Kings (partner site)

One site at **kmk.cannacrypted.com** (GitHub Pages, see `CNAME`), three surfaces:

| Path | Who | What |
| --- | --- | --- |
| `/` | Public | Test landing page: pitch, first drop, waitlist |
| `/progress/` | People on the partner list | Shared checklist. Anyone with a key ticks items; each tick records who and when |
| `/internal/` | People on the team list | Launch tracker, the agreement draft, and the switch that releases the draft to the partner view |

Purpose: start testing demand and tracking before the glass, artwork and agreement are final.

## What is and is not in this repo

This repo is public. It holds the static shell and the service code, and **no gated data**:
the checklist, tracker and agreement live as JSON in a private bucket and reach the browser
only after the data service accepts a key. `content/` (the source files) and the keys are
never committed; `.gitignore` covers them.

```
GitHub Pages (this repo, public)           Cloud Run: kmk-song-bong (project jbd-glass, us-east1)
  index.html          landing              server/main.py, X-Key header on every route
  progress/, internal/  empty shells  ──►   partner key: /shared, /agreement once released
  js/app.js           draws what the        team key:    everything, plus /internal/*
                      service returns       no key or a wrong key: empty 401
                                            POST /waitlist takes no key and only writes
                                                  │
                                            gs://jbd-glass-kmk-song-bong  (private)
                                              shared.json  internal.json  agreement.json  settings.json  leads.json
```

Sign-in (Dec 22, 2026): no keys to type. Each gated page has one box for an email or phone number.
The service checks it against two lists held in its env vars, never in this repo: `PARTNER_ALLOW` opens `/progress/`
straight away; `TEAM_ALLOW` opens `/internal/` through a link emailed to that address. Every try is logged and shown on
`/internal/`. The two vault keys still work as an `X-Key` header for scripts.

CORS on the service allows `https://kmk.cannacrypted.com` only. Both keys are in the
credential vault (`kmk-song-bong-partner`, `kmk-song-bong-team`) and set as Cloud Run env vars.

### Data and service ops

```bash
# build the bucket JSON from the local content/ files (never committed)
python tools/seed.py
# load it; objects already in the bucket are left alone so live ticks are not wiped
python tools/seed.py --upload jbd-glass-kmk-song-bong
# replace one document on purpose, e.g. a new agreement draft
python tools/seed.py --upload jbd-glass-kmk-song-bong --force agreement.json

# redeploy the service after editing server/ (env vars carry over)
cd server && gcloud run deploy kmk-song-bong --source . --project jbd-glass --region us-east1 \
  --account david@canismajorpartners.com --allow-unauthenticated

# rotate a key: save the new one in the vault, then
gcloud run services update kmk-song-bong --project jbd-glass --region us-east1 --update-env-vars PARTNER_KEY=<new>
```

`/progress/` and `/internal/` send a GA4 page view and nothing else.

**Status: test.** `noindex` meta and `robots.txt` keep it out of search. Remove both at launch.

## What's on it

- No age gate (removed Dec 22, 2026). The waitlist form still asks people to confirm they are 21 or older.
- Song Bong pitch, how it works (scan, scratch, unlock).
- The first drop: pipe $49.99, 10" Skeeter-style beaker $149.99, membership $49.99 a year.
- Waitlist form.

No product photos yet: designs aren't final. No unit counts in the copy, on purpose.
Kottonmouth Kings is set in plain type until they send their own logo files. Don't redraw their mark.

## Tracking

GA4, same loader pattern as jeromebaker.com (`js/analytics.js` there): skipped for Global Privacy Control and Do Not Track.
Property `G-0XBD57ESG6`; filter by hostname `kmk.cannacrypted.com`. Change `GA_ID` at the top of the script in `index.html` to use a separate property.

Events, all with `campaign: song-bong-kmk`:

| Event | When |
| --- | --- |
| `cta_hero` / `cta_how` | Hero buttons |
| `section_view` (`section`: how, pieces, list) | Section 40% in view, once each |
| `vault_clip_play` | The 30-second California Burning clip was played (added Dec 22, 2026) |
| `cta_vault` | "Get on the list" in the backstage band |
| `waitlist_start` | First focus in the form |
| `waitlist_submit` (`interest`: pipe, beaker, membership, all) | Lead saved |
| `waitlist_error` | Lead post failed |

## Waitlist

Standalone: the form posts JSON to this site's own service, `POST /waitlist` on Cloud Run `kmk-song-bong`. Nothing goes to the Jerome Baker app.
Fields: `name`, `email`, `interest`, `age_confirmed`, `lead_type: b2c`, `subject: Song Bong waitlist`, `campaign: song-bong-kmk`, `source_page`, `referrer`, `utm_*`, `submitted_at`.

Each inquiry is saved to `leads.json` in the private bucket first, then emailed to the address in the service's `LEAD_TO` env var (reply-to is the person who wrote). The list shows on `/internal/` under Waitlist, team key only.

## Deploy

GitHub Pages from `main`, root. DNS: `CNAME` record `kmk` → `zelidav.github.io`.

## Brand

Styled on the Jerome Baker site template (`jerome-baker-site`): kit tokens JB Blue #2A3B8E, JB Red #DA2342, JB Yellow #FFF100, teal #05B48F, Montserrat 900, JetBrains Mono labels, ink rules and hard offset shadows. One stylesheet, `css/kmk.css`.
`assets/jb-logo.svg` is the standard script logo (blue ink, light grounds only), copied from `jerome-baker-site/assets/img/jb-crossed.svg`.

## Mama Cobra's sales page (`/mama-cobra/`, added Dec 22, 2026)

A mockup of the consumer sales page, hosted by Mama Cobra from the Jerome Baker crew. Open, not indexed, with a banner saying
nothing is for sale; the cart buttons go to the waitlist. Its six silent video loops and product shots are not in this repo.
They sit in the bucket as `pub-<name>` and the service hands them out at `/pub/<name>` with no key. To take one down, remove
that object from the bucket. Page view only; no other events.
