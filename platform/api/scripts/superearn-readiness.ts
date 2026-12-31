// Public, read-only probes. No wallet, private key or write methods.
import {createPublicClient, http, parseAbi, isAddressEqual} from 'viem';
import {kaia} from 'viem/chains';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
export const profile={
  release:'kaia-earnusdt-2026-07',chainId:8217,
  router:'0x7437892a3e2e658038758dd7ca638334c0c2006c',
  vault:'0x2e4e573d86c70688cd97d76bc5ddc1bb265bf5d6',
  cooldown:'0x4e4654ce4ca7ff0ba66a0a4a588a4bd55a6f9a33',
  usdt:'0xd077a400968890eacc75cdc901f0356c943e4fdb',
} as const;
export function minOut(quote:bigint,bps:bigint){
  assert(quote>0n&&bps>=0n&&bps<10000n,'invalid tolerance or quote');
  const min=quote*(10000n-bps)/10000n;
  assert(min>0n,'zero minimum');return min;
}
const abi=parseAbi([
  'function asset() view returns (address)','function token() view returns (address)',
  'function decimals() view returns (uint8)',
  'function previewDeposit(address yVault,uint256 amount) view returns (uint256)',
  'function previewRedeem(address yVault,uint256 shares) view returns (uint256)',
  'function maxRedeemableShares(address yVault) view returns (uint256)',
]);
export async function probe(){
  const {router,vault,cooldown,usdt,chainId,release}=profile;
  const client=createPublicClient({chain:kaia,transport:http('https://public-en.node.kaia.io',{timeout:12000,retryCount:1})});
  assert.equal(await client.getChainId(),chainId);
  const blockNumber=await client.getBlockNumber();
  const code=await client.getCode({address:router,blockNumber});
  assert(code&&code!=='0x','missing router');
  const common={abi,blockNumber} as const;
  const [token,asset,...decimals]=await Promise.all([
    client.readContract({...common,address:vault,functionName:'token'}),
    client.readContract({...common,address:cooldown,functionName:'asset'}),
    ...[usdt,cooldown,vault].map(address=>client.readContract({...common,address,functionName:'decimals'})),
  ] as const);
  assert(isAddressEqual(token,cooldown)&&isAddressEqual(asset,usdt),'wrong token path');
  assert.deepEqual(decimals,[6,6,6]);
  const options={...common,address:router};
  const amount=100_000_000n;
  const shares=await client.readContract({...options,functionName:'previewDeposit',args:[vault,amount]});
  const capacity=await client.readContract({...options,functionName:'maxRedeemableShares',args:[vault]});
  const preview=await client.readContract({...options,functionName:'previewRedeem',args:[vault,shares]});
  assert(shares>0n&&preview>0n);
  return {chainId,release,blockNumber,token,asset,decimals,routerBytes:(code.length-2)/2,amount,shares,preview,capacity,writes:false};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  probe().then(data=>console.log(JSON.stringify(data,(_,v)=>typeof v==='bigint'?String(v):v)))
    .catch(e=>{console.error(e.shortMessage||e.message);process.exitCode=1});
}

// Input must come from a reconciled request + transfer for the same receiver.
// 'funded' describes this request after older FIFO reservations, never wall time.
export function redemptionState(r:{chainId:number;queue:string;id:bigint;status:string;funded:boolean|null;paid:bigint}){
  assert(r.chainId===profile.chainId&&r.queue.toLowerCase()===profile.cooldown&&r.id>=0n);
  if(r.status==='claimed')return r.paid>0n?'paid':'reconcile';
  if(r.paid!==0n)return 'reconcile';
  if(r.status!=='pending'||r.funded===null)return 'unknown';
  return r.funded?'funded':'waiting';
}
