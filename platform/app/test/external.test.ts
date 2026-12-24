import {describe,it,expect,vi} from 'vitest';
import {stringToHex} from 'viem';
import {apps,appIds,returnPage,signInExternal,discover,failureReason,handoff,handoffWallet,type Option} from '../src/wallet/external';

const address='0x1111111111111111111111111111111111111111';
const siwe=()=>({generateSiweMessage:vi.fn(async()=>'COJAM test nonce'),loginWithSiwe:vi.fn(async()=>{})});
describe('external sign-in',()=>{
  it('requests only the login proof from the chosen provider',async()=>{
    const request=vi.fn().mockResolvedValueOnce([address]).mockResolvedValueOnce('0x2019').mockResolvedValueOnce('0x1234');
    const auth=siwe();
    await signInExternal({request},auth,undefined,8217);
    expect(request.mock.calls.map(a=>a[0])).toEqual([
      {method:'eth_requestAccounts'},{method:'eth_chainId'},
      {method:'personal_sign',params:[stringToHex('COJAM test nonce'),address]}
    ]);
    expect(auth.generateSiweMessage).toHaveBeenCalledWith({address,chainId:'eip155:8217'});
    expect(auth.loginWithSiwe).toHaveBeenCalledWith({message:'COJAM test nonce',signature:'0x1234',connectorType:'injected'});
  });
  it('honors rejection without prompting again',async()=>{
    const auth=siwe(),enable=vi.fn(),request=vi.fn().mockRejectedValue({code:4001});
    await expect(signInExternal({request,enable},auth)).rejects.toMatchObject({code:4001});
    expect(enable).not.toHaveBeenCalled();
    expect(auth.loginWithSiwe).not.toHaveBeenCalled();
  });
  it('never requests a signature or network switch on a testnet in Kaia-only mode',async()=>{
    const auth=siwe(),request=vi.fn().mockResolvedValueOnce([address]).mockResolvedValueOnce('0x3e9');
    const error=await signInExternal({request},auth,undefined,8217).catch(e=>e);
    expect(failureReason(error,'account')).toBe('network');
    expect(request.mock.calls.map(c=>c[0].method)).toEqual(['eth_requestAccounts','eth_chainId']);
    expect(auth.generateSiweMessage).not.toHaveBeenCalled();
  });
  it('does not sign on an invalid chain',async()=>{
    const auth=siwe(),request=vi.fn().mockResolvedValueOnce([address]).mockResolvedValueOnce('garbage');
    await expect(signInExternal({request},auth)).rejects.toThrow('Invalid chain');
    expect(request).toHaveBeenCalledTimes(2);
  });
  it('rebuilds a same-origin HTTPS page with only the supported fields',()=>{
    expect(returnPage('https://example.org/other?token=bad#bad','ko','okx','ABC123',true))
      .toBe('https://example.org/login?wallet=okx&lang=ko&invite=ABC123&topics=1');
    expect(returnPage('https://example.org','bad','mm','bad&next=evil',false)).toBe('https://example.org/login?wallet=mm');
    expect(()=>returnPage('http://example.org','ko','mm',null,false)).toThrow();
  });
  it.each(appIds)('passes the COJAM screen to %s',id=>{
    const url=returnPage('https://example.org','ko',id,'ABCDE',true);
    const link=apps[id].link(url);
    expect(new URL(link).protocol).toBe('https:');
    expect(decodeURIComponent(decodeURIComponent(link))).toContain(url.slice(8));
  });
});

describe('wallet handoff',()=>{
  it('only uses a recent intent specifying a supported wallet',()=>{
    const url=returnPage('https://example.org','ko','okx','ABC123',true,true);
    const target=new URL(handoff(url,1000));
    expect(target.searchParams.get('from')).toBe('site');
    expect(handoffWallet(target.searchParams,60000)).toBe('okx');
    expect(handoffWallet(new URL(url).searchParams,60000)).toBeNull();
    expect(handoffWallet(target.searchParams,999)).toBeNull();
    expect(handoffWallet(target.searchParams,121001)).toBeNull();
    target.searchParams.set('wallet','unknown');
    expect(handoffWallet(target.searchParams,2000)).toBeNull();
  });
  it('coalesces OKX wrappers and prefers the native bridge without dropping other wallets',()=>{
    const request=vi.fn();
    const direct={request};
    const mm={request,isMetaMask:true};
    const fake=Object.assign(new EventTarget(),{
      okxwallet:direct,ethereum:{providers:[mm,{request,isOKExWallet:true},{request,isOkxWallet:true}]},
      setTimeout:vi.fn(()=>1),clearTimeout:vi.fn()
    });
    vi.stubGlobal('window',fake);
    let items:Option[]=[];
    const announce=()=>fake.dispatchEvent(new CustomEvent('eip6963:announceProvider',{
      detail:{info:{name:'OKX Wallet',rdns:'com.okex.wallet'},provider:{request}}
    }));
    fake.addEventListener('eip6963:requestProvider',announce);
    try{
      const cleanup=discover(options=>{items=options});
      announce();
      fake.dispatchEvent(new Event('ethereum#initialized'));
      expect(items.map(w=>w.brand)).toEqual(['okx','mm']);
      expect(items[0].provider).toBe(direct);
      expect(items[1].provider).toBe(mm);
      expect(request).not.toHaveBeenCalled();
      cleanup();
    }finally{vi.unstubAllGlobals()}
  });
  it('identifies blocked origins and avoids prompting if the SIWE message was denied',async()=>{
    const err={code:'invalid_origin',message:'Origin not allowed'};
    const auth=siwe(), phase=vi.fn();
    auth.generateSiweMessage.mockRejectedValue(err);
    const request=vi.fn().mockResolvedValueOnce([address]).mockResolvedValueOnce(1);
    await expect(signInExternal({request},auth,phase)).rejects.toBe(err);
    expect(phase.mock.calls.flat()).toEqual(['account','message']);
    expect(request).toHaveBeenCalledTimes(2);
    expect(auth.loginWithSiwe).not.toHaveBeenCalled();
    expect(failureReason({cause:err},'message')).toBe('origin');
    expect(failureReason({code:4001},'signature')).toBe('cancelled');
    expect(failureReason({code:-32002},'account')).toBe('pending');
  });
});
