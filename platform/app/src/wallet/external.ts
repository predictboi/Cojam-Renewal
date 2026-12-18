import { getAddress, isHex, stringToHex } from 'viem';

export interface Injected {
  request(args:{method:string;params?:unknown[]}):Promise<unknown>;
  isMetaMask?:boolean; isKaikas?:boolean; isKaiaWallet?:boolean; isRabby?:boolean;
  isOkxWallet?:boolean; isOKExWallet?:boolean; isBitKeep?:boolean; isTrust?:boolean; isCoinbaseWallet?:boolean;
  providers?:Injected[]; enable?:()=>Promise<string[]>;
}
export const apps = {
  kaia: {name:'Kaia Wallet', logo:'kaia-wallet.png', link:(url:string)=>'https://app.kaiawallet.io/u/'+url},
  mm: {name:'MetaMask', logo:'metamask.svg', link:(url:string)=>'https://link.metamask.io/dapp/'+url.replace(/^https:\/\//,'')},
  okx: {name:'OKX Wallet',logo:'okx.png',link:(url:string)=>'https://web3.okx.com/download?deeplink='+encodeURIComponent('okx://wallet/dapp/url?dappUrl='+encodeURIComponent(url))},
  trust:{name:'Trust Wallet',logo:'trust.png',link:(url:string)=>'https://link.trustwallet.com/open_url?coin_id=60&url='+encodeURIComponent(url)},
  bitget:{name:'Bitget Wallet',logo:'bitget.png',link:(url:string)=>'https://bkcode.vip?action=dapp&url='+encodeURIComponent(url)},
};
export type AppId=keyof typeof apps;
export const appIds=Object.keys(apps) as AppId[];
const brands={...apps, rabby:{name:'Rabby',logo:'rabby.png'},coinbase:{name:'Coinbase Wallet',logo:'coinbase.png'}};
type Brand=keyof typeof brands;
export interface Option {id:string; brand?:Brand; name:string; icon?:string; provider:Injected}
const asset=(name:string)=>'/assets/wallets/'+name;
export const appIcon=(id:AppId)=>asset(apps[id].logo);
export function returnPage(origin:string,lang:string,wallet:AppId,invite:string|null,topics:boolean){
  const url=new URL('/login',origin);
  if(url.protocol!=='https:')throw Error('HTTPS required');
  url.searchParams.set('wallet',wallet);
  if(['ko','en','ja'].includes(lang))url.searchParams.set('lang',lang);
  if(invite && /^[a-z0-9]{4,32}$/i.test(invite))url.searchParams.set('invite',invite);
  if(topics)url.searchParams.set('topics','1');
  return url.href;
}
function detect(p:Injected,rdns=''):Brand|undefined {
  if(p.isKaikas||p.isKaiaWallet||/kaiawallet|kaikas/.test(rdns))return 'kaia';
  if(p.isRabby||rdns==='io.rabby')return 'rabby';
  if(p.isOkxWallet||p.isOKExWallet||/okex|okx/.test(rdns))return 'okx';
  if(p.isTrust||/trustwallet/.test(rdns))return 'trust';
  if(p.isBitKeep||/bitkeep|bitget/.test(rdns))return 'bitget';
  if(p.isCoinbaseWallet||/coinbase/.test(rdns))return 'coinbase';
  if(rdns==='io.metamask'||(!rdns&&p.isMetaMask))return 'mm';
}
export function discover(publish:(items:Option[])=>void) {
  const options=new Map<Injected,Option>();
  const add=(p?:Injected,info?:{name?:string;rdns?:string;icon?:string},fallback?:Brand)=>{
    if(!p||typeof p.request!=='function'||options.has(p))return;
    const brand=fallback??detect(p,typeof info?.rdns==='string'?info.rdns:'');
    const name=typeof info?.name==='string'?info.name.replace(/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/g,'').trim().slice(0,42):'';
    const data=info?.icon;
    const icon=typeof data==='string' && data.length<100000 && /^data:image\/(png|webp|gif|jpeg|svg\+xml);base64,[a-z\d+/=]+$/i.test(data)?data:undefined;
    options.set(p,{id:String(options.size),provider:p,brand,name:brand?brands[brand].name:name||'EVM Wallet',icon:brand?asset(brands[brand].logo):icon});
    publish([...options.values()]);
  };
  const announce=(e:Event)=>{const d=(e as CustomEvent).detail;add(d?.provider,d?.info)};
  const scan=()=>{
    const w=window as Window & {ethereum?:Injected;klaytn?:Injected;kaia?:Injected;okxwallet?:Injected;bitkeep?:{ethereum?:Injected};trustwallet?:Injected};
    add(w.kaia??w.klaytn,undefined,'kaia');add(w.okxwallet,undefined,'okx');
    add(w.bitkeep?.ethereum,undefined,'bitget'); add(w.trustwallet,undefined,'trust');
    const many=w.ethereum?.providers;
    if(Array.isArray(many)&&many.length)many.forEach(p=>add(p));
    else if(!options.size||w.ethereum&&detect(w.ethereum)&&![...options.values()].some(o=>o.brand===detect(w.ethereum!)))add(w.ethereum);
  };
  window.addEventListener('eip6963:announceProvider',announce);
  window.addEventListener('ethereum#initialized',scan);
  window.dispatchEvent(new Event('eip6963:requestProvider'));
  scan();
  const later=window.setTimeout(scan,900);
  return ()=>{clearTimeout(later);window.removeEventListener('ethereum#initialized',scan);window.removeEventListener('eip6963:announceProvider',announce)};
}

type Siwe = {
  generateSiweMessage(o:{address:string;chainId:`eip155:${number}`}):Promise<string>;
  loginWithSiwe(o:{message:string;signature:string;connectorType:string}):Promise<unknown>;
};
// Login proof only. No switch, transfer, token approval or raw-hash request to an external wallet.
export async function signInExternal(provider:Injected,siwe:Siwe){
  let accounts:unknown;
  try{accounts=await provider.request({method:'eth_requestAccounts'})}
  catch(e){if(!provider.enable||![-32601,4200].includes(Number((e as {code?:number}).code)))throw e;accounts=await provider.enable()}
  if(!Array.isArray(accounts)||typeof accounts[0]!=='string')throw Error('No account');
  const address=getAddress(accounts[0]);
  const chain=await provider.request({method:'eth_chainId'});
  if(typeof chain!=='string'||!isHex(chain)||!Number.isSafeInteger(Number(chain))||Number(chain)<=0)throw Error('Invalid chain');
  const message=await siwe.generateSiweMessage({address,chainId:`eip155:${Number(chain)}`});
  const signature=await provider.request({method:'personal_sign',params:[stringToHex(message),address]});
  if(!isHex(signature)||signature==='0x')throw Error('Signature not received');
  await siwe.loginWithSiwe({message,signature,connectorType:'injected'});
}
