'use strict';
// Local-only 30-person six-hour test. No wallets are serialized. Node 24+ for shared TypeScript.
const fs = require('node:fs');
const {createHash} = require('node:crypto');
const path = require('node:path');
const assert = require('node:assert/strict');
const {setTimeout: delay} = require('node:timers/promises');
process.env.HARDHAT_CONFIG = path.resolve(__dirname, '../hardhat.staging.config.js');
process.env.HARDHAT_NETWORK = 'hardhat';
const {ethers, network} = require('hardhat');
const {setBalance, time, takeSnapshot} = require('@nomicfoundation/hardhat-network-helpers');
const {canonicalJson, contentHashPayload} = require('../../platform/shared/src/content.ts');
const {DEFAULTS, at, goTo, hash, marketsFor, weekOf, weekEnd, DAY, H, E18} = require('../test/platform/predictHelpers');
const {maxInterestOf} = require('../test/platform/stakingHelpers');
const root = path.resolve(__dirname, '../../platform/staging');
const read = file => JSON.parse(fs.readFileSync(file,'utf8'));
const epoch = date => Date.parse(date)/1000;
const now = () => Math.floor(Date.now()/1000);
const stamp = () => new Date().toISOString();
const mode = process.argv[2] || 'dry';
assert(['dry','watch','rehearsal','replay'].includes(mode));
const output = path.join(root, 'evm', mode==='watch' ? '' : mode);
fs.mkdirSync(output,{recursive:true});
function write(name,data) {
  const p = path.join(output,name);
  fs.writeFileSync(p+'.tmp', JSON.stringify(data,(_,v)=>typeof v==='bigint'?v.toString():v,2)+'\n');
  fs.renameSync(p+'.tmp',p);
}
const round=read(path.join(root,'round.json'));
const start=epoch(round.openedAt), close=epoch(round.closesAt), resolve=epoch(round.resolvesAt);
const symbols=['BTC','ETH','SOL','XRP','DOGE'];
assert.deepEqual(round.markets.map(m=>m.symbol),symbols);
assert.equal(round.quote,'USDT'); assert.equal(round.source,'Binance');
assert.equal(close-start, 21600); assert.equal(resolve-close,69);
assert.equal(close,epoch('2026-12-18T03:16:51Z'));
const shift=close%86400; // the contract must close at UTC midnight
const evmClose=close-shift, evmStart=start-shift, evmResolve=resolve-shift;
const day=BigInt(evmClose/86400-1), week=weekOf(day), first=day*5n;
const zero=ethers.ZeroAddress;
const sum=xs=>xs.reduce((s,x)=>s+x,0n);
const serializeBase={network:'hardhat',chainId:31337,stagingOnly:true,mode,openedAt:round.openedAt,
  closesAt:round.closesAt,resolvesAt:round.resolvesAt,chainTimeOffsetSeconds:-shift,chainClosedAt:evmClose,
  minResolveGapSeconds:resolve-close,settleDelaySeconds:Number(DEFAULTS.settleDelay),day:Number(day)};
const status=(stage,extra={})=>write('state.json',{...serializeBase,stage,updatedAt:stamp(),...extra});
const send=async call=>{const receipt=await(await call).wait();assert.equal(receipt.status,1);return receipt};
const checks=[];
async function refuse(contract,error,call) {
  try {await call} catch(e) {
    const data=e.data?.data??e.data;
    assert.equal(contract.interface.parseError(data)?.name,error);
    checks.push(error);return;
  }
  assert.fail('Missing expected revert '+error);
}
function market({symbol,threshold}) {
  assert(typeof threshold==='number'&&threshold>0);
  const pair=symbol+'USDT';
  const h={closesAt:evmClose,resolvesAt:evmResolve,
    en:{title:'Will '+symbol+' close above '+threshold+' USDT at 03:18 UTC on Dec 18?',left:'No',right:'Yes',rule:'Binance 03:17 UTC one-minute candle close, ties count as No'},
    ko:{title:'12월 18일 낮 12시 18분, '+symbol+' 가격이 '+threshold+' USDT를 넘을까요?',left:'아니요',right:'예',rule:'바이낸스 12시 17분 1분봉 종가 기준, 같으면 아니요'},
    ja:{title:'12月18日12時18分に'+symbol+'は'+threshold+' USDTを超える？',left:'超えない',right:'超える',rule:'Binanceの12時17分の1分足終値。等しい場合は「超えない」'},
    sources:[{name:'Binance',url:'https://data-api.binance.vision/api/v3/klines?symbol='+pair+'&interval=1m&startTime='+((resolve-60)*1000)+'&limit=1'},
      {name:'OKX',url:'https://www.okx.com/api/v5/market/history-candles?instId='+symbol+'-USDT&bar=1m&after='+(resolve*1000)+'&limit=1'}]};
  return {closesAt:evmClose,resolvesAt:evmResolve,contentHash:hash(canonicalJson(contentHashPayload(h)))};
}
function matrix(i) {
  return symbols.map((s,j)=>1+(parseInt(hash('cojam-six-hour-v1-'+i+'-'+s).slice(2,10),16)%2));
}
function liveOutcomes(){
  if(now()<resolve)return;
  const p=path.join(root,'outcomes.json'), current=read(path.join(root,'round.json'));
  for(const key of ['openedAt','closesAt','resolvesAt','source','quote'])assert.equal(current[key],round[key]);
  assert.deepEqual(current.markets.map(m=>[m.symbol,m.threshold]),round.markets.map(m=>[m.symbol,m.threshold]));
  const file=fs.existsSync(p)?read(p):null;
  const items=file?(file.outcomes||file):current.markets.map(m=>m.outcome);
  if(!Array.isArray(items)||items.length!==5||!items.every(n=>[1,2,3].includes(n)))return;
  for(let j=0;j<5;j++){
    if(items[j]===3)continue;
    const m=current.markets[j];
    if(!(Number.isFinite(m.price)&&m.price>0))return;
    assert.equal(items[j],m.price>m.threshold?2:1);
  }
  return items;
}
async function main(){
  assert.equal(network.name,'hardhat');
  assert.equal((await ethers.provider.getNetwork()).chainId,31337n);
  assert.equal(network.config.forking,undefined);
  const participantPath=path.join(root,'evm/participants.json');
  if(mode==='watch'){
    assert(!fs.existsSync(participantPath),'Protected initial run already exists');
    assert(now()>=start&&now()<close);
  }
  const replay=['rehearsal','replay'].includes(mode)?read(participantPath):null;
  if(replay){
    assert.equal(createHash('sha256').update(fs.readFileSync(participantPath)).digest('hex'),round.ballotHash);
    const original=read(path.join(root,'evm/votes.json'));
    assert.equal(original.source,'new-random-wallets');
    assert.deepEqual(round.markets.map(market),original.inputs);
    assert.equal(original.chainId,31337);
    if(mode==='replay')assert(liveOutcomes(),'Wait for verified market results before replay');
  }
  status('deploying');
  const [deployer,master,operator,treasury]=await ethers.getSigners();
  const deploy=async(name,args,opts)=>{const c=await(await ethers.getContractFactory(name,opts)).deploy(...args);await c.waitForDeployment();return c;};
  const token=await deploy('CojamToken',[master.address]), ct=token.connect(master);
  const lib=await deploy('PredictLogic',[]);
  const pred=await deploy('CojamPredict',[token.target,master.address,operator.address,treasury.address],{libraries:{PredictLogic:lib.target}});
  const op=pred.connect(operator), admin=pred.connect(master);
  const stake=await deploy('CojamStaking',[token.target,master.address,treasury.address,operator.address]);
  const contracts={token:token.target,predict:pred.target,logic:lib.target,staking:stake.target};
  assert.equal(await ct.totalSupply(),2000000000n*E18);
  await send(ct.transfer(pred.target,100000n*E18));
  await send(ct.transfer(stake.target,100000n*E18));
  const inputs=round.markets.map(market);
  await refuse(pred,'BadTimes',op.createDay.staticCall(day,inputs)); // production default gap is 1h
  await send(admin.proposeParams({...DEFAULTS,completionPoints:100n,hitPoints:50n,treasury:treasury.address,minResolveGap:69n}));
  await refuse(pred,'TooEarly',admin.applyParams.staticCall());
  await time.increase(48*3600);
  await send(admin.applyParams());
  assert.equal((await pred.params()).minResolveGap,69n);
  const wallets=[], keys=[];
  for(let i=0;i<30;i++){
    // The fallback replay only impersonates the original public addresses on this isolated Hardhat chain.
    const w=replay?await ethers.getImpersonatedSigner(replay[i].address):ethers.Wallet.createRandom(ethers.provider);
    const k=ethers.Wallet.createRandom(ethers.provider);
    await setBalance(w.address,E18);await setBalance(k.address,E18);
    wallets.push(w);keys.push(k);
  }
  const addresses=wallets.map(w=>w.address);
  assert.equal(new Set([...addresses,...keys.map(k=>k.address)]).size,60);
  const invites=addresses.map((_,i)=>i<5?zero:addresses[i%5]);
  const choices=wallets.map((_,i)=>matrix(i));
  await at(evmStart);
  const creation=await send(op.createDay(day,inputs));
  assert.equal((await ethers.provider.getBlock(creation.blockNumber)).timestamp,evmStart);
  await refuse(pred,'DayExists',op.createDay.staticCall(day,inputs));
  await send(op.registerPlayers(addresses,invites));
  await refuse(pred,'BadReferrer',op.setReferrer.staticCall(addresses[0],addresses[0]));
  await refuse(pred,'BadReferrer',op.setReferrer.staticCall(addresses[0],addresses[5]));
  await refuse(pred,'ReferrerAlreadySet',op.setReferrer.staticCall(addresses[5],addresses[1]));
  await refuse(pred,'AlreadyRegistered',op.registerPlayer.staticCall(addresses[0],zero));
  await refuse(pred,'BadChoice',pred.connect(wallets[0]).predict.staticCall(first,0));
  const playBindings=[];
  for(let i=0;i<30;i++){
    const r=await send(pred.connect(wallets[i]).setPlayKey(keys[i].address,evmClose+3600));
    assert.equal(r.from,addresses[i]);
    assert((await pred.playerOf(keys[i].address)).valid);
    playBindings.push(r.hash);
  }
  await refuse(pred,'PlayKeyTaken',pred.connect(wallets[1]).setPlayKey.staticCall(keys[0].address,evmClose+3600));
  await send(op.setFrozen(addresses[0],true,hash('staging')));
  await refuse(pred,'Frozen',pred.connect(keys[0]).predict.staticCall(first,1));
  await send(op.setFrozen(addresses[0],false,hash('staging')));
  const votes=[];
  for(let i=0;i<30;i++){
    const player=pred.connect(keys[i]);
    for(let j=0;j<5;j++){
      const id=first+BigInt(j), choice=choices[i][j];
      const r=await send(player.predict(id,choice));
      assert.equal(r.from,keys[i].address);
      const evt=r.logs.find(l=>l.fragment?.name==='Predicted');
      assert.deepEqual(Array.from(evt.args),[addresses[i],id,day,BigInt(choice),BigInt(j+1)]);
      votes.push({i,j,choice,from:keys[i].address,tx:r.hash,block:r.blockNumber});
    }
    await refuse(pred,'AlreadyPredicted',player.predict.staticCall(first,3-choices[i][0]));
  }
  assert.equal(new Set(votes.map(v=>v.tx)).size,150);
  assert.equal((await pred.queryFilter(pred.filters.Predicted())).length,150);
  const participants=[];
  for(let i=0;i<30;i++){
    const d=await pred.dayOf(addresses[i],day);
    assert(d.completed);assert.equal(d.answered,5n);assert.equal(d.settledMask,0n);
    const real=Array.from(d.choices,Number);assert.deepEqual(real,choices[i]);
    const r=await pred.referrerOf(addresses[i]);assert.equal(r,invites[i]);
    assert.equal(await pred.referredCount(addresses[i]),i<5?5n:0n);
    assert.equal(await pred.balanceOf(addresses[i]),i<5?150n:200n);
    assert.equal((await pred.weekPoints(week,addresses[i])).points,100n);
    participants.push({address:addresses[i],choices:real,invitedBy:r===zero?null:r});
  }
  if(replay)assert.deepEqual(replay,participants);
  assert.equal(await pred.totalSupply(),5750n);
  const endVotes=await time.latest();
  assert(endVotes<evmClose);
  const evidence={...serializeBase,contracts,createdAt:stamp(),createdTx:creation.hash,inputs,playBindings,
    source:replay?'local-address-replay':'new-random-wallets',wallets:30,playKeys:30,answers:votes.length,invited:25,
    completionPoints:3000,welcomePoints:2500,invitePoints:250,totalPoints:5750,lastVoteChainTime:endVotes,
    yesByMarket:symbols.map((_,j)=>choices.filter(c=>c[j]===2).length),votes};
  write('votes.json',evidence);
  write('participants.json',participants);
  console.log('Verified 30 wallets and 150 signed picks',evidence.yesByMarket);
  await refuse(pred,'AccountTooNew',pred.connect(wallets[1]).convert.staticCall(1000));
  await refuse(pred,'PointsNonTransferable',pred.connect(wallets[0]).transfer.staticCall(addresses[1],10));
  await refuse(pred,'WeekNotOver',op.airdrop.staticCall(week,[addresses[0]],100n*E18));
  const rejectBefore=checks.length;
  async function closeRound(){
    await goTo(evmClose);
    assert.equal(await time.latest(),evmClose);
    await refuse(pred,'MarketClosed',pred.connect(keys[0]).predict.staticCall(first,1));
    await refuse(pred,'NotResolvable',op.setOutcome.staticCall(first,1));
    await refuse(pred,'NotReadyToSettle',op.settleMany.staticCall(addresses,day));
  }
  async function results(outcomes,tag){
    assert.equal(outcomes.length,5);
    const report={...serializeBase,contracts,tag,outcomes,initiatedAt:stamp(),resolutionTx:[]};
    await at(evmResolve);
    for(let j=0;j<5;j++){
      const r=await send(op.setOutcome(first+BigInt(j),outcomes[j]));
      report.resolutionTx.push(r.hash);
      assert.equal((await pred.markets(first+BigInt(j))).outcome,BigInt(outcomes[j]));
    }
    await refuse(pred,'AlreadyResolved',op.setOutcome.staticCall(first,1));
    await refuse(pred,'NotReadyToSettle',pred.settleMany.staticCall(addresses,day));
    const hits=choices.map(row=>row.filter((v,j)=>v===outcomes[j]).length);
    const ranked=hits.map(n=>100+50*n);
    const referral=addresses.map((a,i)=>i<5?ranked.reduce((sum,n,k)=>sum+(invites[k]===a?n/10:0),0):0);
    const expected=ranked.map((n,i)=>n+referral[i]+(i<5?0:100));
    for(let i=0;i<30;i++)assert.equal((await pred.pendingHits(addresses[i],day)).points,BigInt(50*hits[i]));
    const settleAt=Number((await pred.markets(first+4n)).settlesAt);
    await goTo(settleAt);
    await refuse(pred,'CorrectionWindowOver',op.correctOutcome.staticCall(first,1));
    assert.equal(await pred.settleMany.staticCall(addresses,day),30n);
    const settled=await send(pred.settleMany(addresses,day));
    report.settleTx=settled.hash;
    assert.equal(settled.logs.filter(l=>l.fragment?.name==='Settled').length,30);
    await refuse(pred,'AlreadySettled',pred.settle.staticCall(addresses[0],day));
    await refuse(pred,'NotReadyToSettle',pred.settleMany.staticCall(addresses,day));
    report.accounts=[];
    for(let i=0;i<30;i++){
      const a=addresses[i], d=await pred.dayOf(a,day), score=await pred.weekPoints(week,a);
      assert.equal(d.hits,BigInt(hits[i]));assert.equal(d.settledMask,31n);
      assert.equal(score.points,BigInt(ranked[i]));
      assert.equal(await pred.referralPointsOf(a),BigInt(referral[i]));
      assert.equal(await pred.balanceOf(a),BigInt(expected[i]));
      report.accounts.push({i,address:a,hits:hits[i],ranked:ranked[i],lastCompleted:Number(score.lastCompletionAt),referralPoints:referral[i],total:expected[i]});
    }
    report.totals={answers:150,completed:30,invites:25,hits:hits.reduce((s,n)=>s+n,0),completionPoints:3000,
      welcomePoints:2500,referralPoints:referral.reduce((s,n)=>s+n,0),points:expected.reduce((s,n)=>s+n,0)};
    assert.equal(await pred.totalSupply(),BigInt(report.totals.points));
    // Transfer and stake proceeds only on this local, time-accelerated post-settlement branch.
    const winners=[...report.accounts].sort((a,b)=>b.ranked-a.ranked||a.lastCompleted-b.lastCompleted||a.address.localeCompare(b.address)).slice(0,10);
    const names=winners.map(w=>w.address);
    await goTo(weekEnd(week)+DEFAULTS.airdropDelay);
    await refuse(pred,'BadWinners',op.airdrop.staticCall(week,[names[0],names[0]],10000n*E18));
    await refuse(pred,'PoolTooLarge',op.airdrop.staticCall(week,names,10001n*E18));
    report.airdropTx=(await send(op.airdrop(week,names,10000n*E18))).hash;
    assert.equal(await pred.airdropDone(week),true);
    await refuse(pred,'AirdropDone',op.airdrop.staticCall(week,names,10000n*E18));
    report.weekly=[];
    for(let i=0;i<10;i++){
      assert.equal(await ct.balanceOf(names[i]),DEFAULTS.splitBps[i]*E18);
      report.weekly.push({rank:i+1,address:names[i],ct:Number(DEFAULTS.splitBps[i])});
    }
    // Issue one local CT to every wallet from the test treasury. A complete ring of transfers must net to zero.
    for(const a of addresses)await send(ct.transfer(a,E18));
    const before=await Promise.all(addresses.map(a=>ct.balanceOf(a)));
    report.transferTx=[];
    for(let i=0;i<30;i++){
      const a=addresses[(i+1)%30], r=await send(ct.connect(wallets[i]).transfer(a,E18));
      const x=r.logs.find(l=>l.fragment?.name==='Transfer');
      assert.deepEqual([...x.args],[addresses[i],a,E18]);
      report.transferTx.push(r.hash);
    }
    assert.deepEqual(await Promise.all(addresses.map(a=>ct.balanceOf(a))),before);
    const rich=wallets[winners[0].i], st=stake.connect(rich), holder=ct.connect(rich), principal=3000n*E18;
    await refuse(stake,'BelowMinStake',st.stake.staticCall(E18,0));
    await send(holder.approve(stake.target,principal));
    const open=(await send(st.stake(principal,1))).hash;
    const position=await st.positionOf(rich.address,0);
    assert.equal(position.principal,principal);
    const earned=maxInterestOf(principal,1);
    assert.equal(position.maxInterest,earned);
    await refuse(stake,'LockNotEnded',st.withdraw.staticCall(0));
    await refuse(stake,'NothingToClaim',st.claimInterest.staticCall(0));
    // Three subsequent simulated daily completions and hits for a single invitee prove conversion at the default rate.
    // Start a new day (after the ranking payout and after all 30 accounts have aged 7 days).
    const user=wallets[5], ref=wallets[0].address;
    const priorPoints=await pred.balanceOf(user.address);
    const priorReferral=await pred.referralPointsOf(ref);
    await time.increase(7*86400);
    await refuse(pred,'InsufficientPoints',pred.connect(user).convert.staticCall(1000));
    await refuse(pred,'BelowMinimum',pred.connect(user).convert.staticCall(999));
    await refuse(pred,'NotMultipleOfRate',pred.connect(user).convert.staticCall(1001));
    let extraDay=(await pred.currentDay())+1n;
    for(let k=0;k<3;k++){
      await send(op.createDay(extraDay,marketsFor(extraDay)));
      await goTo(extraDay*DAY);
      for(let j=0n;j<5n;j++)await send(pred.connect(user).predict(extraDay*5n+j,1));
      await goTo((extraDay+1n)*DAY+H+240n);
      for(let j=0n;j<5n;j++)await send(op.setOutcome(extraDay*5n+j,1));
      await time.increase(6*3600);
      await send(op.settle(user.address,extraDay));extraDay++;
    }
    assert.equal(await pred.balanceOf(user.address),priorPoints+1050n); // no duplicate welcome
    assert.equal(await pred.referralPointsOf(ref),priorReferral+105n);
    const preCT=await ct.balanceOf(user.address);
    const converted=(await send(pred.connect(user).convert(1000))).hash;
    assert.equal(await pred.balanceOf(user.address),priorPoints+50n);
    assert.equal(await ct.balanceOf(user.address),preCT+E18);
    assert.equal(await pred.reserve(),89999n*E18);
    report.convert={additionalSimulatedDays:3,user:user.address,burnedPoints:1000,ct:1,tx:converted};
    await goTo(position.start+30n*DAY);
    const claim=(await send(st.claimInterest(0))).hash;
    const interim=(await st.positionOf(rich.address,0)).claimed;
    assert(interim>=10n*E18&&interim<earned);
    await goTo(position.end);
    const withdrawal=(await send(st.withdraw(0))).hash;
    await refuse(stake,'PositionClosed',st.withdraw.staticCall(0));
    assert.equal(await st.totalPrincipal(),0n);
    assert.equal(await st.totalCommitted(),0n);
    assert.equal(await st.totalInterestPaid(),earned);
    assert.equal(await ct.balanceOf(rich.address),before[winners[0].i]+earned+(user.address===rich.address?E18:0n));
    report.staking={user:rich.address,principalCT:3000,lockDays:90,aprBps:Number(position.aprBps),
      totalInterestCT:ethers.formatEther(earned),earlyClaimCT:ethers.formatEther(interim),open,claim,withdrawal};
    const accounts=[master.address,stake.target,pred.target,...addresses];
    assert.equal(sum(await Promise.all(accounts.map(a=>ct.balanceOf(a)))),2000000000n*E18);
    assert.equal(sum(await Promise.all(addresses.map(a=>pred.balanceOf(a)))),await pred.totalSupply());
    report.supplyChecks={ctConserved:true,pointsBalanced:true};
    report.revertChecks=checks.reduce((a,c)=>({...a,[c]:(a[c]||0)+1}),{});
    report.accelerated=['correction window','weekly distribution','3 extra days','90-day stake'];
    report.finishedAt=stamp();
    write(tag+'.json',report);
    console.log(tag,'passed',report.totals);
  }
  const snapshot=await takeSnapshot();
  await closeRound();
  await results([2,1,2,1,1],'synthetic');
  await snapshot.restore();
  checks.length=rejectBefore;
  assert.equal(await pred.totalSupply(),5750n);
  assert.equal(await time.latest(),endVotes);
  if(mode==='dry'||mode==='rehearsal'){status('dry_complete');return;}
  if(mode==='watch'){
    status('waiting_for_cutoff',{signedVotes:150});
    while(now()<close)await delay(Math.min(30000,Math.max(1,close-now())*1000));
  }else assert(now()>=close,'Wait until the real cutoff to replay');
  await closeRound();
  status('cutoff_enforced',{observedAt:stamp()});
  let outcomes;
  while(!(outcomes=liveOutcomes())){
    if(mode==='replay'||now()>resolve+6*3600)throw Error('Awaiting market evidence');
    await delay(5000);
  }
  status('settling_after_evidence',{outcomes});
  await results(outcomes,'observed');
  status('completed',{outcomes});
}
main().catch(e=>{
  // No signer object, raw transaction, credential or full provider error is serialized.
  const frames=String(e.stack||'').split('\n').filter(l=>l.includes('/scenarios/round.cjs:')).map(l=>l.slice(-90));
  status('failed',{type:e.name,frames});
  console.error(e.name,e.code||'',String(e.message).slice(0,155),frames);process.exitCode=1;
});
