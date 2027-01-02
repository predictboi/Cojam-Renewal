// SuperEarn execution profile kaia-earnusdt-2026-07.
// https://docs.superearn.io/en/developers/external-builder-guide
import {encodeFunctionData,decodeFunctionResult,erc20Abi,parseAbi,parseEventLogs,
  maxUint256,parseUnits,type Address,type Hex,type PublicClient,type TransactionReceipt} from 'viem';

export const profile={
  chainId:8217,
  router:'0x7437892a3e2e658038758dd7ca638334c0c2006c',
  vault:'0x2e4e573d86c70688cd97d76bc5ddc1bb265bf5d6',
  cooldown:'0x4e4654ce4ca7ff0ba66a0a4a588a4bd55a6f9a33',
  usdt:'0xd077a400968890eacc75cdc901f0356c943e4fdb',
} as const;
const {router,vault,cooldown,usdt,chainId}=profile;
const vaultId='eip155:8217:'+vault;
const abi=parseAbi([
  'function token() view returns (address)',
  'function asset() view returns (address)',
  'function previewDeposit(address,uint256) view returns (uint256)',
  'function previewRedeem(address,uint256) view returns (uint256)',
  'function maxRedeemableShares(address) view returns (uint256)',
  'function deposit(address,uint256,uint256) returns (uint256)',
  'function redeem(address,uint256,uint256) returns (uint256)',
  'function claim(uint256,uint256) returns (uint256)',
]);

function check(ok:unknown,reason='invalid'):asserts ok{if(!ok)throw Error(reason)}
export function amountOf(raw:string){
  if(!/^\d{1,18}(?:[.,]\d{1,6})?$/.test(raw))return 0n;
  return parseUnits(raw.replace(',','.'),6);
}
export function minimum(q:bigint){
  // Both quote tolerance and the vault-wide headroom reserve are 50 bps.
  const floor=q*9950n/10000n;
  check(floor>0n&&q<=maxUint256,'small');
  return floor;
}
export function capacity(headroom:bigint){
  return headroom===maxUint256?headroom:headroom*9950n/10000n;
}
async function provider(path:string){
  const r=await fetch('https://api.superearn.io/v1/'+path,{
    cache:'no-store',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(9000)
  });
  check(r.ok,'provider');
  return r.json();
}

export async function holdings(c:PublicClient,owner:Address){
  const [chain,code,token,asset,decimals,assets,shares,limit]=await Promise.all([
    c.getChainId(),c.getCode({address:router}),
    c.readContract({address:vault,abi,functionName:'token'}),
    c.readContract({address:cooldown,abi,functionName:'asset'}),
    Promise.all([vault,cooldown,usdt].map(address=>c.readContract({address,abi:erc20Abi,functionName:'decimals'}))),
    c.readContract({address:usdt,abi:erc20Abi,functionName:'balanceOf',args:[owner]}),
    c.readContract({address:vault,abi:erc20Abi,functionName:'balanceOf',args:[owner]}),
    c.readContract({address:router,abi,functionName:'maxRedeemableShares',args:[vault]})
  ]);
  check(chain===chainId&&code&&code!=='0x'&&token.toLowerCase()===cooldown&&asset.toLowerCase()===usdt
    &&decimals.every(d=>d===6),'profile');
  const value=shares?await c.readContract({address:router,abi,functionName:'previewRedeem',args:[vault,shares]}):0n;
  return {assets,shares,value,limit:capacity(limit)};
}

export function activeVault(res:any){
  const item=res?.data?.find((v:any)=>v.id===vaultId);
  const matches=(t:any,address:Address)=>t?.address?.toLowerCase()===address&&t.chainId===chainId&&t.decimals===6;
  return res?.meta?.quality?.status==='complete'&&item?.status==='active'&&item.chainId===chainId
    &&item.address?.toLowerCase()===vault&&matches(item.depositAsset,usdt)&&matches(item.shareToken,vault);
}

const hash=(h:unknown):h is Hex=>typeof h==='string'&&/^0x[\da-f]{64}$/i.test(h);
const usdtAsset='eip155:8217/erc20:'+usdt;
export type RecordItem={id:bigint;assets:bigint;tx:Hex;index:number;ready:boolean;paid:bigint;payment?:Hex;ends:string|null;status:'pending'|'claimed'};
export function withdrawal(row:any,owner:Address):RecordItem{
  check(row?.vault===vaultId&&row.queueId==='eip155:8217:'+cooldown&&row.account?.toLowerCase()===owner.toLowerCase()
    &&typeof row.requestId==='string'&&/^(0|[1-9]\d{0,77})$/.test(row.requestId)&&BigInt(row.requestId)<=maxUint256
    &&row.assets?.assetId===usdtAsset&&typeof row.assets.value==='string'&&amountOf(row.assets.value)>0n
    &&hash(row.transactionHash)&&Number.isSafeInteger(row.logIndex)&&row.logIndex>=0
    &&(row.status==='pending'||row.status==='claimed'),'evidence');
  const f=row.claimability,p=row.claim;
  const ready=row.status==='pending'&&p===null&&f?.state==='ready'&&f.reason==='fully_funded'
    &&f.basis==='fully_funded_fifo'&&f.maxLossBps===0&&f.blockNumber!=null;
  const paid=row.status==='claimed'&&hash(p?.transactionHash)&&p.assets?.assetId===usdtAsset&&typeof p.assets.value==='string'
    ?amountOf(p.assets.value):0n;
  return {id:BigInt(row.requestId),assets:amountOf(row.assets.value),tx:row.transactionHash,index:row.logIndex,
    ready,paid,payment:paid?p.transactionHash:undefined,ends:row.cooldownEndsAt,status:row.status};
}
export async function withdrawals(owner:Address,cursor='',source=provider){
  const query=new URLSearchParams({vault:vaultId,limit:'10'});
  if(cursor)query.set('cursor',cursor);
  const res=await source('accounts/'+owner.toLowerCase()+'/redemptions?'+query);
  check(Array.isArray(res.data)&&typeof res.page?.hasMore==='boolean');
  const complete=res.meta?.quality?.status==='complete';
  const rows:RecordItem[]=res.data.map((row:any)=>withdrawal(row,owner));
  const next=res.page.hasMore?res.page.nextCursor:null;
  if(res.page.hasMore)check(typeof next==='string'&&next&&next!==cursor);
  return {rows,next:next as string|null,complete};
}

type Action='deposit'|'redeem';
export type Intent={action:Action;n:bigint}|{action:'claim';request:RecordItem;cursor:string};
export type Step=Action|'reset'|'approve'|'claim';
export type Order={owner:Address;intent:Intent;step:Step;output:bigint;min:bigint;to:Address;data:Hex;gasWei:bigint};
export function plan(action:Action,n:bigint,allowed:bigint,output:bigint,available:bigint,limit:bigint){
  check(n>0n&&n<=available,'balance');
  if(action==='redeem')check(n<=limit,'capacity');
  const min=minimum(output);
  const token=action==='deposit'?usdt:vault;
  if(allowed<n){
    const step:Step=allowed===0n?'approve':'reset';
    return {step,to:token,min,data:encodeFunctionData({abi:erc20Abi,functionName:'approve',args:[router,allowed===0n?n:0n]})};
  }
  return {step:action,to:router,min,data:encodeFunctionData({abi,functionName:action,args:[vault,n,min]})};
}

async function validateRequest(c:PublicClient,owner:Address,intent:Extract<Intent,{action:'claim'}>,source:typeof provider){
  const {rows,complete}=await withdrawals(owner,intent.cursor,source);
  const q=rows.find(r=>r.id===intent.request.id);
  check(complete&&q?.ready&&q.tx===intent.request.tx&&q.assets===intent.request.assets,'funding');
  const receipt=await c.getTransactionReceipt({hash:q.tx});
  // Pin the indexed request to its actual cooldown log and verify both the
  // receiver and the queue-local id, without assuming a particular topic layout.
  const event=receipt.logs.find(l=>l.logIndex===q.index&&l.address.toLowerCase()===cooldown);
  check(event&&receipt.transactionHash===q.tx&&receipt.status==='success'&&receipt.from.toLowerCase()===owner.toLowerCase()
    &&receipt.to?.toLowerCase()===router&&netReceived(receipt,owner,vault)<0n,'evidence');
  const words=[...event.topics.slice(1).map(t=>t?.toLowerCase().slice(2)),...event.data.toLowerCase().slice(2).match(/.{64}/g)??[]];
  check(words.includes(owner.toLowerCase().slice(2).padStart(64,'0'))
    &&words.includes(q.id.toString(16).padStart(64,'0')),'evidence');
  return q;
}

// One user gesture authorizes exactly one reviewed call. Never continue automatically after approval.
export async function review(c:PublicClient,owner:Address,intent:Intent,source=provider):Promise<Order>{
  const [book,catalog]=await Promise.all([holdings(c,owner),source('vaults/'+vaultId)]);
  check(activeVault(catalog),'inactive');
  let order:Omit<Order,'gasWei'|'owner'|'intent'>;
  if(intent.action==='claim'){
    const q=await validateRequest(c,owner,intent,source);
    order={step:'claim',to:cooldown,min:q.assets,output:q.assets,
      data:encodeFunctionData({abi,functionName:'claim',args:[q.id,0n]})};
  }else{
    const {action,n}=intent;
    const depositing=action==='deposit';
    const [output,allowed]=await Promise.all([
      c.readContract({address:router,abi,functionName:depositing?'previewDeposit':'previewRedeem',args:[vault,n]}),
      c.readContract({address:depositing?usdt:vault,abi:erc20Abi,functionName:'allowance',args:[owner,router]})
    ]);
    order={output,...plan(action,n,allowed,output,depositing?book.assets:book.shares,book.limit)};
  }
  const tx={account:owner,to:order.to,data:order.data};
  const [gas,price,balance]=await Promise.all([c.estimateGas(tx),c.getGasPrice(),c.getBalance({address:owner})]);
  const gasWei=gas*price;
  check(gasWei>0n&&balance>=gasWei,'gas');
  const {data}=await c.call(tx);
  if(order.step==='claim'||order.step==='deposit'){
    check(data);
    const simulated=decodeFunctionResult({abi,functionName:order.step,data});
    check(simulated>=order.min,'funding');
    if(order.step==='claim')order.output=simulated;
  }else if(order.step==='approve'||order.step==='reset'){
    if(data&&data!=='0x')check(decodeFunctionResult({abi:erc20Abi,functionName:'approve',data}),'approval');
  }
  return {...order,owner,intent,gasWei};
}
export function sameOrder(before:Order,after:Order){
  return before.owner.toLowerCase()===after.owner.toLowerCase()&&before.to===after.to
    &&before.step===after.step&&before.data===after.data&&after.output>=before.output
    &&after.gasWei<=before.gasWei*110n/100n;
}
export function netReceived(r:TransactionReceipt,owner:Address,token:Address){
  const who=owner.toLowerCase();
  const events=parseEventLogs({abi:erc20Abi,eventName:'Transfer',logs:r.logs.filter(l=>l.address.toLowerCase()===token)});
  return events.reduce((n,{args:a})=>n+(a.to.toLowerCase()===who?a.value:0n)-(a.from.toLowerCase()===who?a.value:0n),0n);
}
export function fill(r:TransactionReceipt,owner:Address,step:Step){
  const to=r.to?.toLowerCase();
  check(r.status==='success'&&r.from.toLowerCase()===owner.toLowerCase(),'receipt');
  if(step==='approve'||step==='reset'){
    check(to===usdt||to===vault);
    return 0n;
  }
  check(to===(step==='claim'?cooldown:router));
  const n=step==='claim'?netReceived(r,owner,usdt):netReceived(r,owner,vault)*(step==='redeem'?-1n:1n);
  check(n>0n,'evidence');
  return n;
}
