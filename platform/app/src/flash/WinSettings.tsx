import { Settings, Vibrate, Volume2, X } from 'lucide-react';
import { useLang, t } from '../i18n';
import { inlineText } from '../i18n/inline';
import { sheet } from '../state/ui';
import { setWinEffect, useWinFeedback } from './win-feedback';
import './win-settings.css';

export function WinSettings({ dialog = false }: { dialog?: boolean }) {
  const { lang } = useLang();
  const tr = inlineText(lang);
  const effects = useWinFeedback();
  const heading = tr('플래시 적중 효과', 'Flash win effects', 'フラッシュ的中時の演出', 'Hiệu ứng khi thắng Flash');
  return <section className="fm-settings">
    <div className="fm-settings-title">
      <h2>{heading}</h2>
      {dialog && <button type="button" aria-label={t('common.close')} onClick={() => sheet.close()}><X size={21}/></button>}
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
  </section>;
}

export function WinSettingsButton() {
  const { lang } = useLang();
  return <button type="button" className="fm-settings-open" aria-haspopup="dialog"
    aria-label={inlineText(lang)('적중 효과 설정', 'Win effect settings', '的中時の演出設定', 'Cài đặt hiệu ứng khi thắng')}
    onClick={() => sheet.open(<WinSettings dialog />)}><Settings size={19}/></button>;
}
