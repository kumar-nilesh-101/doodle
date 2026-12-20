---
id: url-shortener
title: URL Shortener
aka: [Bitly, TinyURL]
difficulty: easy
minutes: 35
tags: [caching, id-generation, read-heavy, analytics]
summary: Turn long URLs into short links and redirect at very high read volume, with click counts per link.
asks:
  - Create a short link; codes are unique and never reused
  - Redirect fast at 150k requests/s, p99 under 80 ms
  - Count clicks per link (a few minutes of lag is fine)
  - Size storage for 50M new links a day, kept forever
---
Design a service that turns long URLs into short links (like `sho.rt/aZ3kP9q`) and redirects anyone who opens a short link to the original URL.

### Functional requirements
- **Create a short link.** A creator submits a long URL and gets back a unique short code. Codes never change and are never reused.
- **Redirect.** Opening a short link returns an HTTP redirect to the long URL.
- **Click analytics.** Every redirect is counted. Creators can view per-link click counts. Counts can lag by a few minutes and may drop a few clicks.

### Scale
- 50 million new links per day (peak 1,500/s).
- Reads outnumber writes 100:1: about 58k redirects/s on average, **150k/s at peak**.
- Popularity is heavily skewed: a small fraction of links gets most of the clicks.
- Links are kept forever. Click events are kept for one year.

### Targets
- Redirect p99 ≤ 80 ms, create p99 ≤ 300 ms, stats p99 ≤ 1 s.
- 99.95% availability.

### Out of scope
Custom aliases, link expiry, user accounts and abuse detection.
