/** Production acceptance: real Chrome contexts, real sockets, disposable SQLite.
 * Run after npm run build: node scripts/verify-phase7-browser.mjs
 * No app state is mocked. Transport fault injection closes actual WebSockets.
 * Tokens stay in process memory and are never included in evidence.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import Database from 'better-sqlite3';
import { io } from 'socket.io-client';
const root = await mkdtemp(join(tmpdir(), 'deadnet-phase7-'));
const evidence = process.env.DEADNET_EVIDENCE_DIR ?? join(root, 'evidence');
await mkdir(evidence, { recursive: true });
const port=Number(process.env.DEADNET_TEST_PORT ?? 4187), debugPort=Number(process.env.DEADNET_DEBUG_PORT ?? 9237);
const base = `http://127.0.0.1:${port}`, cdp = `http://127.0.0.1:${debugPort}`, dbPath = join(root, 'nested', 'acceptance.sqlite');
const delay = (ms) => new Promise(r => setTimeout(r, ms));
const results = { environment: { application: 'built Express single-origin application', browser: 'Chrome headless, isolated authenticated contexts', database: 'disposable file-backed SQLite', physicalLan: 'NOT PERFORMED', coldOfflineReload: 'NOT SUPPORTED; no service worker' }, checks: {} };
const requests = new Set();
const errors = [], sockets = [], sessions = [], contexts = [];
let server, chrome, browser;
async function poll(fn, label, timeout = 45000) { const end = Date.now()+timeout; let last; while(Date.now()<end) { try { if(await fn()) return; } catch(e) { last=e; } await delay(100); } throw Error(`Timeout: ${label}${last ? ` (${last.message})` : ''}`); }
async function start() {
 server = spawn(process.execPath, ['packages/backend/dist/index.js'], { env: { ...process.env, HOST:'127.0.0.1', PORT:String(port), DB_PATH:dbPath, DEPLOYMENT_MODE:'lan' }, stdio:['ignore','ignore','pipe'] });
 server.stderr.on('data', () => {});
 await poll(async()=> {if(server.exitCode!==null)throw Error('Backend failed to start');return (await fetch(`${base}/api/health`)).ok;}, 'backend start');
 assert.equal(query('SELECT count(*) AS n FROM devices')[0].n,results.checks['registration and bidirectional general messaging'] ? 3 : 0,'Unexpected database or listener');
}
async function stop(signal='SIGTERM') { if(!server || server.exitCode!==null) return; const exited=once(server,'exit'); server.kill(signal); await exited; }
async function connect(url) {
 const ws = new WebSocket(url); await new Promise((resolve,reject)=>{ws.addEventListener('open',resolve,{once:true});ws.addEventListener('error',reject,{once:true});});
 let next=0; const pending=new Map();
 ws.addEventListener('message',({data})=>{const m=JSON.parse(data);if(m.id){pending.get(m.id)?.(m);pending.delete(m.id);}if(m.method==='Network.requestWillBeSent')requests.add(m.params.request.url);if(m.method==='Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.text);});
 return { close:()=>ws.close(), send(method,params={}) {return new Promise((resolve,reject)=>{const id=++next;const timer=setTimeout(()=>{pending.delete(id);reject(Error('CDP timeout: '+method));},10000);pending.set(id,m=>{clearTimeout(timer);if(m.error) reject(Error(JSON.stringify(m.error))); else resolve(m.result);});ws.send(JSON.stringify({id,method,params}));});} };
}
async function page(context) {
 const {targetId}=await browser.send('Target.createTarget',{url:'about:blank',browserContextId:context});
 const targets=await (await fetch(`${cdp}/json/list`)).json();
 const session=await connect(targets.find(t=>t.id===targetId).webSocketDebuggerUrl);
 const p={...session,targetId, async eval(expression) {const r=await session.send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.text+': '+r.exceptionDetails.exception?.description);return r.result?.value;}, async until(expression) {await poll(()=>p.eval(expression),expression);}, async route(name){await p.eval(`location.hash=${JSON.stringify(name)}`);if(name==='intelligence'){await p.until('document.querySelector("main h1")?.textContent.includes("EMERGENCY INTELLIGENCE")');return;}await p.until(`document.querySelector('nav [aria-current="page"]')?.textContent.includes(${JSON.stringify(({messages:'Messages',sos:'SOS Centre',overview:'Overview','network-map':'Network Map',simulator:'Survival Simulator',settings:'Settings',intelligence:'Emergency Intelligence'})[name])})`);},async click(text,exact=false){await p.eval(`(()=>{const b=[...document.querySelectorAll('button')].find(b=>${exact?'b.textContent.trim()===':'b.textContent.includes('}${JSON.stringify(text)}${exact?'':')'});if(!b)throw Error('Missing button: '+${JSON.stringify(text)});b.click();})()`);}, async input(selector,value){await p.eval(`(()=>{const el=document.querySelector(${JSON.stringify(selector)});if(!el)throw Error('Missing input');Object.getOwnPropertyDescriptor(el instanceof HTMLTextAreaElement?HTMLTextAreaElement.prototype:HTMLInputElement.prototype,'value').set.call(el,${JSON.stringify(value)});el.dispatchEvent(new Event('input',{bubbles:true}));})()`);}, async screenshot(name){const shot=await p.send('Page.captureScreenshot',{format:'png'});await writeFile(join(evidence,`${name}.png`),Buffer.from(shot.data,'base64'));}};
 await p.send('Runtime.enable');await p.send('Network.enable');await p.send('Page.enable');
 await p.send('Page.addScriptToEvaluateOnNewDocument',{source:`(()=>{const Native=window.WebSocket;window.__transports=[];window.__faults=0;window.WebSocket=class extends Native{constructor(...args){super(...args);window.__transports.push(this);this.addEventListener('message',e=>{if(window.__dropSubmitAck && /^43/.test(e.data) && e.data.includes('"status":"sent"')){window.__dropSubmitAck=false;window.__faults++;e.stopImmediatePropagation();this.close();}},true);}send(data){if(window.__dropReceipt && typeof data==='string' && data.includes('"ack:received"')){window.__dropReceipt=false;window.__faults++;this.close();return;}super.send(data);}};})();`});
 await p.send('Emulation.setDeviceMetricsOverride',{width:1440,height:1080,deviceScaleFactor:1,mobile:false});
 await p.send('Page.navigate',{url:base});sessions.push(p);return p;
}
async function context(){const {browserContextId}=await browser.send('Target.createBrowserContext');contexts.push(browserContextId);return browserContextId;}
async function storage(p,store){return p.eval(`(async()=>{const info=(await indexedDB.databases()).find(x=>x.name.startsWith('deadnet-'));const db=await new Promise((res,rej)=>{const r=indexedDB.open(info.name);r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error);});const value=await new Promise((res,rej)=>{const r=db.transaction(${JSON.stringify(store)}).objectStore(${JSON.stringify(store)}).getAll();r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error);});db.close();return value;})()`);}
async function api(p,path,method='GET',body){return p.eval(`(async()=>{const info=(await indexedDB.databases()).find(x=>x.name.startsWith('deadnet-'));const db=await new Promise(res=>{const r=indexedDB.open(info.name);r.onsuccess=()=>res(r.result);});const identity=await new Promise(res=>{const r=db.transaction('identity').objectStore('identity').get('device');r.onsuccess=()=>res(r.result);});db.close();const r=await fetch('/api'+${JSON.stringify(path)},{method:${JSON.stringify(method)},headers:{Authorization:'Bearer '+identity.token,'Content-Type':'application/json'},${body===undefined?'':`body:JSON.stringify(${JSON.stringify(body)}),`}});return {status:r.status,body:await r.json(),cache:r.headers.get('cache-control')};})()`);}
async function register(p,name){await p.until('!!document.querySelector("input[aria-label=Username]")');await p.input('input[aria-label=Username]',name);await p.eval('document.querySelector("input[aria-label=Username]").closest("form").requestSubmit()');await p.until('document.body.innerText.includes("Local server: connected")');}
async function send(p,text){await p.input('#composer',text);await p.eval('document.querySelector("#composer").closest("form").requestSubmit()');await p.until('document.querySelector("#composer").value===""');}
async function sos(p,text,severity){await p.route('sos');await p.input('textarea',text);await p.click(severity,true);await p.click('Send SOS broadcast');await p.until('!!document.querySelector("[role=dialog]")');await p.click('Confirm and send');await p.until('!document.querySelector("[role=dialog]")');await p.until('document.querySelector("textarea").value===""');}
async function offline(p){await p.send('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:-1,uploadThroughput:-1});await p.eval('window.__transports.forEach(ws=>ws.close())');await p.until('document.body.innerText.includes("Local server: disconnected")');}
async function online(p){await p.send('Network.emulateNetworkConditions',{offline:false,latency:0,downloadThroughput:-1,uploadThroughput:-1});await p.until('document.body.innerText.includes("Local server: connected")');}
async function raw(p){const identity=(await storage(p,'identity'))[0];const s=io(base,{auth:{token:identity.token},transports:['websocket'],reconnection:false});sockets.push(s);await new Promise((res,rej)=>{s.once('connect',res);s.once('connect_error',rej);});return s;}
const ack=(s,event,payload)=>new Promise((resolve,reject)=>{s.timeout(8000).emit(event,payload,(error,result)=>error?reject(error):resolve(result));});
function check(name,details=true){results.checks[name]=details;console.log(`PASS ${name}`);}
function query(sql,...params){const db=new Database(dbPath,{readonly:true});try{return db.prepare(sql).all(...params);}finally{db.close();}}
try {
 await start();chrome=spawn('google-chrome',['--headless','--no-sandbox','--disable-gpu','--no-first-run',`--remote-debugging-port=${debugPort}`,`--user-data-dir=${join(root,'chrome')}`,'about:blank'],{stdio:'ignore'});
 await poll(async()=> (await fetch(`${cdp}/json/version`)).ok,'Chrome');
 browser=await connect((await (await fetch(`${cdp}/json/version`)).json()).webSocketDebuggerUrl);
 const ca=await context(), cb=await context(), cc=await context();
 const a=await page(ca), b=await page(cb), c=await page(cc);
 await register(a,'Coordinator');await register(b,'FieldMedic');await register(c,'Observer');
 await a.route('messages');await b.route('messages');
 let started=Date.now();await send(a,'P6 general A to B');await b.until('document.querySelector("[role=log]").innerText.includes("P6 general A to B")');const latency=Date.now()-started;
 await send(b,'P6 general B to A');await a.until('document.querySelector("[role=log]").innerText.includes("P6 general B to A")');
 await poll(async()=> (await storage(a,'messages')).some(m=>m.content==='P6 general A to B'&&m.deliveredCount===2),'2/2 delivery');
 assert(latency<500,`Local UI delivery took ${latency}ms`);
 const general=(await storage(a,'messages')).find(m=>m.content==='P6 general A to B');assert(Number.isFinite(Date.parse(general.serverTimestamp)));
 check('registration and bidirectional general messaging',{devices:3,localUiDeliveryMs:latency,delivered:'2/2',timestamp:'valid server ISO timestamp'});
 await a.click('FieldMedic (direct)');await b.click('Coordinator (direct)');await send(a,'P6 private A B');await b.until('document.querySelector("[role=log]").innerText.includes("P6 private A B")');
 const dm=(await storage(a,'messages')).find(m=>m.content==='P6 private A B');const cs=await raw(c);
 const denied=await ack(cs,'sync:request',{streams:[{streamId:dm.streamId,cursor:0}]});assert.equal(denied.streams[0].authorized,false);assert.equal(denied.streams[0].messages.length,0);
 const pair=dm.streamId.slice(3).split(':');const restDenied=await api(c,`/dms/${pair[0]}/history?streamId=${dm.streamId}`);assert.equal(restDenied.status,200);assert.notEqual(restDenied.body.streamId,dm.streamId);assert.equal(restDenied.body.messages.length,0);
 const thirdSend=await ack(cs,'message:submit',{id:crypto.randomUUID(),streamId:dm.streamId,kind:'dm',content:'intrusion',severity:'info',clientTimestamp:new Date().toISOString()});assert.equal(thirdSend.error.code,'FORBIDDEN');
 check('private direct message and third-device isolation');
 // UI channel create/join/leave and membership across two tabs sharing one identity.
 await a.eval('document.querySelector("button[aria-label=\\"Create channel\\"]").click()');await a.until('!!document.querySelector("[role=dialog] input")');await a.input('[role=dialog] input','rescue');await a.eval('document.querySelector("[role=dialog] form").requestSubmit()');await b.until('document.body.innerText.includes("rescue")');
 await a.click('rescue',true);await b.click('rescue',true);await b.click('Join channel');await b.until('[...document.querySelectorAll("button")].some(b=>b.textContent.includes("Leave channel"))');
 const btab=await page(cb);await btab.until('document.body.innerText.includes("Local server: connected")');await btab.route('messages');await btab.click('rescue',true);
 await send(a,'P6 rescue live');await b.until('document.querySelector("[role=log]").innerText.includes("P6 rescue live")');await btab.until('document.querySelector("[role=log]").innerText.includes("P6 rescue live")');
 await b.click('Leave channel');await b.until('[...document.querySelectorAll("button")].some(b=>b.textContent.includes("Join channel"))');await send(a,'P6 after leave');
 const channel=(await api(a,'/channels')).body.channels.find(x=>x.name==='rescue');await delay(250);
 assert(!(await storage(btab,'messages')).some(m=>m.content==='P6 after leave'));assert(!(await storage(b,'messages')).some(m=>m.content==='P6 after leave'));
 await b.click('Join channel');await poll(async()=> (await storage(b,'messages')).some(m=>m.content==='P6 after leave'),'historical channel recovery');
 await poll(async()=> (await storage(b,'pending_acks')).length===0,'no forbidden historical acknowledgements');
 check('channel create join leave',{liveTabs:2,revokedTabs:2,historicalRecovery:true,noUnauthorizedReceiptRetry:true});
 // Keep a tab for real multi-tab presence checks, then close it.
 await a.route('network-map');await a.until('document.querySelectorAll(".react-flow__node").length===4');
 await browser.send('Target.closeTarget',{targetId:btab.targetId});await delay(200);assert.equal(await a.eval('document.querySelectorAll(".react-flow__node").length'),4);
 check('real topology and multi-tab presence',{deviceNodes:3,serverNodes:1,closingOneTabKeepsDevice:true});
 await a.route('messages');await a.click('general',true);await b.click('general',true);
 // Lost device receipt, followed by actual transport interruption and a missed message.
 await b.eval('window.__dropReceipt=true');await send(a,'P6 receipt retry');await b.until('window.__faults===1');await offline(b);
 await poll(async()=> (await storage(b,'pending_acks')).length>0,'durable pending receipt');
 await send(a,'P6 missed while B offline');await sos(a,'P6 missed SOS warning','warning');
 await online(b);await b.until('document.querySelector("[role=log]").innerText.includes("P6 missed while B offline")');
 await poll(async()=> (await storage(b,'sos_broadcasts')).some(m=>m.content==='P6 missed SOS warning'),'missed SOS');
 await poll(async()=> (await storage(b,'pending_acks')).length===0,'receipt retry flush');
 await poll(async()=> (await storage(a,'messages')).some(m=>m.content==='P6 receipt retry'&&m.deliveredCount===2),'receipt count recovery');
 check('missed history SOS and pending receipt retry',{fault:'native WebSocket closed before one receipt send; Chrome network offline',pendingPersisted:true,missedMessagesRecovered:true});
 // Sender misses later receipt with a current cursor; reconnect repairs 1/2 to 2/2.
 await offline(b);await a.route('messages');await send(a,'P6 partial receipt');await poll(async()=> (await storage(a,'messages')).some(m=>m.content==='P6 partial receipt'&&m.deliveredCount===1),'partial1/2');
 await offline(a);await online(b);await poll(async()=> (await storage(b,'messages')).some(m=>m.content==='P6 partial receipt'),'B recovered partial');
 await online(a);await poll(async()=> (await storage(a,'messages')).some(m=>m.content==='P6 partial receipt'&&m.deliveredCount===2),'sender receipt repair2/2');check('sender current-cursor receipt repair');
 // Stop the actual backend, compose in the still-open application, restart same SQLite.
 await stop('SIGKILL');await a.until('document.body.innerText.includes("Local server: disconnected")');
 await send(a,'P6 offline ordered one');await send(a,'P6 offline ordered two');await sos(a,'P6 offline SOS critical','critical');
 const queued=await storage(a,'outbox');assert.equal(queued.length,3);assert.deepEqual([...queued].sort((x,y)=>x.queueOrder-y.queueOrder).map(m=>m.content),['P6 offline ordered one','P6 offline ordered two','P6 offline SOS critical']);
 await a.screenshot('offline-durable-outbox');await start();await a.until('document.body.innerText.includes("Local server: connected")');
 await poll(async()=> (await storage(a,'outbox')).length===0,'ordered outbox flushed');await poll(async()=> (await storage(b,'messages')).some(m=>m.content==='P6 offline ordered two'),'B after restart');
 const order=query('SELECT content FROM messages WHERE content LIKE ? ORDER BY rowid','P6 offline%').map(m=>m.content);assert.deepEqual(order,['P6 offline ordered one','P6 offline ordered two','P6 offline SOS critical']);
 const cursors=await storage(b,'cursors');const messages=await storage(b,'messages');for(const {streamId,cursor} of cursors){const seq=new Set(messages.filter(m=>m.streamId===streamId).map(m=>m.sequenceNumber));for(let n=1;n<=cursor;n++)assert(seq.has(n),`cursor gap ${streamId}:${n}`);}
 check('backend kill restart durable ordered queue',{queued:3,sqliteOrder:order,contiguousCursors:true});
 // Drop an actual server persistence acknowledgement; replay must keep one durable row/DOM item.
 await a.route('messages');await a.click('general',true);await a.eval('window.__dropSubmitAck=true');await a.input('#composer','P6 lost persistence ack');await a.eval('document.querySelector("#composer").closest("form").requestSubmit()');await a.until('window.__faults>=1');await offline(a);
 assert.equal(query('SELECT id FROM messages WHERE content=?','P6 lost persistence ack').length,1);assert.equal(query('SELECT * FROM delivery_records WHERE message_id=(SELECT id FROM messages WHERE content=?)','P6 lost persistence ack').length,2);assert((await storage(a,'outbox')).some(m=>m.content==='P6 lost persistence ack'));
 await online(a);await poll(async()=> (await storage(a,'outbox')).length===0,'duplicate resubmission recovery');assert.equal(query('SELECT id FROM messages WHERE content=?','P6 lost persistence ack').length,1);
 await a.until('[...document.querySelectorAll("[role=log] p")].filter(p=>p.textContent==="P6 lost persistence ack").length===1');
 check('lost persistence ack duplicate recovery',{durableBeforeAck:true,sqliteRows:1,renderedRows:1});
 // All SOS severities; no classifier endpoint exists or is involved.
 for(const severity of ['info','warning','critical','life-threatening']){await sos(b,`P6 severity ${severity}`,severity);await poll(async()=> (await storage(a,'sos_broadcasts')).some(m=>m.content===`P6 severity ${severity}`),`live SOS ${severity}`);assert.equal(query('SELECT id FROM messages WHERE content=?',`P6 severity ${severity}`).length,1);}
 await a.route('settings');await a.until('document.querySelector("[role=alert]")?.textContent.includes("Unacknowledged emergency")');
 await a.route('sos');await a.until('document.body.innerText.includes("P6 severity life-threatening")');
 const before=await storage(a,'sos_acknowledgements');assert.equal(before.length,0);
 await a.eval(`(()=>{const item=[...document.querySelectorAll('li')].find(li=>li.querySelector('p')?.textContent==='P6 severity life-threatening');[...item.querySelectorAll('button')].find(b=>b.textContent.includes('Acknowledge')).click();})()`);
 await poll(async()=> (await storage(a,'sos_acknowledgements')).some(r=>r.confirmed===true),'human ack confirmed');
 await a.send('Page.reload');await a.until('document.body.innerText.includes("You acknowledged this alert")');
 check('all SOS severities and human acknowledgement',{levels:4,criticalGlobalBanner:true,humanSeparateFromDeviceReceipt:true,humanConfirmedAfterReload:true,classifier:'absent and unused'});
 await a.route('messages');await a.click('general',true);const hostile='<img src=x onerror="window.__hostileExecuted=true"><script>window.__hostileExecuted=true</script>';
 await send(a,hostile);await b.route('messages');await b.click('general',true);await b.until(`document.querySelector('[role=log]').textContent.includes(${JSON.stringify(hostile)})`);assert.equal(await b.eval('Boolean(window.__hostileExecuted || document.querySelector("[role=log] img, [role=log] script"))'),false);
 // Real protocol/security envelopes in these browser identities.
 const as=await raw(a);const original=(await storage(a,'messages')).find(m=>m.content==='P6 lost persistence ack');
 const conflict=await ack(as,'message:submit',{id:original.id,streamId:original.streamId,kind:'channel',content:'altered',severity:'info',clientTimestamp:new Date().toISOString()});assert.equal(conflict.error.code,'ID_CONFLICT');
 assert.equal((await ack(as,'message:submit',{})).error.code,'VALIDATION_ERROR');
 assert.equal((await ack(as,'message:submit',{id:crypto.randomUUID(),streamId:'channel:general',kind:'channel',content:'災'.repeat(1500),severity:'info',clientTimestamp:new Date().toISOString()})).error.code,'VALIDATION_ERROR');
 assert.equal((await fetch(`${base}/api/devices`,{headers:{Authorization:`Bearer ${'0'.repeat(64)}`}})).status,401);
 const invalid=io(base,{auth:{token:'0'.repeat(64)},transports:['websocket'],reconnection:false});sockets.push(invalid);assert.equal(await new Promise(r=>invalid.once('connect_error',e=>r(e.message))),'AUTH_INVALID');
 const secretKeys=/token|hash|authorization/i;const devices=await api(a,'/devices');assert(!Object.keys(devices.body.devices[0]).some(k=>secretKeys.test(k)));assert.equal(devices.cache,'no-store');
 for(const p of [a,b,c])assert.equal(await p.eval('Object.keys(localStorage).some(k=>/token|identity/i.test(k)) || /[a-f0-9]{64}/.test(document.body.innerText)'),false);
 const rateSocket=await raw(c);let rate;for(let n=0;n<65;n++){rate=await ack(rateSocket,'message:submit',{id:crypto.randomUUID(),streamId:'channel:general',kind:'channel',content:`rate ${n}`,severity:'info',clientTimestamp:new Date().toISOString()});if(rate.error?.code==='RATE_LIMITED')break;}assert.equal(rate.error?.code,'RATE_LIMITED');
 check('security boundaries',{hostileTextEscaped:true,invalidRestToken:401,invalidSocketToken:true,conflictingId:true,malformedPayload:true,utf8Limit:true,rateLimit:true,noSecretsInUIOrLocalStorage:true,noStoreHeaders:true});
 // File-backed transaction rollback is observed directly, then verified across restart.
 {const db=new Database(dbPath);const before=db.prepare('SELECT count(*) AS n FROM channels').get().n;try{db.transaction(()=>{db.prepare("INSERT INTO channels(channel_id,name,description,is_default,created_at) VALUES('rollback-test','rollback-test','',0,?)").run(new Date().toISOString());throw Error('intentional rollback');})();}catch(e){assert.equal(e.message,'intentional rollback');}assert.equal(db.prepare('SELECT count(*) AS n FROM channels').get().n,before);db.close();}
 await stop();await start();await a.until('document.body.innerText.includes("Local server: connected")');assert.equal(query("SELECT * FROM channels WHERE channel_id='rollback-test'").length,0);assert(query('SELECT * FROM channels WHERE channel_id=?',channel.channelId).length===1);
 await a.route('messages');await a.click('general',true);await a.send('Page.reload');await a.until('document.querySelector("[role=log]")?.textContent.includes("P6 offline ordered one")');check('SQLite restart rollback and browser reload persistence');
 await poll(async()=> (await api(a,'/stats')).body.connectedDevices===3,'all device sessions restored');
 const stats=(await api(a,'/stats')).body;
 assert.equal(stats.devices,3);assert.equal(stats.connectedDevices,3);
 assert.equal(stats.messages,query('SELECT count(*) AS n FROM messages')[0].n);
 assert.equal(stats.sosBroadcasts,query('SELECT count(*) AS n FROM sos_broadcasts')[0].n);
 check('dashboard statistics match durable server counts',{devices:stats.devices,connected:stats.connectedDevices,messages:stats.messages,sos:stats.sosBroadcasts});
 // All pages at each actual viewport; complete names, focus and labels remain inspectable.
 results.responsive=[];
 for(const width of [390,768,1024,1440]){await a.send('Emulation.setDeviceMetricsOverride',{width,height:1080,deviceScaleFactor:1,mobile:false});for(const route of ['overview','messages','sos','network-map','simulator','intelligence','settings']){await a.route(route);await delay(150);const layout=await a.eval('({width:innerWidth,scroll:document.documentElement.scrollWidth,labels:[...document.querySelectorAll("main input, main textarea, main select")].every(el=>!!(el.labels?.length || el.getAttribute("aria-label"))),phaseNumbers:/Phase [0-9]/.test(document.body.innerText)})');assert(layout.scroll<=width,`Overflow ${route}@${width}: ${layout.scroll}`);assert(layout.labels,`Missing label ${route}`);assert(!layout.phaseNumbers);results.responsive.push({route,width,overflow:false,labels:true});if(['overview','network-map','simulator'].includes(route))await a.screenshot(`${route}-${width}`);}}
 await a.send('Input.dispatchKeyEvent',{type:'keyDown',key:'Tab',code:'Tab',windowsVirtualKeyCode:9});await a.send('Input.dispatchKeyEvent',{type:'keyUp',key:'Tab',code:'Tab',windowsVirtualKeyCode:9});
 assert(await a.eval('document.activeElement.matches("button,input,a,select,textarea")'));const focus=await a.eval('getComputedStyle(document.activeElement).outlineWidth');assert.notEqual(focus,'0px');
 check('responsive and keyboard inspection',{pages:7,widths:[390,768,1024,1440],horizontalOverflow:false,formLabels:true,keyboardFocusOutline:focus});
 await a.route('network-map');await a.until('document.querySelectorAll(".react-flow__node").length===4');await a.screenshot('live-network-map');
 // Simulators use only local graph state. Snapshot real stores/server counts.
 const realBefore={messages:(await storage(a,'messages')).length,sos:(await storage(a,'sos_broadcasts')).length,outbox:(await storage(a,'outbox')).length,server:query('SELECT count(*) AS n FROM messages')[0].n};
 await a.route('simulator');await a.until('document.querySelectorAll(".react-flow__node").length===6');
 for(const [button,route,outcome] of [['A · Normal operation','A → B → D → F','Delivered'],['B · Relay failure','A → C → E → F','Delivered'],['C · Network partition','No available route','Undeliverable']]){await a.click(button);await a.until(`document.querySelector('[data-testid=simulation-route]').textContent===${JSON.stringify(route)}`);await a.click('Send simulated message');await a.until(`document.querySelector('[data-testid=simulation-outcome]').textContent===${JSON.stringify(outcome)}`);check(`simulator ${button}`,{route,outcome});}
 await a.click('Restore node');await a.until('document.querySelector("[data-testid=simulation-route]").textContent==="A → C → E → F"');await a.click('Reset simulation');await a.until('document.querySelector("[data-testid=simulation-outcome]").textContent==="Ready"');
 const realAfter={messages:(await storage(a,'messages')).length,sos:(await storage(a,'sos_broadcasts')).length,outbox:(await storage(a,'outbox')).length,server:query('SELECT count(*) AS n FROM messages')[0].n};assert.deepEqual(realAfter,realBefore);check('simulator restoration reset and isolation',{before:realBefore,after:realAfter});
 assert.equal(errors.length,0);results.runtimeExceptions=errors;
 results.externalApplicationRequests=[...requests].filter(url=>/^https?:/.test(url)&&!url.startsWith(base));
 assert.deepEqual(results.externalApplicationRequests,[]);
 await writeFile(join(evidence,'browser-results.json'),JSON.stringify(results,null,2)+'\n');console.log(`Evidence: ${evidence}`);
} catch(error) {results.failure=error.message;await writeFile(join(evidence,'browser-results.json'),JSON.stringify(results,null,2)+'\n');for(const [n,p] of sessions.entries()){try{await p.screenshot(`failure-${n}`);}catch{}}throw error;}
finally {sockets.forEach(s=>s.disconnect());for(const p of sessions)p.close();if(browser){for(const id of contexts){try{await browser.send('Target.disposeBrowserContext',{browserContextId:id});}catch{}}browser.close();}if(chrome){chrome.kill('SIGTERM');}await stop();}
