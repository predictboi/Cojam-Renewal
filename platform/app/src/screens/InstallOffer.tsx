import {useEffect, useLayoutEffect, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import {Download, Share, X} from 'lucide-react';
import {inlineText} from '../i18n/inline';
import {useLang} from '../i18n';
import {useUi} from '../state/ui';
import {inNativeApp} from '../lib/native';
import {dismissInstall, ios, promptInstall, useInstall} from '../pwa/install';
import '../pwa/install.css';

export default function InstallOffer({home = false}: {home?: boolean}) {
  const {lang} = useLang();
  const tr = inlineText(lang);
  const {eligible, installed, closed, busy, reinstall} = useInstall();
  const sheetOpen = useUi(s => !!s.sheet);
  const [ready, setReady] = useState(false);
  const [manual, setManual] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [typing, setTyping] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLElement>(null);
  const drag = useRef<number | null>(null);
  const supported = !inNativeApp() && !installed;
  const show = supported && !sheetOpen && !typing && ready &&
    (manual || (!closed && (eligible || busy)));

  useEffect(() => {
    let timer: number;
    const begin = () => { timer = window.setTimeout(() => setReady(true), 520); };
    if (!document.querySelector('#brand-launch:not([hidden])')) begin();
    else window.addEventListener('cojam-launch-end',begin);
    const checkFocus = () => setTyping(!!document.activeElement?.matches('input,textarea,select,[contenteditable=true]'));
    checkFocus();
    document.addEventListener('focusin',checkFocus);
    document.addEventListener('focusout',checkFocus);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('cojam-launch-end',begin);
      document.removeEventListener('focusin',checkFocus);
      document.removeEventListener('focusout',checkFocus);
    };
  }, []);
  // Keep the card's swipe hint and time-limited Undo control above the drawer.
  useLayoutEffect(() => {
    const element = panel.current;
    if (!show || !element) return;
    const measure = () => document.body.style.setProperty('--install-height', element.offsetHeight+'px');
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => {
      observer.disconnect();
      document.body.style.removeProperty('--install-height');
    };
  }, [show]);

  useEffect(() => {
    if (!show) return;
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') setLeaving(true); };
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, [show]);
  useEffect(() => {
    if (installed) { setManual(false); setLeaving(false); return; }
    if (!leaving) return;
    const timer = window.setTimeout(() => {
      if (manual) trigger.current?.focus({preventScroll:true});
      setManual(false);
      setLeaving(false);
      dismissInstall();
    }, matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 220);
    return () => clearTimeout(timer);
  }, [installed,leaving,manual]);

  if (!supported) return null;
  const close = tr('설치 안내 닫기','Close install guide','インストール案内を閉じる','Đóng hướng dẫn cài đặt');
  const add = tr('홈 화면에 추가','Add to Home Screen','ホーム画面に追加','Thêm vào Màn hình chính');
  // Safari has no install eligibility event. Let people request the steps without
  // automatically prompting on every visit to a separate Safari tab.
  const help = ios && !home && !eligible && !busy;
  return <>
    {help && <button className="install-guide" type="button" ref={trigger} aria-expanded={manual}
      onClick={() => {setManual(true); setReady(true);}}>
      <Share size={17} aria-hidden="true"/>{add}
    </button>}
    {show && createPortal(
      <aside ref={panel} className="install-offer" aria-label={add} data-home={home} data-compact={home && !manual} data-leaving={leaving}
        onPointerDown={event => {
          if (!event.isPrimary || (event.target as Element).closest('button')) return;
          drag.current = event.clientY;
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={event => {
          if (drag.current === null || !event.isPrimary) return;
          event.currentTarget.style.translate = '0 '+Math.max(0,event.clientY-drag.current)+'px';
        }}
        onLostPointerCapture={event => {drag.current = null;
          if (event.currentTarget.dataset.dragged !== 'true') event.currentTarget.style.translate = '';}}
        onPointerUp={event => {
          if (event.isPrimary && drag.current !== null && event.clientY-drag.current > 42) {
            event.currentTarget.dataset.dragged = 'true';
            setLeaving(true);
          }
        }}>
        <span className="install-grip" aria-hidden="true"/>
        <div className="install-line">
          <img src="/assets/cojam-mark.svg" alt="" width="44" height="44"/>
          <div>
            <strong translate="no">COJAM</strong>
            <p>{manual ? add : home ? tr('홈 화면에 추가','Add to home screen','ホーム画面に追加','Thêm vào màn hình chính') : tr('홈 화면에서 바로 열어 보세요.','Open directly from your home screen.',
              'ホーム画面からすぐに開けます。','Mở nhanh từ màn hình chính.')}</p>
          </div>
          <button type="button" className="install-dismiss" aria-label={close}
            onClick={() => setLeaving(true)}><X size={20} aria-hidden="true"/></button>
        </div>
        {manual ? <p className="install-steps" role="status">{ios
          ? tr('Safari에서 공유 버튼을 누르고 ‘홈 화면에 추가’를 선택하세요.','In Safari, tap Share, then Add to Home Screen.','Safariで「共有」をタップし、「ホーム画面に追加」を選んでください。','Trong Safari, chạm vào Chia sẻ rồi chọn Thêm vào Màn hình chính.')
          : tr('브라우저 메뉴에서 ‘앱 설치’ 또는 ‘홈 화면에 추가’를 선택하세요.','Open the browser menu and choose Install app or Add to Home screen.','ブラウザのメニューで「アプリをインストール」か「ホーム画面に追加」を選んでください。','Mở trình đơn của trình duyệt rồi chọn Cài đặt ứng dụng hoặc Thêm vào màn hình chính.')}</p>
        : <button type="button" className="install-open" disabled={busy || leaving} onClick={async () => {
            if (!await promptInstall()) setManual(true);
          }}>
            {!home && <Download size={18} aria-hidden="true"/>}
            {home ? (reinstall ? tr('다시 설치','Reinstall','再インストール','Cài lại') : tr('설치','Install','インストール','Cài đặt')) : reinstall
              ? tr('COJAM 다시 설치','Reinstall COJAM','COJAMを再インストール','Cài lại COJAM')
              : tr('COJAM 설치','Install COJAM','COJAMをインストール','Cài đặt COJAM')}
          </button>}
      </aside>, document.body)}
  </>;
}
