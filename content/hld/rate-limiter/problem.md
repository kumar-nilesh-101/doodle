---
id: rate-limiter
title: API Rate Limiter
aka: [Gateway throttling, Stripe rate limits]
difficulty: easy
minutes: 35
tags: [counters, low-latency, distributed-state]
summary: Limit how many requests each client may make across a fleet of API servers, adding almost no latency.
asks:
  - Enforce per-client limits like 100 requests/minute across all servers
  - Add under 5 ms to each request
  - Keep working when the limiter's store is slow or down
  - Different limits per plan and per endpoint
---
Design a rate limiter that sits in front of a public API served by hundreds of servers.

### Functional requirements
- **Limit requests per client** (by API key), e.g. 100 requests per minute, across every server.
- **Rules per plan and endpoint:** free and paid plans have different limits; some endpoints have their own.
- **Tell the client** when they are limited (HTTP 429 with a `Retry-After`) and how much quota is left.
- Rules can change without redeploying.

### Scale
- 500,000 requests/s at peak across 300 API servers.
- 20 million active API keys.

### Targets
- The check adds p99 ≤ 5 ms.
- A limiter outage must not take the API down.

### Out of scope
DDoS protection at the network layer, billing.
