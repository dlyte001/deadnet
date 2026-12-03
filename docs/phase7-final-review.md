# Phase 7 final reverse-proxy and public application review

Date: December 3, 2026 (WAT). Starting revision: `251682a`. Public app: **https://deadnet-6tzb.onrender.com**. Public source: **https://github.com/dlyte001/deadnet**. This review continues the preserved Kiro/Codex work; no Phase 8 implementation, paid resource, history rewrite or application restart/reset on Render was performed.

## Final configuration and diagnostics retirement

```dotenv
NODE_VERSION=22
NODE_ENV=production
NPM_CONFIG_INCLUDE=dev
HOST=0.0.0.0
PUBLIC_ORIGIN=https://deadnet-6tzb.onrender.com
DEPLOYMENT_MODE=hosted
STORAGE_MODE=ephemeral
DB_PATH=/tmp/deadnet-demo/deadnet.sqlite
TRUST_PROXY=true
TRUSTED_PROXIES=10.0.0.0/8,127.0.0.1/32
PROXY_DIAGNOSTICS=false
REGISTRATION_MODE=invite
```

Keep the existing private `REGISTRATION_CODE`; no rotation or public disclosure is needed. Retain caps in [render.yaml](../render.yaml): 20 devices, 32 channels, 20000 messages, 268435456 logical SQLite bytes and 100 connections. Render supplies `PORT`; leave `STATIC_DIR`/additional origins unset. Build `npm ci && npm run build`; start `npm start`; health `/api/health`. One Free native Node service, no paid disk or database service. The Blueprint now contains this deployment's actual public origin; change it if creating a different service.

Temporary production diagnostics are disabled in environment parsing even if an old dashboard flag remains `true`. Non-production/factory diagnostic fixtures are preserved so none of the existing diagnostic tests are removed or weakened. A new case verifies production retirement, and a real built-process smoke test confirms no `deadnet:proxy` records for HTTP or Socket.IO requests with a stale true flag. HTTPS forwarding and token rejection still work. This retirement takes effect when this revision is deployed; no claim is made that the current Render process already runs uncommitted/new source. The live dashboard flag is not externally observable. Keep it false as documented; no Render dashboard mutation was available from this workspace.

## Observed provider behavior and trust assumptions

The supplied runtime diagnostics establish HTTPS-forwarding peers at `10.216.27.161` and `127.0.0.1`. The earlier list accepted the former but rejected the latter. A loopback probe without a protocol also occurred; it must remain insecure except for the intentional HTTP health exception. The evidence and original correction are preserved in [the proxy review](render-proxy-fix.md) and `evidence/render-proxy-fix/runtime-diagnostics.json`.

The exact CSV parser is regression-tested. Add only observed `127.0.0.1/32`, including its IPv4-mapped representation. Neighboring loopback addresses, `::1`, unrelated private ranges and public peers are not implicitly trusted. A trusted peer still needs exactly `X-Forwarded-Proto: https`; missing/http/ambiguous values do not pass. HTTP and Engine.IO use the same policy, and allowed Origins remain explicit.

One 10.x address does not establish a stable narrower provider rotation range. Keep the existing 10/8 operational allowance rather than guess a subnet or pin a transient peer; narrow it only with a confirmed stable provider ingress contract. Render documents that the [app port is not directly public](https://render.com/docs/web-services) and [Free services cannot receive private-network traffic](https://render.com/docs/free). This configuration depends on that isolation and a trusted local process/container boundary; it is not cryptographic proxy authentication. A compromised local process could originate trusted loopback traffic. Do not copy this policy onto a backend accessible to arbitrary private peers.

Cloudflare [documents](https://developers.cloudflare.com/fundamentals/reference/http-headers/) rewriting client X-Forwarded-Proto and appending to XFF. The reviewed Render pages do not specify every intermediate rewrite. Actual end-to-end probes confirmed that injected protocol values did not bypass or break HTTPS handling and plain HTTP still redirected despite a spoofed HTTPS header. Forwarded Host is not the authority for the public origin; XFF is evaluated from the nearest hop to the first untrusted address. Public intermediary addresses may group rate buckets conservatively. No blanket proxy trust or protocol-list guessing was added.

## Verification completed

Evidence: [evidence/phase7-final](evidence/phase7-final). Secrets and test tokens are not saved there.

| Check | Result |
| --- | --- |
| `npm ci` | PASS, unchanged root lockfile/workspaces |
| `npm run build` | PASS, shared/backend/frontend production build |
| `npm run typecheck` | PASS |
| `npm run lint` | PASS |
| `npm test` | **250 pass in 30 files**; all 249 existing cases retained plus production diagnostic-retirement regression |
| `npm audit` | PASS, zero vulnerabilities |
| `git diff --check` | PASS |
| Production process with stale diagnostic flag | PASS; actual HTTP/socket requests, zero proxy diagnostic records, graceful shutdown, disposable local SQLite |
| Actual public HTTPS and WSS | PASS, not just a local proxy substitute |
| Public repository | Anonymous GitHub API HTTP 200, public `dlyte001/deadnet`, default branch `main` |
| Release scan | PASS, working files/history/archive; heuristic limitations remain |

The actual public tester verified:

- Application HTML over HTTPS with HSTS/CSP; injected `http` and mixed protocol headers plus forged XFF did not defeat the edge policy.
- Public HTTP redirected to HTTPS despite a spoofed HTTPS header.
- Hosted/ephemeral/invite health metadata; missing invitations and invalid tokens were rejected.
- Hostile HTTP and WSS Origins were rejected; real WSS handshakes reached authentication.
- Private invitation accepted, two identities authenticated, stats worked and general messages traversed WSS.
- A private DM traversed WSS, a device receipt committed, authenticated DM history reported delivery, and reconnection/synchronization recovered that DM.

Two public verification runs in this review created four fictional test identities, two fictional general messages and one fictional DM. No real participant record was edited/deleted, no public SOS broadcast was issued, no server reset was requested, and no private invitation/token was printed. The extended result is retained; the earlier simpler run is not claimed as covering DM/reconnect. API/socket results do not identify the exact currently deployed Git revision.

The registration UI has been confirmed by the owner and previously captured through actual public Chrome; hosted notice/UI tests and prior screenshots remain preserved. The review does not claim new physical phone testing, public sleep/redeploy reset recovery, a completed final video or actual Devpost submission. Local disposable-DB reset recovery remains verified in earlier evidence.

## Checkpoint and submission decision

Tasks **29 and 29.3** can now be marked complete: the existing production build and LAN evidence are retained, and hosted HTTPS, UI mode notice, authenticated Socket.IO communication and admission controls are actually verified. Tasks 30/31 remain verified documentation/material preparation. **Checkpoint 32 remains unchecked.** There is no evidence that all mandatory submission-ready deliverables are complete.

Outstanding readiness work, separate from the verified proxy correction:

1. Push/deploy this final production-logging retirement revision and confirm the final public revision/fresh clone setup; the existing running public application already passes functional proxy checks.
2. Confirm a private, organizer-supported invitation delivery path for judges. Possessing the operator's test invitation is not proof judges received it.
3. Supply the recorded/reviewed final video under three minutes and verify public playback. The 2:45 script is complete; a playable final artifact has not been supplied.
4. Verify official rules/eligibility/category, required fields/links/credits and deadline; review release metadata/screenshots and scan limits. If using physical imagery, provide approved originals or actual fresh footage.

Public sleep/redeploy/stale-identity and physical SOS/restart/outbox claims need their own evidence if included in submission footage; otherwise omit those unverified claims. These optional claims are not grounds to invent tests or broaden the certification. Actual Devpost submission/confirmation is a separate authorized external action, not something this coding review performed.

No Phase 8 work is started. Kiro requirements/design/steering/hooks, the preserved handoff archive and all earlier evidence remain. Original archive SHA-256: `5f9bad34f53859534f4a5f5f4101d48ea3ea77f37e285bfe36c2abf0926790fa`.

Required commit message: `fix(deployment): resolve Render HTTPS reverse-proxy compatibility`. This review and new evidence are committed together; the final response supplies its resulting hash.
