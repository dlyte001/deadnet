# Judge testing guide

Use fictional callsigns and messages. This prototype does not contact emergency services or guarantee delivery. Hosted demonstrations need internet; LAN mode demonstrates internet independence.

## Start locally

Use Node 22/npm 10. From the repository: `npm ci`, `npm run build`, `npm start`. Open `http://127.0.0.1:4000`. Open a separate browser profile/incognito context for a second device; ordinary tabs share an identity. On LAN use the bind/firewall instructions in the README. The public demonstration is **https://deadnet-6tzb.onrender.com** on Render Free ($0). Public HTTPS, authenticated WSS messaging and invitation/Origin controls passed targeted proxy verification. Use the privately supplied invitation code. Broader public sleep/redeploy/recovery and final submission checks remain separate; see [the verification report](../render-proxy-fix.md).

The hosted demo uses temporary SQLite: identities, messages and server history may reset on restart, redeploy or sleep. Cold starts can take about a minute; it requires internet. If the server rejects an old identity, retries stop. Copy important queued text via Backend settings, choose Reset identity and re-register, then enter the private invitation again. Reset clears local records for that server; no old server history is restored. Use two distinct browser profiles for fresh messaging. LAN file storage remains durable and is the intended internet-independent mode. See [exact free deployment/recovery checks](../deployment.md).

## Communication and SOS

1. Register Coordinator and FieldMedic. Exchange a general-channel message each way; check timestamps and recipient counts.
2. Select the other callsign for a private DM. With a third profile, verify it cannot read that DM. Create a channel, join, exchange a message, leave and check subsequent live delivery stops.
3. Reload while the server is reachable; history remains. Check dashboard device counts and Network Map's server-mediated links. Close one of two tabs for a device; presence remains until its last connection closes.
4. Send a fictional SOS at each severity. Confirm explicitly in the dialog. Critical/life-threatening banners appear elsewhere. Automatic device delivery is distinct from clicking human acknowledgement; reload to check confirmed action persists.

## Recovery on a locally controlled server

Keep pages open, stop the backend, compose two messages and a fictional SOS, and observe queued state. Restart with the same DB_PATH; inspect ordered recovery, receipts and one rendered copy. Do not reload while the asset server is down. Do not stop a shared public service to run this test.

## Simulator

Choose A normal (A→B→D→F), B relay failure (A→C→E→F), C partition (no route/undeliverable), restore a node and reset. Simulated traffic must not change real message/SOS history.

Automated evidence and known limits are in the Phase 6/7 reports. The owner confirmed physical Fedora–smartphone DM delivery without internet; physical SOS/restart/outbox tests remain unconfirmed. A local 144 ms Chrome observation is not a physical LAN performance guarantee.

Public source: https://github.com/dlyte001/deadnet. Current verification and separately outstanding submission materials are recorded in [the final review](../phase7-final-review.md). Register only with a privately supplied invitation, use fictional data, and allow time for Free-tier cold starts. Do not publish the invitation in Devpost text or video.
