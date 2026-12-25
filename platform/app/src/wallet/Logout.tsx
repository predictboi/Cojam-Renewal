import {useState} from 'react';
import {useNavigate} from 'react-router-dom';
import {useQueryClient} from '@tanstack/react-query';
import {QA_ROUND} from '../api/mock/qaRound';
import {revokePlayKey} from '../chain/chain';
import {hasOutbox, outbox} from '../chain/outbox/runner';
import {CONFIG} from '../config';
import {t, useLang} from '../i18n';
import {inlineText} from '../i18n/inline';
import {logoutPush} from '../push/client';
import {sheet, toast} from '../state/ui';
import {walletApi} from './wallet';

export function confirmLogout() {
  sheet.open(<LogoutPrompt/>, {label:t('p.logout.h')});
}

function LogoutPrompt() {
  const nav = useNavigate();
  const qc = useQueryClient();
  const {lang} = useLang();
  const [busy, setBusy] = useState(false);

  async function signOut() {
    if (busy) return;
    setBusy(true);
    // Send queued picks before revoking the play key. Offline cleanup must not lock the user in.
    try { if (hasOutbox()) await outbox().flush(); } catch {}
    try { await revokePlayKey(); } catch {}
    if (QA_ROUND) await logoutPush();
    try {
      await walletApi().logout();
    } catch {
      setBusy(false);
      toast(inlineText(lang)('로그아웃하지 못했어요. 다시 시도해 주세요.', 'Couldn’t log out. Please try again.',
        'ログアウトできませんでした。もう一度お試しください。', 'Chưa đăng xuất được. Vui lòng thử lại.'));
      return;
    }
    try { if (QA_ROUND) localStorage.removeItem('cjp.qa.signed-in'); } catch {}
    qc.clear();
    sheet.close(true);
    if (QA_ROUND && CONFIG.mockWallet) location.replace('/login?topics=1');
    else nav('/login', {replace:true});
  }
  return <>
    <h2>{t('p.logout.h')}</h2>
    <p className="sheet-lead">{t('p.logout.b')}</p>
    <div className="sheet-acts">
      <button type="button" className="btn btn-block" disabled={busy} onClick={signOut}>
        {busy && <span className="spin"/>}{t('p.logout')}
      </button>
      <button type="button" className="btn btn-ghost btn-block" disabled={busy} data-sheet-close="">{t('common.cancel')}</button>
    </div>
  </>;
}
