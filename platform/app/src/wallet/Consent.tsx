import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useAcceptTerms, usePrivy } from '@privy-io/react-auth';
import { useLocation } from 'react-router-dom';
import { CONFIG } from '../config';
import { LANGS, LANG_NAMES, setLang, useLang } from '../i18n';
import { inlineText } from '../i18n/inline';
import { confirmConsent, legalUrl, requiresConsent } from './consentPolicy';

export function ConsentBoundary({children}:{children:ReactNode}) {
  const {user,ready,authenticated}=usePrivy();
  const {pathname}=useLocation();
  if (!ready || !authenticated || !user || user.hasAcceptedTerms || /^\/(terms|privacy)\/?$/.test(pathname)) return children;
  return <ConsentCheck key={user.id} id={user.id}>{children}</ConsentCheck>;
}

function ConsentCheck({id,children}:{id:string;children:ReactNode}) {
  const {logout}=usePrivy();
  const {acceptTerms}=useAcceptTerms();
  const {lang,t}=useLang();
  const tr=inlineText(lang);
  const [state,setState]=useState<'checking'|'failed'|'review'|'done'>('checking');
  const [checked,setChecked]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState(false);
  const lock=useRef(false);
  useEffect(()=>{
    if(state!=='checking')return;
    const request=new AbortController();
    const timer=setTimeout(()=>{request.abort();setState('failed')},10000);
    requiresConsent(CONFIG.privyAppId,request.signal).then(required=>{
      if(!request.signal.aborted)setState(required?'review':'done');
    }).catch(()=>{if(!request.signal.aborted)setState('failed')}).finally(()=>clearTimeout(timer));
    return ()=>{clearTimeout(timer);request.abort()};
  },[state]);
  if(state==='done')return children;
  async function act(agree:boolean){
    if(lock.current || (agree && (!checked || state!=='review')))return;
    lock.current=true;setBusy(true);setError(false);
    try{
      if(agree){
        await confirmConsent(id,acceptTerms);
        setState('done');
      }else{
        await logout();
        try{localStorage.removeItem('cjp.qa.signed-in')}catch{}
        location.replace('/login?lang='+lang+(new URLSearchParams(location.search).has('topics')?'&topics=1':''));
      }
    }catch{setError(true)}finally{setBusy(false);lock.current=false}
  }
  return <div className="app app--bare"><main className="consent">
    <header><img src="/assets/cojam-privy.png" width="132" height="66" alt="COJAM"/>
      <select aria-label={t('lang.label')} value={lang} disabled={busy} onChange={e=>{const l=LANGS.find(v=>v===e.target.value);if(l)setLang(l)}}>
        {LANGS.map(l=><option key={l} lang={l} value={l}>{LANG_NAMES[l]}</option>)}
      </select>
    </header>
    <section><h1>{tr('약관 확인','Review the terms','利用規約の確認','Xem điều khoản')}</h1>
      {state==='checking'&&<p role="status">{t('common.loading')}</p>}
      {state==='failed'&&<><p role="alert">{tr('약관 정보를 불러오지 못했어요.','Couldn’t load the terms settings.','利用規約の情報を読み込めませんでした。','Không tải được thông tin điều khoản.')}</p>
        <button className="btn btn-primary" onClick={()=>setState('checking')}>{t('common.retry')}</button></>}
      {state==='review'&&<>
        <p>{t('legal.draft')}</p>
        {(['terms','privacy'] as const).map(kind=><a key={kind} href={legalUrl(kind,lang)} target="_blank" rel="noopener noreferrer">{t(kind+'.h')}</a>)}
        <label><input type="checkbox" checked={checked} disabled={busy} onChange={e=>setChecked(e.target.checked)}/>
          {tr('이용약관과 개인정보 처리방침을 확인하고 동의합니다.','I have read and agree to the Terms of Use and Privacy Policy.','利用規約とプライバシーポリシーを確認し、同意します。','Tôi đã đọc và đồng ý với Điều khoản sử dụng và Chính sách quyền riêng tư.')}</label>
        <button className="btn btn-primary" disabled={!checked||busy} onClick={()=>void act(true)}>{tr('동의하고 계속하기','Agree and continue','同意して続ける','Đồng ý và tiếp tục')}</button>
      </>}
      {error&&<p role="alert">{tr('처리하지 못했어요. 다시 시도해 주세요.','Something went wrong. Please try again.','処理できませんでした。もう一度お試しください。','Không thể hoàn tất. Vui lòng thử lại.')}</p>}
      <button className="btn" disabled={busy} onClick={()=>void act(false)}>{tr('로그아웃','Sign out','ログアウト','Đăng xuất')}</button>
    </section>
  </main></div>;
}
