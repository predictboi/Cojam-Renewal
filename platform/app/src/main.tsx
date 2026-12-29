import { startLaunch } from './pwa/launch';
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
startLaunch();
installMotion();
installBehaviours();
installTxHandlers();

async function boot() {
  // Operators must be able to inspect a held or missing round before it is playable.
  if(QA_ROUND&&location.pathname!=='/operations'){
    const el=document.getElementById('root')!;
    const msg=document.createElement('p');
    msg.style.cssText='max-width:520px;margin:15vh auto;padding:24px;border-radius:24px;background:#124cc4;color:white;font:700 17px/1.7 sans-serif;text-align:center;white-space:pre-line';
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
  if (CONFIG.mockWallet) installMockWallet();
  else {
    // Privy loads only when it is used (mock builds never download it)
    const { PrivyRoot } = await import('./wallet/PrivyBridge');
    Wrap = PrivyRoot;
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
