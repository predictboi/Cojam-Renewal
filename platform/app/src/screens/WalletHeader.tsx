import {Link} from 'react-router-dom';
import {FLASH_ENABLED} from '../api/mock/qaRound';
import {t, useLang} from '../i18n';
import {inlineText} from '../i18n/inline';

// Keep /missions addressable from invitations, rewards and existing bookmarks.
export function WalletHeader({missions = false}: {missions?: boolean}) {
  const {lang}=useLang();
  const tr=inlineText(lang);
  return <>
    <div className="ph-top wallet-title">
      <h1>{t(missions && !FLASH_ENABLED ? 'tab.missions' : 'w.title')}</h1>
      {missions && <Link to="/rewards" className="rewards-link">
        {tr('보상 안내','Rewards guide','報酬ガイド','Hướng dẫn nhận thưởng')}
      </Link>}
    </div>
    {FLASH_ENABLED && <nav className="mtabs wallet-tabs" aria-label={t('w.title')}>
      <Link to="/wallet" aria-current={!missions ? 'page' : undefined}>{tr('자산','Assets','資産','Tài sản')}</Link>
      <Link to="/missions" aria-current={missions ? 'page' : undefined}>{t('tab.missions')}</Link>
    </nav>}
  </>;
}
