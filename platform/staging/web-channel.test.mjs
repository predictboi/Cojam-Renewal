import {test} from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync} from 'node:crypto';
import {mkdtemp,readFile,rm,writeFile,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {publish} from './publish-web.mjs';
import {webChannel,publicAsset} from './web-channel.mjs';

async function fixture(t){
  const root=await mkdtemp(join(tmpdir(),'web-test-'));
  const pub=join(root,'pub'),cdn=join(root,'cdn');
  await mkdir(join(pub,'assets'),{recursive:true});
  const {publicKey,privateKey}=generateKeyPairSync('ed25519');
  let intercept=(_,data)=>data;
  const opts={root:join(root,'old'),origin:'https://cojam-web-test.onrender.com',
    key:publicKey.export({type:'spki',format:'der'}).toString('base64'),version:'a'.repeat(40),floor:1000,
    watermark:join(root,'head.json'),fetchBytes:async url=>{
      const file=new URL(url).pathname.slice(1);
      return intercept(file,await readFile(join(cdn,file)));
    }};
  const channels=[];
  const boot=()=>{const c=webChannel(opts);channels.push(c);return c};
  t.after(async()=>{for(const c of channels)await c.dispose();await rm(root,{recursive:true,force:true})});
  async function build(tag='b',time=2000,k=privateKey,broken=false){
    await rm(join(pub,'assets'),{recursive:true,force:true});
    await mkdir(join(pub,'assets'));
    const script='assets/app-'+tag+'.js';
    await writeFile(join(pub,script),tag);
    await writeFile(join(pub,'assets/app.css'),'body{}');
    await writeFile(join(pub,'index.html'),'<div id="root"></div><script src="/'+script+'"></script><link href="/assets/app.css">');
    await writeFile(join(pub,'push-sw.js'),'worker');
    await writeFile(join(pub,'manifest.webmanifest'),'{"start_url":"/"}');
    await writeFile(join(pub,'sw.js'),broken?'missing':'index.html '+script+' assets/app.css');
    return publish(pub,cdn,k,tag.repeat(40),time);
  }
  return {boot,build,web:boot(),intercept:fn=>{intercept=fn}};
}
test('switch only after every file arrives, coalesce refresh, retain previous tab chunks',async t=>{
  const f=await fixture(t),{web}=f;
  await f.build();
  let release,started;
  const hold=new Promise(resolve=>{release=resolve}),start=new Promise(resolve=>{started=resolve});
  f.intercept(async(name,data)=>{if(name.endsWith('.bin')){started();await hold}return data});
  const loading=web.refresh();
  assert.equal(web.refresh(),loading);
  await start;
  assert.equal(web.file('index.html'),undefined);
  assert.equal(web.info().web,'a'.repeat(40));
  release();
  assert.equal(await loading,true);
  const boot=web.info().boot;
  assert.match(await readFile(web.file('index.html'),'utf8'),/app-b/);
  await f.build('c',3000);
  assert.equal(await web.refresh(),true);
  assert.equal(web.info().boot,boot);
  assert.equal(await readFile(web.file('assets/app-b.js'),'utf8'),'b');
  assert.equal(await readFile(web.file('assets/app-c.js'),'utf8'),'c');
  assert.match(await readFile(web.file('index.html'),'utf8'),/app-c/);
});
test('failed downloads, unsigned bytes, invalid shell and rotated signer preserve current version',async t=>{
  const f=await fixture(t),{web}=f;
  await f.build();
  assert.equal(await web.refresh(),true);
  await f.build('c',3000);
  for(const suffix of ['.txt','.bin','.json']){
    f.intercept((name,data)=>name.endsWith(suffix)?Buffer.from('invalid'):data);
    assert.equal(await web.refresh(),false);
    assert.equal(web.info().state,'retained');
  }
  f.intercept((_,data)=>data);
  await f.build('d',4000,generateKeyPairSync('ed25519').privateKey);
  assert.equal(await web.refresh(),false);
  await f.build('e',5000,undefined,true);
  assert.equal(await web.refresh(),false);
  assert.equal(web.info().web,'b'.repeat(40));
  assert.equal(await readFile(web.file('assets/app-b.js'),'utf8'),'b');
});
test('persist release ordering across restart, reject stale and superseded candidates',async t=>{
  const f=await fixture(t);
  await f.build('c',3000);
  assert.equal(await f.web.refresh(),true);
  const next=f.boot();
  assert.equal(await next.refresh(),true);
  await f.build('b',2000);
  assert.equal(await f.boot().refresh(),false);
  await f.build('d',4000);
  let reads=0;
  f.intercept((name,data)=>name==='channel.txt'&&++reads===2?Buffer.from('f'.repeat(64)):data);
  assert.equal(await next.refresh(),false);
  assert.equal(next.info().web,'c'.repeat(40));
  assert.equal(await next.refresh(),true);
});
test('a web package has no API, server files or traversal paths',()=>{
  for(const f of ['.env','assets/.env','qa/extra.json','status.json','platform/staging/serve.mjs','assets/../state.js',
    'assets/a\\b.js','assets/%2e%2e/admin.js','assets/x.sqlite','assets/ui.js.map','/index.html'])assert.equal(publicAsset(f),false);
});
