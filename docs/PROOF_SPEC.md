# Spec: real results from client dashboards (SME Experts)

## Problem
Visitors are asked to trust an agency, but the site's only numbers are an "Example" report. A business owner wants to see numbers that came from a real account, from a tool they recognise (Google, Meta), before they share a brief.

## What we have (research synthesis, 12 screenshots, client smeexperts.in)
| Source | Period | Verified numbers |
|---|---|---|
| Meta Ads Manager | 17 Oct – 15 Nov 2026 (30 days) | 22 campaigns, ₹1,32,595.80 spent. Top 8 campaigns: 7,038 form leads; cost per lead ₹5.91 – ₹24.38 (₹13.24 average across those 8) |
| Website forms (Elementor) | all time to 25 Nov 2026 | 3,524 enquiries submitted on smeexperts.in |
| Google Analytics 4 | 27 Aug – 24 Nov 2026 (90 days) | 12k active users (+24.0%), 62k events (+23.5%), avg session 1m 42s (+11.4%); organic search sessions 2.8k (+38.5%) |
| Google Search Console | 24 Jun – 31 Oct 2026 (three back-to-back ranges) | 2,857 clicks, 115.8k impressions; October average position 7.4 |
| Search Console, AI features | last 6 months | 17.7k impressions inside Google's AI answers; one page alone 5,021 |
| Pretty Links | all time | tracked link clicks (meaning of "WPC" link unconfirmed), not used |

Findings:
1. **The lead numbers are the strongest proof** (high confidence): cost per lead and lead volume are what our buyers pay for.
2. **Google + AI-answer visibility** backs our SEO / AIO services (high confidence).
3. **Growth percentages** are vs. the previous 90 days and come straight from GA4 (medium: GA's own comparison).
4. Raw screenshots carry personal data (partial names in form entries, account names); they must be cleaned before publishing.

## Goals
- A visitor sees real numbers with source + date range in under 5 seconds on the home page.
- Every number on the site can be checked against a cleaned screenshot (one click).
- More briefs from `/start` (measure: start-page visits from /work#results).

## Non-goals
- Live dashboard data (needs API keys and the client's accounts).
- Results for other clients (add later with the same data shape).
- Charts redrawn from guessed data: we only show numbers we can read in the screenshots.

## Requirements
**P0**
- `/work#results`: case study "SME Experts" with 4 headline numbers, each labelled with tool + date range, and a gallery of cleaned screenshots that open full-size.
- Home page: compact "Real results" band (3–4 numbers) linking to `/work#results`; the old "Example" report stays as an explainer.
- Screenshots: cropped, personal data painted out, EXIF stripped, ≤ 250 KB each, `loading="lazy"`.
- Works with keyboard (Esc closes the viewer), screen readers (alt text states the numbers), reduced motion, phones.
**P1**: numbers count up once when scrolled into view (off for reduced motion).
**P2**: more clients via `RT.proof` in `content.js`.

## Open questions
- Client's written OK to show their name and numbers (**stakeholder, blocking for public launch**).
- What is the "WPC" short link? (stakeholder)
