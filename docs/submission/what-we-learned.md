# What we learned

The verification work showed why transport connectivity and durable delivery need separate states. A lost acknowledgement can hide a successful database commit; an up-to-date history cursor can still have stale delivery receipts. Testing those boundaries with a real browser reveals failures that a mocked “offline” label cannot establish.

The project also demonstrates that persistence must precede confirmation on both sides, that multi-tab presence differs from per-socket presence, and that browser network status cannot substitute for local-server reachability. A deterministic simulator can teach alternative routes and partitions without claiming the application itself forwards peer-to-peer.

Preserving the specification and partial source made the Kiro-to-Codex continuation auditable. Honest attribution and narrowly scoped physical test claims are part of the engineering result, not substitutes for verification.
