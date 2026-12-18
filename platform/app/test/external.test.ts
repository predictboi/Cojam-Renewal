import {describe,it,expect,vi} from 'vitest';
import {stringToHex} from 'viem';
import {apps,appIds,returnPage,signInExternal} from '../src/wallet/external';

const address='0x1111111111111111111111111111111111111111';
const siwe=()=>({generateSiweMessage:vi.fn(async()=>'COJAM test nonce'),loginWithSiwe:vi.fn(async()=>{})});
describe('external sign-in',()=>{
  it('requests only the login proof from the chosen provider',async()=>{
    const request=vi.fn().mockResolvedValueOnce([address]).mockResolvedValueOnce('0x2019').mockResolvedValueOnce('0x1234');
    const auth=siwe();
    await signInExternal({request},auth);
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
