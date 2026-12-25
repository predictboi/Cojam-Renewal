import {takePasskeyRequest, rememberPasskey} from './returnLogin';
import { inlineText } from '../i18n/inline';
import {useEffect,useRef,useState} from 'react';
import {useLang} from '../i18n';
import {KeyRound} from 'lucide-react';
import {passkeyError} from './passkeys';
import {Icon} from '../ui/kit';
import {savedInvite} from '../screens/Gate';
import {appIcon,appIds,apps,discover,returnPage,handoff,handoffWallet,failureReason,type LoginPhase,type LoginFailure,type Option} from './external';
import {useWalletStore} from './wallet';
import './login.css';

function useText(){
  const {lang}=useLang();
  return {lang,tr:inlineText(lang)};
}

export function LoginOptions({disabled,onBusy,onSuccess}:{disabled:boolean;onBusy:(b:boolean)=>void;onSuccess:()=>void}){
  const {tr,lang}=useText();
  const [params]=useState(()=>new URLSearchParams(location.search));
  const [expanded,expand]=useState(params.has('wallet'));
  const [providers,setProviders]=useState<Option[]>([]);
  const [pending,wait]=useState('');
  const [error,show]=useState<LoginFailure|'tg'|'missing'|'passkey'|'interrupted'|''>('');
  const [phase,setPhase]=useState<LoginPhase>('account');
  const busy=useRef(false);
  const [intent,setIntent]=useState(()=>handoffWallet(params));
  const consumed=useRef(false);
  const autoUntil=useRef<number | null>(null);
  const mobile=/iPhone|iPad|iPod|Android/i.test(navigator.userAgent)||(navigator.maxTouchPoints>0&&matchMedia('(pointer:coarse)').matches);
  const {ready,loginTelegram,loginExternal,loginPasskey,telegramOff,authenticated}=useWalletStore();
  useEffect(()=>discover(setProviders),[]);
  useEffect(()=>{
    if(expanded)document.getElementById('wallet-login')?.scrollIntoView({
      block:'start',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'
    });
  },[expanded]);
  const blocked=disabled||!!pending||!ready||authenticated;
  const messages={
    account:tr('지갑에서 연결 요청을 확인해 주세요.','Confirm the connection in your wallet.','ウォレットで接続を確認してください。','Xác nhận kết nối trong ví.'),
    message:tr('로그인 메시지를 준비하고 있어요.','Preparing the sign-in message…','ログインメッセージを準備中です。','Đang chuẩn bị thông điệp đăng nhập…'),
    signature:tr('지갑에서 로그인 메시지를 확인하고 서명해 주세요.','Review and sign the message in your wallet.','ウォレットでログインメッセージを確認し、署名してください。','Kiểm tra và ký thông điệp đăng nhập trong ví.'),
    verify:tr('서명을 확인하고 있어요.','Verifying your signature…','署名を確認中です。','Đang xác minh chữ ký…'),
  };
  const errors={
    passkey:tr('패스키로 로그인하지 못했어요. 기존 방법으로 로그인한 뒤 설정에서 패스키를 확인해 주세요.','Couldn’t sign in with a passkey. Sign in another way and check your passkeys in Settings.','パスキーでログインできませんでした。別の方法でログインし、設定でパスキーをご確認ください。','Không thể đăng nhập bằng khóa truy cập. Hãy đăng nhập bằng cách khác rồi kiểm tra khóa truy cập trong phần Cài đặt.'),
    interrupted:tr('패스키 인증을 마치지 못했어요. 다시 시도하거나 다른 방법으로 로그인해 주세요.','Passkey sign-in didn’t finish. Try again or use another method.','パスキーでの認証が完了しませんでした。もう一度試すか、別の方法でログインしてください。','Bạn chưa xác thực xong. Hãy thử lại hoặc đăng nhập bằng cách khác.'),
    network:tr('지갑에서 Kaia 메인넷으로 전환한 뒤 다시 시도해 주세요.','Switch to Kaia Mainnet in your wallet and try again.','ウォレットでKaiaメインネットに切り替えてから、もう一度お試しください。','Hãy chuyển ví sang mạng chính Kaia rồi thử lại.'),
    account:tr('지갑을 연결하지 못했어요. 잠금을 해제한 뒤 지갑을 다시 눌러 주세요.','Unlock your wallet and tap it again to connect.','ロックを解除し、ウォレットをもう一度選んでください。','Không thể kết nối ví. Hãy mở khóa ví rồi chọn lại.'),
    message:tr('로그인 메시지를 받지 못했어요. 잠시 후 다시 시도해 주세요.','Could not get a sign-in message. Please try again.','ログインメッセージを取得できませんでした。もう一度お試しください。','Không thể lấy thông điệp đăng nhập. Vui lòng thử lại sau.'),
    signature:tr('서명 창이 열리지 않았어요. 아래 지갑을 다시 눌러 주세요.','Tap your wallet below to reopen the signing prompt.','下のウォレットを押して署名画面を開いてください。','Chọn lại ví bên dưới để mở cửa sổ ký.'),
    verify:tr('서명을 확인하지 못했어요. 다시 로그인해 주세요.','Signature verification failed. Please sign in again.','署名を確認できませんでした。もう一度ログインしてください。','Không thể xác minh chữ ký. Vui lòng đăng nhập lại.'),
    cancelled:tr('요청을 취소했어요. 다시 로그인하려면 지갑을 눌러 주세요.','Request canceled. Tap a wallet to try again.','リクエストをキャンセルしました。再度ログインするにはウォレットを選んでください。','Đã hủy yêu cầu. Chọn ví để thử lại.'),
    pending:tr('이미 보낸 요청이 있어요. 지갑에서 확인해 주세요.','Check the pending request in your wallet.','ウォレットで保留中のリクエストを確認してください。','Kiểm tra yêu cầu đang chờ trong ví.'),
    origin:tr('Privy에 이 사이트 주소가 등록되지 않아 로그인할 수 없어요.','This site is not authorized for Privy sign-in.','このサイトはPrivyの許可ドメインに登録されていません。','Tên miền này chưa được phép đăng nhập qua Privy.'),
    gesture:tr('아래 지갑을 직접 눌러 로그인을 계속해 주세요.','Tap your wallet below to continue.','下のウォレットを選んでログインを続けてください。','Chọn ví bên dưới để tiếp tục đăng nhập.'),
    missing:tr('선택한 지갑을 찾지 못했어요. 지갑 앱에서 다시 열어 주세요.','Wallet not detected. Reopen this page in the selected wallet.','選択したウォレットのアプリで開き直してください。','Không tìm thấy ví. Hãy mở lại trang này trong ứng dụng ví đã chọn.'),
    tg:tr('텔레그램 로그인을 완료하지 못했어요. 팝업을 허용한 뒤 다시 시도해 주세요.','Allow pop-ups and try signing in with Telegram again.','ポップアップを許可し、Telegramで再度お試しください。','Cho phép cửa sổ bật lên rồi thử đăng nhập lại bằng Telegram.')
  };
  function cancelHandoff(){
    consumed.current=true;
    setIntent(null);
  }
  async function login(method:Option|'passkey'|'tg',automatic=false){
    if(blocked||busy.current)return;
    autoUntil.current=0;
    busy.current=true;
    cancelHandoff();
    show('');wait(typeof method==='string'?method:method.id);onBusy(true);
    let step:LoginPhase='account';
    setPhase(step);
    try{
      if(method==='passkey' && loginPasskey){await loginPasskey();rememberPasskey(true)}
      else if(method==='tg' && loginTelegram)await loginTelegram();
      else if(typeof method!=='string' && loginExternal)await loginExternal(method.provider,next=>{step=next;setPhase(next)});
      else throw Error('Unavailable');
      onSuccess();
    } catch(e) {
      if(method==='passkey')show(automatic?'':passkeyError(e)==='interrupted'?'interrupted':'passkey');
      else show(method==='tg'?'tg':failureReason(e,step));
    } finally{busy.current=false;wait('');onBusy(false)}
  }
  useEffect(()=>{
    autoUntil.current ??= takePasskeyRequest();
    if(!autoUntil.current)return;
    if(disabled || authenticated || expanded || intent || params.has('connect') || params.has('setup') ||
       document.visibilityState!=='visible' || document.querySelector('#email:focus') ||
       (document.querySelector<HTMLInputElement>('#email')?.value ?? '')){
      autoUntil.current=0;
      return;
    }
    if(loginPasskey && !blocked && Date.now()<autoUntil.current)void login('passkey',true);
  },[loginPasskey,blocked,authenticated,disabled,expanded,intent,params]);
  const selected=providers.find(p=>p.brand===intent);
  useEffect(()=>{
    // Consume the URL marker before any wallet prompt, including refresh and history navigation.
    if(!params.has('connect'))return;
    const clean=new URL(location.href);
    clean.searchParams.delete('connect');
    history.replaceState(history.state,'',clean.href);
  },[params]);
  useEffect(()=>{
    if(!intent||!mobile||consumed.current)return;
    const cancel=()=>cancelHandoff();
    const timeout=window.setTimeout(()=>{
      if(!consumed.current){cancel();show('missing')}
    },10000);
    document.addEventListener('pointerdown',cancel,true);
    document.addEventListener('keydown',cancel,true);
    return ()=>{
      window.clearTimeout(timeout);
      document.removeEventListener('pointerdown',cancel,true);
      document.removeEventListener('keydown',cancel,true);
    };
  },[intent,mobile]);
  useEffect(()=>{
    if(!intent||!selected||!mobile||blocked||!expanded||consumed.current)return;
    // Allow the native provider to finish injecting. Never pick another wallet.
    const start=()=>{
      if(document.visibilityState!=='visible'||consumed.current||handoffWallet(params)!==intent)return;
      void login(selected);
    };
    const timer=window.setTimeout(start,250);
    document.addEventListener('visibilitychange',start);
    return ()=>{window.clearTimeout(timer);document.removeEventListener('visibilitychange',start)};
  },[intent,selected,mobile,blocked,expanded,params]);
  const links=appIds.filter(id=>!providers.some(p=>p.brand===id));
  return <div className="login-options">
    <div className="login-or">{tr('또는','or','または','hoặc')}</div>
    {loginPasskey&&<button type="button" className="btn login-alt" id="passkey-login" disabled={blocked}
      aria-busy={pending==='passkey'} onClick={()=>void login('passkey')}>
      {pending==='passkey'?<span className="spin"/>:<KeyRound size={21} aria-hidden="true"/>}
      {tr('패스키로 로그인','Sign in with a passkey','パスキーでログイン','Đăng nhập bằng khóa truy cập')}
    </button>}
    {(error==='passkey'||error==='interrupted')&&<p role="alert">{errors[error]}</p>}
    <button className="btn login-alt" id="telegram" disabled={blocked||telegramOff} onClick={()=>void login('tg')}>
      {pending==='tg'?<span className="spin"/>:<svg aria-hidden="true" viewBox="0 0 24 24" width="24" height="24"><circle cx="12" cy="12" r="12" fill="#168ACD"/><path fill="white" d="M5 11.6 18.2 6c.7-.3 1 .1.9.8l-2.2 10.8c-.1.8-.6.9-1.2.5l-3.6-2.6-1.8 1.7c-.2.2-.3.3-.6.3l.3-3.9 6.9-6c.3-.3-.1-.4-.4-.2l-8.4 5.3-3.6-1.1Z"/></svg>}
      {tr('텔레그램으로 로그인','Continue with Telegram','Telegramでログイン','Đăng nhập bằng Telegram')}
    </button>
    {telegramOff&&<p role="status">{tr('텔레그램 로그인은 준비 중이에요.','Telegram sign-in is not yet available.','Telegramログインは準備中です。','Chưa hỗ trợ đăng nhập bằng Telegram.')}</p>}
    <button className="btn login-alt" id="wallet-login" disabled={disabled||!!pending} aria-expanded={expanded} aria-controls="wallets" onClick={()=>{expand(!expanded);show('')}}>
      <Icon name="wallet" size={24}/>{tr('지갑으로 로그인','Sign in with a wallet','ウォレットでログイン','Đăng nhập bằng ví')}<Icon name="down" size={16}/>
    </button>
    {error&&error!=='passkey'&&error!=='interrupted'&&<p role="alert">{errors[error]}</p>}
    {pending&&pending!=='tg'&&pending!=='passkey'&&<p role="status" className="wallet-stage">{messages[phase]}</p>}
    {intent&&mobile&&!pending&&!selected&&<p role="status">{apps[intent].name} · {tr('연결 준비 중','Connecting…','接続中','Đang kết nối…')}</p>}
    <div id="wallets" hidden={!expanded}>
      {!!providers.length && <><h2>{tr('감지된 지갑','Detected wallets','検出されたウォレット','Ví được phát hiện')}</h2>
        {providers.map(p=><button key={p.id} type="button" className="wallet-option" disabled={blocked} onClick={()=>void login(p)}>
          {p.icon?<img alt="" src={p.icon}/>:<Icon name="wallet" size={24}/>}<b translate="no">{p.name}</b>
          {pending===p.id&&<span className="spin"/>}
        </button>)}</>}
      {!providers.length&&!intent&&<p>{mobile?tr('지갑 앱에서 COJAM을 연 뒤 감지된 지갑을 선택하고 서명해 주세요.','Open COJAM in your wallet app, then tap the detected wallet to sign.','ウォレットアプリでCOJAMを開き、検出されたウォレットを選んで署名してください。','Mở COJAM trong ứng dụng ví rồi chọn ví trong danh sách để ký.'):tr('감지된 지갑이 없어요. 브라우저 지갑을 활성화한 뒤 새로고침해 주세요.','No wallet detected. Enable your wallet extension and reload.','ウォレットが見つかりません。拡張機能を有効にして再読み込みしてください。','Không tìm thấy ví. Hãy bật tiện ích ví trong trình duyệt rồi tải lại trang.')}</p>}
      {mobile&&!pending&&links.length>0&&location.protocol==='https:'&&<>
        <h2>{tr('지갑 앱에서 열기','Open in wallet app','ウォレットアプリで開く','Mở trong ứng dụng ví')}</h2>
        {links.map(id=>{
          const target=returnPage(location.origin,lang,id,params.get('invite')||savedInvite(),params.has('topics'),params.get('from')==='site');
          return <a className="wallet-option" data-wallet={id} key={id} href={apps[id].link(target)} referrerPolicy="no-referrer"
            onClick={event=>{
              if(busy.current||disabled){event.preventDefault();return}
              event.currentTarget.href=apps[id].link(handoff(target));
            }}>
            <img src={appIcon(id)} alt=""/><b translate="no">{apps[id].name}</b>
          </a>;
        })}
      </>}
      <p>{tr('외부 지갑은 로그인할 때 서명하는 데만 써요. 예측과 보상에는 별도의 COJAM 지갑을 사용해요.','Your external wallet signs you in. Predictions and rewards use a separate COJAM wallet.','外部ウォレットはログイン時の署名にのみ使用します。予想や報酬の受け取りには別のCOJAMウォレットを使用します。','Ví ngoài chỉ dùng để ký khi đăng nhập. Bạn sẽ dùng ví COJAM riêng để dự đoán và nhận thưởng.')}</p>
    </div>
  </div>;
}
