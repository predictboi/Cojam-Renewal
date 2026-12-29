import {rememberPasskey} from './returnLogin';
import {useRef, useState, useEffect} from 'react';
import {KeyRound} from 'lucide-react';
import {useLang} from '../i18n';
import {inlineText} from '../i18n/inline';
import {useOffline} from '../state/app';
import {sheet, toast, useUi} from '../state/ui';
import {useWalletStore} from './wallet';
import {passkeyError, type Passkey} from './passkeys';

export function PasskeySettings({onAdded}:{onAdded?:()=>void}={}) {
  const {lang,t} = useLang();
  const tr = inlineText(lang);
  const {address, authenticated, kind, ready, passkeys} = useWalletStore();
  const offline = useOffline();
  const lock = useRef(false);
  const [busy, setBusy] = useState(false);
  if (!ready || kind !== 'privy' || !authenticated || !address || !passkeys) return null;

  const title = tr('패스키','Passkeys','パスキー','Khóa truy cập');
  const remove = tr('연결 해제','Remove','連携を解除','Hủy liên kết');
  const disabled = offline || busy;
  async function change(id?:string) {
    const active = useWalletStore.getState();
    if (lock.current || disabled || active.address !== address || !active.authenticated ||
        !active.passkeys || (id && !active.passkeys.unlink)) return;
    lock.current = true;
    setBusy(true);
    try {
      if (id) {
        await active.passkeys.unlink!(id);
        if (useWalletStore.getState().address !== address) return;
        rememberPasskey(active.passkeys.items.length > 1);
      } else {
        await active.passkeys.link();
        if (useWalletStore.getState().address !== address) return;
        rememberPasskey(true);
        onAdded?.();
      }
      toast(id ? tr('패스키 연결을 해제했어요.','Passkey removed.','パスキーの連携を解除しました。','Đã hủy liên kết khóa truy cập.')
        : tr('패스키를 추가했어요. 다음부터 패스키로 로그인할 수 있어요.','Passkey added. You can use it next time you sign in.','パスキーを追加しました。次回からパスキーでログインできます。','Đã thêm khóa truy cập. Bạn có thể dùng khóa này cho lần đăng nhập sau.'));
    } catch (error) {
      if (useWalletStore.getState().address !== address) return;
      const reason = passkeyError(error);
      if (reason === 'interrupted') return;
      toast(!id && reason === 'duplicate'
        ? tr('이미 등록한 패스키예요.','This passkey is already linked.','このパスキーは登録済みです。','Khóa truy cập này đã được liên kết.')
        : tr('패스키 설정을 변경하지 못했어요. 다시 시도해 주세요.','Couldn’t update your passkeys. Please try again.','パスキーの設定を変更できませんでした。もう一度お試しください。','Không thể cập nhật khóa truy cập. Vui lòng thử lại.'));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  function confirm(key:Passkey, label:string) {
    sheet.open(<>
      <h2>{tr('패스키 연결을 해제할까요?','Remove this passkey?','パスキーの連携を解除しますか？','Hủy liên kết khóa truy cập này?')}</h2>
      <p className="sheet-lead">{label}</p>
      <p>{tr('이 패스키로는 더 이상 COJAM에 로그인할 수 없어요. 기기에 저장된 패스키는 삭제되지 않아요.',
        'You won’t be able to sign in with this passkey. It will stay in your password manager.',
        'このパスキーではCOJAMにログインできなくなります。端末に保存されたパスキーは削除されません。',
        'Bạn sẽ không thể dùng khóa truy cập này để đăng nhập COJAM nữa. Khóa vẫn được lưu trên thiết bị.')}</p>
      <div className="sheet-acts">
        <button type="button" className="btn btn-block" data-sheet-close="">{t('common.cancel')}</button>
        <button type="button" className="btn btn-block btn-danger" onClick={()=>{sheet.close(true);void change(key.credentialId)}}>{remove}</button>
      </div>
    </>);
  }

  return <div className="passkeys" aria-busy={busy}>
    <h3><KeyRound size={19} aria-hidden="true"/>{title}</h3>
    <p>{tr('지문, 얼굴 인식 또는 기기 잠금 해제 번호로 로그인할 수 있어요.',
      'Sign in with your fingerprint, face or device PIN.',
      '指紋認証、顔認証、端末の暗証番号でログインできます。',
      'Đăng nhập bằng vân tay, khuôn mặt hoặc mã PIN của thiết bị.')}</p>
    {passkeys.items.map((key,i)=>{
      const label = key.authenticatorName || key.createdWithOs || tr('패스키','Passkey','パスキー','Khóa truy cập')+' '+(i+1);
      const date = key.firstVerifiedAt?.toLocaleDateString(lang);
      return <div key={key.credentialId} className="passkey-item">
        <span><b>{label}</b>{date && <small>{date}</small>}</span>
        {key.enrolledInMfa
          ? <small>{tr('2단계 인증','Two-step verification','2段階認証','Xác minh 2 bước')}</small>
          : passkeys.unlink && <button type="button" className="linkish" disabled={disabled}
              aria-label={remove+' · '+label} onClick={()=>confirm(key,[label,date].filter(Boolean).join(' · '))}>{remove}</button>}
      </div>;
    })}
    <button type="button" id="passkey-add" className={onAdded?"btn btn-block btn-primary":"btn btn-block"} disabled={disabled} onClick={()=>void change()}>
      {busy && <span className="spin"/>}{tr('패스키 추가','Add a passkey','パスキーを追加','Thêm khóa truy cập')}
    </button>
  </div>;
}

const seen = new Set<string>();

// This sheet only offers setup. The platform prompt always requires an explicit tap.
export function PasskeyOffer() {
  const {ready, authenticated, kind, address, passkeys} = useWalletStore();
  const offline = useOffline();
  const occupied = useUi(s=>!!s.sheet);
  const {lang}=useLang();
  const label=inlineText(lang)('패스키 설정','Set up a passkey','パスキー設定','Thiết lập khóa truy cập');
  const key = ready && authenticated && kind==='privy' && address && passkeys?.items.length===0
    ? 'cjp.passkey.seen.v1.'+address.toLowerCase() : '';
  const own = useRef<JSX.Element>();
  useEffect(()=>{
    if (!key || offline || occupied || seen.has(key)) return;
    try { if (localStorage.getItem(key)) return; } catch { /* memory fallback */ }
    const timer = setTimeout(()=>{
      if (sheet.isOpen() || seen.has(key)) return;
      const close = ()=>{ if (own.current && useUi.getState().sheet?.content===own.current) sheet.close(); };
      own.current = <OfferBody close={close}/>;
      seen.add(key);
      try { localStorage.setItem(key,'1'); } catch { /* memory fallback */ }
      sheet.open(own.current,{label});
    },600);
    return ()=>clearTimeout(timer);
  },[key,offline,occupied,label]);
  useEffect(()=>()=>{ if (own.current && useUi.getState().sheet?.content===own.current) sheet.close(true); },[key]);
  return null;
}

function OfferBody({close}:{close:()=>void}) {
  const tr = inlineText(useLang().lang);
  return <>
    <h2>{tr('다음부터 패스키로 로그인할까요?','Want a faster way to sign in?','次回からパスキーでログインしますか？','Dùng khóa truy cập cho lần đăng nhập sau?')}</h2>
    <PasskeySettings onAdded={close}/>
    <p className="sheet-lead">{tr('나중에 프로필 설정에서 패스키를 추가할 수 있어요.','You can also add a passkey later in Settings.','パスキーは後からプロフィールの設定で追加できます。','Bạn có thể thêm khóa truy cập sau trong phần cài đặt hồ sơ.')}</p>
    <button type="button" className="btn btn-ghost btn-block" onClick={close}>{tr('나중에','Maybe later','あとで','Để sau')}</button>
  </>;
}
