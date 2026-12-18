// The only provider is the in-process Hardhat EVM. No RPC listener or real accounts.
const assert=require('node:assert/strict');
const path=require('node:path');
process.env.HARDHAT_CONFIG=path.resolve(__dirname,'../hardhat.staging.config.js');
process.env.HARDHAT_NETWORK='hardhat';
const {ethers,network}=require('hardhat');
const {setBalance,time}=require('@nomicfoundation/hardhat-network-helpers');
const {DEFAULTS,weekOf,weekEnd,goTo,at,E18,hash}=require('../test/platform/predictHelpers');
const {canonicalJson,contentHashPayload}=require('../../platform/shared/src/content.ts');
const send=async tx=>{const receipt=await (await tx).wait();assert.equal(receipt.status,1);return receipt};
const reject=async (contract,name,tx)=>{
  try{await tx}catch(e){assert.equal(contract.interface.parseError(e.data?.data??e.data)?.name,name);return}
  assert.fail('unexpected acceptance');
};
module.exports=async function publish(round,seed){
  assert.equal(network.name,'hardhat');
  assert.equal(network.config.forking,undefined);
  assert.equal((await ethers.provider.getNetwork()).chainId,31337n);
  // Reconstruct each daily sandbox in isolation, even after a deployment.
  if(seed){
    assert.match(seed,/^[a-f0-9]{64}$/);
    await network.provider.send('hardhat_reset');
  }
  const [,master,operator,treasury]=await ethers.getSigners();
  const deploy=async(name,args,opts)=>{const c=await(await ethers.getContractFactory(name,opts)).deploy(...args);return c.waitForDeployment()};
  const token=await deploy('CojamToken',[master.address]), ct=token.connect(master);
  const lib=await deploy('PredictLogic',[]);
  const pred=await deploy('CojamPredict',[token.target,master.address,operator.address,treasury.address],{libraries:{PredictLogic:lib.target}});
  const op=pred.connect(operator);
  await send(ct.transfer(pred.target,100000n*E18));
  // Day windows, corrections and weekly distribution use simulated chain time.
  // Publication, cutoff and the price observation are controlled by real UTC.
  const day=BigInt(Math.floor((await time.latest())/86400)+2);
  const close=Number(day+1n)*86400, resolve=close+3600;
  const first=day*5n,week=weekOf(day);
  const inputs=round.markets.map(m=>({closesAt:close,resolvesAt:resolve,contentHash:hash(canonicalJson(contentHashPayload({
    ...m.text,closesAt:close,resolvesAt:resolve,sources:[{name:m.source||'OKX',url:m.sourceUrl},...(m.secondary?[{name:'Cross-check',url:m.secondary}]:[])]})))}));
  await at(close-7200);
  const creation=await send(op.createDay(day,inputs));
  const publication={chainId:31337,network:'hardhat',token:token.target,predict:pred.target,createdTx:creation.hash,inputs};
  return {publication,async play(){
    const wallets=Array.from({length:30},(_,i)=>seed
      ? new ethers.Wallet(hash(seed+':'+round.id+':'+i),ethers.provider)
      : ethers.Wallet.createRandom(ethers.provider));
    const addresses=wallets.map(w=>w.address);
    const invites=addresses.map((_,i)=>i<5?ethers.ZeroAddress:addresses[i%5]);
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
      ballots.push({address:w.address,invitedBy:i<5?null:invites[i],choices,txs});
    }
    assert.equal(new Set(ballots.flatMap(b=>b.txs)).size,150);
    assert.equal(await pred.totalSupply(),5750n);
    await reject(pred,'AlreadyPredicted',pred.connect(wallets[0]).predict.staticCall(first,2));
    return {ballots,async close(){
      await goTo(close);
      await reject(pred,'MarketClosed',pred.connect(wallets[0]).predict.staticCall(first,2));
      await reject(pred,'NotResolvable',op.setOutcome.staticCall(first,1));
    },async pay(outcomes){
      assert.equal(outcomes.length,5);
      assert(outcomes.every(n=>n===1||n===2));
      await at(resolve);
      const resolutionTx=[];
      for(const [j,code] of outcomes.entries()){
        const r=await send(op.setOutcome(first+BigInt(j),code));
        resolutionTx.push(r.hash);
      }
      await reject(pred,'AlreadyResolved',op.setOutcome.staticCall(first,1));
      await reject(pred,'NotReadyToSettle',op.settleMany.staticCall(addresses,day));
      await goTo(Number((await pred.markets(first+4n)).settlesAt));
      const receipt=await send(op.settleMany(addresses,day));
      assert.equal(receipt.logs.filter(l=>l.fragment?.name==='Settled').length,30);
      await reject(pred,'AlreadySettled',op.settle.staticCall(addresses[0],day));
      const hits=ballots.map(b=>b.choices.filter((v,j)=>v===outcomes[j]).length);
      const scores=hits.map(n=>100+50*n);
      const accounts=[];
      for(const [i,address] of addresses.entries()){
        const referral=scores.reduce((s,v,k)=>s+(invites[k]===address?v/10:0),0);
        const total=scores[i]+referral+(i<5?0:100);
        const ranked=await pred.weekPoints(week,address);
        assert.equal(ranked.points,BigInt(scores[i]));
        assert.equal(await pred.balanceOf(address),BigInt(total));
        assert.equal(await pred.referralPointsOf(address),BigInt(referral));
        accounts.push({address,hits:hits[i],score:scores[i],referral,welcome:i<5?0:100,total,completedAt:Number(ranked.lastCompletionAt)});
      }
      const points=accounts.reduce((n,a)=>n+a.total,0);
      assert.equal(await pred.totalSupply(),BigInt(points));
      const winners=[...accounts].sort((a,b)=>b.score-a.score||a.completedAt-b.completedAt||a.address.localeCompare(b.address)).slice(0,10).map(w=>w.address);
      await goTo(weekEnd(week)+DEFAULTS.airdropDelay);
      const prize=await send(op.airdrop(week,winners,10000n*E18));
      await reject(pred,'AirdropDone',op.airdrop.staticCall(week,winners,10000n*E18));
      const weekly=[];
      for(const [i,address] of winners.entries()){
        assert.equal(await ct.balanceOf(address),DEFAULTS.splitBps[i]*E18);
        weekly.push({address,ct:Number(DEFAULTS.splitBps[i])});
      }
      return {accounts,points,hits:hits.reduce((a,b)=>a+b),referral:accounts.reduce((s,a)=>s+a.referral,0),
        weekly,ct:weekly.reduce((s,a)=>s+a.ct,0),resolutionTx,settleTx:receipt.hash,airdropTx:prize.hash};
    }};
  }};
};
