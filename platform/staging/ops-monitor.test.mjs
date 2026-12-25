import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {appId} from './privy.mjs';
import {database} from './extra-engine.mjs';
import {dashboard} from './controls.mjs';

const now=Date.parse('2026-12-26T01:00:00+09:00');
const env={QA_OPS_VIEWER_IDS:'did:privy:monitor'};
const viewer='privy:'+createHash('sha256').update(appId+'|'+env.QA_OPS_VIEWER_IDS).digest('hex');
const date='2026-12-23',round='world-'+date;
function fixture(t){
  const db=database(':memory:');
  t.after(()=>db.close());
  const read=(status='closed')=>dashboard(db,viewer,now,env,[{id:round,status},{id:'replay-'+date,status:'held'}]);
  const seed=(day=date)=>{
    const when=Date.parse(day+'T12:00:00+09:00');
    db.prepare('INSERT INTO daily_settlement VALUES(?,NULL)').run('world-'+day);
    const pick=db.prepare('INSERT INTO picks VALUES(?,?,?,?,?,0)');
    for(let i=0;i<5;i++)pick.run('player-example','world-'+day+'#'+i,1,when,day);
    db.prepare('INSERT INTO credits VALUES(?,?,?,?)').run('player-example','complete/'+day,day<date?100:75,when);
  };
  return {db,read,seed};
}

test('operations shows zero on empty days, excludes replays and separates ordinary waiting from ledger delay',t=>{
  const {read,seed}=fixture(t);
  const empty=read('settled');
  assert.equal(empty.daily.length,7);
  assert.ok(empty.daily.every(x=>x.net===0&&x.completed===0));
  assert.deepEqual(empty.ledgerIssues,[]);
  assert.deepEqual(empty.blocked,[]);
  seed();
  seed('2026-12-22');
  const report=read();
  assert.deepEqual(report.ledgerIssues,[]);
  assert.deepEqual(report.ledgers.map(r=>r.matchedCompletions),[1,1]);
  assert(!JSON.stringify(report).includes('player-example'));
  assert.deepEqual(read('settled').ledgerIssues,[date+' 판정 완료 후 원장 반영 대기']);
});

test('bonus check detects swapped recipients even when amounts and counts match',t=>{
  const {db,read,seed}=fixture(t);
  seed();
  db.prepare('UPDATE credits SET player=?').run('unrelated-player');
  const result=read();
  const r=result.ledgers[0];
  assert.equal(r.completionCount,1);
  assert.equal(r.completionPoints,75);
  assert.equal(r.matchedCompletions,0);
  assert.deepEqual(result.ledgerIssues,[date+' 완료 보너스 불일치']);
  assert.equal(db.prepare('SELECT count(*) n FROM credits').get().n,1);
});

test('missing round, premature hit credits and invalid finalization are reported separately',t=>{
  const {db,read,seed}=fixture(t);
  seed();
  db.prepare('INSERT INTO credits VALUES(?,?,?,?)').run('player-example','hit/'+round+'#0',40,now);
  db.prepare('UPDATE daily_settlement SET settled=?').run(now);
  const alerts=read().ledgerIssues;
  assert.equal(alerts.length,2);
  assert.ok(alerts.some(a=>a.includes('확정 전')));
  assert.ok(alerts.some(a=>a.includes('정산 상태')));
  db.exec('DELETE FROM daily_settlement');
  assert.deepEqual(read().ledgerIssues,[date+' 데일리 원장 등록 누락']);
});

test('historical batch awards can be audited using the saved outcomes without writing inferred receipts',t=>{
  const {db,seed}=fixture(t);
  seed();
  db.prepare('UPDATE daily_settlement SET settled=?').run(now);
  db.prepare('INSERT INTO credits VALUES(?,?,?,?)').run('player-example','hit/'+round+'#0',40,now);
  const inspect=legacyOutcomes=>dashboard(db,viewer,now,env,[{id:round,status:'settled',legacyOutcomes}]);
  assert.ok(inspect().ledgerIssues.length);
  const result=inspect([1,2,2,2,2]);
  assert.equal(result.ledgers[0].legacy,true);
  assert.deepEqual(result.ledgerIssues,[]);
  assert.deepEqual(result.marketIssues,[]);
  assert.ok(inspect([2,1,2,2,2]).marketIssues.length);
  assert.equal(db.prepare('SELECT count(*) n FROM daily_market_settlement').get().n,0);
});
