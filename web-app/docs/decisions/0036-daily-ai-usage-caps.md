# 0036. Daily AI usage is capped per user, per network and in total

Date: 28 December 2026. Status: accepted.

## Decision

The AI API counts the characters it sends to models, context included; one AI OCR page counts as 10,000. Each call adds to three daily totals in the D1 table `quota_usage` and is refused, before any model is called, when one would pass its cap:

- one user (hashed app ID): 1,200,000, about 50 dense pages with context and AI OCR;
- one network (IPv4 address or IPv6 /64): 12,000,000, ten users' worth;
- everyone together: 60,000,000, set by `AI_DAILY_UNITS_GLOBAL`.

The network is stored only as a keyed hash that changes every day. Rows are deleted after 8 days.

Reserving a document and its pages is now one D1 transaction, so a refused request uses none of the allowance.

## Why

- Android sessions need no proof of a real app, so a caller could invent an app ID per request and never reach the document and page limits.
- Repeat calls for a page already counted were free, so one page could be sent without end.
- Nothing limited the total bill.

## Rejected

- Play Integrity for Android sessions: the stronger check, but it needs a native build and Play Console setup. Worth revisiting once there are usage numbers.
- A tight cap per address: mobile carriers put many people behind one address.

## Consequences

- About five networks at their cap use up the total, and AI then stops for everyone until midnight UTC. That is preferred to an open-ended bill.
- A refused call on the user or network cap answers `QUOTA_EXHAUSTED`; on the total, `FEATURE_DISABLED`. Both apps already handle these codes.
- Migration `0004` must be applied before the code is deployed.
