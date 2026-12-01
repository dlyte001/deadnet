---
inclusion: always
---

# DEADNET Technology Stack

- **Runtime:** Node.js 22 (`.nvmrc`), npm 10 workspaces, single root
  `package-lock.json`.
- **Monorepo:** `packages/shared` (pure domain logic), `packages/backend`,
  `packages/frontend`.
- **Frontend:** React 18, TypeScript, Vite, Tailwind CSS, Lucide React,
  React Flow (Phase 5).
- **Backend:** Node.js 22, Express, Socket.IO.
- **Persistence:** SQLite (server, via better-sqlite3), IndexedDB (client,
  via idb).
- **Validation:** Zod schemas in `@deadnet/shared`, used by both backend
  and frontend.
- **Testing:** Vitest (single-run mode) + fast-check property-based tests.

## Conventions

- TypeScript strict mode, ES2022, `moduleResolution: bundler`.
- Shared code must stay pure (no I/O, DOM, or network) so property-based
  tests can exercise it.
- Dependencies must be lightweight and justifiable; never add a dependency
  that blocks core offline functionality.
- Frontend proxying in development: `/api` and `/socket.io` (WebSocket)
  proxied to the backend port.
