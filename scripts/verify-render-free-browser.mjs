/** Production browser recovery after deleting only this runner's disposable hosted DB. Not Render/public verification. */
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { createServer as httpsServer } from 'node:https';
import { request as httpRequest } from 'node:http';
import { connect as tcpConnect } from 'node:net';
import { randomBytes } from 'node:crypto';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
const root=await mkdtemp(join(tmpdir(),'deadnet-render-free-'));
const evidence=process.env.DEADNET_EVIDENCE_DIR??join(root,'evidence');await mkdir(evidence,{recursive:true});
const origin='https://localhost:4487', code=randomBytes(24).toString('hex'), results={scope:'local TLS proxy + production Express + disposable Chrome/SQLite; not public hosting',checks:{}};
const connections=new Set(),sessions=[];let server,chrome,browser,proxy;
const delay=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn,label){for(let n=0;n<200;n++){try{if(await fn())return;}catch{}await delay(100);}throw Error('Timeout: '+label);}
async function cdp(url){const ws=new WebSocket(url);await once(ws,'open');let id=0;const pending=new Map();ws.addEventListener('message',({data})=>{const m=JSON.parse(data);if(m.id)pending.get(m.id)?.(m);});return {close:()=>ws.close(),send(method,params={}){return new Promise((resolve,reject)=>{const n=++id,timer=setTimeout(()=>{pending.delete(n);reject(Error('CDP timeout '+method));},15000);pending.set(n,m=>{pending.delete(n);clearTimeout(timer);if(m.error)reject(Error(m.error.message));else resolve(m.result);});ws.send(JSON.stringify({id:n,method,params}));});}};}
try{
 execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-keyout',join(root,'key.pem'),'-out',join(root,'cert.pem'),'-days','1','-subj','/CN=localhost','-addext','subjectAltName=DNS:localhost'],{stdio:'ignore'});
 const startBackend=()=>{ server=spawn(process.execPath,['packages/backend/dist/index.js'],{env:{...process.env,NODE_ENV:'production',HOST:'127.0.0.1',PORT:'4188',DB_PATH:join(root,'data','demo.sqlite'),DEPLOYMENT_MODE:'hosted',STORAGE_MODE:'ephemeral',PUBLIC_ORIGIN:origin,TRUST_PROXY:'true',TRUSTED_PROXIES:'10.0.0.0/8,127.0.0.1/32',REGISTRATION_MODE:'invite',REGISTRATION_CODE:code},stdio:'ignore'}); };
 startBackend();
 await until(async()=> (await fetch('http://127.0.0.1:4188/api/health')).ok,'backend');
 proxy=httpsServer({key:await readFile(join(root,'key.pem')),cert:await readFile(join(root,'cert.pem'))},(req,res)=>{
   const headers={...req.headers,'x-forwarded-proto':'https','x-forwarded-for':req.socket.remoteAddress};
   const upstream=httpRequest({hostname:'127.0.0.1',port:4188,path:req.url,method:req.method,headers},r=>{res.writeHead(r.statusCode,r.headers);r.pipe(res);});upstream.on('error',()=>{res.writeHead(502);res.end();});req.pipe(upstream);
 });
 proxy.on('connection',socket=>{connections.add(socket);socket.on('close',()=>connections.delete(socket));});
 proxy.on('upgrade',(req,socket,head)=>{const upstream=tcpConnect(4188,'127.0.0.1',()=>{const headers={...req.headers,'x-forwarded-proto':'https','x-forwarded-for':req.socket.remoteAddress};upstream.write(`${req.method} ${req.url} HTTP/1.1\r\n${Object.entries(headers).map(([key,value])=>`${key}: ${value}`).join('\r\n')}\r\n\r\n`);if(head.length)upstream.write(head);socket.pipe(upstream);upstream.pipe(socket);});socket.on('error',()=>upstream.destroy());upstream.on('error',()=>socket.destroy());socket.on('close',()=>upstream.destroy());});
 await new Promise(r=>proxy.listen(4487,'127.0.0.1',r));
 chrome=spawn('google-chrome',['--headless','--no-sandbox','--disable-gpu','--ignore-certificate-errors','--no-first-run','--remote-debugging-port=9238',`--user-data-dir=${join(root,'chrome')}`,'about:blank'],{stdio:'ignore'});
 await until(async()=> (await fetch('http://127.0.0.1:9238/json/version')).ok,'Chrome');browser=await cdp((await(await fetch('http://127.0.0.1:9238/json/version')).json()).webSocketDebuggerUrl);
 for(const name of ['HostedCoordinator','HostedMedic']){
  const {browserContextId}=await browser.send('Target.createBrowserContext');const {targetId}=await browser.send('Target.createTarget',{url:'about:blank',browserContextId});const list=await(await fetch('http://127.0.0.1:9238/json/list')).json();const session=await cdp(list.find(t=>t.id===targetId).webSocketDebuggerUrl);sessions.push(session);
  session.eval=async(expression)=>{const r=await session.send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw Error('Browser evaluation failed');return r.result?.value;};await session.send('Page.navigate',{url:origin});
  await until(()=>session.eval('document.body.innerText.includes("Public demonstration") && !!document.querySelector("input[type=password]")'),'hosted invitation UI');
  assert.equal(await session.eval('document.body.innerText.includes("identities, messages and server history may reset")'),true);
  assert.equal(await session.eval('!![...document.querySelectorAll("nav button")].find(b=>b.textContent.includes("Emergency Intelligence"))'),false);
  const denied=await session.eval(`fetch('/api/register',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({username:'Denied'})}).then(r=>r.status)`);assert.equal(denied,403);
  await session.eval(`(()=>{const values=[${JSON.stringify(name)},${JSON.stringify(code)}];[...document.querySelectorAll('form input')].forEach((el,i)=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,values[i]);el.dispatchEvent(new Event('input',{bubbles:true}));});})()`);
  await session.eval('document.querySelector("form").requestSubmit()');await until(()=>session.eval('document.body.innerText.includes("Local server: connected") && document.body.innerText.includes("fictional data only")'),'authenticated hosted socket');
  assert.equal(await session.eval('document.body.innerText.includes("identities, messages and server history may reset")'),true);
  await session.eval('location.hash="messages"');await until(()=>session.eval('!!document.querySelector("#composer")'),'message composer');
  await until(()=>session.eval('!![...document.querySelectorAll("button")].find(b=>b.textContent.trim()==="general")'),'general channel loaded');
  await session.eval('[...document.querySelectorAll("button")].find(b=>b.textContent.trim()==="general").click()');
  await until(()=>session.eval('document.body.innerText.includes("channel:general")'),'general channel selected');
 }
 await sessions[0].eval(`(()=>{const el=document.querySelector('#composer');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(el,'Hosted fictional message');el.dispatchEvent(new Event('input',{bubbles:true}));})()`);await sessions[0].eval('document.querySelector("#composer").closest("form").requestSubmit()');
 await until(()=>sessions[1].eval('document.querySelector("[role=log]").innerText.includes("Hosted fictional message")'),'real HTTPS/WSS messaging');
 const security=await sessions[0].eval(`fetch('/api/health').then(async r=>({body:await r.json(),hsts:r.headers.get('strict-transport-security'),csp:r.headers.get('content-security-policy')}))`);assert.equal(security.body.database,'ready');assert(security.hsts);assert(security.csp.includes("script-src 'self'"));
 assert.equal((await fetch('http://127.0.0.1:4188/api/devices')).status,426);
 // Keep both browser contexts open while resetting ONLY this disposable test database.
 assert.equal(security.body.storageMode,'ephemeral');
 const stopped=once(server,'exit');server.kill('SIGTERM');await stopped;
 await rm(join(root,'data'),{recursive:true,force:true});startBackend();
 await until(async()=> (await fetch('http://127.0.0.1:4188/api/health')).ok,'fresh ephemeral database');
 for(const session of sessions){
  await until(()=>session.eval('document.body.innerText.includes("Automatic authentication retries have stopped")'),'stale hosted identity recovery');
  await session.send('Page.reload');
  await until(()=>session.eval('document.body.innerText.includes("Automatic authentication retries have stopped")'),'rejected identity remains stopped after reload');
  assert.equal(await session.eval('!![...document.querySelectorAll("button")].find(b=>b.textContent.includes("Reset identity and re-register"))'),true);
  if(session===sessions[0]){const shot=await session.send('Page.captureScreenshot',{format:'png'});await writeFile(join(evidence,'stale-identity-recovery.png'),Buffer.from(shot.data,'base64'));}
  await session.eval('[...document.querySelectorAll("button")].find(b=>b.textContent.includes("Reset identity and re-register")).click()');
  await until(()=>session.eval('!!document.querySelector("input[type=password]")'),'invitation requested again');
  assert.equal(await session.eval(`fetch('/api/register',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({username:'DeniedAgain'})}).then(r=>r.status)`),403);
  const name=session===sessions[0]?'FreshCoordinator':'FreshMedic';
  await session.eval(`(()=>{const values=[${JSON.stringify(name)},${JSON.stringify(code)}];[...document.querySelectorAll('form input')].forEach((el,i)=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,values[i]);el.dispatchEvent(new Event('input',{bubbles:true}));});})()`);
  await session.eval('document.querySelector("form").requestSubmit()');
  await until(()=>session.eval('document.body.innerText.includes("Local server: connected")'),'fresh identity authenticated');
  await session.eval('location.hash="messages"');await until(()=>session.eval('!!document.querySelector("#composer")'),'fresh composer');
  await until(()=>session.eval('!![...document.querySelectorAll("button")].find(b=>b.textContent.trim()==="general")'),'general channel loaded');
  await session.eval('[...document.querySelectorAll("button")].find(b=>b.textContent.trim()==="general").click()');
  await until(()=>session.eval('document.body.innerText.includes("channel:general")'),'fresh general');
  assert.equal(await session.eval('document.querySelector("[role=log]").innerText.includes("Hosted fictional message")'),false);
 }
 await sessions[0].eval(`(()=>{const el=document.querySelector('#composer');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(el,'After ephemeral reset');el.dispatchEvent(new Event('input',{bubbles:true}));})()`);
 await sessions[0].eval('document.querySelector("#composer").closest("form").requestSubmit()');
 await until(()=>sessions[1].eval('document.querySelector("[role=log]").innerText.includes("After ephemeral reset")'),'messaging after reset');
 results.checks={invitationRequired:true,hostedNoticesBeforeAndAfterRegistration:true,actualHttpsAndWebSocketMessaging:true,sqliteHealth:true,hsts:true,csp:true,rawHttpRejected:true,unfinishedNavigationHidden:true,ephemeralNotice:true,realDatabaseReset:true,staleIdentityStops:true,reloadKeepsRecovery:true,invitationStillRequiredAfterReset:true,newIdentityMessaging:true,oldHistoryClearedOnlyByUser:true,publicDeployment:false};
 await sessions[0].eval('location.hash="overview"');await until(()=>sessions[0].eval('document.body.innerText.includes("https://localhost:4487")'),'advertised HTTPS address');
 const shot=await sessions[0].send('Page.captureScreenshot',{format:'png'});await writeFile(join(evidence,'hosted-demo.png'),Buffer.from(shot.data,'base64'));await writeFile(join(evidence,'hosted-results.json'),JSON.stringify(results,null,2)+'\n');console.log(JSON.stringify(results,null,2));console.log('Evidence: '+evidence);
}catch(error){
 await writeFile(join(evidence,'hosted-failure.json'),JSON.stringify({failure:error.message,pages:await Promise.all(sessions.map(s=>s.eval('document.body.innerText').catch(()=>'(unavailable)')))},null,2)+'\n');
 for(const [index,s] of sessions.entries()){try{const shot=await s.send('Page.captureScreenshot',{format:'png'});await writeFile(join(evidence,`hosted-failure-${index}.png`),Buffer.from(shot.data,'base64'));}catch{}}
 throw error;
}finally{for(const s of sessions)s.close();if(browser){try{await browser.send('Browser.close');}catch{}browser.close();}if(chrome)chrome.kill('SIGTERM');for(const socket of connections)socket.destroy();if(proxy)await new Promise(r=>proxy.close(r));if(server&&server.exitCode===null){const done=once(server,'exit');server.kill('SIGTERM');await done;}}
