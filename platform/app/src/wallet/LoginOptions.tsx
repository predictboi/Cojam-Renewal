import {useEffect,useState} from 'react';
import {useLang} from '../i18n';
import {CONFIG} from '../config';
import {Icon} from '../ui/kit';
import {savedInvite} from '../screens/Gate';
import {appIcon,appIds,apps,discover,returnPage,type Option} from './external';
import {useWalletStore} from './wallet';
import './login.css';

function useText(){
  const {lang}=useLang();
  return {lang,tr:(ko:string,en:string,ja:string)=>lang==='ko'?ko:lang==='ja'?ja:en};
}

export function LoginOptions({disabled,onBusy,onSuccess}:{disabled:boolean;onBusy:(b:boolean)=>void;onSuccess:()=>void}){
  const {tr,lang}=useText();
  const [params]=useState(()=>new URLSearchParams(location.search));
  const [expanded,expand]=useState(params.has('wallet'));
  const [providers,setProviders]=useState<Option[]>([]);
  const [pending,wait]=useState('');
  const [error,show]=useState('');
  const {ready,loginTelegram,loginExternal,authenticated}=useWalletStore();
  useEffect(()=>discover(setProviders),[]);
  const [telegramOff,setTelegramOff]=useState(false);
  useEffect(()=>{
    if(expanded)document.getElementById('wallet-login')?.scrollIntoView({
      block:'start',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'
    });
  },[expanded]);
  // Display availability only. Authentication and authorisation always stay with Privy.
  useEffect(()=>{
    const controller=new AbortController();
    fetch('https://auth.privy.io/api/v1/apps/'+encodeURIComponent(CONFIG.privyAppId),{
      signal:controller.signal,credentials:'omit',headers:{'privy-app-id':CONFIG.privyAppId}
    }).then(r=>r.ok?r.json():null).then(cfg=>{
      if(!controller.signal.aborted)setTelegramOff(cfg?.telegram_auth===false);
    }).catch(()=>{ /* The SDK can still attempt sign-in. */ });
    return ()=>controller.abort();
  },[]);
  const blocked=disabled||!!pending||!ready||authenticated;
  async function login(wallet?:Option){
    if(blocked)return;
    show('');wait(wallet?.id??'tg');onBusy(true);
    try{
      if(wallet && loginExternal)await loginExternal(wallet.provider);
      else if(!wallet && loginTelegram)await loginTelegram();
      else throw Error('Unavailable');
      onSuccess();
    } catch {
      show(wallet?tr('연결을 완료하지 못했어요. 지갑을 열고 로그인 서명을 확인해 주세요.','Open your wallet and confirm the sign-in request to retry.','ウォレットでログイン署名を確認し、再度お試しください。'):
        tr('텔레그램 로그인을 완료하지 못했어요. 팝업을 허용한 뒤 다시 시도해 주세요.','Allow pop-ups and try signing in with Telegram again.','ポップアップを許可し、Telegramで再度お試しください。'));
    } finally{wait('');onBusy(false)}
  }
  const links=appIds.filter(id=>!providers.some(p=>p.brand===id));
  const mobile=/iPhone|iPad|iPod|Android/i.test(navigator.userAgent)||(navigator.maxTouchPoints>0&&matchMedia('(pointer:coarse)').matches);
  return <div className="login-options">
    <div className="login-or">{tr('또는','or','または')}</div>
    <button className="btn login-alt" id="telegram" disabled={blocked||telegramOff} onClick={()=>void login()}>
      {pending==='tg'?<span className="spin"/>:<svg aria-hidden="true" viewBox="0 0 24 24" width="24" height="24"><circle cx="12" cy="12" r="12" fill="#168ACD"/><path fill="white" d="M5 11.6 18.2 6c.7-.3 1 .1.9.8l-2.2 10.8c-.1.8-.6.9-1.2.5l-3.6-2.6-1.8 1.7c-.2.2-.3.3-.6.3l.3-3.9 6.9-6c.3-.3-.1-.4-.4-.2l-8.4 5.3-3.6-1.1Z"/></svg>}
      {tr('텔레그램으로 로그인','Continue with Telegram','Telegramでログイン')}
    </button>
    {telegramOff&&<p role="status">{tr('텔레그램 로그인은 준비 중이에요.','Telegram sign-in is not yet available.','Telegramログインは準備中です。')}</p>}
    <button className="btn login-alt" id="wallet-login" disabled={disabled||!!pending} aria-expanded={expanded} aria-controls="wallets" onClick={()=>{expand(!expanded);show('')}}>
      <Icon name="wallet" size={24}/>{tr('지갑으로 로그인','Sign in with a wallet','ウォレットでログイン')}<Icon name="down" size={16}/>
    </button>
    {error&&<p role="alert">{error}</p>}
    <div id="wallets" hidden={!expanded}>
      {!!providers.length && <><h2>{tr('감지된 지갑','Detected wallets','検出されたウォレット')}</h2>
        {providers.map(p=><button key={p.id} type="button" className="wallet-option" disabled={blocked} onClick={()=>void login(p)}>
          {p.icon?<img alt="" src={p.icon}/>:<Icon name="wallet" size={24}/>}<b translate="no">{p.name}</b>
          {pending===p.id?<span className="spin"/>:<Icon name="chev" size={18}/>}
        </button>)}</>}
      {!providers.length&&<p>{mobile?tr('지갑 앱에서 코잼을 연 뒤, 감지된 지갑을 눌러 서명해 주세요.','Open COJAM in your wallet app, then tap the detected wallet to sign.','ウォレットアプリでCOJAMを開き、検出されたウォレットを選んで署名してください。'):tr('감지된 지갑이 없어요. 브라우저 지갑을 활성화한 뒤 새로고침해 주세요.','No wallet detected. Enable your wallet extension and reload.','ウォレットが見つかりません。拡張機能を有効にして再読み込みしてください。')}</p>}
      {mobile&&links.length>0&&location.protocol==='https:'&&<>
        <h2>{tr('지갑 앱에서 열기','Open in wallet app','アプリで開く')}</h2>
        {links.map(id=>{
          const target=returnPage(location.origin,lang,id,params.get('invite')||savedInvite(),params.has('topics'));
          return <a className="wallet-option" data-wallet={id} key={id} href={apps[id].link(target)} referrerPolicy="no-referrer">
            <img src={appIcon(id)} alt=""/><b translate="no">{apps[id].name}</b><Icon name="ext" size={18}/>
          </a>;
        })}
      </>}
      <p>{tr('외부 지갑은 로그인 서명에 사용해요. 예측과 보상에는 별도의 코잼 지갑을 사용해요.','Your external wallet signs you in. Predictions and rewards use a separate COJAM wallet.','外部ウォレットはログイン署名に使います。予想と報酬には別のCOJAMウォレットを使います。')}</p>
    </div>
  </div>;
}
