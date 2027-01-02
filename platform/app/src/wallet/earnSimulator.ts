// Local-only test fixture. No provider, signing capability, account keys or HTTP transport.
import {encodeAbiParameters,encodeEventTopics,erc20Abi,formatUnits,zeroAddress,type Address,type Hex,type PublicClient,type TransactionReceipt} from 'viem';
import {profile,type Order} from './earnProtocol';

export const demoOwner='0x0000000000000000000000000000000000000412' as const;
const {usdt,vault,router,cooldown,chainId}=profile;
const vaultId='eip155:8217:'+vault;
const data=(n:bigint)=>encodeAbiParameters([{type:'uint256'}],[n]);
function transfer(token:Address,from:Address,to:Address,n:bigint){
  return {address:token,topics:encodeEventTopics({abi:erc20Abi,eventName:'Transfer',args:{from,to}}),data:data(n)};
}
export function simulator(){
  let assets=100000000n,shares=0n,counter=0;
  const approvals=new Map<string,bigint>();
  const receipts=new Map<Hex,TransactionReceipt>();
  const requests:any[]=[];
  const client={
    getChainId:async()=>chainId,getCode:async()=>'0x01',
    getBalance:async()=>10n**18n,getGasPrice:async()=>25000000000n,estimateGas:async()=>80000n,
    getTransactionReceipt:async({hash}:{hash:Hex})=>receipts.get(hash),
    readContract:async({address,functionName,args}:{address:Address;functionName:string;args:any[]})=>{
      switch(functionName){
        case 'token':return cooldown;
        case 'asset':return usdt;
        case 'decimals':return 6;
        case 'balanceOf':return address===usdt?assets:shares;
        case 'allowance':return approvals.get(address)??0n;
        case 'previewDeposit':return args[1]*100n/105n;
        case 'previewRedeem':return args[1]*105n/100n;
        case 'maxRedeemableShares':return 100000000000n;
        default:throw Error('unknown fixture read');
      }
    },
    call:async({to,data:input}:{to:Address;data:Hex})=>{
      const amount=BigInt('0x'+input.slice(74,138));
      if(to===cooldown){
        const id=BigInt('0x'+input.slice(10,74));
        const request=requests.find(r=>r.requestId===String(id)&&r.status==='pending');
        if(!request||amount!==0n)throw Error('not ready');
        return {data:data(request.value)};
      }
      return {data:data(to===router?amount*100n/105n:1n)};
    },
  } as unknown as PublicClient;
  const source=async(path:string)=>{
    const meta={quality:{status:'complete'}};
    const token=(address:Address)=>({chainId,address,decimals:6});
    if(path.startsWith('vaults/'))return {meta,data:[{id:vaultId,address:vault,status:'active',chainId,depositAsset:token(usdt),shareToken:token(vault)}]};
    const skip=Number(new URLSearchParams(path.split('?')[1]).get('cursor')??0);
    const more=requests.length>skip+10;
    return {meta,data:requests.slice(skip,skip+10),page:{hasMore:more,nextCursor:more?String(skip+10):null}};
  };
  const send=async(o:Order):Promise<Hex>=>{
    if(o.owner!==demoOwner)throw Error('invalid demo owner');
    const hash=('0x'+String(++counter).padStart(64,'0')) as Hex;
    const logs:any[]=[];
    if(o.intent.action==='claim'){
      const id=o.intent.request.id;
      const r=requests.find(x=>x.requestId===String(id)&&x.status==='pending');
      if(!r||o.step!=='claim')throw Error('unknown claim');
      assets+=r.value;r.status='claimed';r.claim={transactionHash:hash,assets:r.assets};r.claimability=null;
      logs.push(transfer(usdt,cooldown,demoOwner,r.value),{address:cooldown,topics:[data(0n),data(id)],data:data(r.value)});
    }else if(o.step==='approve'||o.step==='reset'){
      approvals.set(o.to,o.step==='approve'?o.intent.n:0n);
    }else{
      const n=o.intent.n,input=o.step==='deposit'?usdt:vault;
      if(n>(approvals.get(input)??0n)||n>(input===usdt?assets:shares))throw Error('insufficient');
      approvals.set(input,(approvals.get(input)??0n)-n);
      if(o.step==='deposit'){
        assets-=n;shares+=o.output;logs.push(transfer(vault,zeroAddress,demoOwner,o.output));
      }else{
        shares-=n;
        logs.push(transfer(vault,demoOwner,router,n),{logIndex:1,address:cooldown,topics:[data(0n),data(BigInt(counter))],data:data(BigInt(demoOwner))});
        requests.unshift({requestId:String(counter),vault:vaultId,account:demoOwner,transactionHash:hash,logIndex:1,
          queueId:'eip155:8217:'+cooldown,value:o.output,assets:{value:formatUnits(o.output,6),assetId:'eip155:8217/erc20:'+usdt},
          status:'pending',claim:null,claimability:{state:'ready',reason:'fully_funded',basis:'fully_funded_fifo',maxLossBps:0,blockNumber:String(counter)}});
      }
    }
    receipts.set(hash,{status:'success',from:demoOwner,to:o.to,logs,transactionHash:hash} as unknown as TransactionReceipt);
    return hash;
  };
  return {client,source,send};
}
