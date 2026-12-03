# Render HTTPS reverse-proxy compatibility fix

**Historical correction report:** the [final review](phase7-final-review.md) records renewed public checks and production diagnostics retirement. The original results and deployment instructions below are preserved.

Date: December 3, 2026 (WAT). Diagnostic prerequisite: `c7d8768`. Targeted correction:

```dotenv
PUBLIC_ORIGIN=https://deadnet-6tzb.onrender.com
DEPLOYMENT_MODE=hosted
STORAGE_MODE=ephemeral
TRUST_PROXY=true
TRUSTED_PROXIES=10.0.0.0/8,127.0.0.1/32
```

Keep the existing private invitation, Node 22/runtime/capacity settings and temporary SQLite path. Build `npm ci && npm run build`; start `npm start`; health `/api/health`. No paid resource or database change.

## Evidence-based cause and correction

The owner's runtime records show three paths:

| Immediate peer | Forwarded protocol | Previous trust/secure decision |
| --- | --- | --- |
| `127.0.0.1` | missing | false / false |
| `10.216.27.161` | https | true / true |
| `127.0.0.1` | https | false / false |

The third record identifies the rejected legitimate HTTPS-forwarding path. Add only `127.0.0.1/32` to the existing list; no global/private-range expansion, new hop-count rule or weakened TLS check is necessary. The original records are retained in `evidence/render-proxy-fix/runtime-diagnostics.json` as owner-supplied evidence.

`loadEnv()` already splits `TRUSTED_PROXIES` on commas, trims entries and passes both to `proxy-addr`. A regression uses the exact proposed value. `127.0.0.1` and its IPv4-mapped representation are trusted; neighboring `127.0.0.2`, `::1`, unrelated private peers and public peers are rejected. Existing 10/8 traffic remains accepted. A trusted loopback peer with missing, http or ambiguous forwarded protocol remains insecure. The unauthenticated HTTP health exception remains; other hosted routes and Engine.IO handshakes still require trusted HTTPS forwarding.

`render.yaml` now specifies the exact combined list and keeps diagnostics off by default. The local TLS/browser acceptance runner uses that same CSV. No application enforcement logic is relaxed. Invitation admission, tokens, HTTP/Socket.IO Origin checks, rate limits, resource limits, LAN file durability and ephemeral hosted SQLite remain intact. No Kiro asset or earlier evidence was removed; the tasks/checkpoint completion markers are unchanged.

## Can 10/8 be narrowed safely?

A single observed `10.216.27.161` does not establish a stable provider range. Pinning it to `/32`, or guessing a `10.216` subnet, could reject a rotated proxy on restart/redeploy. The referenced Render documentation does not publish a guaranteed immediate-proxy CIDR. Retain the existing `10.0.0.0/8` operational allowance for this isolated Free service, and narrow only when Render confirms a stable controlled range. This accepts the existing provider-private trust boundary; it is not cryptographic proxy authentication and must not be copied onto a backend exposed to arbitrary private-network tenants.

Render documents that the app port is [not directly reachable from the public internet](https://render.com/docs/web-services) and Free services [cannot receive private-network traffic](https://render.com/docs/free). Its [tutorial](https://render.com/tutorials/web-service-vs-static-site/web-services) describes edge TLS termination and internal HTTP. The reviewed pages do not fully specify sanitization at every intermediate hop. Cloudflare's [documented behavior](https://developers.cloudflare.com/fundamentals/reference/http-headers/) overwrites client-supplied X-Forwarded-Proto and appends to XFF. The public service is Cloudflare-fronted, and actual public probes below test the end-to-end protocol outcome rather than treating response headers alone as proof.

The configuration assumes provider ingress isolation and a trusted local process/container boundary. A compromised process in the same service could originate trusted loopback traffic. Forwarded Host does not determine the public origin; XFF is processed right-to-left to the nearest untrusted address, preserving conservative rate buckets. No client-supplied arbitrary header is sufficient to make an untrusted peer secure. Do not use `trust proxy = true` globally, all-address CIDRs, the entire private-address space or arbitrary first/last protocol-list values.

## Actual public verification

The running service at `https://deadnet-6tzb.onrender.com` passed read/write functional checks:

- HTTPS returned application HTML with HSTS/CSP, including requests injecting `X-Forwarded-Proto: http` and `http, https` plus forged XFF.
- Plain HTTP still redirected to the HTTPS origin even with injected `X-Forwarded-Proto: https`.
- Health identified hosted/ephemeral/invite mode.
- Real WSS reached authentication and rejected an invalid token; hostile HTTP and WSS Origins were rejected.
- Missing invitation registration was rejected. The existing local private invitation was accepted without printing or saving it to evidence.
- Two fictional test identities authenticated; authenticated HTTP stats worked and one fictional general-channel message was persisted and received across WSS.

The public tester created only two fictional identities (`FictionalProxyA`, `FictionalProxyB`) and one message. No server reset, participant-data deletion, secret rotation or Render account mutation occurred. Tokens stayed in memory. This proves the running application works for the proxy-related paths; the exact deployed revision/environment was not introspected. It does not claim that this new commit has already been deployed, or that public SOS/DM/sleep/redeploy recovery and the complete submission checklist were exercised.

Repeat with `node scripts/verify-render-public-proxy.mjs`. Optional `DEADNET_VERIFY_INVITE_FILE=.env.render` privately enables authenticated testing; it creates two more fictional test devices and a message per run. Use only the owner's approved invitation file, never put the code on the command line or in screenshots. Without an invitation file, the result explicitly leaves authenticated verification false. `DEADNET_EVIDENCE_DIR` saves sanitized results. The broader local browser runner creates only its own disposable database and may reset that local fixture.

## Diagnostics shutdown and remaining gates

Public HTTP and authenticated WSS messaging have passed. **Set `PROXY_DIAGNOSTICS=false` in Render Environment and save/redeploy.** The Blueprint and application default are already false. Live environment changes require the owner/dashboard; this workspace has no Render mutation tool. The owner has been asked to confirm disabling it. Retain the bounded logging implementation for future opt-in diagnosis; it logs no credentials, content or XFF chains.

Verify normal app access after that configuration redeploy; temporary hosted identities/history may reset as documented. Do not re-enable diagnostics unless diagnosing a new issue. Until owner confirmation, live diagnostic shutdown is not claimed complete. Task 29.3/parent 29 and Checkpoint 32 remain unchecked while the broader public acceptance/submission gates remain outstanding. No Phase 8 work begins.

## Automated verification

All original **246 tests are preserved**, with three additional exact-configuration regressions (**249 cases in 30 files**). They cover CSV parsing, both observed ingress paths, mapped IPv4, missing/ambiguous protocols, untrusted/spoofed peers, HTTP and Socket.IO handshakes, invitation/token/Origin controls and HTTP health probes. The existing diagnostics tests continue to verify disabled defaults/LAN behavior, log privacy/bounds and rate-limit stability under forged leftmost XFF.

Build, typecheck, lint, full tests and audit pass; audit reports zero vulnerabilities. Clean-install/build, local production TLS/WSS/browser reset recovery, public browser notices and release-scan results are recorded under `evidence/render-proxy-fix`. Actual results and their limits are retained separately from all historical evidence. An initial local browser attempt overlapped clean dependency installation and returned HTTP 400 where 403 was expected. That attempt was not counted as passing; its artifacts are retained under `attempts`, and the regression was repeated after installation completed. Existing Kiro archive SHA-256 remains `5f9bad34f53859534f4a5f5f4101d48ea3ea77f37e285bfe36c2abf0926790fa`.

Commit: `fix(deployment): resolve Render HTTPS reverse-proxy compatibility`.
