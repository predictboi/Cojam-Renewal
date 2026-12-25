import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {database,settle} from './extra-engine.mjs';
import {reconcile,dailyReport,totals,migrate} from './ledger.mjs';
import {createFlash} from './flash.mjs';
import {settleMarkets} from './market-settlement.mjs';

const day='2026-12-26',start=Date.parse(day+'T12:00:00+09:00');
const end=Date.parse(day+'T23:59:00+09:00'),now=end+60000;
const iso=t=>new Date(t).toISOString();
function store(t){
  const dir=mkdtempSync(join(tmpdir(),'cojam-ledger-')),path=join(dir,'points.sqlite');
  let db=database(path);
  t.after(()=>{db.close();rmSync(dir,{recursive:true,force:true})});
  return {db,reopen(){db.close();db=database(path);return db}};
}
function daily(db,date=day){
  const id='world-'+date;
  const closes=Date.parse(date+'T23:59:00+09:00'),opens=closes-60000;
  const round={id,kind:'daily',settlement:'per-market',status:'closed',openedAt:iso(opens),closesAt:iso(closes),
    markets:Array.from({length:5},()=>({decision:'confirmed',at:closes+1,confirmedAt:iso(now),
      observed:true,price:1,threshold:1,outcome:1}))};
  const insert=db.prepare('INSERT INTO picks VALUES(?,?,?,?,?,0)');
  for(let i=0;i<5;i++)for(const player of ['a','b'])insert.run(player,id+'#'+i,1,opens,date);
  db.prepare('INSERT INTO daily_settlement(round) VALUES(?)').run(id);
  migrate(db);
  return round;
}
function extra(db,id){
  const market=JSON.stringify({threshold:2,at:now});
  db.prepare('INSERT INTO questions(id,event,published,closes,due,market) VALUES(?,?,?,?,?,?)')
    .run(id,id,start,end,now,market);
  const pick=db.prepare('INSERT INTO picks VALUES(?,?,?,?,?,?)');
  for(const [player,choice,at,points] of [['a',2,start,12],['b',2,end-1,5],['c',1,start,15],
    ['early',2,start-1,15],['late',2,end,15]])pick.run(player,id,choice,at,day,points);
}
const observe=async()=>({value:3,sources:[{url:'https://example.invalid/source'}]});
const issues=db=>db.prepare('SELECT source,reason,since FROM settlement_issues ORDER BY id').all()
  .map(r=>[r.source,r.reason,r.since]);
const awards=(db,id)=>db.prepare('SELECT player,amount FROM credits WHERE id=? ORDER BY player').all(id)
  .map(r=>[r.player,r.amount]);

test('restart refuses a verified verdict with lost evidence or duplicate receipt order before replay',async()=>{
  const markets=Array.from({length:5},()=>({at:now,level:'1',threshold:1}));
  const state={round:{markets},final:[{value:2,at:iso(now),sources:[]}],events:[],
    marketChecks:markets.map((_,i)=>i?{status:'held'}:{status:'verified',outcome:2})};
  const fail=()=>assert.fail('unexpected call');
  const deps={save(){},event(status){state.status=status},now:()=>now,read:fail,judge:fail,chain:fail};
  await settleMarkets(state,deps);
  assert.equal(state.marketChecks[0].error,'invalid_evidence');
  assert.equal(state.status,'held');
  state.order=[0,0];
  state.marketChecks[0].status='confirmed';
  state.outcomes[0]=2;
  await assert.rejects(settleMarkets(state,deps),/invalid_receipt_order/);
});

test('daily ignored credit rolls back receipts and awards, then a disk restart pays each pick once',t=>{
  const file=store(t);
  let db=file.db;
  const round=daily(db);
  db.exec(`CREATE TEMP TRIGGER skip BEFORE INSERT ON credits WHEN NEW.player='b' AND NEW.id LIKE 'hit/%#4'
    BEGIN SELECT RAISE(IGNORE); END`);
  assert.throws(()=>reconcile(db,()=>round,now),/credit_mismatch/);
  const failed=dailyReport(db)[0];
  assert.deepEqual([failed.settled,failed.markets.length,failed.hitPoints],[null,0,0]);
  db=file.reopen();
  assert.deepEqual(issues(db),[['daily','credit_mismatch',now]]);
  reconcile(db,()=>round,now+1);
  assert.deepEqual(issues(db),[]);
  const first=dailyReport(db)[0];
  assert.deepEqual([first.settled,first.markets.length,first.hitPoints,first.completionPoints],[now+1,5,400,150]);
  assert.ok(first.markets.every(m=>m.eligibleHits===2&&m.matchedHits===2&&m.rewardedHits===2));
  db=file.reopen();
  reconcile(db,()=>round,now+2);
  assert.deepEqual(dailyReport(db)[0],first);
});

test('changed prior verdict blocks finalization and never overwrites previous credits',t=>{
  const {db}=store(t),round=daily(db);
  const partial={...round,markets:round.markets.map((m,i)=>i?{decision:'pending'}:m)};
  reconcile(db,()=>partial,now);
  Object.assign(round.markets[0],{outcome:2,price:3});
  reconcile(db,()=>round,now+1);
  const report=dailyReport(db)[0];
  assert.deepEqual([report.settled,report.markets.length,report.hitPoints],[null,1,80]);
  assert.deepEqual(awards(db,'hit/'+round.id+'#0'),[['a',40],['b',40]]);
  reconcile(db,()=>round,now+2);
  assert.deepEqual(issues(db),[['daily','outcome_conflict',now+1]]);
  Object.assign(round.markets[0],{outcome:1,price:1});
  reconcile(db,()=>round,now+3);
  assert.deepEqual(issues(db),[]);
  assert.equal(dailyReport(db)[0].settled,now+3);
});

test('swapped recipients with identical totals hold only the damaged daily round',t=>{
  const {db}=store(t),bad=daily(db),other=daily(db,'2026-12-25');
  const first={...bad,markets:bad.markets.map((m,i)=>i?{decision:'pending'}:m)};
  reconcile(db,()=>first,now,bad.id);
  const event='hit/'+bad.id+'#0';
  db.prepare("UPDATE credits SET player='unmatched' WHERE player='a' AND id=?").run(event);
  assert.throws(()=>reconcile(db,id=>id===bad.id?bad:other,now+1),/credit_mismatch/);
  const reports=dailyReport(db);
  assert.equal(reports.find(r=>r.round===other.id).settled,now+1);
  const held=reports.find(r=>r.round===bad.id);
  assert.deepEqual([held.settled,held.markets.length,held.hitPoints],[null,1,80]);
  assert.deepEqual(awards(db,event),[['b',40],['unmatched',40]]);
});

test('completion recovery rejects a substituted slot, wrong day and a last pick at the cutoff',t=>{
  const {db}=store(t),insert=db.prepare('INSERT INTO picks VALUES(?,?,1,?,?,0)');
  for(const player of ['a','wrong-slot','wrong-day','late']){
    for(let i=0;i<5;i++){
      const slot=i===4&&player==='wrong-slot'?9:i;
      insert.run(player,'world-'+day+'#'+slot,player==='late'&&i===4?end:start,player==='wrong-day'?'2026-12-27':day);
    }
  }
  migrate(db);migrate(db);
  assert.deepEqual(awards(db,'complete/'+day),[['a',75]]);
  assert.deepEqual(awards(db,'complete/2026-12-27'),[]);
});

test('Extra retains a timely observation across restart past timeout and isolates a failed award',async t=>{
  const file=store(t);
  let db=file.db;
  extra(db,'x1');extra(db,'x2');
  db.exec(`CREATE TEMP TRIGGER skip BEFORE INSERT ON credits WHEN NEW.player='b' AND NEW.id='x1'
    BEGIN SELECT RAISE(IGNORE); END`);
  await assert.rejects(settle(db,now,observe),/credit_mismatch/);
  assert.deepEqual(awards(db,'x1'),[]);
  assert.equal(db.prepare("SELECT answer FROM questions WHERE id='x1'").get().answer,null);
  assert.deepEqual(awards(db,'x2'),[['a',12],['b',5]]);
  db=file.reopen();
  assert.deepEqual(issues(db),[['extra','credit_mismatch',now]]);
  let reads=0;
  for(let i=0;i<2;i++)await settle(db,now+86400000+i,async()=>{reads++;return {value:0}});
  assert.equal(reads,0);
  assert.deepEqual(issues(db),[]);
  assert.deepEqual(awards(db,'x1'),[['a',12],['b',5]]);
  assert.equal(db.prepare("SELECT answer FROM questions WHERE id='x1'").get().answer,2);
  assert.equal(db.prepare('SELECT count(*) n FROM extra_pending').get().n,0);
});

test('Extra leaves pre-existing awards untouched and rejects changed terms after an interrupted write',async t=>{
  const {db}=store(t);
  extra(db,'x1');
  db.prepare("INSERT INTO credits VALUES('b','x1',20,?)").run(now);
  await assert.rejects(settle(db,now,observe),/unexpected_credits/);
  db.exec("UPDATE questions SET market='{\"threshold\":4}' WHERE id='x1'");
  await assert.rejects(settle(db,now+1,observe),/observation_conflict/);
  assert.deepEqual(awards(db,'x1'),[['b',20]]);
  assert.deepEqual(issues(db),[['extra','observation_conflict',now]]);
  assert.equal(db.prepare("SELECT answer FROM questions WHERE id='x1'").get().answer,null);
});

test('Extra rejects out-of-policy amounts and stores no error details in the alert center',async t=>{
  const {db}=store(t);
  extra(db,'x1');extra(db,'x2');
  db.exec(`UPDATE picks SET reward=999 WHERE id='x1' AND player='a';
    CREATE TEMP TRIGGER stop BEFORE INSERT ON credits WHEN NEW.id='x2'
    BEGIN SELECT RAISE(ABORT,'private storage diagnostics'); END`);
  await assert.rejects(settle(db,now,observe));
  assert.deepEqual(issues(db),[['extra','credit_mismatch',now],['extra','transaction_failed',now]]);
  assert.deepEqual(awards(db,'x1'),[]);
  assert.deepEqual(awards(db,'x2'),[]);
});

test('Flash rolls back a failed payout and pays exactly once after reopening SQLite',async t=>{
  const file=store(t);
  let db=file.db,clock=start;
  const init=()=>createFlash(db,{quote:async()=>({price:100,at:clock}),hold(){},status:()=>({open:true}),
    sampleAtOrAfter:(_,at)=>({price:101,at})},()=>clock);
  db.prepare('INSERT INTO credits VALUES(?,?,75,?)').run('a','complete/'+day,clock);
  const ticket={picks:[{asset:'btc',direction:'UP'}],stake:25,requestId:randomUUID()};
  let flash=init();
  await flash.start('a',ticket);
  clock+=60000;
  db.exec(`CREATE TEMP TRIGGER stop BEFORE INSERT ON credits WHEN NEW.id LIKE 'flash/payout/%'
    BEGIN SELECT RAISE(ABORT,'simulated failure'); END`);
  assert.throws(()=>flash.tick(),/simulated failure/);
  assert.equal(totals(db,'a').points,50);
  assert.equal(db.prepare('SELECT settled FROM flash_rounds').get().settled,null);
  db=file.reopen();flash=init();
  flash.tick();flash.tick();
  await flash.start('a',ticket);
  assert.equal(totals(db,'a').points,100);
  assert.equal(db.prepare("SELECT count(*) n FROM credits WHERE id LIKE 'flash/payout/%'").get().n,1);
  assert.equal(db.prepare('SELECT count(*) n FROM flash_rounds WHERE settled IS NOT NULL').get().n,1);
});
