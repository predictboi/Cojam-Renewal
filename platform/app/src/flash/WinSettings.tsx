import { Settings, Vibrate, Volume2, X } from 'lucide-react';
import type { Lang } from '../i18n/langs';
import { useLang, t } from '../i18n';
import { inlineText } from '../i18n/inline';
import { sheet } from '../state/ui';
import { setWinEffect, useWinFeedback } from './win-feedback';
import { AssetOrderSettings } from './AssetOrderSettings';
import type { FlashAsset } from './flash-types';
import './win-settings.css';

const settingsTitle=(lang:Lang)=>inlineText(lang)('플래시 설정', 'Flash settings', 'フラッシュ設定', 'Cài đặt Flash');

export function WinSettings({ assets }: { assets?: FlashAsset[] }) {
  const { lang } = useLang();
  const tr = inlineText(lang);
  const effects = useWinFeedback();
  const heading = assets ? settingsTitle(lang) : tr('플래시 적중 효과', 'Flash win effects', 'フラッシュ的中時の演出', 'Hiệu ứng khi thắng Flash');
  return <section className="fm-settings">
    <div className="fm-settings-title">
      <h2>{heading}</h2>
      {assets && <button type="button" aria-label={t('common.close')} onClick={() => sheet.close()}><X size={21}/></button>}
    </div>
    {(['sound', 'vibration'] as const).map(effect => {
      const sound = effect === 'sound';
      const Icon = sound ? Volume2 : Vibrate;
      const label = sound ? tr('효과음', 'Sound', '効果音', 'Âm thanh') : tr('진동', 'Vibration', '振動', 'Rung');
      const supported = sound ? typeof AudioContext !== 'undefined' : typeof navigator.vibrate === 'function';
      return <button type="button" className="fm-effect" key={effect} role="switch" data-effect={effect}
        disabled={!supported} aria-checked={supported && effects[effect]}
        onClick={() => setWinEffect(effect, !effects[effect])}>
        <Icon size={19} aria-hidden="true"/>
        <span>{label}{!supported && <small>{tr('이 브라우저에서는 지원하지 않아요', 'Unavailable in this browser', 'このブラウザでは利用できません', 'Trình duyệt không hỗ trợ')}</small>}</span>
        <i aria-hidden="true"/>
      </button>;
    })}
    {assets && assets.length > 1 && <AssetOrderSettings assets={assets}/>}
  </section>;
}

export function WinSettingsButton({ assets }: { assets: FlashAsset[] }) {
  const { lang } = useLang();
  return <button type="button" className="fm-settings-open" aria-haspopup="dialog"
    aria-label={settingsTitle(lang)}
    onClick={() => sheet.open(<WinSettings assets={assets} />)}><Settings size={19}/></button>;
}
