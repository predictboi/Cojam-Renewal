import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {database,dayKey} from './extra-engine.mjs';
import {createFlash} from './flash.mjs';
import {operatorCode} from './controls.mjs';
import {analytics,migrateAnalytics,recordActive} from './ops-analytics.mjs';

const DAY=86400000,now=Date.parse('2026-12-26T12:00:00+09:00');
const account=n=>'privy:'+String(n).repeat(64);
const viewer=account(9),alice=account(1),bob=account(2),guest='a'.repeat(64);
const env={QA_OPS_VIEWER_IDS:operatorCode(viewer)};
function setup(t){
  const db=database(':memory:');
  t.after(()=>db.close());
  const read=(scope,at=now)=>analytics(db,viewer,at,scope,env);
  const visit=(player,daysAgo=0)=>recordActive(db,player,now-daysAgo*DAY);
  const credit=(player,id,amount,at=now)=>db.prepare('INSERT INTO credits VALUES(?,?,?,?)').run(player,id,amount,at);
  return {db,read,visit,credit};
}

test('only operators see aggregates, defaults to verified and separates demos',t=>{
  const {db,read,visit,credit}=setup(t);
  assert.throws(()=>analytics(db,alice,now,'all',env),{code:403});
  assert.throws(()=>read('invalid'),{code:400});
  assert.equal(read().days[0].active,null);
  visit(alice);visit(alice);visit(guest);
  credit(alice,'x42',5);credit(guest,'x42',15);
  migrateAnalytics(db);
  for(const [scope,active,points] of [[undefined,1,5],['demo',1,15],['all',2,20]]){
    const r=read(scope);
    assert.equal(r.days[0].active,active);
    assert.equal(r.days[0].first,active);
    assert.equal(r.month.totals.net,points);
    assert.equal(r.month.projected,null);
    for(const player of [alice,guest,viewer])assert(!JSON.stringify(r).includes(player));
  }
});

test('exact D1 and D7 retention use yesterday as a complete return day across KST midnight',t=>{
  const {db,read,visit}=setup(t);
  visit(alice,8);visit(bob,8);visit(bob,7);visit(alice,1);
  visit(account(3),2);visit(account(4),2);
  recordActive(db,account(3),Date.parse('2026-12-25T23:59:59.999+09:00'));
  recordActive(db,account(4),Date.parse('2026-12-26T00:00:00+09:00'));
  const r=read();
  assert.deepEqual(r.retention,[
    {day:'2026-12-24',offset:1,target:'2026-12-25',size:2,returned:1},
    {day:'2026-12-18',offset:7,target:'2026-12-25',size:2,returned:1},
  ]);
  assert.equal(r.days[0].first,0);
  assert.equal(r.days[0].active,1);
  assert.equal(r.days[1].active,2);
});

test('first-activity conversion, depth and per-slot reach exclude replays, late and extra picks',t=>{
  const {db,read,visit}=setup(t);
  visit(alice);visit(bob,1);visit(bob);visit(account(3));visit(guest);
  const insert=db.prepare('INSERT INTO picks VALUES(?,?,1,?,?,?)');
  const day=dayKey(now),id='world-'+day+'#';
  for(let i=0;i<5;i++)insert.run(alice,id+i,now,day,0);
  for(const i of [4,2])insert.run(bob,id+i,now,day,0);
  insert.run(guest,id+1,now,day,0);
  insert.run(account(3),'replay-'+day+'#0',now,day,0);
  insert.run(account(3),'x42',now,day,15);
  const cutoff=Date.parse(day+'T23:59:00+09:00');
  insert.run(account(3),id+3,cutoff,day,0);
  const r=read('verified',cutoff+1).days[0];
  assert.deepEqual(r.depth,[2,2,1,1,1]);
  assert.deepEqual(r.slots,[1,1,2,1,2]);
  assert.deepEqual([r.first,r.started,r.finished],[2,1,1]);
});

test('Flash holds crossing a KST month-end never count as burns, payouts exclude principal and refunds',async t=>{
  const {db,read,credit}=setup(t);
  let clock=Date.parse('2026-12-31T23:59:30+09:00');
  const game=createFlash(db,{
    quote:async()=>({price:100,at:clock,source:'local'}),status:()=>({open:true}),hold(){},
    sampleAtOrAfter:symbol=>({at:clock,price:symbol==='BTC'?110:symbol==='ETH'?90:100}),
  },()=>clock);
  credit(alice,'complete/'+dayKey(clock),100,clock);
  await game.start(alice,{requestId:randomUUID(),stake:25,picks:[
    {asset:'btc',direction:'DOWN'},{asset:'eth',direction:'UP'},{asset:'sol',direction:'UP'}]});
  await game.flip(alice,db.prepare("SELECT id FROM flash_rounds WHERE asset='btc'").get().id);
  const held=read('verified',clock).month.totals;
  assert.deepEqual([held.reserved,held.ledgerNet,held.issued,held.spent,held.net],[75,25,100,0,100]);
  clock+=60000;game.tick();game.tick();
  const r=read('verified',clock).month;
  assert.equal(r.from,'2027-01-01');
  assert.deepEqual([r.totals.principal,r.totals.refunds,r.totals.payouts],[23,25,46]);
  assert.deepEqual([r.totals.fees,r.totals.losses,r.totals.flashEarned],[2,25,23]);
  assert.deepEqual([r.totals.ledgerNet,r.totals.net,r.totals.mismatch],[71,-4,0]);
  assert.equal(r.projected,null);
});

test('month-end projection uses closed KST days and excludes separately claimed missions',t=>{
  const {db,read,credit}=setup(t);
  for(let i=1;i<=4;i++)credit(alice,'complete/'+dayKey(now-i*DAY),100,now-i*DAY);
  credit(alice,'ref/abc',1);credit(alice,'welcome/first',100);credit(alice,'hit/world-a#1',40);
  credit(alice,'x123',5);credit(alice,'convert/test',-76);
  db.prepare("INSERT INTO mission_claims VALUES(?,'bonus',50,?)").run(alice,now);
  const {totals,projected,sampleDays}=read().month;
  assert.deepEqual([totals.hits,totals.referrals,totals.extra,totals.missions],[40,101,5,50]);
  assert.deepEqual([totals.issued,totals.spent,totals.net],[546,76,470]);
  assert.equal(sampleDays,3);
  assert.equal(projected,470+100*5.5);
  credit(alice,'flash/refund/unmatched',10);
  assert.equal(read().month.totals.mismatch,1);
  assert.equal(read().month.projected,null);
});

test('pruning old visit days never turns a long-absent account into a first visit',t=>{
  const {db,read,visit}=setup(t);
  visit(alice,45);visit(alice);
  assert.equal(db.prepare('SELECT count(*) n FROM ops_visits').get().n,1);
  assert.equal(read().days[0].first,0);
  assert.equal(read().days[0].active,1);
});
