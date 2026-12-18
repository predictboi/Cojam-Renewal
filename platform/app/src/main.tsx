import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';
import './i18n';
import './styles/fonts/base.css';
import './styles/tokens.css';
import './styles/components.css';
import './styles/app.css';
import './styles/daily.css';
import './styles/upgrade.css';
import './styles/v15.css';
import './styles/header.css';
import { CONFIG } from './config';
import { queryClient } from './api';
import { App } from './App';
import { installBehaviours } from './ui/behaviours';
import { installTxHandlers } from './ui/tx';
import { installMockWallet } from './wallet/mockWallet';

import {QA_ROUND,connectRound,watchRollover} from './api/mock/qaRound';
import {stagingCopy} from './api/mock/QaStage';
installBehaviours();
installTxHandlers();

async function boot() {
  if(QA_ROUND){
    const el=document.getElementById('root')!;
    const msg=document.createElement('p');
    msg.style.cssText='max-width:520px;margin:15vh auto;padding:24px;border-radius:24px;background:#124cc4;color:white;font:700 17px/1.7 sans-serif;text-align:center;white-space:pre-line';
    msg.setAttribute('role','status');
    el.replaceChildren(msg);
    for(;;){
      msg.textContent='COJAM · DAILY\n테스트 라운드를 불러오는 중입니다.';
      let phase='offline';
      try{phase=await connectRound()}catch{/* retry an interrupted cold start */}
      if(phase==='connected')break;
      msg.textContent='COJAM · DAILY\n'+(['held','expired','awaiting_model'].includes(phase)?'테스트 라운드가 보류 중입니다.':phase==='offline'?'서버에 다시 연결하고 있습니다.':'새 예측 문제를 준비하고 있습니다.');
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
