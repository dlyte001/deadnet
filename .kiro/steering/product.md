---
inclusion: always
---

# DEADNET Product Context

## What DEADNET is

DEADNET is an offline-first emergency communication platform for the
Kiroween 2026 hackathon (Frankenstein category). Communities exchange
messages and emergency alerts over a local network when internet
connectivity is unavailable.

**Tagline:** When the world goes offline, humanity stays connected.

## Hard rules for every contributor (human or agent)

- DEADNET is an **experimental prototype**, not a certified emergency
  communication system. Every user-facing surface must carry or honour this
  framing.
- Simulated network nodes must never be presented as real devices, and
  simulated multi-hop routing must never be described as an actual physical
  mesh network.
- Never claim guaranteed emergency delivery or exactly-once network
  transmission. Exactly-once applies to rendering after deduplication only.
- Never claim end-to-end encryption. The Trusted-LAN security model and its
  limitations must stay documented.
- The core application must work with no internet access, no external AI
  APIs and no paid services once installed on a reachable local server.
- Deadline: **December 4, 2026**. A reliable, demonstrable MVP beats
  optional features every time.

## Priorities

- **P0:** device registration, dashboard, LAN messaging, SOS broadcasts,
  persistent storage, offline queuing, synchronization, responsive UI,
  network visualization, resilience simulator.
- **P1:** emergency classification, PWA enhancements, automated hooks,
  expanded testing.
- **P2 (time permitting only):** WebRTC, Ollama integration.

## Navigation sections

Overview, Messages, SOS Centre, Network Map, Emergency Intelligence,
Survival Simulator, Settings.
