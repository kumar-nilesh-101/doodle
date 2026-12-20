### Estimates
- 10M connections ÷ ~100k per gateway ≈ 100 gateways (run ~150).
- 50k msg/s × 3 recipients ≈ 150k deliveries/s at peak.
- Storage: ~1.7B msgs/day × 200 B ≈ 350 GB/day → ~10 TB for 30 days (×3 replicas).

### Design
1. **Gateways** hold WebSocket connections and are otherwise stateless. On connect they write `user → gateway` to a session registry (Redis, TTL refreshed by heartbeats).
2. **Send:** client → gateway → chat service. The chat service assigns the next sequence number for the conversation, writes the message to the history store, then acks the sender (`client_msg_id` makes retries idempotent).
3. **Fan-out:** the chat service looks up members, finds online ones in the registry, and forwards to their gateways. Offline members go onto a push queue.
4. **Push workers** drain the queue, call the provider with retries and backoff, and drop to a dead-letter queue after N attempts.
5. **History store:** Cassandra-style wide rows, partition key `conversation_id`, clustering key `seq DESC`, TTL 30 days.

### Deep dives
- **Reconnect:** client sends `{conversation: last_seq}`; the server returns messages after it.
- **Gateway death:** clients reconnect to another gateway; registry entries expire; catch-up fills the gap.
- **Large groups:** above a threshold, switch to fan-out on read (members pull from the conversation) instead of pushing to each.
