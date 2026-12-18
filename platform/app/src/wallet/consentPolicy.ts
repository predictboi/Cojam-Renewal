import type { Lang } from '../i18n/langs';

export function legalUrl(kind:'terms'|'privacy',lang:Lang){
  return 'https://cojam.app/'+kind+'/'+({en:'',ko:'kr/',ja:'jp/',vi:'vn/'}[lang]);
}

// The custom login has to honor the dashboard setting outside Privy's built-in modal.
export async function requiresConsent(appId:string,signal:AbortSignal) {
  const response=await fetch('https://auth.privy.io/api/v1/apps/'+encodeURIComponent(appId),{
    signal,credentials:'omit',cache:'no-store',headers:{'privy-app-id':appId}
  });
  if(!response.ok)throw Error('Privy unavailable');
  const config=await response.json();
  if(typeof config.require_users_accept_terms!=='boolean')throw Error('Missing consent setting');
  return config.require_users_accept_terms as boolean;
}

export async function confirmConsent(id:string,accept:()=>Promise<{user:{id:string;hasAcceptedTerms:boolean}}>) {
  const {user}=await accept();
  if(user.id!==id || user.hasAcceptedTerms!==true)throw Error('Consent not confirmed');
}
