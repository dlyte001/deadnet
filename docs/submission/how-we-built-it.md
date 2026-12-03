# How we built it

The project uses a TypeScript npm-workspace monorepo: shared pure algorithms/schema validation, an Express/Socket.IO backend with better-sqlite3, and a React/Vite/Tailwind frontend with IndexedDB and React Flow.

Kiro produced the requirements, architecture/design, task plan, steering, hook configuration, project initialization, shared algorithms/property tests, complete backend and an incomplete frontend draft. The owner reports credits were exhausted during Phase 4. Codex inspected and archived that draft, then completed frontend persistence/communication, live topology, isolated simulation, integration verification and deployment preparation. The original Kiro evidence remains tracked; no undocumented session or hook execution is claimed.

Vitest and fast-check test shared invariants, backend authorization/transactions, persistence engines and components. Chrome acceptance runs use the built Express app, real browser storage/sockets and isolated SQLite files. Separate owner-reported Fedora/phone messaging confirms the narrower physical LAN flow.

Hosted preparation adds explicit origin/proxy trust, invitations, limits and security headers. The architecture remains one long-running Node process with SQLite: durable local files in LAN mode and explicitly temporary files for the $0 Render Free demonstration. Rejected hosted identities stop retrying and can re-register with an invitation after resets. The owner deployed the public service at https://deadnet-6tzb.onrender.com. Runtime evidence identified a required exact loopback proxy allowance alongside the existing 10/8 ingress range; public HTTPS, invitation/authentication and WSS messaging have been verified. The final revision retires production diagnostic logging.
