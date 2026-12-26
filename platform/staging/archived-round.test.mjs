import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import publish from '../../contracts/scenarios/automated.cjs';
import {archivedId,commonsId,mayResume,fingerprint} from './archived-round.mjs';
import {journal} from './daily.mjs';
import {advance} from './world.mjs';

test('three-language publications retain their inputs and ballots when replayed after the translation update',async()=>{
  const text={title:'Test',rule:'Rule',left:'No',right:'Yes'};
  const round={id:archivedId,stagingOnly:true,markets:Array.from({length:5},(_,i)=>({
    source:'Test',sourceUrl:'https://example.com/'+i,text:{ko:text,en:text,ja:text}
  }))};
  const seed=randomBytes(32).toString('hex');
  const first=await publish(round,seed);
  const {ballots}=await first.play();
  const expected=first.publication;
  for(const i of [0,1,3])round.markets[i].text.vi={...text,title:'Dự đoán'};
  const current=await publish(round,seed);
  assert.notDeepEqual(current.publication.inputs,expected.inputs);
  const restored=await publish(round,seed,{expected});
  assert.deepEqual((await restored.play()).ballots,ballots);
  const archive=async(order)=>{
    const chain=await publish(round,null,{expected,archivedBallots:ballots});
    const job=await chain.play();
    assert.deepEqual(job.ballots,ballots);
    await job.close();
    return job.pay(round.markets.map((_,i)=>order.includes(i)?i%2+1:null),order);
  };
  const prefix=await archive([4]),all=await archive([4,0,3,1,2]);
  assert.deepEqual(all.settlements[0],prefix.settlements[0]);
  assert.equal(all.settlements.length,5);
  assert.equal(all.points,30*75+25*100+40*all.hits);
  round.markets[0].text.vi.title='Changed';
  await assert.rejects(publish(round,seed,{expected:current.publication}),/publication_inputs_changed/);
  round.markets[0].text.en={...text,title:'Changed'};
  await assert.rejects(publish(round,seed,{expected}),/publication_inputs_changed/);
});

test('other held rounds and unverified archives stay sealed across restarts',async()=>{
  const db=journal(':memory:');
  for(const id of [archivedId,commonsId,'world-2026-12-24']){
    const info={id,kind:'daily'},r=db.claim(info);
    const ballots=Array.from({length:30},()=>({choices:[1,1,1,1,1]}));
    Object.assign(r.state,{status:'held',failure:'sandbox_failed',ballots,round:{id,stagingOnly:true,ballotHash:fingerprint(ballots)},
      marketChecks:[0,1,2,3,4].map(i=>({status:i===4?'verified':'pending'})),events:[{status:'held'}]});
    r.write(r.state);
    const record=db.claim(info);
    assert.equal(record.seed,null);
    assert.equal(mayResume(record.state),false);
    assert.equal((await advance(record)).status,'held');
    assert.throws(()=>record.write(record.state),/stale_writer/);
  }
  db.close();
});

test('legacy archive replay appends only the missing receipt, retaining all four original transactions',async()=>{
  const text={title:'Example',rule:'Rule',left:'No',right:'Yes'};
  const round={id:commonsId,stagingOnly:true,markets:Array.from({length:5},(_,i)=>({
    source:'Test',sourceUrl:'https://example.com/'+i,text:{ko:text,en:text,ja:text}
  }))};
  const original=await publish(round,randomBytes(32).toString('hex'));
  const job=await original.play();
  await job.close();
  const prior=await job.pay([2,2,null,1,1],[0,4,3,1]);
  const chain=await publish(round,null,{expected:original.publication,archivedBallots:job.ballots});
  const replay=await chain.play();
  await replay.close();
  const final=await replay.pay([2,2,1,1,1],[0,4,3,1,2]);
  assert.deepEqual(final.settlements.slice(0,4),prior.settlements);
  assert.equal(final.settlements.length,5);
  const hits=job.ballots.filter(b=>b.choices[2]===1).length;
  assert.equal(final.hits-prior.hits,hits);
  assert.equal(final.settlements[4].points,hits*50);
  assert.equal(final.points-prior.points,50*hits+final.referral-prior.referral);
});
