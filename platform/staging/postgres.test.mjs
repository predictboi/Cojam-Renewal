import test from 'node:test';
import assert from 'node:assert/strict';
import {compile} from './pg/sql.mjs';
import {authorized} from './pg/runtime.mjs';
import {database} from './extra-engine.mjs';
import {sample} from './ops-alerts.mjs';

test('PG binds the complete input separately and preserves literal punctuation and numbered placeholders',()=>{
  const value="한글 ? ' :id 100%";
  const q=compile("SELECT ?1,?2,?1,'? :id',:points IS NULL")([{'1':value,'2':7,points:null}]);
  assert.equal(q.text,"SELECT $1,$2,$3,'? :id',$4::bigint IS NULL");
  assert.deepEqual(q.values,[value,7,value,null]);
  assert.throws(()=>compile('INSERT OR REPLACE INTO credits VALUES(?,?,?,?)'),/unsupported_replace/);
});
test('private API rejects an unsigned forwarded request',()=>{
  assert(!authorized({headers:{},socket:{remoteAddress:'10.0.0.1'}}));
  assert(!authorized({headers:{'x-forwarded-for':'127.0.0.1'},socket:{remoteAddress:'127.0.0.1'}}));
});
test('stale settlement heartbeat opens one operator alert and recovery closes it',()=>{
  const db=database(':memory:');
  const pending=()=>db.prepare("SELECT count(*) n FROM ops_incidents WHERE fingerprint='worker' AND closed IS NULL").get().n;
  try{
    const t=Date.now();
    sample(db,[],t,{worker:false});
    sample(db,[],t+1000,{worker:false});assert.equal(pending(),1);
    sample(db,[],t+2000,{worker:true});assert.equal(pending(),0);
  }finally{db.close()}
});
