/** Production Chrome smoke test. Start backend :4170 and Chrome CDP :9224 first.
 * Uses disposable browser contexts; no real transport is used by the simulator.
 */
import { mkdir, writeFile } from "node:fs/promises";
const base = process.env.DEADNET_TEST_ORIGIN ?? "http://127.0.0.1:4170";
const cdp = process.env.DEADNET_CDP_URL ?? "http://127.0.0.1:9224";
const evidence = process.env.DEADNET_EVIDENCE_DIR ?? "/tmp/deadnet-phase5-browser";
await mkdir(evidence, { recursive: true });
const errors = [], requests = new Set();
async function connect(url) {
  const ws = new WebSocket(url);
  await new Promise((resolve, reject) => { ws.addEventListener("open", resolve, { once: true }); ws.addEventListener("error", reject, { once: true }); });
  let next = 0; const pending = new Map();
  ws.addEventListener("message", ({ data }) => {
    const message = JSON.parse(data);
    if (message.id) { pending.get(message.id)?.(message); pending.delete(message.id); }
    if (message.method === "Runtime.exceptionThrown") errors.push(message.params.exceptionDetails);
    if (message.method === "Network.requestWillBeSent") requests.add(message.params.request.url);
  });
  return { close: () => ws.close(), send(method, params = {}) {
    return new Promise((resolve, reject) => { const id = ++next; pending.set(id, (message) => message.error ? reject(new Error(JSON.stringify(message.error))) : resolve(message.result)); ws.send(JSON.stringify({ id, method, params })); });
  } };
}
const browser = await connect((await (await fetch(`${cdp}/json/version`)).json()).webSocketDebuggerUrl);
const sessions = [];
async function page(context) {
  const { targetId } = await browser.send("Target.createTarget", { url: "about:blank", browserContextId: context });
  const targets = await (await fetch(`${cdp}/json/list`)).json();
  const session = await connect(targets.find((t) => t.id === targetId).webSocketDebuggerUrl);
  const evaluate = async (expression) => {
    const result = await session.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails));
    return result.result?.value;
  };
  const until = async (expression) => { for (let n = 0; n < 150; n++) { if (await evaluate(expression)) return; await new Promise((r) => setTimeout(r, 100)); } console.error(await evaluate(`JSON.stringify({text:document.body.innerText,canvas:document.querySelector('.network-canvas')?.getBoundingClientRect().toJSON(),nodes:[...document.querySelectorAll('.react-flow__node')].map(n=>({text:n.innerText,box:n.getBoundingClientRect().toJSON()})),edges:document.querySelectorAll('.react-flow__edge').length})`)); throw new Error(`Timed out: ${expression}`); };
  await session.send("Runtime.enable"); await session.send("Network.enable");
  await session.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1080, deviceScaleFactor: 1, mobile: false });
  await session.send("Page.navigate", { url: base });
  const result = { ...session, targetId, evaluate, until,
    async screenshot(name) { await new Promise((r) => setTimeout(r, 250)); const shot = await session.send("Page.captureScreenshot", { format: "png" }); await writeFile(`${evidence}/${name}.png`, Buffer.from(shot.data, "base64")); },
    async clickText(text) { await evaluate(`(()=>{ const button=[...document.querySelectorAll('button')].find(b=>b.textContent.trim().includes(${JSON.stringify(text)})); if(!button) throw Error('Button missing'); button.click(); })()`); },
    async register(name) { await until('!!document.querySelector("input[aria-label=Username]")'); await evaluate(`(()=>{const input=document.querySelector('input[aria-label=Username]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,${JSON.stringify(name)});input.dispatchEvent(new Event('input',{bubbles:true}));input.closest('form').requestSubmit();})()`); await until('document.body.innerText.includes("Local server: connected")'); },
  };
  sessions.push(result); return result;
}
async function context() { return (await browser.send("Target.createBrowserContext")).browserContextId; }
async function countStorage(p) {
  return p.evaluate(`(async()=>{ const out={}; for(const info of await indexedDB.databases()){if(!info.name.startsWith('deadnet-')) continue; const db=await new Promise((resolve,reject)=>{const r=indexedDB.open(info.name);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);}); for(const name of ['messages','outbox','sos_broadcasts']){out[name]=await new Promise((resolve,reject)=>{const r=db.transaction(name).objectStore(name).count();r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});} db.close();} return out;})()`);
}
const results = {};
const firstContext = await context(), secondContext = await context();
try {
  const coordinator = await page(firstContext); await coordinator.register("Coordinator");
  await coordinator.evaluate('location.hash="network-map"');
  await coordinator.until('document.querySelectorAll(".react-flow__node").length===2');
  const medic = await page(secondContext); await medic.register("FieldMedic");
  await coordinator.until('document.querySelectorAll(".react-flow__node").length===3');
  await coordinator.until('document.querySelectorAll(".react-flow__edge").length===2');
  await coordinator.until(`(()=>{ const canvas=document.querySelector('.network-canvas').getBoundingClientRect();return [...document.querySelectorAll('.react-flow__node')].every(n=>{const r=n.getBoundingClientRect();return r.top>=canvas.top && r.bottom<=canvas.bottom && r.left>=canvas.left && r.right<=canvas.right;});})()`);
  await coordinator.evaluate(`(()=>{const input=document.querySelector('select[aria-label="Inspect connected device"]');const option=[...input.options].find(o=>o.textContent.includes('FieldMedic'));Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(input,option.value);input.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  await coordinator.until('document.body.innerText.includes("Client ↔ DEADNET server")');
  results.live = { authenticatedDevices: 2, serverNodes: 1, serverMediatedEdges: 2, selectedDevicePanel: true };
  await coordinator.screenshot("live-network-map");
  const secondMedicTab = await page(secondContext);
  await secondMedicTab.until('document.body.innerText.includes("Local server: connected")');
  await browser.send("Target.closeTarget", { targetId: medic.targetId });
  await new Promise((r) => setTimeout(r, 400));
  if (!(await coordinator.evaluate('document.querySelectorAll(".react-flow__node").length===3'))) throw new Error("Multi-tab device disappeared before last disconnect");
  await browser.send("Target.closeTarget", { targetId: secondMedicTab.targetId });
  await coordinator.until('document.querySelectorAll(".react-flow__node").length===2');
  results.presence = { firstConnectAdded: true, closingOneTabKeptDevice: true, lastDisconnectRemoved: true };
  const before = await countStorage(coordinator);
  await coordinator.evaluate('location.hash="simulator"');
  await coordinator.until('document.querySelectorAll(".react-flow__node").length===6');
  const route = () => coordinator.evaluate('document.querySelector("[data-testid=simulation-route]").textContent');
  for (const scenario of [{ button: "A · Normal operation", route: "A → B → D → F", outcome: "Delivered", file: "simulator-normal" }, { button: "B · Relay failure", route: "A → C → E → F", outcome: "Delivered", file: "simulator-relay-failure" }, { button: "C · Network partition", route: "No available route", outcome: "Undeliverable", file: "simulator-partition" }]) {
    await coordinator.clickText(scenario.button);
    await coordinator.until(`document.querySelector('[data-testid=simulation-route]').textContent===${JSON.stringify(scenario.route)}`);
    await coordinator.clickText("Send simulated message");
    await coordinator.until(`document.querySelector('[data-testid=simulation-outcome]').textContent===${JSON.stringify(scenario.outcome)}`);
    results[scenario.file] = { route: await route(), outcome: scenario.outcome };
    await coordinator.screenshot(scenario.file);
  }
  // In-flight failure: disable the planned first relay before the first hop.
  await coordinator.clickText("A · Normal operation"); await coordinator.clickText("Send simulated message");
  await coordinator.clickText("Disable node");
  await coordinator.until('document.querySelector("[data-testid=simulation-outcome]").textContent==="Delivered"');
  results.inFlightReroute = true;
  const after = await countStorage(coordinator);
  if (JSON.stringify(before) !== JSON.stringify(after)) throw new Error(`Simulation changed real history: ${JSON.stringify({before, after})}`);
  results.simulationIsolation = { before, after };
  // Real React Flow zoom and fit controls.
  const transform = await coordinator.evaluate('document.querySelector(".react-flow__viewport").style.transform');
  await coordinator.evaluate('document.querySelector(".react-flow__controls-zoomin").click()');
  await coordinator.until(`document.querySelector('.react-flow__viewport').style.transform!==${JSON.stringify(transform)}`);
  await coordinator.evaluate('document.querySelector(".react-flow__controls-fitview").click()');
  results.zoomAndFit = true;
  // Mobile controls stay available beneath a correctly sized canvas.
  await coordinator.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await coordinator.until('Math.round(document.querySelector(".network-canvas").getBoundingClientRect().height)===390');
  results.mobile = await coordinator.evaluate('({width:innerWidth,overflow:document.documentElement.scrollWidth>innerWidth,canvasHeight:Math.round(document.querySelector(".network-canvas").getBoundingClientRect().height),sourceControl:!!document.querySelector("select[aria-label=\\"Simulated source\\"]")})');
  if (results.mobile.overflow) throw new Error("Mobile page has horizontal overflow");
  await coordinator.screenshot("simulator-mobile");
  // Reduced-motion preference is observed while the page remains mounted.
  await coordinator.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  await coordinator.clickText("A · Normal operation"); await coordinator.clickText("Send simulated message");
  await coordinator.until('document.querySelector("[data-testid=simulation-outcome]").textContent==="Delivered"');
  results.reducedMotion = await coordinator.evaluate('document.body.innerText.includes("Reduced motion: instant") && !document.querySelector("animateMotion")');
  await coordinator.clickText("Reset simulation");
  await coordinator.until('document.querySelector("[data-testid=simulation-outcome]").textContent==="Ready"');
  results.reset = true;
  results.runtimeExceptions = errors;
  results.externalApplicationRequests = [...requests].filter((url) => /^https?:/.test(url) && !url.startsWith(base));
  if (errors.length || results.externalApplicationRequests.length) throw new Error("Unexpected runtime exception or external application request");
  await writeFile(`${evidence}/browser-results.json`, JSON.stringify(results, null, 2) + "\n");
  console.log(JSON.stringify(results, null, 2));
} finally {
  for (const session of sessions) session.close();
  await browser.send("Target.disposeBrowserContext", { browserContextId: firstContext });
  await browser.send("Target.disposeBrowserContext", { browserContextId: secondContext });
  browser.close();
}
