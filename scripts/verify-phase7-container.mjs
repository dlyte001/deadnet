/** Optional local container smoke test. Requires a previously built image. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
const engine=process.env.DEADNET_CONTAINER_ENGINE??'podman';
if(!['podman','docker'].includes(engine))throw Error('Use podman or docker');
const image=process.env.DEADNET_CONTAINER_IMAGE??'deadnet:phase7';
const name=`deadnet-phase7-check-${Date.now()}`, volume=`${name}-data`, base='http://127.0.0.1:4197';
const run=(...args)=>execFileSync(engine,args,{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
let created=false;
async function healthy(){for(let n=0;n<100;n++){try{const response=await fetch(`${base}/api/health`);if(response.ok){const body=await response.json();assert.equal(body.database,'ready');return;}}catch{}await delay(200);}throw Error('Container health timeout');}
try{
 run('volume','create',volume);created=true;
 run('run','--detach','--name',name,'--publish','127.0.0.1:4197:4000','--volume',`${volume}:/app/data`,image);
 await healthy();assert.equal(run('exec',name,'id','-u'),'1000');run('exec',name,'test','-f','/app/LICENSE');
 assert((await(await fetch(base)).text()).includes('<div id="root">'));
 run('healthcheck','run',name);
 const response=await fetch(`${base}/api/register`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({username:'ContainerJudge'})});assert.equal(response.status,201);const {token}=await response.json();
 run('stop','--time','15',name);run('start',name);await healthy();
 const stats=await(await fetch(`${base}/api/stats`,{headers:{Authorization:`Bearer ${token}`}})).json();assert.equal(stats.devices,1);
 const result={engine,image,nonRootUid:1000,mitLicenseIncluded:true,productionFrontend:true,healthcheck:true,sqliteReady:true,persistenceAcrossContainerRestart:true,registrationAndAuthentication:true,scope:'disposable local named volume only; no public deployment'};
 if(process.env.DEADNET_CONTAINER_EVIDENCE)await writeFile(process.env.DEADNET_CONTAINER_EVIDENCE,JSON.stringify(result,null,2)+'\n');
 console.log(JSON.stringify(result,null,2));
}finally{if(created){try{run('rm','--force',name);}catch{}run('volume','rm',volume);}}
