import { inlineText } from '../i18n/inline';
import {useEffect,useState} from 'react';
import {useLang} from '../i18n';
import {Icon} from '../ui/kit';
import {inNativeApp} from '../lib/native';

type InstallEvent=Event & {prompt():Promise<void>;userChoice:Promise<{outcome:'accepted'|'dismissed'}>};
let pending:InstallEvent|null=null;
let installed=false;
try{installed=localStorage.getItem('cjp.pwa.installed')==='1'}catch{}
const changes=new EventTarget();
function publish(){changes.dispatchEvent(new Event('change'))}
window.addEventListener('beforeinstallprompt',event=>{
  event.preventDefault();
  pending=event as InstallEvent;
  installed=false;
  try{localStorage.removeItem('cjp.pwa.installed')}catch{}
  publish();
});
window.addEventListener('appinstalled',()=>{
  installed=true;
  pending=null;
  try{localStorage.setItem('cjp.pwa.installed','1')}catch{}
  publish();
});
export const canPrompt=()=>!!pending;
export async function promptInstall(){
  const request=pending;
  if(!request)return;
  pending=null;
  try{
    await request.prompt();
    return (await request.userChoice).outcome;
  }catch{return undefined}
  finally{publish()}
}

const dismissed='cjp.install.dismissed';
function hidden(){
  try{return sessionStorage.getItem(dismissed)==='1'}catch{return false}
}
export default function InstallOffer(){
  const {lang}=useLang();
  const tr=inlineText(lang);
  const [closed,close]=useState(hidden),[help,explain]=useState(false);
  const [,refresh]=useState(0);
  const standalone=matchMedia('(display-mode: standalone)');
  useEffect(()=>{
    const changed=()=>refresh(n=>n+1);
    changes.addEventListener('change',changed);
    standalone.addEventListener?.('change',changed);
    return ()=>{changes.removeEventListener('change',changed);standalone.removeEventListener?.('change',changed)};
  },[]);
  if(inNativeApp()||closed||installed||standalone.matches||(navigator as Navigator & {standalone?:boolean}).standalone||
    new URLSearchParams(location.search).get('source')==='pwa')return null;
  const ios=/iPhone|iPad|iPod/i.test(navigator.userAgent)||(/Macintosh/.test(navigator.userAgent)&&navigator.maxTouchPoints>1);
  function dismiss(){
    close(true);
    try{sessionStorage.setItem(dismissed,'1')}catch{}
  }
  async function install(){
    if(!canPrompt()){explain(!help);return}
    if(await promptInstall())dismiss();
    else explain(true);
  }
  const instructions=ios
    ?tr('Safari에서 공유 버튼을 누른 다음 ‘홈 화면에 추가’를 선택하세요.','In Safari, tap Share, then Add to Home Screen.','Safariで「共有」→「ホーム画面に追加」を選択してください。','Trong Safari, chạm vào Chia sẻ rồi chọn Thêm vào Màn hình chính.')
    :tr('Chrome이나 Edge에서 브라우저 메뉴를 열고 ‘앱 설치’ 또는 ‘홈 화면에 추가’를 선택하세요.','In Chrome or Edge, open the browser menu and choose Install app or Add to Home screen.','ChromeまたはEdgeのメニューで「アプリをインストール」または「ホーム画面に追加」を選択してください。','Mở trình đơn của Chrome hoặc Edge rồi chọn Cài đặt ứng dụng hoặc Thêm vào màn hình chính.');
  return <aside className="install-offer">
    <button type="button" className="install-open" onClick={()=>void install()}>
      <Icon name="download" size={20}/>
      {tr('COJAM 앱 설치','Install COJAM','COJAMをインストール','Cài đặt COJAM')}
      <span>{pending?tr('설치','Install','インストール','Cài đặt'):tr('설치 방법','How to install','手順','Hướng dẫn')}</span>
    </button>
    <button type="button" className="install-dismiss" onClick={dismiss} aria-label={tr('설치 안내 닫기','Dismiss install prompt','案内を閉じる','Đóng hướng dẫn cài đặt')}><Icon name="x" size={18}/></button>
    {help&&<p role="status">{instructions}</p>}
  </aside>;
}
