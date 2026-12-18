// Read-only, fixed RPC methods and two independent witnesses. No wallet or signer.
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {metric} from './metrics.mjs';
const H=3600000;
const hosts=['https://ethereum-rpc.publicnode.com','https://cloudflare-eth.com'];
const specs={
  whale:{address:'0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',topic:'0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef',blocks:12},
  liquidation:{address:'0x87870bca3f3fd6335c3f4ce8392d69350b4fa4e2',topic:'0xe413a321e8681d831f4dbccbca790d2952b56f977908e45be37335533e005286',blocks:600}
};
const hex=n=>'0x'+n.toString(16);
async function rpc(host,method,params){
  const r=await fetch(host,{method:'POST',headers:{'Content-Type':'application/json'},redirect:'error',signal:AbortSignal.timeout(15000),body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})});
  assert(r.ok,'rpc_unavailable');
  let size=0;const chunks=[];
  for await(const c of r.body){size+=c.length;assert(size<6000000,'rpc_limit');chunks.push(c)}
  const x=JSON.parse(Buffer.concat(chunks).toString());
  assert(x.id===1&&!x.error&&x.result,'rpc_error');return x.result;
}
export function chainQuestion(id,from,t){
  const whale=id==='whale',to=from+specs[id].blocks-1;
  const range='#'+from+'–'+to+' · ';
  return metric(id,'crypto','Ethereum','https://etherscan.io/block/'+from,t,t+(whale?2:4)*H,0,
    whale?[range+'100만 USDC 이상 이체가 있을까요?',range+'Any single transfer of at least 1 million USDC?',range+'100万USDC以上の送金がある？',range+'Có giao dịch chuyển ít nhất 1 triệu USDC không?']:
    [range+'Aave V3에서 청산이 발생할까요?',range+'Will there be an Aave V3 liquidation?',range+'Aave V3で清算が発生する？',range+'Aave V3 có giao dịch thanh lý không?'],
    Array(4).fill(whale?'USDC Transfer · ≥1,000,000 USDC · Excl. mint/burn':'Aave V3 Pool · LiquidationCall'),{route:'eth',from,to});
}
export async function chainOptions(now,call=rpc){
  const heads=await Promise.all(hosts.map(h=>call(h,'eth_getBlockByNumber',['finalized',false])));
  const height=Math.min(...heads.map(b=>Number(b.number)));
  assert(Number.isSafeInteger(height)&&heads.every(b=>Math.abs(Number(b.timestamp)*1000-now)<H&&Number(b.number)-height<128),'stale_chain');
  // Allow ample time before the start even with no skipped slots.
  const start=Math.ceil(now/H)*H+5*H;
  const from=height+Math.ceil((start-Math.min(...heads.map(b=>Number(b.timestamp)*1000)))/12000);
  return [chainQuestion('whale',from,start),chainQuestion('liquidation',from+900,start+3*H)];
}
export async function readChain(m,now,call=rpc){
  const {symbol,from,to}=m,s=specs[symbol];
  assert(s&&Number.isSafeInteger(from)&&to===from+s.blocks-1&&now>=m.at,'bad_range');
  const proofs=await Promise.all(hosts.map(async host=>{
    const latest=await call(host,'eth_getBlockByNumber',['finalized',false]);
    assert(Number(latest.number)>=to,'not_final');
    const last=await call(host,'eth_getBlockByNumber',[hex(to),false]);
    assert(Number(last.number)===to&&/^0x[a-f0-9]{64}$/.test(last.hash),'invalid_block');
    const filter={fromBlock:hex(from),toBlock:hex(to),address:s.address,topics:[s.topic]};
    const logs=await call(host,'eth_getLogs',[filter]);
    assert(Array.isArray(logs)&&logs.length<10000,'invalid_log_count');
    const ids=logs.map(e=>{
      assert(e.address?.toLowerCase()===s.address&&e.topics?.[0]===s.topic&&e.removed===false&&
        Number(e.blockNumber)>=from&&Number(e.blockNumber)<=to&&/^0x[a-f0-9]{64}$/.test(e.transactionHash)&&
        /^0x[a-f0-9]+$/.test(e.logIndex)&&/^0x[a-f0-9]+$/.test(e.data),'invalid_log');
      return e.transactionHash+':'+e.logIndex;
    });
    assert(new Set(ids).size===ids.length,'duplicate_log');
    const matching=logs.filter(e=>symbol==='liquidation'||(BigInt(e.data)>=1000000000000n&&BigInt(e.topics[1])>0n&&BigInt(e.topics[2])>0n));
    const material=[last.hash,filter,logs.map((e,i)=>[ids[i],e.topics,e.data]).sort()];
    return {url:host,sha256:createHash('sha256').update(JSON.stringify(material)).digest('hex'),value:matching.length,example:matching[0]?.transactionHash};
  }));
  assert(proofs[0].sha256===proofs[1].sha256,'source_conflict');
  return {value:proofs[0].value,detail:{from,to,example:proofs[0].example},at:new Date(now).toISOString(),sources:proofs.map(({url,sha256})=>({url,sha256}))};
}
