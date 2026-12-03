# Phase 6 integration and verification — Checkpoint 28

Codex continuation on December 3, 2026, following the owner's approval of Phase 5 at `6763fd8`. Scope: Tasks 27.1–27.8 and Checkpoint 28, focused reliability fixes and the requested small interface refinements. No deployment or optional feature implementation is included.

The original Kiro specifications, steering, hooks, source archives, prior verification evidence and Git history remain preserved. The working tree was clean at entry. This phase's implementation and verification were performed by Codex; they are not attributed to Kiro.

## Acceptance and evidence

**Automated acceptance passed through Checkpoint 28. Owner-performed physical messaging verification is recorded in the update below; broader physical SOS/recovery checks remain outstanding.**

| Final verification | Actual result |
| --- | --- |
| Entry baseline | 213 tests passed in 25 files; clean working tree at `6763fd8`. |
| `npm run typecheck` | Passed. |
| `npm run build` | Passed. Vite reports harmless existing Zod pure-comment annotation warnings. |
| `npm test` | **223 tests passed in 26 files**: all 213 original tests plus 10 focused regressions. |
| `npm run lint` | Passed, no warnings/errors. |
| `npm audit` (JSON output) | Passed, zero vulnerabilities. Registry access required an unrestricted retry after sandbox DNS failure. |
| Production Chrome | **17 acceptance groups passed**, 28 page/viewport combinations; no runtime exceptions; 14 screenshots. Local UI delivery observation: **144 ms**. |
| `git diff --check` | Passed. |

Machine-readable results: [browser-results.json](evidence/phase6/browser-results.json). Logs: [tests](evidence/phase6/tests.txt), [build](evidence/phase6/build.txt), [typecheck](evidence/phase6/typecheck.txt), [lint](evidence/phase6/lint.txt), [audit](evidence/phase6/audit.json), [browser run](evidence/phase6/browser-run.txt). Terminal-only trailing blank lines are trimmed from committed text logs; result content is preserved. Entry evidence: [213-test baseline](evidence/phase6/baseline-tests.txt) and [three failures before fixes](evidence/phase6/regressions-before.txt). Screenshots in the same directory include the still-open offline outbox, live map and dashboard/map/simulator at all requested widths.

Final results are recorded in `evidence/phase6/`. The production browser runner is `scripts/verify-phase6-browser.mjs`: run `npm run build`, then `node scripts/verify-phase6-browser.mjs` on a machine with Chrome and Node 22. It starts and stops the built Express application and Chrome, uses three disposable browser contexts and a temporary file-backed SQLite database, and exits nonzero on a failed assertion. Default ports are 4186 and CDP 9236; override with `DEADNET_TEST_PORT` / `DEADNET_DEBUG_PORT`. `DEADNET_EVIDENCE_DIR` controls the screenshot/result destination. Its ephemeral database and browser profile contain test credentials and are intentionally excluded from committed evidence.

The regular `npm test` suite exercises actual isolated HTTP/socket backends and browser persistence engines with fake IndexedDB, alongside component/property tests. The separate Chrome runner exercises the production bundle, native IndexedDB, authenticated browser sessions and actual WebSocket transport. Neither result is presented as a physical Wi-Fi test.

| Task | Verified behavior |
| --- | --- |
| 27.1 | Separate registrations; general messaging in both directions; private DM; channel create/join/leave; timestamp and device receipt counts; real authenticated topology, multi-tab presence and dashboard statistics. |
| 27.2 | Actual backend process killed while the app stays open; two messages and one SOS composed into durable IndexedDB; same SQLite file reopened; queue drains in composition order. |
| 27.3 | Native WebSocket closure plus Chrome offline networking; missed messages/SOS recover; persisted pending receipts retry; every sequence below the local cursor exists; sender's already-current cursor repairs a missed later receipt. |
| 27.4 | One server persistence acknowledgement intercepted at the browser's native transport; outbox remains durable; reconnect retries the original identifier; one SQLite row and one rendered message remain. |
| 27.5 | All four SOS severities; durable server row before confirmation; live and missed delivery; critical global banner; automatic device receipt distinct from explicit human action; confirmed human acknowledgement survives reload; classifier absent and uninvolved. |
| 27.6 | A third device's sync is denied, with no content or receipt snapshot; unauthorized submission rejected; REST derives DM pair from the authenticated device and cannot be redirected to another pair with query parameters. |
| 27.7 | SIGKILL and graceful stop/restart of the actual backend; same SQLite database retains identities, channels, messages, SOS and sequencing; explicit transaction exception rolls back and remains absent after restart; browser reload retains history. |
| 27.8 | Production Chrome checks all seven pages at 390, 768, 1024 and 1440 CSS px; no horizontal document overflow; inputs have associated labels; real Tab navigation has a visible focus outline. Screenshots cover dashboard and both graphs. |

The local under-500 ms observation in `browser-results.json` is a measurement under this machine's loopback test conditions, not a LAN latency guarantee. No cold offline reload support is claimed: there is no service worker. Offline composition requires the application to remain open after its assets have loaded.

## Defects fixed

1. **Payload size:** Shared schemas counted UTF-16 string units instead of UTF-8 bytes. A 1,500-character multibyte submission could exceed 4 KB and pass. `TextEncoder` now enforces the serialized byte budget. A failing-before/passing-after regression demonstrates the correction.
2. **Conflicting SOS identifiers:** A same-sender SOS retry previously compared only content. It could reuse a channel message identifier or change the severity of an existing SOS. Retries now verify SOS kind, global stream, content, severity and stored manual severity.
3. **Receipt recovery:** A sender offline during later recipient acknowledgements could retain stale counts forever despite an up-to-date history cursor. Authorized sync now returns a sender-only durable receipt snapshot. History responses also include the sender's delivery totals. Shared merging preserves increasing counts and delivered state across live delivery, sync and outbox confirmation.
4. **Historical recipient eligibility:** A device joining after a send previously queued receipts for messages for which it had no delivery record, causing endless forbidden retries. History/sync explicitly state whether a receipt is required; the receive path respects it.
5. **Channel membership:** Added the missing leave control, visible join/leave errors, and a send guard for unjoined channels. REST membership changes update socket rooms for every live tab, including the creator's existing socket; reconnecting a single tab is no longer required. A regression proves both tabs receive after join and neither receives after leave.
6. **Unconfirmed human action:** A persisted pending human acknowledgement could be interpreted as confirmed after reload and was resent indefinitely even after success. Pending records now carry `confirmed: false`, become confirmed only after server success, retry recoverably, and stay visibly unconfirmed through reload. Legacy confirmed records remain compatible.
7. **Restart behavior:** The production entry point now creates a missing database parent directory and closes Socket.IO, HTTP and SQLite together on SIGTERM/SIGINT. The acceptance runner creates its database in a previously absent nested directory and exercises graceful and abrupt restarts.
8. **Duplicate display interval:** A message already present in durable history is suppressed from the queued list while its persistence acknowledgement is being recovered. The same message remains visible once.
9. **Draft preservation:** Late completion of an earlier send could clear a newer draft typed while waiting. Message and SOS composers now clear only the submitted draft; focused component regressions verify this race.
10. **Sensitive API caching:** API responses now use `Cache-Control: no-store`.

No dependency was added. The original 213 tests and their assertions remain; the component fixture gained the new leave action. Focused new cases cover the defects above, including pending human confirmation. Earlier baseline results and the original three failing regressions are retained in the evidence directory. Browser harness corrections (the actual identity-derived REST DM route, transport fault timing and reconnecting raw test sockets after server restart) were resolved before acceptance; incomplete runs are not counted as passing acceptance.

## Interface inspection

The dark command-centre layout and approved palette constants remain intact. One persistent shell disclosure replaces repeated page/sidebar notices; registration and consequential SOS confirmation retain contextual disclosures. Optional Emergency Intelligence is explicitly unavailable, with no phase number in the active interface. No classifier, PWA or other optional feature was implemented.

Graph node details use larger, brighter text. Truncated graph names have full titles and selectable inspection controls; the simulator's selected-node panel exposes its complete name. Metric cards use tighter mobile spacing and smaller mobile values. Conversation labels offer complete titles, message timestamps expose full date/time, long stream identifiers wrap, and queued/history overlap is deduplicated. Buttons and inputs retain visible keyboard focus.

Secondary metadata was raised to slate-400. Contrast calculations against the actual dark background/surface give at least 6.68:1 for this metadata, 6.55:1 for primary orange and 7.52:1 for connected green. Red text directly on the surface is approximately 4.55:1, but red tint backgrounds reduce contrast; the tinted-alert text uses a lighter red, while danger buttons use dark text on the existing red background (approximately 5.11:1). Borders, icons and palette constants retain their approved colors. These checks and screenshots are targeted accessibility verification, not a full screen-reader or WCAG certification. Physical touch usability and assistive-technology review remain manual checks.

## Payload and hosting review

Requirement 14.2 specifies 4 KB per message event and 2,000 content characters. Channel/DM and SOS submission schemas are strict, enforce 4,096 serialized UTF-8 bytes and a 2,000 UTF-16-code-unit content ceiling. Thus some multibyte content reaches the byte limit first; astral characters consume two code units. The UI can accept a draft within its character ceiling but displays the schema's byte-limit rejection before queuing it. This is conservative, not a promise of 2,000 arbitrary Unicode code points.

The transport/HTTP parsers separately cap input at **8 KiB**, providing room for protocol/control envelopes. They do not replace the 4 KiB message submission budget. Control events (sync, receipt and human acknowledgement) use their own bounded schemas, not the message-content limit. Oversized transport frames may close the socket instead of returning the application validation envelope. No larger-message exception has been introduced.

| Area | Current boundary and public-hosting implication |
| --- | --- |
| Cross-origin access | REST and Socket.IO allow `*` to support selected trusted LAN instances. Explicit bearer/socket tokens are required for protected operations; no ambient authentication cookies are used. This does not make unrestricted hosting safe: arbitrary sites can register identities, and holders of a token can connect cross-origin. Public hosting needs an explicit origin allowlist for REST **and WebSocket handshakes**, plus appropriate admission controls. CORS alone does not restrict WebSockets. |
| Registration/identity | Anyone reaching registration can obtain a device token. Names are not verified identities. Tokens are hashed in SQLite and raw tokens stay in origin-scoped IndexedDB, not localStorage/UI. They have no expiry, rotation or revocation workflow. Same-origin script compromise or access to the browser profile can expose them. Plain HTTP LAN traffic is unencrypted. |
| Rate limits | In-memory sliding windows: 60 messages/minute/device, 10 SOS/minute/device and 10 registrations/minute/client IP. A backend restart resets windows; creating identities or using distributed IPs bypasses aggregate limits. Join/leave, reads and sync are not globally throttled. Hosted deployment needs edge limits, connection/resource budgets and admission controls. Leave `TRUST_PROXY=false` unless a controlled proxy rewrites forwarded headers and direct access is blocked. |
| Storage/privacy | SQLite and IndexedDB retain plaintext content and persistent device identifiers. There is no retention policy, storage quota, content moderation, E2EE or automatic deletion. Use disposable demonstration data, restrict file access, choose persistent hosting storage explicitly, and define backup/retention/cleanup procedures before a public pilot. Browser reset clears local data, not server history. |
| Scale | History paging remains bounded, but receipt repair currently returns the sender's prior receipt states and scans that history on recovery; local receive merging also scans cached stream history. Long-running/high-volume deployment needs incremental/paginated receipt repair and retention. Multi-process sockets/presence/rate limits are unsupported. |
| HTTPS | Hosted mode requires a correctly configured HTTPS/WSS reverse proxy; the mode flag alone does not terminate TLS. No public deployment, security audit, load test or reverse-proxy test was performed in this phase. |

Security boundary review references: [Socket.IO CORS guidance](https://socket.io/docs/v4/handling-cors/) and [OWASP WebSocket security guidance](https://cheatsheetseries.owasp.org/cheatsheets/WebSocket_Security_Cheat_Sheet.html). These recommendations describe follow-up hardening, not implemented or verified public-hosting safeguards.

**Deployment readiness:** suitable for a supervised trusted-LAN prototype demonstration after the physical checklist below passes. Automated local MVP acceptance is distinct from unattended public-service readiness. Safety disclosures remain visible; delivery is not guaranteed and the prototype does not contact emergency services.

## Owner-performed physical LAN update — December 3, 2026

After Phase 6 acceptance, the owner reported a successful Fedora laptop–smartphone test and supplied screenshot evidence described in the Phase 7 request. The smartphone accessed `http://10.40.85.106:4000`, reported no internet connection/browser network offline, while DEADNET reported local server connected. Coordinator and FieldMedic exchanged direct messages with `1/1 delivered` recipient confirmation. This is owner-performed physical messaging evidence, separate from Codex's automated Chrome sessions. The screenshot binaries were not attached to this continuation; Codex records the owner's report without claiming to have independently inspected those images. See [the evidence note](evidence/phase7/owner-lan-verification.md).

This confirms the reported physical LAN access and DM flow without internet. It does **not** confirm physical SOS, backend restart recovery or offline outbox synchronization. Browser network offline is not equivalent to local-server disconnection. Historic Phase 6 JSON/results retain their original pre-owner-test status rather than being retroactively rewritten.

## Physical Wi-Fi LAN checklist — messaging confirmed; broader checks pending

The broader multi-part checklist below remains unchecked because each item includes steps beyond the owner's narrow confirmed messaging test. Two authenticated Chrome contexts on one computer remain distinct from physical testing.

1. [ ] Install dependencies and build while internet is available: `npm ci` then `npm run build`. Keep Fedora on AC power and disable sleep for the demonstration. Connect Fedora and two physical devices to the same trusted Wi-Fi router; disable guest/client isolation.
2. [ ] Find Fedora's Wi-Fi IPv4 address with `ip -4 address` (or `hostname -I`); choose the Wi-Fi interface's private IPv4 address, not loopback, Docker, VPN or `0.0.0.0`.
3. [ ] Inspect the active firewall interface/zone with `sudo firewall-cmd --get-active-zones`. Temporarily allow TCP 4000 only in that interface's active zone: `sudo firewall-cmd --zone=YOUR_ACTIVE_ZONE --add-port=4000/tcp --timeout=1h`. Substitute the actual zone; do not disable the firewall or open router WAN forwarding. If firewalld is inactive, review the actual host firewall instead of assuming the port is reachable.
4. [ ] Start the built application from the repository: `HOST=0.0.0.0 PORT=4000 DEPLOYMENT_MODE=lan DB_PATH=./data/deadnet-lan-demo.sqlite npm start`. Binding all interfaces is deliberate for this isolated LAN test. Keep the same database path on restart.
5. [ ] Open `http://YOUR_FEDORA_IPV4:4000` in each mobile browser. Use the same origin on both devices and distinct callsigns; do not use localhost. Check Messages, real Network Map presence and dashboard counts. If loading fails, check the IP/port, bind address, firewall zone and router isolation before changing application configuration.
6. [ ] Disconnect the router's WAN/internet connection while preserving Wi-Fi and local DHCP. Turn off cellular data/VPN on the phones so the test actually uses this LAN. Browser “online” is informational; internet availability remains unknown. Confirm messages in both directions and a private DM without WAN access.
7. [ ] Create a channel; join, send, leave, and verify the leaver receives no subsequent live channel message in any open tab. Rejoin and verify historical recovery. Open two tabs for one device and close one; presence must remain until its last connection closes.
8. [ ] Send all four SOS levels. Verify critical/life-threatening banners on the other device; device delivery does not mark human acknowledgement. Explicitly acknowledge as a human and reload while the server is reachable; acknowledgement and history must persist.
9. [ ] Keep both browser pages open; stop the backend. Compose two messages and one SOS. Verify queued entries in the UI. Restart the same command/database and confirm ordered flush, missed-message recovery, counts and one rendered copy. Do not reload during the outage: a cold offline shell is not implemented.
10. [ ] Inspect at phone portrait/landscape and tablet width; navigate by keyboard on Fedora, test focus/modal controls, full graph-name inspection and wrapping. Run simulator normal, relay-failure and partition cases; verify real message/SOS counts do not change.
11. [ ] Record device/browser versions, Wi-Fi/router conditions, actual latency, screenshots and pass/fail results. Remove the temporary firewall rule if still present: `sudo firewall-cmd --zone=YOUR_ACTIVE_ZONE --remove-port=4000/tcp`. Stop the server; keep demonstration data private or delete it deliberately after review.

Firewall command semantics were checked against the [firewalld command manual](https://firewalld.org/documentation/man-pages/firewall-cmd.html): omitting `--permanent` changes runtime configuration, and `--timeout` limits the rule lifetime. No host firewall setting was changed by Codex.

## Git and stopping point

The requested commit message is `test(integration): verify DEADNET end-to-end reliability`. This report and its evidence are included in that commit; the final response supplies the resulting hash so the report does not require a self-referential commit hash. No push is requested or performed. At that checkpoint, Phase 7 and Phase 8 task markers remained untouched. Broader physical SOS/restart/outbox approval remains outstanding; owner-performed physical messaging is recorded above.
