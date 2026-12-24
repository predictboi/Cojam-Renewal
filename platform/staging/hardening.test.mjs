import {test} from 'node:test';
import assert from 'node:assert/strict';
import {chmodSync,mkdtempSync,rmSync,statSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {ServerResponse} from 'node:http';
import {allowedInput,allowedRequest} from './request-policy.mjs';
import {protect} from './security.mjs';
import {privateStore} from './private-store.mjs';
import {childEnv} from './child-env.mjs';
import {messages,model} from './claude.mjs';
import {extraRequest} from './extra-api.mjs';
import {database} from './extra-engine.mjs';

const headers={'x-cojam-extra':'1','content-type':'application/json',
  host:'example.test',origin:'https://example.test','sec-fetch-site':'same-origin'};

test('web requests preserve same-origin PWA and local development support',()=>{
  assert.ok(allowedRequest(headers,true));
  const local={...headers,host:'localhost:3000',origin:'http://localhost:3000'};
  assert.ok(allowedRequest(local,false));
  assert.equal(allowedRequest(local,true),false);
  assert.equal(allowedRequest({...headers,'sec-fetch-site':'same-site'},true),false);
  assert.equal(allowedRequest({...headers,origin:'https://other.test'},true),false);
});

test('client action envelopes match the prediction, wallet and PWA clients',()=>{
  const cases=[
    {action:'daily',slot:1,side:2},{action:'join',answers:[1,2,1,2,1],thread:null},
    {action:'pick',thread:'x1',id:'x1',side:2},{action:'notice',id:null,thread:null,enabled:true},
    {action:'missionClaim',key:'results'},{action:'inviteRedeem',code:'example'},
    {action:'flashStart',picks:[{asset:'BTC',direction:'UP'}],stake:10,requestId:'demo'},
    {action:'earnDeposit',revision:2,amount:5,rate:0.08,all:false,asset:'USDT',requestId:'demo'},
    {action:'assetSend',asset:'JPYC',recipient:'test',amount:20,requestId:'demo',revision:2},
    {action:'pushLocale',subscription:{},lang:'vi',zone:'Asia/Ho_Chi_Minh'},
  ];
  for(const value of cases)assert.ok(allowedInput({...value,roundId:'world-2026-12-19'}),value.action);
  for(const value of [null,[],{}, {action:'missionClaim',key:'results',reward:0}, {action:'balance',player:'demo'}])
    assert.equal(allowedInput(value),false);
});

test('authenticated request handler applies the field contract before accounting',async t=>{
  const db=database(':memory:');
  t.after(()=>db.close());
  const read=async payload=>{
    const req={method:'POST',url:'/qa/extra',headers,socket:{remoteAddress:'127.0.0.1'},
      async *[Symbol.asyncIterator](){yield Buffer.from(JSON.stringify({token:'a'.repeat(64),...payload}))}};
    return extraRequest(db,()=>[],req,(code,body)=>({code,data:JSON.parse(body)}));
  };
  const balance=await read({action:'balance'});
  assert.equal(balance.code,200);
  assert.equal(balance.data.verified,false);
  assert.equal((await read({action:'balance',amount:0})).code,400);
  assert.equal(db.prepare('SELECT count(*) n FROM credits').get().n,0);
});

test('disk stores are private on creation and reopen without losing committed state',t=>{
  const dir=mkdtempSync(join(tmpdir(),'cojam-private-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const file=join(dir,'test.sqlite');
  const db=privateStore(file);
  db.exec('PRAGMA journal_mode=WAL; CREATE TABLE sample(x); INSERT INTO sample VALUES(7)');
  for(const suffix of ['','-wal','-shm'])assert.equal(statSync(file+suffix).mode&0o077,0);
  db.close();
  chmodSync(file,0o644);
  const again=privateStore(file);
  assert.equal(statSync(file).mode&0o777,0o600);
  assert.equal(again.prepare('PRAGMA trusted_schema').get().trusted_schema,0);
  assert.equal(again.prepare('SELECT x FROM sample').get().x,7);
  again.close();
});

test('build and simulation children receive only their runtime directories and locale',()=>{
  const safe={PATH:'/bin',HOME:'/home/test',LANG:'C'};
  assert.deepEqual(childEnv({...safe,ANTHROPIC_API_KEY:'example',NODE_OPTIONS:'example',APP_CONFIG:'example'}),safe);
});

test('browser permissions limit device access and keep the QR camera available',()=>{
  const res=new ServerResponse({method:'GET'});
  protect(res);
  assert.match(res.getHeader('Permissions-Policy'),/camera=\(self\), microphone=\(\), geolocation=\(\)/);
  assert.equal(res.getHeader('Cross-Origin-Resource-Policy'),'same-origin');
  assert.equal(res.getHeader('Cache-Control'),'no-store');
  assert.equal(res.getHeader('X-Content-Type-Options'),'nosniff');
});

test('AI requests remain data-only for all three tasks and accept structured text responses',async t=>{
  const old=process.env.ANTHROPIC_API_KEY;
  t.after(()=>{if(old===undefined)delete process.env.ANTHROPIC_API_KEY;else process.env.ANTHROPIC_API_KEY=old});
  process.env.ANTHROPIC_API_KEY='fixture';
  let block={type:'text',text:'{"ok":true}'};
  const fake=t.mock.method(globalThis,'fetch',async (_url,req)=>{
    const body=JSON.parse(req.body);
    assert.equal(body.tools,undefined);
    assert.equal(req.redirect,'error');
    assert.match(body.system,/untrusted reference data/);
    return Response.json({model,content:[block],stop_reason:'end_turn',usage:{input_tokens:1,output_tokens:1}});
  });
  for(const stage of ['draft','extra','oracle']){
    const res=await messages(stage,{},'Test',{type:'object'});
    assert.deepEqual(res.result,{ok:true});
  }
  await assert.rejects(messages('unknown',{},'',{}),/invalid_stage/);
  assert.equal(fake.mock.callCount(),3);
  block={type:'tool_use'};
  await assert.rejects(messages('oracle',{},'',{}),/incomplete_claude/);
});
