# Challenges

Keeping durable state consistent across browser, socket and SQLite boundaries was the main engineering challenge. A server confirmation can be lost even though the transaction committed; retries must reuse the identifier and recover the original result. A later message must not advance a cursor over a missing sequence. Device receipts and explicit human acknowledgement must not be conflated.

Integration testing found stale sender delivery counts at an already-current cursor, conflicting SOS identifiers, unauthorized historical receipt retries, and channel rooms that did not update across all live tabs. Browser testing also exposed an earlier asynchronous send clearing a newer draft. Focused fixes and regressions address those failures.

Another challenge was continuing after Kiro credits were exhausted while preserving its actual contributions and incomplete source. The archive and transition report make that boundary reviewable. Finally, the UI must distinguish a real server-mediated network from virtual BFS routing, and browser “offline” from local-server availability.
