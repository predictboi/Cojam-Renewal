import {useState} from 'react';
import {useLang} from '../i18n';
import {Icon} from '../ui/kit';
import {sheet,toast} from '../state/ui';
import {useWalletStore} from './wallet';

export function ExportWallet(){
  const {lang,t}=useLang();
  const tr=(ko:string,en:string,ja:string)=>lang==='ko'?ko:lang==='ja'?ja:en;
  const {kind,email,address,authenticated,exportEmbedded}=useWalletStore();
  const [busy,setBusy]=useState(false);
  if(kind!=='privy'||!authenticated||!email||!address||!exportEmbedded)return null;
  const title=tr('개인키 내보내기','Export private key','秘密鍵をエクスポート');
  const open=async()=>{
    sheet.close(true);
    const active=useWalletStore.getState();
    if(active.address!==address||active.email!==email||!active.authenticated||!active.exportEmbedded)return;
    setBusy(true);
    try{await active.exportEmbedded()}
    catch{toast(tr('내보내기를 완료하지 못했어요. Privy 설정을 확인해 주세요.','Could not export. Check Privy settings.','エクスポートできませんでした。Privyの設定をご確認ください。'))}
    finally{setBusy(false)}
  };
  const confirm=()=>sheet.open(<>
    <h2>{title}</h2>
    <p className="sheet-lead">{tr('코잼 내장 지갑의 개인키를 Privy 보안 창에서 확인합니다. 개인키를 아는 사람은 누구나 지갑의 자산을 옮길 수 있어요. 화면을 공유하거나 다른 사람에게 키를 보내지 마세요.',
      'Privy will open a secure window for your embedded COJAM wallet. Anyone with this key can move your funds. Never share your screen or send this key to anyone.',
      'Privyの専用画面にCOJAM内蔵ウォレットの秘密鍵を表示します。秘密鍵を知る人は誰でも資産を移動できます。画面や秘密鍵を共有しないでください。')}</p>
    <p translate="no" style={{overflowWrap:'anywhere'}}>{address}</p>
    <div className="sheet-acts">
      <button className="btn btn-block" data-sheet-close="">{t('common.cancel')}</button>
      <button className="btn btn-block btn-primary" onClick={()=>void open()}>{tr('Privy에서 확인','Continue to Privy','Privyで確認')}</button>
    </div>
  </>);
  return <button type="button" className="rowlink" id="export-wallet" disabled={busy} onClick={confirm}><Icon name="lock" size={18}/><b>{title}</b><Icon name="chev" size={18}/></button>;
}
