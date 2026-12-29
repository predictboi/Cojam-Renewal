import { LockKeyhole } from 'lucide-react';
import { t, useLang } from '../i18n';
import { inlineText } from '../i18n/inline';
import { F } from '../lib/fmt';
import coins from './stake-coins.svg';
import './staking.css';

export const tierOf = (amount: number, thresholds: number[]) =>
  thresholds.filter(min => amount >= min).length;

export const stakeInterest = (amount: number, rate: number, days: number) =>
  (amount * rate / 100) * days / 365;

function range(rates: number[]) {
  const low = F.dec(Math.min(...rates)), high = F.dec(Math.max(...rates));
  return low === high ? low : low + '–' + high;
}

export function PlanName({ days }: { days: number }) {
  return <span className="plan-name"><img src="/icons/cojam-mark.svg" alt="" width="26" height="26" />
    CT {t('s.days', { d: days })}</span>;
}

type Props = {
  periods: number[]; rates: Record<string, number[]>; minimum: number; balance: number;
  period: number; example: number; thresholds: number[]; onSelect: (days: number) => void;
  onApply: () => void; disabled: boolean; reason?: string | null;
};

export function StakePlans({ periods, rates, minimum, balance, period, example, thresholds, onSelect, onApply, disabled, reason }: Props) {
  const { lang } = useLang(), tr = inlineText(lang);
  const rate = rates[period][tierOf(example, thresholds)];
  const sample = F.dec(example) + ' CT', min = F.dec(minimum) + ' CT';
  const apr = t('pp.ayear', { r: F.dec(rate) });
  return <section className="stake-plans" aria-label={t('s.period')}>
    <div className="plan-balance">{t('s.avail')}<strong>{F.ct(balance)}</strong></div>
    <div className="plan-hero">
      <h2><PlanName days={period} /></h2>
      <p>{t('s.apr')}</p>
      <strong key={period}>{range(rates[period])}<small>%</small></strong>
      <span className="plan-risk"><LockKeyhole size={15} aria-hidden="true" />
        {tr('최소 '+min+' · 중도 해지 불가', 'Min. '+min+' · No early withdrawal',
          '最低 '+min+' · 中途解約不可', 'Tối thiểu '+min+' · Không rút gốc trước hạn')}</span>
      <img className="plan-coins" src={coins} key={'ct'+period} alt="" width="205" height="205" />
    </div>
    <div className="plan-terms">
      <h3 id="term-label">{tr('기간별 연이율','Annual rates by term','期間別の年率', 'Lãi suất năm theo kỳ hạn')}</h3>
      <div className="plan-options" role="group" aria-labelledby="term-label">
        {periods.map(d => <button className="plan-card" type="button" data-d={d} key={d}
          aria-pressed={period === d} onClick={() => onSelect(d)}>
          {t('s.days', { d })}<small>{range(rates[d])}%</small>
        </button>)}
      </div>
    </div>
    <div className="plan-estimate" aria-live="polite" aria-atomic="true">
      <div><b>{t('s.interest', { d: period })}</b>
        <small>{tr(sample+' 예치 시', 'On '+sample, sample+'の場合', 'Stake '+sample)} · {apr}</small>
      </div>
      <strong key={period}>+{F.ct(stakeInterest(example, rate, period))}</strong>
    </div>
    <div className="plan-end">
      <button id="plan-apply" type="button" aria-haspopup="dialog" onClick={onApply} disabled={disabled}>
        {reason || tr(period+'일 상품 수량 입력','Choose '+period+' days','数量を入力する（'+period+'日プラン）', 'Nhập số CT cho kỳ hạn '+period+' ngày')}
      </button>
      <p>{tr('예치 수량에 따라 연이율이 달라져요.', 'Your annual rate depends on how much you stake.',
        'CTの数量によって年率が変わります。', 'Lãi suất phụ thuộc vào số CT và kỳ hạn đã chọn.')}</p>
    </div>
  </section>;
}
