import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mobileAssociations} from './mobile-associations.mjs';

const host = 'cojam-daily-qa-6h.onrender.com';
const apple = '/.well-known/apple-app-site-association';
const android = '/.well-known/assetlinks.json';
const digest = text=>createHash('sha256').update(text).digest('hex').match(/../g).join(':');
const a = digest('test signer A'), b = digest('test signer B');
const ios = {QA_IOS_TEAM_ID:'TESTONLY01'};
const google = {QA_ANDROID_SHA256_CERT_FINGERPRINTS:[a,b,a].join(', ')};
const both = mobileAssociations({...ios,...google});
function request(service,url,overrides={}) {
  return service.serve({url,headers:{host},method:'GET',...overrides},(status,body,type)=>({status,body,type}));
}

test('only configured QA identities can share login credentials',()=>{
  const iosOnly = mobileAssociations(ios), androidOnly = mobileAssociations(google);
  assert.equal(request(iosOnly,android).status,404);
  assert.equal(request(androidOnly,apple).status,404);
  const appleFile = request(iosOnly,apple);
  const androidFile = request(androidOnly,android);
  for (const file of [appleFile,androidFile]) {
    assert.equal(file.status,200);
    assert.equal(file.type,'application/json');
  }
  assert.deepEqual(JSON.parse(appleFile.body),{webcredentials:{apps:['TESTONLY01.app.cojam.daily.qa']}});
  assert.deepEqual(JSON.parse(androidFile.body),[{
    relation:['delegate_permission/common.get_login_creds'],
    target:{namespace:'android_app',package_name:'app.cojam.daily.qa',
      sha256_cert_fingerprints:[a.toUpperCase(),b.toUpperCase()]},
  }]);
});

test('missing and malformed configuration fail closed per platform',()=>{
  for (const path of [apple,android]) assert.equal(request(mobileAssociations({}),path).status,404);
  for (const id of ['lowercase0','TESTONLY01.app.cojam.daily','TESTONLY01\n','TESTONLY0*']) {
    assert.equal(request(mobileAssociations({QA_IOS_TEAM_ID:id}),apple).status,404);
  }
  for (const value of [a+',',a+',broken',a.replaceAll(':',''),a.slice(0,-3),'*']) {
    const service = mobileAssociations({...ios,QA_ANDROID_SHA256_CERT_FINGERPRINTS:value});
    assert.equal(request(service,android).status,404);
    assert.equal(request(service,apple).status,200);
  }
});

test('only the exact GET path on the QA host returns a manifest',()=>{
  for (const path of [apple,android]) {
    for (const url of [path+'/',path+'?app=other',path.replace('.','%2E'),'/.well-known/other']) {
      assert.equal(request(both,url).status,404);
    }
    for (const method of ['POST','HEAD','DELETE']) assert.equal(request(both,path,{method}).status,405);
    for (const other of ['cojam.app',host+'.example',host+':4430',undefined]) {
      assert.equal(request(both,path,{headers:{host:other,'x-forwarded-host':host}}).status,404);
    }
    assert.equal(request(both,path,{headers:{host:host+':443'}}).status,200);
  }
});

test('staging stays closed to crawlers except for enabled association files',()=>{
  const req = {headers:{host}};
  const original = 'User-agent: *\nDisallow: /\n';
  assert.equal(mobileAssociations({}).robots(req),original);
  assert.equal(both.robots({headers:{host:'cojam.app'}}),original);
  assert.equal(mobileAssociations(google).robots(req),'User-agent: *\nAllow: ' + android + '$\nDisallow: /\n');
});
