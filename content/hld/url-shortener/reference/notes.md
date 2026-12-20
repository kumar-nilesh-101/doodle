### Requirements and estimates
- Writes ≈ 580/s average, 1.5k/s peak. Reads 150k/s peak.
- Storage: 50M × 500 B ≈ 25 GB/day ≈ 9 TB/year, kept forever → plan for ~100 TB over a decade.
- Codes: base62, 7 characters → 3.5 × 10¹² codes.

### API
- `POST /links {url}` → `{code}`
- `GET /{code}` → `302 Location: <url>`
- `GET /links/{code}/stats` → per-day click counts

### Design
1. **Code generation.** Each API instance leases a block of 1,000 IDs from a small, strongly consistent counter store, and base62-encodes them. No collisions, no per-request coordination; a crashed instance just wastes its block.
2. **Storage.** A key-value store (e.g. DynamoDB/Cassandra) keyed by `code`, replicated ×3. The workload is pure point lookups.
3. **Redirect path.** CDN → load balancer → stateless redirect service → in-memory cache (LRU, ~tens of GB covers the hot set) → KV store on a miss.
4. **Clicks.** The redirect service appends `{code, ts}` to a log (Kafka/Kinesis). A stream aggregator rolls up per-minute counts into a time-series table. Losing a few events is acceptable, so no synchronous write.

### Deep dives
- **Hot keys:** replicate the hottest entries to every cache node, or let the CDN cache the redirect for a few seconds (keep it a 302 with a short `Cache-Control`).
- **301 vs 302:** 302 keeps every click visible to analytics; 301 saves load but hides repeat clicks.
- **Availability:** the read path survives a shard outage from cache for hot links; replicas cover the rest.
