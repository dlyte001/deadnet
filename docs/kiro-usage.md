# Genuine Kiro development and Codex continuation

DEADNET's Kiroween category is **Frankenstein**. The project combines local-network messaging, persistent offline-first recovery, emergency coordination and an isolated resilience simulation. Kiro was used for specification-led development; the repository preserves that evidence.

## Preserved Kiro assets

- [Requirements](../.kiro/specs/deadnet/requirements.md): user-facing requirements, safety framing and acceptance properties.
- [Design](../.kiro/specs/deadnet/design.md): workspace architecture, data model, event contracts, algorithms and verification strategy.
- [Tasks](../.kiro/specs/deadnet/tasks.md): implementation order/checkpoints. Later completion markers and continuation notes are explicitly attributed to Codex.
- [Steering](../.kiro/steering): product context, project structure and technology conventions.
- [Agent hook](../.kiro/hooks/test-on-save.json): a `PostFileSave` configuration matching TypeScript source and requesting `npm test -- --run`.

The hook file proves configuration exists; it does **not** prove a particular execution occurred. No Kiro session transcript, screenshot or hook run has been invented.

## Repository-supported timeline

| Commit/evidence | Attribution and scope |
| --- | --- |
| `0abb723` | Initial monorepo scaffold, tooling, scripts, license and Kiro assets; Phase 1 work reported as performed with Kiro. |
| `55a3972` | Phase 1 specification/checkpoint completion record. |
| `ce098af` | Shared algorithms, validation, authorization, BFS, deduplication, sync/cursors and property-based tests. |
| `a1ea674` | Complete Express/Socket.IO/SQLite backend. The owner reports Phases 1–3 were completed and verified with Kiro. |
| Incoming frontend archive | Partial frontend, persistence and design-system drafts left uncommitted when Kiro credits were exhausted during Phase 4. |
| `1d22c53` | Codex completed the draft frontend and verified Checkpoint 23; 185 tests. |
| `6763fd8` | Codex live topology and local simulator through Checkpoint 26; 213 tests. |
| `dd1a448` | Codex integration/reliability verification through Checkpoint 28; 223 tests plus production-browser evidence. |
| Phase 7 preparation commit | Codex deployment security, documentation and submission drafts; external publication/deployment still requires owner approval. |

The owner reported 155 passing tests before the partial Phase 4 continuation. Codex independently reran that baseline with local server permissions. Exact Kiro session boundaries cannot be reconstructed from Git alone; there is no preserved transcript identifying Kiro's last tool call. Attribution combines the owner's account and the actual repository boundary rather than claiming undocumented IDE activity.

## Handoff archive

[kiro-phase4-incoming.tar.gz](evidence/kiro-phase4-incoming.tar.gz) retains the original incoming frontend draft, dependency manifests/lockfile and task plan. SHA-256: `5f9bad34f53859534f4a5f5f4101d48ea3ea77f37e285bfe36c2abf0926790fa`. Inspect it in a separate directory, never extract over the current working tree. [The transition report](phase4-codex-transition.md) explains what was complete, partial and pending, the failing initial frontend baseline, contract corrections and verification.

Kiro made substantial requirements, architecture, planning, core algorithm, test and backend contributions, plus the initial frontend. Codex continued after credit exhaustion, retained the visual direction and repaired/completed the draft. Neither tool is credited for the other's verified work. Historical reports remain historical evidence even when later implementation resolves their listed limitations.
