import {afterEach,expect,it,vi} from 'vitest';
import type {User} from '@privy-io/react-auth';
import {hasFallback,passkeyError,passkeyManager} from '../src/wallet/passkeys';
import {rememberPasskey,requestPasskey,takePasskeyRequest} from '../src/wallet/returnLogin';
import {inNativeApp,supportsPasskeys} from '../src/lib/native';
import {readAppSettings} from '../src/wallet/consentPolicy';

afterEach(()=>vi.unstubAllGlobals());
it('requires a secure top-level WebAuthn context and a ready native integration',()=>{
  const frame={};
  const context={isSecureContext:true, PublicKeyCredential:class {}, top:frame,self:frame};
  const device={userAgent:'Browser',credentials:{get:vi.fn(),create:vi.fn()}};
  vi.stubGlobal('window',context);
  vi.stubGlobal('navigator',device);
  expect(supportsPasskeys()).toBe(true);
  context.isSecureContext=false;
  expect(supportsPasskeys()).toBe(false);
  context.isSecureContext=true;
  context.top={};
  expect(supportsPasskeys()).toBe(false);
  context.top=frame;
  for(const os of ['Android','IOS']){
    device.userAgent='Browser Cojam'+os+'/1';
    expect(inNativeApp()).toBe(true);
    expect(supportsPasskeys()).toBe(false);
    device.userAgent+=' CojamPasskeys/1';
    expect(supportsPasskeys()).toBe(true);
  }
  vi.stubGlobal('navigator',{userAgent:'Browser',credentials:{}});
  expect(supportsPasskeys()).toBe(false);
  expect(device.credentials.create).not.toHaveBeenCalled();
  expect(device.credentials.get).not.toHaveBeenCalled();
});
it('uses only public app settings and rejects unavailable responses',async()=>{
  const fetch=vi.fn(async()=>Response.json({passkey_auth:true,passkeys_for_signup_enabled:false}));
  vi.stubGlobal('fetch',fetch);
  const signal=new AbortController().signal;
  expect((await readAppSettings('app',signal)).passkey_auth).toBe(true);
  expect(fetch).toHaveBeenCalledWith('https://auth.privy.io/api/v1/apps/app',
    {credentials:'omit',cache:'no-store',signal,headers:{'privy-app-id':'app'}});
  vi.stubGlobal('fetch',async()=>new Response(null,{status:503}));
  await expect(readAppSettings('app',signal)).rejects.toThrow();
});
const at={firstVerifiedAt:new Date(),latestVerifiedAt:new Date()};
const key={...at,type:'passkey' as const,credentialId:'first',enrolledInMfa:false};
const second={...key,credentialId:'second',enrolledInMfa:true};
const user={id:'owner',linkedAccounts:[key,second]};
it('only counts enabled, previously verified independent login methods as recovery',()=>{
  const email={...at,type:'email' as const,address:'test@example.org'};
  const wallet={...at,type:'wallet' as const,chainType:'ethereum' as const,
    imported:false,delegated:false,userCanSign:true,walletIndex:0,address:'another',connectorType:'injected',walletClientType:'metamask'};
  const fallback=(linked:User['linkedAccounts'])=>hasFallback(linked,{email_auth:true,wallet_auth:true},'embedded');
  expect(fallback([key,second])).toBe(false);
  expect(fallback([email])).toBe(true);
  expect(fallback([wallet])).toBe(true);
  expect(fallback([{...wallet,address:'EMBEDDED'}])).toBe(false);
  expect(fallback([{...wallet,walletClientType:'privy-v2'}])).toBe(false);
  expect(fallback([{...wallet,connectorType:'embedded'}])).toBe(false);
  expect(fallback([{...email,firstVerifiedAt:null,latestVerifiedAt:null}])).toBe(false);
  expect(hasFallback([email,wallet],{},'embedded')).toBe(false);
});
it('guards account switches, MFA and fallback access and checks the resulting identity',async()=>{
  let active=true;
  const link=vi.fn(async()=>{});
  const result={id:user.id,linkedAccounts:[second]};
  const unlink=vi.fn(async():Promise<Pick<User,'id'|'linkedAccounts'>>=>result);
  const prepare=(backup:boolean)=>passkeyManager(user.linkedAccounts, backup, ()=>active,link,unlink,user.id);
  expect(prepare(false).unlink).toBeUndefined();
  const manager=prepare(true);
  expect(manager.items).toHaveLength(2);
  await expect(manager.unlink!('no-such-key')).rejects.toThrow();
  await expect(manager.unlink!('second')).rejects.toThrow();
  active=false;
  await expect(manager.link()).rejects.toThrow();
  await expect(manager.unlink!('first')).rejects.toThrow();
  expect(link).not.toHaveBeenCalled();
  expect(unlink).not.toHaveBeenCalled();
  active=true;
  await manager.link();
  await manager.unlink!('first');
  expect(link).toHaveBeenCalledOnce();
  expect(unlink).toHaveBeenCalledExactlyOnceWith('first');
  unlink.mockResolvedValueOnce({...result,id:'other'});
  await expect(manager.unlink!('first')).rejects.toThrow();
  unlink.mockResolvedValueOnce(user);
  await expect(manager.unlink!('first')).rejects.toThrow();
});
it('never shows the provider message, differentiates cancellations and duplicates',()=>{
  expect(passkeyError(new DOMException('','AbortError'))).toBe('interrupted');
  expect(passkeyError({privyErrorCode:'passkey_not_allowed'})).toBe('interrupted');
  expect(passkeyError(new DOMException('','InvalidStateError'))).toBe('duplicate');
  expect(passkeyError(new Error('internal detail'))).toBe('failed');
  expect(passkeyError(null)).toBe('failed');
});

const tap={button:0,ctrlKey:false,shiftKey:false,altKey:false,metaKey:false};
function storage(){
  const values=new Map<string,string>();
  return {getItem:(k:string)=>values.get(k)??null,setItem:(k:string,v:string)=>values.set(k,v),removeItem:(k:string)=>values.delete(k)};
}

it('consumes one explicit login tap in this tab only, without automatically retrying',()=>{
  vi.stubGlobal('localStorage',storage());
  vi.stubGlobal('sessionStorage',storage());
  requestPasskey(tap);
  expect(takePasskeyRequest()).toBe(0);
  rememberPasskey(true);
  expect(takePasskeyRequest()).toBe(0);
  requestPasskey({...tap,ctrlKey:true});
  expect(takePasskeyRequest()).toBe(0);
  requestPasskey(tap);
  expect(takePasskeyRequest()).toBeGreaterThan(Date.now());
  expect(takePasskeyRequest()).toBe(0);
  requestPasskey(tap);
  rememberPasskey(false);
  expect(takePasskeyRequest()).toBe(0);
});

it('ignores stale taps and falls back to manual login if browser storage is unavailable',()=>{
  vi.stubGlobal('localStorage',storage());
  vi.stubGlobal('sessionStorage',storage());
  rememberPasskey(true);
  sessionStorage.setItem('cjp.passkey.requested',String(Date.now()-60000));
  expect(takePasskeyRequest()).toBeLessThanOrEqual(Date.now());
  vi.stubGlobal('localStorage',undefined);
  vi.stubGlobal('sessionStorage',undefined);
  rememberPasskey(true);
  requestPasskey(tap);
  expect(takePasskeyRequest()).toBe(0);
});
