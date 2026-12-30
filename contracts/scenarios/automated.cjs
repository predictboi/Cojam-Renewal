// The only provider is the in-process Hardhat EVM. No RPC listener or real accounts.
const assert=require('node:assert/strict');
const path=require('node:path');
process.env.HARDHAT_CONFIG=path.resolve(__dirname,'../hardhat.staging.config.js');
process.env.HARDHAT_NETWORK='hardhat';
const {ethers,network}=require('hardhat');
const {setBalance,time}=require('@nomicfoundation/hardhat-network-helpers');
const {roundRewards,legacyRewards}=require('../../platform/shared/src/rewardPolicy.ts');
const {changeParams,DEFAULTS,weekOf,weekEnd,goTo,at,E18,hash}=require('../test/platform/predictHelpers');
const {canonicalJson,contentHashPayload}=require('../../platform/shared/src/content.ts');
const send=async tx=>{const receipt=await (await tx).wait();assert.equal(receipt.status,1);return receipt};
const reject=async (contract,name,tx)=>{
  try{await tx}catch(e){assert.equal(contract.interface.parseError(e.data?.data??e.data)?.name,name);return}
  assert.fail('unexpected acceptance');
};
module.exports=async function publish(round,seed,{expected,archivedBallots}={}){
  assert.equal(network.name,'hardhat');
  assert.equal(network.config.forking,undefined);
  assert.equal((await ethers.provider.getNetwork()).chainId,31337n);
  // Reconstruct each daily sandbox in isolation, even after a deployment.
  if(archivedBallots)assert(!seed&&expected&&round.stagingOnly&&archivedBallots.length===30);
  if(seed||archivedBallots){
    if(seed)assert.match(seed,/^[a-f0-9]{64}$/);
    await network.provider.send('hardhat_reset');
  }
  const [,master,operator,treasury]=await ethers.getSigners();
  const deploy=async(name,args,opts)=>{const c=await(await ethers.getContractFactory(name,opts)).deploy(...args);return c.waitForDeployment()};
  const token=await deploy('CojamToken',[master.address]), ct=token.connect(master);
  const lib=await deploy('PredictLogic',[]);
  const pred=await deploy('CojamPredict',[token.target,master.address,operator.address,treasury.address],{libraries:{PredictLogic:lib.target}});
  const op=pred.connect(operator);
  await send(ct.transfer(pred.target,100000n*E18));
  const policy=roundRewards(round.id);
  const {completionPoints,hitPoints}=policy;
  const legacy=policy===legacyRewards;
  // Rebuild the historical policy through the ordinary governance path. The
  // old 100/50 sandbox did not need a delay, so use its original day anchor.
  const initialDay=Math.floor((await time.latest())/86400);
  await changeParams({predict:pred,master,treasury},{
    completionPoints:BigInt(completionPoints),hitPoints:BigInt(hitPoints),referralBps:legacy?1000n:0n
  });
  // Day windows, corrections and weekly distribution use simulated chain time.
  // Publication, cutoff and the price observation are controlled by real UTC.
  const day=BigInt((legacy?initialDay:Math.floor((await time.latest())/86400))+2);
  const close=Number(day+1n)*86400, resolve=close+3600;
  const first=day*5n,week=weekOf(day);
  // Older publications committed only en/ko/ja, even for cards with a vi
  // translation. Select a format for the entire round, never change a question.
  const encode=includeVi=>round.markets.map(m=>({closesAt:close,resolvesAt:resolve,contentHash:hash(canonicalJson(contentHashPayload({
    ...m.text,vi:includeVi?m.text.vi:undefined,closesAt:close,resolvesAt:resolve,sources:[{name:m.source||'OKX',url:m.sourceUrl},...(m.secondary?[{name:'Cross-check',url:m.secondary}]:[])]})))}));
  let inputs=encode(true);
  if(expected){
    if(inputs.some((m,i)=>m.contentHash!==expected.inputs[i]?.contentHash))inputs=encode(false);
    assert.deepEqual(inputs,expected.inputs,'publication_inputs_changed');
  }
  await at(close-7200);
  // Fee at the original createDay block. Pinning it here keeps the entire
  // transaction prefix stable despite constructor gas and governance changes.
  if(seed||archivedBallots)await network.provider.send('hardhat_setNextBlockBaseFeePerGas',[ethers.toQuantity(legacy?532101251n:356893897n)]);
  const creation=await send(op.createDay(day,inputs));
  const publication={chainId:31337,network:'hardhat',token:token.target,predict:pred.target,createdTx:creation.hash,inputs};
  if(expected)assert.deepEqual(publication,expected,'publication_changed');
  return {publication,async play(){
    // In the forkless, in-process test EVM replay the archived simulated actors.
    // They have no remote provider. Original ballot receipts stay immutable.
    const wallets=archivedBallots
      ? await Promise.all(archivedBallots.map(b=>ethers.getImpersonatedSigner(b.address)))
      : Array.from({length:30},(_,i)=>seed
      ? new ethers.Wallet(hash(seed+':'+round.id+':'+i),ethers.provider)
      : ethers.Wallet.createRandom(ethers.provider));
    const addresses=wallets.map(w=>w.address);
    const invites=addresses.map((_,i)=>i<5?ethers.ZeroAddress:addresses[i%5]);
    if(archivedBallots){
      assert.equal(new Set(addresses).size,30);
      assert.equal(new Set(archivedBallots.flatMap(b=>b.txs)).size,150);
    }
    await send(op.registerPlayers(addresses,invites));
    const ballots=[];
    for(const [i,w] of wallets.entries()){
      await setBalance(w.address,E18);
      const choices=[],txs=[];
      for(let j=0;j<5;j++){
        const choice=1+Number(BigInt(hash(round.id+':'+w.address+':'+j))%2n);
        const r=await send(pred.connect(w).predict(first+BigInt(j),choice));
        const event=r.logs.find(l=>l.fragment?.name==='Predicted');
        assert.equal(event.args[0],w.address);assert.equal(r.from,w.address);
        choices.push(choice);txs.push(r.hash);
      }
      assert.deepEqual(Array.from((await pred.dayOf(w.address,day)).choices,Number),choices);
      const cast={address:w.address,invitedBy:i<5?null:invites[i],choices,txs};
      if(archivedBallots){
        const original=archivedBallots[i];
        assert.equal(original.txs.length,5);
        assert.deepEqual({...cast,txs:original.txs},original,'archive_choice_changed');
      }
      ballots.push(archivedBallots?.[i]??cast);
    }
    assert.equal(new Set(ballots.flatMap(b=>b.txs)).size,150);
    assert.equal(await pred.totalSupply(),BigInt(30*completionPoints+25*(100+(legacy?10:0))));
    await reject(pred,'AlreadyPredicted',pred.connect(wallets[0]).predict.staticCall(first,2));
    return {ballots,async close(){
      await goTo(close);
      await reject(pred,'MarketClosed',pred.connect(wallets[0]).predict.staticCall(first,2));
      await reject(pred,'NotResolvable',op.setOutcome.staticCall(first,1));
    },async pay(outcomes,order){
      assert.equal(outcomes.length,5);
      const slots=order??[0,1,2,3,4];
      assert(slots.length&&new Set(slots).size===slots.length);
      assert(slots.every(j=>Number.isInteger(j)&&j>=0&&j<5));
      assert(outcomes.every((n,j)=>slots.includes(j)?n===1||n===2:n===null));
      await at(resolve);
      // A fresh isolated chain replays the same prefix on restart. No external transactions.
      const resolutionTx=Array(5).fill(null),settlements=[];
      for(const batch of order?slots.map(j=>[j]):[slots]){
        for(const j of batch){
          const r=await send(op.setOutcome(first+BigInt(j),outcomes[j]));
          resolutionTx[j]=r.hash;
        }
        await reject(pred,'AlreadyResolved',op.setOutcome.staticCall(first+BigInt(batch[0]),1));
        await reject(pred,'NotReadyToSettle',op.settleMany.staticCall(addresses,day));
        const market=await pred.markets(first+BigInt(batch.at(-1)));
        assert.equal(market.settlesAt-market.resolvedAt,3600n);
        await at(Number(market.settlesAt));
        const receipt=await send(op.settleMany(addresses,day));
        const events=receipt.logs.filter(l=>l.fragment?.name==='Settled');
        assert.equal(events.length,30);
        const mask=batch.reduce((n,j)=>n|(1<<j),0);
        let hits=0;
        for(const [i,e] of events.entries()){
          const correct=batch.filter(j=>ballots[i].choices[j]===outcomes[j]).length;
          assert.equal(e.args[0],addresses[i]);
          assert.equal(Number(e.args[2]),mask);
          assert.equal(Number(e.args[3]),correct);
          assert.equal(Number(e.args[4]),hitPoints*correct);
          hits+=correct;
        }
        settlements.push({slots:batch,hits,points:hits*hitPoints,correctionSeconds:3600,tx:receipt.hash});
        await reject(pred,'NotReadyToSettle',op.settleMany.staticCall(addresses,day));
      }
      if(slots.length===5)await reject(pred,'AlreadySettled',op.settle.staticCall(addresses[0],day));
      const hits=ballots.map(b=>b.choices.filter((v,j)=>v===outcomes[j]).length);
      const scores=hits.map(n=>completionPoints+hitPoints*n);
      const accounts=[];
      for(const [i,address] of addresses.entries()){
        const referral=legacy?scores.reduce((s,v,k)=>s+(invites[k]===address?v/10:0),0):0;
        const total=scores[i]+referral+(i<5?0:100);
        const ranked=await pred.weekPoints(week,address);
        assert.equal(ranked.points,BigInt(scores[i]));
        assert.equal(await pred.balanceOf(address),BigInt(total));
        assert.equal(await pred.referralPointsOf(address),BigInt(referral));
        accounts.push({address,hits:hits[i],score:scores[i],referral,welcome:i<5?0:100,total,completedAt:Number(ranked.lastCompletionAt)});
      }
      const points=accounts.reduce((n,a)=>n+a.total,0);
      assert.equal(await pred.totalSupply(),BigInt(points));
      const result={accounts,points,hits:hits.reduce((a,b)=>a+b),referral:accounts.reduce((s,a)=>s+a.referral,0),
        settlements,resolutionTx,settleTx:settlements.at(-1).tx};
      if(slots.length<5)return {...result,weekly:[],ct:0};
      const winners=[...accounts].sort((a,b)=>b.score-a.score||a.completedAt-b.completedAt||a.address.localeCompare(b.address)).slice(0,10).map(w=>w.address);
      await goTo(weekEnd(week)+DEFAULTS.airdropDelay);
      const prize=await send(op.airdrop(week,winners,10000n*E18));
      await reject(pred,'AirdropDone',op.airdrop.staticCall(week,winners,10000n*E18));
      const weekly=[];
      for(const [i,address] of winners.entries()){
        assert.equal(await ct.balanceOf(address),DEFAULTS.splitBps[i]*E18);
        weekly.push({address,ct:Number(DEFAULTS.splitBps[i])});
      }
      return {...result,weekly,ct:weekly.reduce((s,a)=>s+a.ct,0),airdropTx:prize.hash};
    }};
  }};
};
