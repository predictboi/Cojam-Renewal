import {afterEach,expect,it,vi} from 'vitest';
import {confirmConsent,legalUrl,requiresConsent} from '../src/wallet/consentPolicy';
afterEach(()=>vi.unstubAllGlobals());
it('uses the same official documents for all languages',()=>{
  for(const [lang,path] of [['en',''],['ko','kr/'],['ja','jp/'],['vi','vn/']] as const){
    for(const kind of ['terms','privacy'] as const)expect(legalUrl(kind,lang)).toBe('https://cojam.app/'+kind+'/'+path);
  }
});
it('reads the explicit setting and never assumes approval when the settings are missing',async()=>{
  const signal=new AbortController().signal;
  for(const value of [true,false]){
    vi.stubGlobal('fetch',async()=>Response.json({require_users_accept_terms:value}));
    expect(await requiresConsent('test',signal)).toBe(value);
  }
  vi.stubGlobal('fetch',async()=>Response.json({}));
  await expect(requiresConsent('test',signal)).rejects.toThrow();
  vi.stubGlobal('fetch',async()=>new Response(null,{status:503}));
  await expect(requiresConsent('test',signal)).rejects.toThrow();
});
it('only accepts an affirmative result bound to the same user',async()=>{
  const accept=(id:string,hasAcceptedTerms:boolean)=>async()=>({user:{id,hasAcceptedTerms}});
  await expect(confirmConsent('one',accept('two',true))).rejects.toThrow();
  await expect(confirmConsent('one',accept('one',false))).rejects.toThrow();
  await confirmConsent('one',accept('one',true));
});
