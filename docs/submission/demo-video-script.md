# Public demo video script — target 2:45, maximum under 3:00

**Preparation:** record actual app behavior with fictional data. Do not show tokens, invitation code, personal messages, provider secrets or unrelated phone notifications. The owner-reported physical screenshot binaries are not bundled here; capture fresh footage or obtain the original approved footage. Do not fake phone connectivity, simulated delivery or a public URL. The time boxes total 165 seconds before any added intro/outro.

| Time | Screen/action | Suggested narration |
| --- | --- | --- |
| 0:00–0:15 | DEADNET overview, title/tagline and prototype disclosure. | “DEADNET keeps local coordination available when internet access fails. It is an experimental prototype, not a certified emergency system.” |
| 0:15–0:55 | Show Fedora host and phone on the same Wi-Fi with WAN/cellular unavailable, app still connected to local server. Exchange Coordinator/FieldMedic DMs; show 1/1 receipt. | “This is actual local-network messaging. The phone has no internet, but the local server remains reachable. This receipt confirms device delivery, not that a person responded.” |
| 0:55–1:15 | On a controlled local test, keep app open, stop backend, compose a message, restart same DB and show queued item recovered once. Use a labeled screen-recorded cut if restart takes time. | “If the server temporarily disappears, the loaded app persists outgoing work and retries after reconnection. Cold offline reload is not implemented.” |
| 1:15–1:30 | Fictional critical SOS, confirmation dialog, global alert and explicit human acknowledgement. | “Emergency broadcasts do not depend on AI classification. Human acknowledgement is separate from automatic receipts. This does not contact emergency services.” |
| 1:30–1:50 | Simulator A; send simulated message A→B→D→F. | “The simulator is separate from real communication. Shared BFS finds this virtual route.” |
| 1:50–2:10 | Simulator B relay failure; alternate A→C→E→F. | “Disable a relay and the virtual graph finds an alternative.” |
| 2:10–2:30 | Simulator C partition, undeliverable; restore node/reset. | “A partition honestly reports no route. These nodes are simulated; DEADNET is server-mediated, not a physical mesh.” |
| 2:30–2:45 | Brief `.kiro` specs/steering/hook, preserved evidence and repository overview. | “Kiro supplied the specifications, shared core, backend and initial frontend. After credits ran out, Codex continued the preserved project. DEADNET combines those parts into a verifiable Frankenstein prototype.” |

Physical SOS/restart/outbox footage in this script is a **recording task**, not a claim those owner tests already occurred. If demonstrating these only in automated browser footage, label it explicitly. Rehearse with reduced-motion/instant simulation if animations exceed the time box. Remove optional commentary before exceeding 2:59. Public hosted-mode footage is optional and can be added only after a real approved deployment exists; do not crowd out internet-independent messaging or the three simulator scenarios.

If adding hosted footage after verification, keep the temporary-storage notice visible: Render Free needs internet, may cold-start, and resets identities/history on sleep/restart/redeploy. Show invite re-registration if old credentials are rejected. Durable LAN recovery footage must use the same retained local SQLite file.

Verified public demo: https://deadnet-6tzb.onrender.com. Source: https://github.com/dlyte001/deadnet. The hosted service has passed real HTTP/WSS messaging checks; an actual recorded, reviewed and publicly playable final video is still an outstanding deliverable.
