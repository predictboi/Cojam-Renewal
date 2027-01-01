import { loadLogin } from './pwa/startup';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';
import { currentLang } from './i18n';
import { inlineText } from './i18n/inline';
import './styles/fonts/base.css';
import './styles/tokens.css';
import './styles/components.css';
import './styles/app.css';
import './styles/daily.css';
import './styles/upgrade.css';
import './styles/v15.css';
import './styles/header.css';
import './styles/motion.css';
import './styles/sections.css';
import { CONFIG } from './config';
import { queryClient } from './api';
import { App, isStandalone } from './App';
import { installMotion } from './ui/astryx/motion';
import { installBehaviours } from './ui/behaviours';
import { installTxHandlers } from './ui/tx';
import { installMockWallet } from './wallet/mockWallet';

import {QA_ROUND,connectRound,watchRollover} from './api/mock/qaRound';
import {stagingCopy} from './api/mock/QaStage';
// Browser and wallet tabs already provide their own system-bar clearance.
if (isStandalone()) {
  document.documentElement.setAttribute('data-standalone', '');
  document.querySelector('meta[name="viewport"]')?.setAttribute('content',
    'width=device-width, initial-scale=1, viewport-fit=cover');
}
if (import.meta.env.DEV) {
  void import('./pwa/launch.css');
  void import('./pwa/launch');
} else {
  window.cojamAppStarted = true;
}
installMotion();
installBehaviours();
installTxHandlers();

async function boot() {
  // Fetch the login module alongside the round. loadLogin handles any failure
  // once the round status no longer owns the startup screen.
  const bridge = CONFIG.mockWallet ? null : import('./wallet/PrivyBridge');
  void bridge?.catch(() => undefined);
  // Operators must be able to inspect a held or missing round before it is playable.
  if(QA_ROUND&&location.pathname!=='/operations'){
    const el=document.getElementById('root')!;
    const msg=document.createElement('p');
    msg.className='qa-connect';
    msg.setAttribute('role','status');
    el.replaceChildren(msg);
    const tr = inlineText(currentLang());
    for(;;){
      msg.textContent='COJAM · DAILY\n'+tr('테스트 라운드를 불러오고 있어요.','Loading the test round…','テストラウンドを読み込んでいます…','Đang tải vòng dự đoán thử nghiệm…');
      let phase='offline';
      try{phase=await connectRound()}catch{/* retry an interrupted cold start */}
      if(phase==='connected')break;
      msg.textContent='COJAM · DAILY\n'+(['held','expired','awaiting_model'].includes(phase)
        ? tr('테스트 라운드가 보류 중이에요.','The test round is on hold.','テストラウンドは保留中です。','Vòng thử nghiệm đang tạm hoãn.')
        : phase==='offline'
          ? tr('서버에 다시 연결하고 있어요.','Reconnecting to the server…','サーバーに再接続しています…','Đang kết nối lại với máy chủ…')
          : tr('새 예측 문제를 준비하고 있어요.','Preparing new questions…','次の問題を準備しています…','Đang chuẩn bị câu hỏi mới…'));
      await new Promise(resolve=>setTimeout(resolve,5000));
    }
    stagingCopy();
    watchRollover();
  }
  let Wrap: (p: { children: React.ReactNode }) => React.ReactNode = ({ children }) => children;
  if (!bridge) installMockWallet();
  else {
    // Privy loads only when it is used (mock builds never download it)
    const login = await loadLogin(document.getElementById('root')!, currentLang(), () => bridge);
    if (!login) return;
    Wrap = login.PrivyRoot;
  }
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <BrowserRouter>
          <Wrap><App /></Wrap>
        </BrowserRouter>
      </QueryClientProvider>
    </StrictMode>,
  );
}
void boot();
