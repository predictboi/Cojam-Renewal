// Read-only external staging monitor. Start before deploying the static site.
// node --use-env-proxy platform/app/e2e/zero-downtime.mjs <expected web commit> > samples.jsonl
import assert from 'node:assert/strict';
import {setTimeout as sleep} from 'node:timers/promises';
import {createHash} from 'node:crypto';
const target='https://cojam-daily-qa-6h.onrender.com';
const goal=process.argv[2];
assert.match(goal,/^[0-9a-f]{40}$/);
const origin=await read('/qa/release.json');
assert.equal(origin.status,200);
const start=JSON.parse(origin.body);
assert.notEqual(start.web,goal);
async function read(path){
  const t=Date.now();
  try{
    const response=await fetch(target+path,{cache:'no-store',credentials:'omit',redirect:'error',signal:AbortSignal.timeout(8000)});
    const body=await response.text();
    return {status:response.status,type:response.headers.get('content-type')??'',version:response.headers.get('x-cojam-web'),ms:Date.now()-t,body};
  }catch{return {status:0,ms:Date.now()-t,body:''}}
}
const routes=['/healthz','/','/operations?topics=1&lang=ko','/topics/round.json','/qa/release.json'];
const checked=new Map();
const digest=s=>createHash('sha256').update(s).digest('hex');
let failed=0,success=0;
for(let i=0;i<270;i++){
  const now=Date.now();
  const batch=await Promise.all(routes.map(read));
  const [health,home,ops,day,meta]=batch;
  const sample={time:new Date(now).toISOString(),codes:batch.map(r=>r.status),ms:batch.map(r=>r.ms),ok:false};
  try{
    const info=JSON.parse(meta.body);
    sample.version=info.web;
    sample.sameProcess=info.engine===start.engine&&info.boot===start.boot;
    sample.state=info.state;
    assert.ok(sample.sameProcess&&batch.every(r=>r.status===200));
    assert.equal(health.body,'COJAM daily staging');
    assert.equal(JSON.parse(day.body).markets.length,5);
    assert.ok(['ready','verifying'].includes(info.state));
    for(const page of [home,ops]){
      assert.match(page.type,/^text\/html\b/);
      assert.ok([goal,start.web].includes(page.version));
      const js=page.body.match(/src="(\/assets\/[\w.-]+\.js)"/)?.[1];
      assert.ok(js&&page.body.includes('id="root"'));
      if(!checked.has(page.version)){
        const css=page.body.match(/href="(\/assets\/[\w.-]+\.css)"/)?.[1];
        assert.ok(css);
        const [code,style]=await Promise.all([read(js),read(css)]);
        assert.match(code.type,/javascript/);
        assert.ok(style.status===200&&style.body.length>0);
        assert.match(style.type,/^text\/css\b/);
        assert.ok(code.status===200&&code.body.length>100000&&code.body.includes('opsAnalytics'));
        checked.set(page.version,{js,hash:digest(code.body)});
      }
      assert.equal(checked.get(page.version).js,js);
    }
    const ready=info.web===goal&&home.version===goal&&ops.version===goal&&info.state==='ready';
    success=ready?success+1:0;
    if(success===1){
      const prev=checked.get(start.web),current=checked.get(goal);
      assert.ok(prev&&current&&prev.js!==current.js);
      const old=await read(prev.js),sw=await read('/sw.js');
      assert.ok(old.status===200&&digest(old.body)===prev.hash);
      assert.match(old.type,/javascript/);
      assert.match(sw.type,/javascript/);
      assert.ok(sw.status===200&&sw.body.includes(current.js.slice(1)));
      sample.previousReadable=true;
      sample.workerMatches=true;
    }
    sample.ok=true;
  }catch{failed++;success=0}
  console.log(JSON.stringify(sample));
  if(success>=15)break;
  await sleep(Math.max(250,1500-(Date.now()-now)));
}
assert.ok(success>=15&&failed===0&&checked.size===2,'Inspect the recorded samples');
