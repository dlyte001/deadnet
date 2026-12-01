# DEADNET

**When the world goes offline, humanity stays connected.**

DEADNET is an offline-first emergency communication platform for the Kiroween
2026 hackathon (Frankenstein category). It enables communities to exchange
messages and emergency alerts over a local network when internet connectivity
is unavailable.

> **Warning:** DEADNET is an experimental prototype. It is **not** a certified
> emergency communication system and must not be relied on for life-safety
> communications.

## Status

- [x] Phase 1 - Project initialization (scaffold, tooling, scripts)
- [ ] Phase 2 - Shared core (types, validation, routing, sync logic)
- [ ] Phase 3 - Backend (Express, Socket.IO, SQLite)
- [ ] Phase 4 - Frontend (command-centre UI)
- [ ] Phase 5 - Network intelligence (map, simulator)
- [ ] Phase 6 - Integration and verification
- [ ] Phase 7 - Deployment and documentation

## Requirements

- Node.js 22 (see `.nvmrc`)
- npm 10

## Local development

```bash
npm ci        # reproducible install
npm run dev:backend   # backend on http://localhost:4000
npm run dev:frontend  # Vite dev server on http://localhost:5173
```

- Backend health: `GET http://localhost:4000/api/health`
- The Vite dev server proxies `/api` and `/socket.io` (WebSocket) to the backend.

## Scripts

| Script | Purpose |
| --- | --- |
| `npm run build` | Build all packages |
| `npm test` | Run the test suite (Vitest, single run) |
| `npm run typecheck` | Type-check all packages |
| `npm run lint` | ESLint across the monorepo |
| `npm start` | Run the production backend (serves the built frontend) |

## License

MIT - see [LICENSE](LICENSE).
