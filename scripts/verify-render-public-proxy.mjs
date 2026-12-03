/** Public ingress verification; no resets. Optional private invitation stays in memory. */
import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { io } from 'socket.io-client';
import { dmStreamId } from '@deadnet/shared';
const origin = process.env.DEADNET_PUBLIC_ORIGIN ?? 'https://deadnet-6tzb.onrender.com';
const parsed = new URL(origin);
assert(parsed.protocol === 'https:' && parsed.origin === origin && !parsed.username && !parsed.password);
const result = { scope: 'actual public HTTPS and WSS; no server reset or deployment/account mutation', origin, checks: {}, authenticatedApplicationVerified: false, checkpoint32Complete: false };
const sockets = [];
async function socket(token, hostile = false) {
  const client = io(origin, { transports: ['websocket'], reconnection: false, timeout: 15000, auth: { token }, extraHeaders: { origin: hostile ? 'https://attacker.example.test' : origin } });
  sockets.push(client);
  return new Promise((resolve, reject) => { client.once('connect', () => resolve(client)); client.once('connect_error', reject); });
}
try {
  for (const proto of [undefined, 'http', 'http, https']) {
    const r = await fetch(origin, { headers: proto ? { 'x-forwarded-proto': proto, 'x-forwarded-for': '192.0.2.99' } : {}, signal: AbortSignal.timeout(75000) });
    assert.equal(r.status, 200); assert((await r.text()).includes('<title>DEADNET'));
    assert(r.headers.get('strict-transport-security')); assert(r.headers.get('content-security-policy'));
  }
  result.checks.httpsHtmlHeadersAndSpoofedSchemeOverwriting = true;
  const redirect = await fetch(origin.replace('https:', 'http:'), { redirect: 'manual', headers: { 'x-forwarded-proto': 'https' }, signal: AbortSignal.timeout(30000) });
  assert([301, 302, 307, 308].includes(redirect.status)); assert(redirect.headers.get('location')?.startsWith(origin));
  result.checks.httpRedirectDespiteSpoofedScheme = true;
  const health = await (await fetch(`${origin}/api/health`)).json();
  assert.equal(health.registrationMode, 'invite'); assert.equal(health.storageMode, 'ephemeral');
  result.checks.hostedEphemeralInviteHealth = true;
  await assert.rejects(socket('public-verification-invalid-token'), e => e.message === 'AUTH_INVALID');
  result.checks.wssTransportAndTokenEnforcement = true;
  await assert.rejects(socket('public-verification-invalid-token', true), e => e.message !== 'AUTH_INVALID');
  const denied = await fetch(`${origin}/api/register`, { method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify({ username: 'FictionalProxyDenied' }) });
  assert.equal(denied.status, 403); result.checks.invitationStillRequired = true;
  const hostile = await fetch(`${origin}/api/health`, { headers: { origin: 'https://attacker.example.test' } });
  assert.equal(hostile.status, 403); result.checks.httpAndWssHostileOriginRejected = true;
  if (process.env.DEADNET_VERIFY_INVITE_FILE) {
    const privateText = await readFile(process.env.DEADNET_VERIFY_INVITE_FILE, 'utf8');
    const code = privateText.match(/^REGISTRATION_CODE=(.+)$/m)?.[1]?.trim(); assert(code);
    const identities = [];
    for (const username of ['FictionalProxyA', 'FictionalProxyB']) {
      const r = await fetch(`${origin}/api/register`, { method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify({ username, registrationCode: code }) });
      if (r.status === 403) { result.checks.localInvitationAccepted = false; break; }
      assert.equal(r.status, 201); identities.push(await r.json());
    }
    if (identities.length === 2) {
      const clients = await Promise.all(identities.map(identity => socket(identity.token)));
      const stats = await fetch(`${origin}/api/stats`, { headers: { origin, authorization: `Bearer ${identities[0].token}` } }); assert.equal(stats.status, 200);
      const id = randomUUID(); const received = new Promise((resolve, reject) => { const timer = setTimeout(() => reject(Error('message timeout')), 15000); clients[1].on('message:new', message => { if (message.id === id) { clearTimeout(timer); resolve(); } }); });
      const ack = await clients[0].timeout(15000).emitWithAck('message:submit', { id, streamId: 'channel:general', kind: 'channel', content: 'Fictional Render proxy verification message', severity: 'info', clientTimestamp: new Date().toISOString() });
      assert.equal(ack.status, 'sent'); await received;
      const dm = dmStreamId(identities[0].deviceId, identities[1].deviceId), dmId = randomUUID();
      const dmReceived = new Promise((resolve, reject) => { const timer = setTimeout(() => reject(Error('DM timeout')), 15000); clients[1].on('message:new', message => { if (message.id === dmId) { clearTimeout(timer); resolve(); } }); });
      const dmAck = await clients[0].timeout(15000).emitWithAck('message:submit', { id: dmId, streamId: dm, kind: 'dm', content: 'Fictional private Render verification', severity: 'info', clientTimestamp: new Date().toISOString() });
      assert.equal(dmAck.status, 'sent'); await dmReceived;
      const receipt = await clients[1].timeout(15000).emitWithAck('ack:received', { messageId: dmId, streamId: dm, kind: 'device' }); assert.equal(receipt.ok, true);
      const historyResponse = await fetch(`${origin}/api/dms/${identities[1].deviceId}/history`, { headers: { origin, authorization: `Bearer ${identities[0].token}` } });
      assert.equal(historyResponse.status, 200); const history = await historyResponse.json();
      assert.equal(history.messages.find(message => message.id === dmId)?.deliveredCount, 1);
      clients[1].disconnect(); const reconnected = await socket(identities[1].token);
      const sync = await reconnected.timeout(15000).emitWithAck('sync:request', { streams: [{ streamId: dm, cursor: 0 }] });
      assert(sync.streams.some(stream => stream.authorized && stream.messages.some(message => message.id === dmId)));
      result.checks.privateDmAndDeviceReceipt = true; result.checks.authenticatedDmHistory = true; result.checks.reconnectAndSync = true;
      result.checks.localInvitationAccepted = true; result.checks.authenticatedHttpAndWssMessaging = true; result.authenticatedApplicationVerified = true;
    }
  }
} finally {
  sockets.forEach(client => client.disconnect());
  const evidence = process.env.DEADNET_EVIDENCE_DIR;
  if (evidence) { await mkdir(evidence, { recursive: true }); await writeFile(`${evidence}/public-proxy-results.json`, JSON.stringify(result, null, 2) + '\n'); }
  console.log(JSON.stringify(result, null, 2));
}
