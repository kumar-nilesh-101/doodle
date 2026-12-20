---
id: chat
title: Chat / Messaging
aka: [WhatsApp, Messenger, Slack DMs]
difficulty: medium
minutes: 45
tags: [realtime, websockets, fan-out, ordering, push]
summary: One-to-one and group messaging for 10M concurrent users, with real-time delivery, push for offline users and history.
asks:
  - Deliver messages in real time to online recipients
  - Push notifications for offline recipients through a flaky provider
  - Load history in order; senders always see their own messages
  - 10M concurrent connections, 50k messages/s at peak
---
Design the backend for a mobile and web messaging app with one-to-one and group conversations.

### Functional requirements
- **Send a message** to a conversation (on average 3 recipients). Online recipients must see it in real time.
- **Offline recipients** get a mobile push notification through a third-party push provider that is sometimes slow or down.
- **History.** Opening a conversation loads its recent messages in order. A sender must always see their own message after sending it.
- Messages are kept on the server for 30 days.

### Scale
- 10 million users connected at the same time.
- 50,000 messages/s at peak (20,000 on average).
- 30,000 history loads/s at peak.

### Targets
- Delivery p99 ≤ 300 ms to online recipients, history p99 ≤ 200 ms.
- 99.99% availability for sending.

### Out of scope
End-to-end encryption, media attachments, read receipts, typing indicators.
