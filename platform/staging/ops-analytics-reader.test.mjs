import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {database} from './extra-engine.mjs';
import {operatorCode} from './controls.mjs';
import {analytics,recordActive} from './ops-analytics.mjs';
import {readAnalytics} from './ops-analytics-reader.mjs';

const now=Date.parse('2026-12-27T23:59:59+09:00');
const viewer='privy:'+'a'.repeat(64),owner='privy:'+'b'.repeat(64),demo='d'.repeat(64);
const env={QA_OPS_VIEWER_IDS:operatorCode(viewer),QA_OPS_OWNER_IDS:operatorCode(owner)};
function fixture(t){
  const dir=mkdtempSync(join(dirname(fileURLToPath(import.meta.url)),'.ops-test-'));
  const db=database(join(dir,'test.sqlite'));
  t.after(()=>{db.close();rmSync(dir,{recursive:true,force:true})});
  recordActive(db,viewer,now);
  const post=db.prepare('INSERT INTO credits VALUES(?,?,?,?)');
  post.run(viewer,'x1',15,now);
  post.run(demo,'x1',5,now);
  return {db,post,read:(scope,user=viewer,at=now)=>readAnalytics(db,user,at,scope,env)};
}

test('disk queries see committed WAL data only and release the snapshot before the next request',async t=>{
  const {db,post,read}=fixture(t);
  const expected=analytics(db,viewer,now,'verified',env);
  db.exec('BEGIN IMMEDIATE');
  post.run(viewer,'x2',10,now);
  assert.deepEqual(await read(),expected);
  db.exec('COMMIT');
  assert.equal((await read()).month.totals.net,25);
});

test('only matching authorized requests share a read; scope and midnight stay separate',async t=>{
  const {db,read}=fixture(t);
  const result=Promise.all([read(),read('verified',owner,now+1),read('demo'),read('verified',viewer,now+1000)]);
  await assert.rejects(read('verified',demo),{code:403});
  await assert.rejects(read('bad'),{code:400});
  const [a,b,c,tomorrow]=await result;
  assert.strictEqual(a,b);
  assert.equal(c.month.totals.net,5);
  assert.notEqual(a.days[0].day,tomorrow.days[0].day);
  assert.deepEqual(a,analytics(db,viewer,now,'verified',env));
});

test('a failed reader returns a generic error without retaining a failed job',async t=>{
  const {db,read}=fixture(t);
  db.exec('ALTER TABLE ops_visits RENAME TO unavailable_test_visits');
  await assert.rejects(read(),{code:503,message:'analytics unavailable'});
  db.exec('ALTER TABLE unavailable_test_visits RENAME TO ops_visits');
  assert.equal((await read()).days[0].active,1);
});

test('memory databases stay local and read their own uncommitted data',async t=>{
  const db=database(':memory:');
  t.after(()=>db.close());
  db.exec('BEGIN');
  recordActive(db,owner,now);
  const report=await readAnalytics(db,viewer,now,'all',env);
  assert.equal(report.days[0].first,1);
  db.exec('ROLLBACK');
});
