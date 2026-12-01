---
inclusion: always
---

# DEADNET Project Structure

```
deadnet/
├── .kiro/
│   ├── hooks/            # Agent hooks (JSON)
│   ├── specs/deadnet/    # Spec documents: requirements, design, tasks
│   └── steering/         # Always-on context documents
├── packages/
│   ├── shared/           # @deadnet/shared — pure types, schemas, logic
│   ├── backend/          # @deadnet/backend — Express + Socket.IO + SQLite
│   └── frontend/         # @deadnet/frontend — React + Vite + Tailwind
├── scripts/              # Utility scripts
├── package.json          # npm workspaces root
├── tsconfig.base.json    # Shared TypeScript compiler options
├── vitest.config.ts      # Root test runner configuration
└── eslint.config.mjs     # Flat ESLint config
```

## Rules

- The root `package-lock.json` and the entire `.kiro` directory are
  tracked by Git. `node_modules`, `.env`, local databases and build
  artifacts are ignored.
- Backend dist must never contain test code.
- New domain logic goes in `@deadnet/shared` with property tests.
