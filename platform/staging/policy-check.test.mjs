import test from 'node:test';
import assert from 'node:assert/strict';
import {checkPolicy} from './policy-check.mjs';
import {database} from './extra-engine.mjs';
import {migrate} from './ledger.mjs';
import {roundRewards} from '../shared/src/rewardPolicy.ts';

test('KST rollover preserves late hits and separates Flash mission claims from spendable points',async()=>{
  const report=await checkPolicy();
  assert.equal(report.status,'verified');
  assert.deepEqual(report.rounds.map(r=>[r.completion,r.hitCredits,r.dailyTotal,r.flashMission,r.payout]),[
    [100,[50,100,150,200,250],350,10,50],[75,[40,80,120,160,200],275,5,50]]);
  assert.equal(roundRewards('replay-2026-12-23').hitPoints,50);
});
test('recovery backfills missing completion credits using each original round and retains historical amounts',()=>{
  const db=database(':memory:');
  const insert=db.prepare("INSERT INTO picks VALUES(?,?,1,1,?,0)");
  for(const day of ['2026-12-22','2026-12-23']){
    for(const player of ['paid','unpaid'])for(let j=0;j<5;j++)insert.run(player,'world-'+day+'#'+j,day);
  }
  db.prepare("INSERT INTO credits VALUES('paid','complete/2026-12-23',100,0)").run();
  migrate(db);migrate(db);
  const rows=db.prepare('SELECT amount FROM credits ORDER BY player,id').all();
  assert.deepEqual(rows.map(r=>r.amount),[100,100,100,75]);
  db.close();
});
