import {useId,useState} from 'react';
import {Navigate} from 'react-router-dom';
import {Shell} from '../ui/kit';
import {useLang} from '../i18n';
import {inlineText} from '../i18n/inline';
import {QA_ROUND} from '../api/mock/qaRound';
import {Vault} from './SuperEarnLive';
import {simulator,demoOwner} from './earnSimulator';

export function SuperEarnDemo(){
  const [demo]=useState(simulator);
  const id=useId();
  const tr=inlineText(useLang().lang);
  if(!QA_ROUND)return <Navigate to="/wallet" replace/>;
  return <Shell tab="wallet" title="SUPEREARN · DEMO" back="/wallet">
    <p className="se-note">{tr('연습용 잔액이에요. 실제 자산은 이동하지 않고, 새로고침하면 처음으로 돌아가요.',
      'Practice funds only. No real transfers. Reload to reset.',
      '練習用の残高です。実際の送金は行いません。再読み込みでリセットされます。',
      'Đây là số dư thử nghiệm. Tài sản thật không được chuyển. Tải lại để đặt lại số dư.')}</p>
    <Vault owner={demoOwner} url={'local-demo-'+id} disabled={false} simulator={demo}/>
  </Shell>;
}
