# Phase 5 — Network Intelligence, Checkpoint 26

December 3, 2026 (Africa/Lagos). Scope: Tasks 24–26 only. Baseline: approved Phase 4 commit `1d22c53`, clean working tree. All earlier Kiro specifications, steering, hooks, archived source and Phase 4 verification evidence are preserved. Emergency Intelligence remains its Phase 8 placeholder; no later phase was implemented.

## Completed functionality

**Task 24: live Network Map.** React Flow renders one central DEADNET server and one node for each genuinely connected device returned by the authenticated presence API. Every real link runs between a client and the server. Authenticated first-connect/last-disconnect events update frontend state immediately; API refreshes reconcile it. A revision guard rejects snapshots superseded by a later event. Offline or failed/unverified presence is hidden rather than presented as live. The page includes connected-device count, server connectivity, deployment mode, short identifiers, status indicators, inspection by node or selector, zoom/pan/fit controls, and loading/empty/error/disconnected states.

The map distinguishes the selected backend address from a discoverable LAN address. It never advertises localhost or a wildcard as a shareable IP. When no suitable configured address is available it gives LAN host/IP/port instructions, accepts an explicitly configured sharing address, and labels reachability unverified. Copy uses the Clipboard API when available, with selectable text and visible fallback instructions on plain-HTTP origins.

**Tasks 25.1–25.3: Survival Simulator.** A separate in-memory graph starts with six simulated nodes and eight redundant links. Controls add/remove nodes and links, select source/destination, disable/restore individual nodes, move nodes, reset the graph, and send a simulated message. Connections can also be drawn between handles and selected links removed with Delete. The existing Shared `computeRoute` BFS computes the shortest available path. Alternative routes are calculated with bounded BFS calls after excluding a selected-path link; no exhaustive traversal was added.

Scenario buttons demonstrate normal routing, relay failure with an alternative route, and a partition. Simulated packets move along SVG edge paths with a 600 ms illustrative delay per hop; reduced-motion mode delivers the local simulation instantly. Failures replan a message from its current simulated relay, or record it as undeliverable if that relay/destination becomes unavailable. A quick-send route/outcome strip is visible above the graph; a custom payload form and detailed log appear below.

Metrics derive from the graph and actual local simulation outcomes: total/active/disabled nodes, active links, route, hops, delivery outcome, successful sends and unsuccessful sends. “Disconnected” explicitly means disabled simulated nodes. There are no signal-strength, latency or physical performance measurements. Scenario changes retain transmission counters; explicit Reset restores the graph/endpoints and clears counters. Logs retain the latest 80 numbered simulation events. The editing limit is 24 virtual nodes to keep the demonstration responsive.

The simulator page never imports the application store, socket, REST, outbox, database or SOS modules. Simulation state and transmission types are separate from real `Message` types. All graph elements, route/metric/log sections and payloads are labeled simulated. The live map uses green solid links; simulation uses orange/dashed virtual links and red failures. Both preserve the approved palette and prototype framing.

## Created and modified files

Created:

- `packages/shared/src/logic/simulation.ts`: pure simulation state/actions, graph filtering, existing-BFS integration, bounded alternatives, delivery stepping and event log.
- `packages/shared/src/__tests__/simulation.test.ts`: 11 simulation tests, including 100 generated edit sequences.
- `packages/frontend/src/lib/topology.ts`: authenticated presence presentation, server-only edges and honest address resolution.
- `packages/frontend/src/components/network/GraphElements.tsx`: custom node/edge renderers, packet playback, measured node preservation, automatic fitting, graph controls and reduced-motion handling.
- `packages/frontend/src/pages/NetworkMap.tsx` and `SurvivalSimulator.tsx`: complete Phase 5 pages.
- `packages/frontend/src/__tests__/topology.test.ts`, `network-pages.test.tsx`, and `browser-api.setup.ts`: model/UI tests and jsdom browser API shims.
- `scripts/verify-phase5-browser.mjs`: repeatable production Chrome verification with disposable authenticated browser contexts and screenshots.
- This report and `docs/evidence/phase5/`: command results, browser results and screenshots.

Modified:

- `packages/frontend/src/state/store.tsx`: presence status/error, immediate authenticated event updates, and stale-snapshot protection.
- `packages/frontend/src/App.tsx` and `components/AppShell.tsx`: route to the completed pages and remove their pending-phase badges. Original placeholder exports are retained as development evidence.
- `packages/frontend/src/main.tsx`, `index.css`, `vite.config.ts`: local React Flow CSS, graph styling/mobile layout, and a separate graph dependency chunk.
- Frontend `package.json` and root `package-lock.json`: React Flow 13.0.3 with the existing React 18 setup.
- Shared `src/index.ts`: export the simulation model.
- `vitest.config.ts`: jsdom-only ResizeObserver/matchMedia setup.
- Existing `components.test.tsx`: only its mock-store fixture gained the two required presence fields; its original assertions remain. Existing `session.test.tsx`: added two presence tests without changing the three Phase 4 tests.
- `.kiro/specs/deadnet/tasks.md`: only verified Phase 5 completion markers and a continuation note.

No backend changes were required. The existing BFS implementation and routing property tests remain unchanged. Node measurements are presentation state: React Flow's dimension changes are retained across controlled graph updates so newly connected nodes remain visible and fitted.

## Verification

| Command | Final result |
|---|---|
| `npm run typecheck` | Passed, all workspaces |
| `npm run build` | Passed, all workspaces |
| `npm test` | **213 passed in 25 files** |
| `npm run lint` | Passed |
| `npm audit` | **0 vulnerabilities** |
| `git diff --check` | Passed |

All original **185 tests** remain passing. There are **28 added tests**: 11 shared simulation tests, eight topology/address tests, seven network page UI tests, and two authenticated presence lifecycle tests. Tests cover graph editing/validation, alternative routing, unreachable endpoints, reset/logging, generated graph invariants, real presence construction and updates, stale-response protection, UI states, clipboard fallback, reduced motion, responsive controls, and isolation from real transport/storage. Existing BFS property tests supply the core shortest-path coverage.

jsdom has no real layout engine, so the focused page suite mocks the React Flow canvas while exercising graph inputs and UI controls. The original route suite still mounts the real React Flow component with browser API shims. Actual geometry, links and fit/zoom behavior are verified separately in production Chrome.

Production Chrome checks used two real authenticated browser identities connected to the actual Express/Socket.IO server on localhost. No fabricated devices or seeded live statistics were used. Verified:

- Central server + two genuinely connected client nodes + two server-only edges; inspection panel works and all live nodes fit inside the canvas.
- Opening a second tab for one identity does not duplicate the device; closing its first tab keeps it present; closing its final tab removes it.
- Scenario A: `A → B → D → F`, delivered.
- Scenario B: `A → C → E → F`, delivered after B is disabled.
- Scenario C: no route, undeliverable after B and C are disabled.
- In-flight failure before the first hop recomputes an alternative route and delivers.
- Real IndexedDB message, outbox and SOS counts are unchanged by simulated transmissions.
- Real zoom/fit controls work. At 390 px the simulator canvas is 390 px high and the page has no horizontal overflow; editable controls remain available in the stacked layout.
- Reduced-motion changes are observed without reload; reset returns to Ready.
- No JavaScript runtime exceptions and no external application network requests.

Evidence:

- [Live Network Map screenshot](evidence/phase5/live-network-map.png)
- [Normal simulation screenshot](evidence/phase5/simulator-normal.png)
- [Relay failure screenshot](evidence/phase5/simulator-relay-failure.png)
- [Partition screenshot](evidence/phase5/simulator-partition.png)
- [Mobile simulator screenshot](evidence/phase5/simulator-mobile.png)
- [Machine-readable browser results](evidence/phase5/browser-results.json)

Development consulted the official [React Flow custom-edge documentation](https://reactflow.dev/learn/customization/custom-edges) and [testing guidance](https://reactflow.dev/learn/advanced-use/testing), and checked installed version-13 API types/source for controlled changesets, measured nodes and pixel padding. The graph package is split into a separate build chunk; both JavaScript chunks remain below Vite's default 500 kB warning threshold.

## Remaining limitations

- Physical multi-device Wi-Fi/LAN testing is still a manual deployment check; authenticated localhost sessions do not establish physical network performance.
- The browser cannot reliably discover its server's LAN interface. Configured sharing addresses are explicitly unverified and held only for the current page session. HTTP clipboard restrictions may require selecting/copying text manually.
- Packet delay is illustrative simulation playback, never a measured latency. Simulation resets on page unmount/reload and supports one in-flight simulated transmission at a time.
- Build retains the existing nonfatal third-party Zod comment-annotation warnings. No typecheck, build, lint, test or audit failures remain.
- The existing Trusted-LAN prototype limitations still apply. There is no physical mesh transport, end-to-end encryption or guarantee of emergency delivery.

## Manual demonstration

1. Run `npm ci`, `npm run build`, then `npm start` on Node 22+. For another physical device use a reachable host binding such as `HOST=0.0.0.0`, configure `PORT`/`DB_PATH`, and open the server's actual LAN IP/port.
2. Register two separate browser profiles or devices. Open Network Map: inspect each callsign/identifier, zoom/pan/fit, then disconnect one profile. An extra tab of the same profile must not create an extra device, and closing only that tab must not mark the device disconnected.
3. If running on localhost, read the LAN instructions or enter a configured address and use Copy address. Do not share `0.0.0.0` or `localhost` with another device.
4. Open Survival Simulator. Click **A · Normal operation**, then **Send simulated message**. Watch the packet traverse three virtual hops and the successful counter increase.
5. Click **B · Relay failure**, then send again. B is red/disabled, the highlighted route uses C/E, and delivery succeeds. Restore B with the selected-node controls to bring back the original route.
6. Click **C · Network partition**, then send. The route is unavailable, outcome is Undeliverable and the unsuccessful counter increases. Restore B or C to reconnect A to the destination.
7. Add a simulated node, connect it with the selectors or handles, edit endpoints, remove a link, and inspect the simulation log. None of this should create real messages/SOS. Reset clears the simulation and counters. Check mobile stacking and reduced-motion playback if desired.

For repeatable browser checks, start production on port 4170 and headless Chrome with CDP port 9224, then run `node scripts/verify-phase5-browser.mjs`. Optional environment variables are `DEADNET_TEST_ORIGIN`, `DEADNET_CDP_URL` and `DEADNET_EVIDENCE_DIR`; screenshots default to `/tmp/deadnet-phase5-browser`. The script creates/disposes its own browser contexts and requires a disposable test backend.

## Commit and stopping point

Commit message: `feat(network): implement live topology and network resilience simulator`.

The completed work stops at **Checkpoint 26**. No Phase 6/8 or optional feature is marked complete by this continuation. Use `git log -1 --oneline` to see the commit hash; this report is included in that commit.
