import {account,post} from '../api/mock/extraClient';

export const kinds=['daily','reminder','results','extra','flash','friends'] as const;
export const defaults={
  daily:true,reminder:true,results:true,extra:false,flash:false,friends:true,
  quiet:true,start:'22:00',end:'08:00'
};
export type Prefs=typeof defaults & {zone:string;lang:string};
type State={publicKey:string;prefs:Prefs|null};
export const supported=()=>window.isSecureContext&&'serviceWorker' in navigator&&'PushManager' in window&&'Notification' in window;
export const zone=()=>Intl.DateTimeFormat().resolvedOptions().timeZone||'Asia/Seoul';
export async function loadPush(key:string){
  const registration=await Promise.race([navigator.serviceWorker.ready,new Promise<never>((_,reject)=>
    setTimeout(()=>reject(Error('worker')),10000))]);
  const subscription=await registration.pushManager.getSubscription();
  const state=await post<State>(key,{action:'pushState',subscription});
  return {...state,registration,subscription};
}
export type Device=Awaited<ReturnType<typeof loadPush>>;
export async function enablePush(key:string,device:Device,prefs:Prefs){
  // iOS requires the permission prompt to originate from a direct tap.
  if(await Notification.requestPermission()!=='granted')throw Error('permission');
  if(key!==account())throw Error('account');
  if(device.subscription&&!device.prefs)await device.subscription.unsubscribe();
  const data=device.publicKey.replace(/-/g,'+').replace(/_/g,'/');
  const applicationServerKey=Uint8Array.from(atob(data),c=>c.charCodeAt(0));
  const pending=device.registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey});
  const subscription=await Promise.race([pending,new Promise<never>((_,reject)=>
    setTimeout(()=>reject(Error('subscribe')),20000))]);
  try{
    await savePush(key,subscription,prefs);
    return {...device,prefs,subscription};
  }catch(e){await subscription.unsubscribe().catch(()=>false);throw e}
}
export function savePush(key:string,subscription:PushSubscription,prefs:Prefs){
  return post<State>(key,{action:'pushSave',subscription,prefs});
}
export async function disablePush(key:string,subscription:PushSubscription){
  const removed=post<State>(key,{action:'pushRemove',subscription},AbortSignal.timeout(4000)).then(()=>true,()=>false);
  const stopped=await subscription.unsubscribe().catch(()=>false);
  if(!await removed&&!stopped)throw Error('remove');
}
export async function logoutPush(){
  if(!supported())return;
  try{
    const sub=await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription();
    if(sub)await disablePush(account(),sub);
  }catch{ /* A notification error must not block sign-out. */ }
}
