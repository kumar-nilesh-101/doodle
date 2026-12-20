### Algorithm
Token bucket per `(api_key, rule)`: stores `tokens` and `last_refill`. Refill lazily on each check: `tokens = min(cap, tokens + rate × elapsed)`. Allows short bursts up to `cap` and a steady `rate`. A sliding-window counter is an equally good answer.

### Design
1. **Gateway middleware** runs the check before routing. Rules (`plan × endpoint → rate, cap`) are cached in memory and refreshed from a config service every few seconds.
2. **Counter store:** Redis cluster sharded by API key. The check is a single Lua script (refill + take + return remaining), so it is atomic and one round trip.
3. **Response:** `429 Too Many Requests` with `Retry-After`, plus `X-RateLimit-Limit/Remaining/Reset` on every response.
4. **Failure:** if Redis times out (> 2 ms budget), fail open and record a metric; optionally fall back to a coarse local limit per server (`global / servers`).

### Estimates
- 500k checks/s ÷ ~100k ops/s per Redis shard → ~5–10 shards with replicas.
- 20M keys × ~50 B ≈ 1 GB.

### Deep dives
- **Hot keys:** a single huge customer can be pre-split into N sub-buckets, or counted locally and synced every 100 ms.
- **Multi-region:** enforce per region by default; for a global limit, sync counts asynchronously and accept small overshoot.
