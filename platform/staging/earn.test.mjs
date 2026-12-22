import {test} from 'node:test';
import assert from 'node:assert/strict';
import {atomic,database} from './extra-engine.mjs';
import {readApy,earn,vault} from './earn.mjs';
import {dailySeries} from './earn-metrics.mjs';
const now=Date.parse('2026-12-22T12:00Z');
function setup(){
  const db=database(':memory:');
  const call=(input={},time=0,user='a')=>atomic(db,()=>earn(db,user,{action:'assets',asset:'USDT',rate:.08,...input},now+time,{rate:.08}));
  return {call,db};
}
const dep={requestId:'0000000000000001',action:'earnDeposit',amount:100000000,revision:0};
const redeem={...dep,action:'earnRedeem',revision:1,requestId:'0000000000000002'};
const claim={...dep,action:'earnClaim',revision:2,requestId:'0000000000000003'};
test('public Kaia APY must be complete, recent and scoped to the expected vault',()=>{
  const row={at:new Date(now).toISOString(),apy:'0.08',quality:{status:'complete'}};
  const body={data:[row],meta:{scope:{vaults:['eip155:8217:0x2e4e573d86c70688cd97d76bc5ddc1bb265bf5d6']}}};
  assert.equal(readApy(body,now).rate,.08);
  assert.throws(()=>readApy(body,now+86400000));
  for(const apy of ['','NaN','-1','2',null])assert.throws(()=>readApy({...body,data:[{...row,apy}]},now));
  row.quality.status='unavailable';
  assert.throws(()=>readApy(body,now));
});
test('demo balance, annual compounding, queue, rollback and exactly one claim',()=>{
  const {call,db}=setup();
  assert.equal(call(dep).usdt,900000000);
  assert.equal(call(dep).revision,1);
  assert.equal(call({},0,'b').usdt,1000000000);
  const year=365*86400000;
  assert.equal(call({},year).invested,108000000);
  assert.equal(call(redeem,year).invested,8000000);
  assert.throws(()=>call(claim,year+59999));
  assert.throws(()=>call({...claim,amount:1},year+60000));
  assert.equal(call(claim,year+60000).usdt,1000000000);
  assert.equal(call(claim,year+60001).history.length,3);
  assert.equal(call({},year+60002).pending.length,0);
  assert.equal(db.prepare('SELECT count(*) n FROM credits').get().n,0);
});
test('separate JPYC, USDT and account balances, invalid and stale writes rejected',()=>{
  const {call}=setup();
  for(const change of [{asset:'JPYC'},{rate:.07},{amount:0},{amount:1.2},{amount:1000000001},{revision:1}])assert.throws(()=>call({...dep,...change}));
  const send={...dep,action:'assetSend',recipient:'0x'+'a'.repeat(40),asset:'JPYC',amount:2000};
  assert.equal(call(send).jpyc,98000);
  assert.equal(call(send).usdt,1000000000);
  assert.throws(()=>call({...send,amount:1}));
  assert.throws(()=>call({...dep,requestId:'0000000000000004'}));
  assert.equal(call({},0,'b').jpyc,100000);
});
test('redeem all includes the interest accrued while the form was open',()=>{
  const {call}=setup();
  call(dep);
  const r=call({...redeem,all:true},86400000);
  assert.equal(r.invested,0);
  assert.ok(r.pending[0].amount>dep.amount);
  assert.equal(call({...redeem,all:true},86400001).revision,2);
});
test('an APY update must be acknowledged before deposit and does not block withdrawals',()=>{
  const {call,db}=setup();
  call(dep);
  assert.throws(()=>atomic(db,()=>earn(db,'a',{...dep,asset:'USDT',requestId:'0000000000000004',revision:1,rate:.08},now,{rate:.09})));
  const book=atomic(db,()=>earn(db,'a',{...redeem,asset:'USDT'},now,null));
  assert.equal(book.pending[0].amount,dep.amount);
});

const page=data=>({meta:{scope:{vaults:[vault]}},data});
const day=86400000;
const iso=offset=>new Date(now+offset).toISOString();
test('vault history uses the last USD observation per UTC day across unordered pages',()=>{
  const sample={vault,tvl:{value:'120.65',unit:'USD'},depositorCount:'23',totalAssets:'9999'};
  const history=[
    page([{...sample,at:iso(1)},{...sample,at:iso(-2*day)}]),
    page([{...sample,at:iso(0)},{...sample,at:iso(day-1),tvl:null},
      {...sample,at:iso(2),tvl:{value:'234',unit:'seCDV'}},
      {...sample,at:iso(3),vault:'other'},{...sample,at:iso(day)},
      {...sample,at:iso(-2*day-1)}])];
  assert.deepEqual(dailySeries(history,'tvl',now-2*day,now+day),[
    {at:now-2*day,value:120.65,count:23},{at:now+1,value:120.65,count:23}]);
  assert.throws(()=>dailySeries([{...history[0],meta:{scope:{vaults:['other']}}}],'tvl',now,now+day));
});
test('APY history ignores incomplete or missing values and retains the observed rate',()=>{
  const sample={quality:{status:'complete'},apy:'0.0871'};
  const history=[page([{...sample,at:iso(0)},{...sample,at:iso(1),apy:''},
    {...sample,at:iso(2),quality:{status:'partial'}},{...sample,at:iso(3),apy:'NaN'}])];
  assert.deepEqual(dailySeries(history,'apy',now,now+day),[{at:now,value:.0871}]);
});
