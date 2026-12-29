import { inlineText } from '../i18n/inline';
import {useState} from 'react';
import {useLang} from '../i18n';
import {Icon} from '../ui/kit';
import {sheet,toast} from '../state/ui';
import {useWalletStore} from './wallet';

export function ExportWallet(){
  const {lang,t}=useLang();
  const tr=inlineText(lang);
  const {kind,email,address,authenticated,exportEmbedded}=useWalletStore();
  const [busy,setBusy]=useState(false);
  if(kind!=='privy'||!authenticated||!email||!address||!exportEmbedded)return null;
  const title=tr('개인키 내보내기','Export private key','秘密鍵をエクスポート','Xuất khóa riêng tư');
  const open=async()=>{
    sheet.close(true);
    const active=useWalletStore.getState();
    if(active.address!==address||active.email!==email||!active.authenticated||!active.exportEmbedded)return;
    setBusy(true);
    try{await active.exportEmbedded()}
    catch{toast(tr('개인키를 내보내지 못했어요. 잠시 후 다시 시도해 주세요.','Couldn’t export your private key. Check your Privy settings.','秘密鍵をエクスポートできませんでした。しばらくしてからもう一度お試しください。','Không xuất được khóa riêng tư. Vui lòng thử lại sau.'))}
    finally{setBusy(false)}
  };
  const confirm=()=>sheet.open(<>
    <h2>{title}</h2>
    <p className="sheet-lead">{tr('Privy 보안 창에서 COJAM 내장 지갑의 개인키를 확인할 수 있어요. 개인키를 아는 사람은 누구나 지갑의 자산을 옮길 수 있어요. 화면을 공유하거나 다른 사람에게 키를 보내지 마세요.',
      'Privy will show the private key for your embedded COJAM wallet in a secure window. Anyone with this key can move your funds. Never share your screen or send this key to anyone.',
      'Privyの保護された画面にCOJAMの組み込みウォレットの秘密鍵を表示します。秘密鍵を知る人は誰でも資産を移動できます。画面や秘密鍵を共有しないでください。','Privy sẽ hiển thị khóa riêng tư của ví tích hợp COJAM trong cửa sổ bảo mật. Bất kỳ ai có khóa này đều có thể chuyển tài sản của bạn. Không chia sẻ màn hình hoặc gửi khóa này cho bất kỳ ai.')}</p>
    <p translate="no" style={{overflowWrap:'anywhere'}}>{address}</p>
    <div className="sheet-acts">
      <button className="btn btn-block" data-sheet-close="">{t('common.cancel')}</button>
      <button className="btn btn-block btn-primary" onClick={()=>void open()}>{tr('Privy에서 확인','Continue to Privy','Privyで確認','Xem trên Privy')}</button>
    </div>
  </>);
  return (
    <div className="list">
      <button type="button" className="rowlink" id="export-wallet" aria-haspopup="dialog" disabled={busy} onClick={confirm}>
        <Icon name="lock" size={18}/><b>{title}</b><Icon name="chev" size={18}/>
      </button>
    </div>
  );
}
