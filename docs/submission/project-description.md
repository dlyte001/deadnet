# DEADNET

**When the world goes offline, humanity stays connected.**

Category: **Frankenstein** · Kiroween 2026.

DEADNET combines local-network communication, durable offline-first messaging, emergency coordination and interactive network resilience simulation in a dark command-centre interface. A reachable local Node.js server serves the application, routes messages and stores SQLite history without requiring internet services. Browsers persist history and outgoing work in IndexedDB so an already-open application can queue during server interruptions and recover after reconnection.

Channels, private DMs, delivery receipts and four SOS levels support coordination. Explicit human SOS acknowledgement is separate from automatic device delivery. The live map displays authenticated client-to-server sessions. A separate six-node simulator uses BFS to demonstrate normal routing, a failed relay and a partition; it does not implement a physical mesh.

Kiro supplied specifications, planning, steering, hook configuration, initialization, shared logic/tests, backend and a partial frontend. After Kiro credits ran out, Codex continued the preserved work. Attribution and evidence are linked in `docs/kiro-usage.md`.

The owner confirmed Fedora–smartphone direct messaging without internet and a 1/1 device receipt. Automated production-browser tests cover additional recovery/SOS/security flows; these are not misrepresented as physical tests. The prototype does not contact emergency services, guarantee delivery or provide E2EE. The public demo at https://deadnet-6tzb.onrender.com has passed actual HTTPS, invitation/authentication and WSS messaging checks. Source: https://github.com/dlyte001/deadnet. Final video and submission remain outstanding. The hosted demo uses temporary SQLite and can lose identities/history on sleep or restart; durable LAN mode remains the intended deployment.
