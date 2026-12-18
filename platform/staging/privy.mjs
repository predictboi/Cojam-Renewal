// Only the Privy application identifier and its public signing keys are needed.
// Never accept a user id, wallet address, or a key URL supplied by the client.
import {createHash} from 'node:crypto';
import {createRemoteJWKSet,jwtVerify} from 'jose';
export const appId=process.env.VITE_PRIVY_APP_ID||'cmwxqqrt0017p0gl5hi2gewh7';
const jwks=createRemoteJWKSet(new URL('https://auth.privy.io/api/v1/apps/'+appId+'/jwks.json'),
  {timeoutDuration:5000,cooldownDuration:30000,cacheMaxAge:600000});
let keysReady=false;
export function authentication(){return {provider:'privy',keysReady}}
const hash=s=>createHash('sha256').update(s).digest('hex');
export async function identify(auth,guest,keys=jwks){
  if(auth===undefined&&typeof guest==='string'&&/^[a-f0-9]{64}$/.test(guest))return hash(guest);
  try{
    if(guest!==undefined||typeof auth!=='string'||auth.length>8192||!auth.startsWith('Bearer '))throw Error();
    const {payload:p}=await jwtVerify(auth.slice(7),keys,{issuer:'privy.io',audience:appId,
      algorithms:['ES256'],typ:'JWT',requiredClaims:['sub','sid','iat','exp']});
    if(p.aud!==appId||typeof p.sub!=='string'||!/^did:privy:[a-zA-Z0-9_-]+$/.test(p.sub)||
      typeof p.sid!=='string'||!p.sid||p.iat>Date.now()/1000+30||p.exp<=p.iat||'linked_accounts' in p)throw Error();
    keysReady=true;
    return 'privy:'+hash(appId+'|'+p.sub);
  }catch{throw Object.assign(Error('invalid_session'),{code:401})}
}
export async function checkKeys(){
  await jwks.reload();
  keysReady=jwks.jwks().keys.some(k=>k.kty==='EC'&&k.crv==='P-256'&&k.alg==='ES256');
  return keysReady;
}
