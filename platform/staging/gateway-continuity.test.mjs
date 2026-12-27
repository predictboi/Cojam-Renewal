import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {randomUUID} from 'node:crypto';

test('gateway keeps ingress alive, bounds stalled probes and never replays mutations',async t=>{
  process.env.COJAM_LOCAL='1';
  const {proxy}=await import('./pg/gateway.mjs');
  const attempts=new Map();
  async function listen(server){
    server.listen(0,'127.0.0.1');
    await once(server,'listening');
    t.after(()=>{server.close();server.closeAllConnections()});
    return '127.0.0.1:'+server.address().port;
  }
  const target=await listen(createServer((req,res)=>{
    const count=(attempts.get(req.url)||0)+1;
    attempts.set(req.url,count);
    if(req.url==='/healthz/settlement'){res.writeHead(503);return res.end('unavailable')}
    if(req.url==='/healthz'&&count===1)return;
    if(count===1)return req.socket.destroy();
    res.end('fresh');
  }));
  const server=proxy(target,randomUUID());
  const origin='http://'+await listen(server);
  assert.ok(server.keepAliveTimeout>=120000);
  for(const path of ['/qa/release.json','/healthz']){
    const r=await fetch(origin+path,{signal:AbortSignal.timeout(4500)});
    assert.equal(await r.text(),'fresh');
    assert.match(r.headers.get('server-timing'),/^upstream;dur=\d+$/);
    assert.equal(r.headers.get('x-cojam-attempts'),'2');
    assert.equal(attempts.get(path),2);
  }
  for(const path of ['/healthz/settlement','/qa/extra','/qa/release.json?extra=1']){
    const r=await fetch(origin+path,path==='/qa/extra'?{method:'POST',body:'test'}:{});
    assert.equal(r.status,503);
    assert.equal(attempts.get(path),1);
  }
});
