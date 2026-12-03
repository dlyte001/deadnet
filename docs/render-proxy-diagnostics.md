# Render HTTPS failure investigation

**Historical diagnostic prerequisite:** runtime evidence is now available. See the [targeted correction and current verification status](render-proxy-fix.md). The original investigation below is retained.

The owner reports deployment of `3a611d1` at `https://deadnet-6tzb.onrender.com`. Read-only checks on December 3, 2026 confirm `/` returns HTTP 426 `HTTPS_REQUIRED`; `/api/health` returns 200 with hosted/ephemeral/invite configuration but without HSTS. Deployment occurred; successful public HTTP/WebSocket acceptance has not occurred. Checkpoint 32 remains pending.

## Confirmed behavior and missing evidence

The shared `networkPolicy.secure()` requires native TLS **or** a trusted immediate socket peer plus exactly `X-Forwarded-Proto: https`. Both Express and Engine.IO use that policy. `TRUST_PROXY=true` does not trust all proxies: the configured `TRUSTED_PROXIES=10.0.0.0/8` still bounds trust.

Render's [web-service documentation](https://render.com/docs/web-services) states that it terminates public TLS, forwards HTTP to an app port that is not directly public, and redirects incoming public HTTP to HTTPS. Its [web-service tutorial](https://render.com/tutorials/web-service-vs-static-site/web-services) explains why forwarded protocol must be consulted. Neither referenced page guarantees a particular internal proxy CIDR. Consequently, a public TLS handshake alone cannot satisfy the application's native socket TLS check.

The observed responses establish that `secure()` is false, but do **not** distinguish an untrusted peer from a missing/unexpected forwarded protocol. A proxy outside 10/8 is a leading explanation, not an observed address. The exact immediate peer cannot be recovered from the public response or DNS address. Do not substitute Cloudflare/public DNS or Render outbound IPs for that peer.

A proposed expansion to every private/loopback range was rejected by automatic approval review because it could trust attacker-controlled private peers without verifying the actual Render peer. That expansion was reverted. The existing 10/8 Render setting is retained until diagnostics establish the correct narrow peer/range. No blanket private-range/all-address setting is part of this change.

## Temporary diagnostic deployment

This prerequisite change adds opt-in, bounded server-side diagnostics. It does **not** claim that the public compatibility fix is verified. Deploy this diagnostic commit with the existing settings plus:

```dotenv
PUBLIC_ORIGIN=https://deadnet-6tzb.onrender.com
DEPLOYMENT_MODE=hosted
STORAGE_MODE=ephemeral
TRUST_PROXY=true
TRUSTED_PROXIES=10.0.0.0/8
PROXY_DIAGNOSTICS=true
```

Keep the existing private invitation and all other resource/runtime settings. Build `npm ci && npm run build`; start `npm start`; health `/api/health`. No paid resources or persistent disk.

Load `/` and `/api/health`. In Render Logs find JSON with `event: deadnet:proxy`. Supply only this diagnostic record, not environment dumps, invitation codes, tokens or unrelated logs. It includes:

- `surface`: `http` or `socket` (Engine.IO handshake).
- `peer`: validated immediate IPv4/IPv6 socket address.
- `forwardedProtocol`: `https`, `http`, `missing`, `multiple` or `invalid`; arbitrary header text is never logged.
- `trustedProxy` and `secure`: actual policy decisions.

Only 20 distinct decisions per process are logged, with repeats deduplicated. No URLs, query strings, cookies, authorization headers, bodies, usernames, device IDs or forwarded client-IP chains are logged. Diagnostics are disabled by default and do not run in LAN mode. They are private server logs, not a public diagnostics endpoint.

## Narrow correction after observation

If the record says `forwardedProtocol: https`, `trustedProxy: false`, configure the verified immediate address as an exact IPv4 `/32` or IPv6 `/128`, or a provider-confirmed narrow controlled range. Retain existing 10/8 only if it is independently required. Do not guess neighboring ranges or trust every private address. If the peer changes across redeploys, obtain/verify the platform's appropriate stable ingress range rather than continually broadening trust.

If `forwardedProtocol` is missing, http, multiple or invalid, first establish Render's actual header contract and configuration. Do not accept arbitrary first/last comma-separated values or disable HTTPS enforcement. A trusted peer does not make an ambiguous protocol safe.

Then test `/` is 200 HTML over public HTTPS, HSTS/CSP are present, invite-only registration and authenticated HTTP work, and Socket.IO WSS connects using the same trust policy. Test hostile Origins and spoofed forwarding headers, plus a new hosted identity after restart. Disable `PROXY_DIAGNOSTICS` after confirming both surfaces. These public checks, and the requested final fix commit `fix(deployment): resolve Render HTTPS reverse-proxy compatibility`, await the actual diagnostic evidence.

## Preserved behavior

HTTP health probes remain exempt from HTTPS enforcement. All other hosted content and Engine.IO handshakes still require trusted TLS termination. Origin validation, invitation/token authentication, rate limits, resource caps, durable LAN storage and temporary hosted SQLite remain intact. Explicit all-address proxy CIDRs are now rejected rather than accidentally enabled. Existing Kiro assets, archives, specifications and prior evidence are preserved.

Regression tests use a synthetic exact private peer and a controlled local loopback proxy; neither is claimed to be Render's real peer. They cover legitimate forwarded HTTPS, mapped IPv4, adjacent/untrusted/public peer spoofing, ambiguous schemes, Origin admission, sanitized/deduplicated/bounded logging, disabled defaults/LAN behavior, real HTTP/WebSocket admission and rate-bucket stability under injected leftmost XFF entries.

## Diagnostic prerequisite verification

Build, typecheck, lint, all **246 tests in 29 files** (239 retained plus seven diagnostic/proxy regressions), and npm audit pass; audit reports zero vulnerabilities. Command evidence and the public failure baseline are in `docs/evidence/render-proxy-diagnostics/`. Release scan passes with no flagged findings, and the original Kiro archive hash remains unchanged. This evidence verifies the diagnostic prerequisite and existing narrow-address policy; it does not certify a new Render allowlist or a fixed public deployment.

The diagnostic prerequisite is committed separately as `chore(deployment): add sanitized Render proxy diagnostics` so it can be deployed to obtain the missing evidence. The owner agreed to deploy it with diagnostics enabled and return the sanitized record. The requested `fix(deployment): resolve Render HTTPS reverse-proxy compatibility` commit is reserved for the actual evidence-based correction.
