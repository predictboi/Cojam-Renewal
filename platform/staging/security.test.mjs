import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ServerResponse} from 'node:http';
import {protect, walletPolicy} from './security.mjs';
import {landing} from './landing.mjs';

test('only the app origin can prompt for passkey enrollment and sign-in',()=>{
  const res=new ServerResponse({method:'GET'});
  protect(res);
  assert.deepEqual(res.getHeader('Permissions-Policy').split(', '),[
    'camera=(self)','microphone=()','geolocation=()','display-capture=()','usb=()',
    'publickey-credentials-create=(self)','publickey-credentials-get=(self)',
  ]);
});

test('both landing and app forbid embedding, scripts require a trusted source',()=>{
  for(const path of ['/login','/launch/']){
    const res=new ServerResponse({method:'GET'});
    protect(res);
    if(path==='/launch/')landing(path,res,()=>{},{'.html':'text/html'});
    assert.equal(res.getHeader('X-Frame-Options'),'DENY');
    const policy=res.getHeader('Content-Security-Policy').split('; ');
    for(const rule of ["frame-ancestors 'none'","object-src 'none'","base-uri 'none'"])assert.ok(policy.includes(rule));
    const scripts=policy.find(rule=>rule.startsWith('script-src '));
    assert.doesNotMatch(scripts,/unsafe-|\*|blob:|data:/);
    assert.match(scripts,/^script-src 'self'/);
  }
});
test('only approved child origins can host wallet and authentication frames',()=>{
  const rules=walletPolicy.split('; ');
  for(const key of ['child-src','frame-src']){
    const sources=rules.find(rule=>rule.startsWith(key+' ')).split(' ').slice(1);
    assert.deepEqual(sources,['https://auth.privy.io','https://verify.walletconnect.com','https://verify.walletconnect.org','https://challenges.cloudflare.com','https://oauth.telegram.org']);
  }
  assert.ok(rules.includes("worker-src 'self'"));
  assert.ok(rules.includes("manifest-src 'self'"));
  assert.ok(rules.find(r=>r.startsWith('connect-src ')).includes('https://auth.privy.io'));
});
test('only the production Kaia RPC is permitted for staging wallet login',()=>{
  assert.match(walletPolicy,/ https:\/\/public-en\.node\.kaia\.io /);
  assert.doesNotMatch(walletPolicy,/kairos|baobab/i);
});
test('the manual production blueprint uses the same policy except for its declared API and image origins',()=>{
  const blueprint=readFileSync(new URL('../../render.platform.yaml',import.meta.url),'utf8');
  const app=blueprint.split('    name: cojam-app\n')[1].split('    routes:')[0];
  assert.match(app,/name: X-Frame-Options\s+value: DENY/);
  const value=app.split('name: Content-Security-Policy\n        value: >-\n')[1].split('\n      - path:')[0].trim().replace(/\n +/g,' ');
  assert.equal(value,walletPolicy.replace('img-src','img-src https://img.cojam.app').replace('connect-src','connect-src https://app-api.cojam.app'));
});

test('Kaia release is manual, pinned to a separate branch, with mocks disabled',()=>{
  const blueprint=readFileSync(new URL('../../render.platform.yaml',import.meta.url),'utf8');
  const services=blueprint.split('\n  - type: ').slice(1);
  assert.equal(services.length,4);
  for(const service of services){
    assert.match(service,/^    branch: release\/kaia$/m);
    assert.match(service,/^    autoDeployTrigger: "off"$/m);
    if(service.includes('runtime: static'))assert.match(service,/key: VITE_API_MOCK\s+value: "0"/);
  }
  for(const key of ['VITE_WALLET_MOCK','VITE_QA_ROUND'])assert.ok(blueprint.includes('key: '+key+'\n        value: "0"'));
  assert.match(blueprint,/key: NETWORK\s+value: kaia/);
  assert.match(blueprint,/key: CHAIN_ID\s+value: "8217"/);
  assert.doesNotMatch(blueprint,/kairos|testnet|autoDeployTrigger: commit/i);
});
