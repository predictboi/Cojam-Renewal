import { Link, useLocation } from 'react-router-dom';
import { t, useLang } from '../i18n';
import { inlineText } from '../i18n/inline';
import { F } from '../lib/fmt';

export function PlanName({days}:{days:number}){
  return <span className="plan-name"><img src="/icons/cojam-mark.svg" alt="" width="36" height="36"/>
    <b>CT <span>{t('s.days',{d:days})}</span></b></span>;
}

export function StakePlans({periods,rates,minimum,balance}:{
  periods:number[];rates:Record<string,number[]>;minimum:number;balance:number;
}){
  const location=useLocation();
  const {lang}=useLang(),tr=inlineText(lang);
  const min=F.dec(minimum)+' CT';
  return <section className="stake-plans" aria-label={t('s.period')}>
    <div className="plan-balance"><span>{t('s.avail')}</span><strong>{F.ct(balance)}</strong></div>
    {periods.map(d=>{
      const query=new URLSearchParams(location.search);
      query.set('days',String(d));
      const low=F.dec(Math.min(...rates[d])),high=F.dec(Math.max(...rates[d]));
      return <Link key={d} data-d={d} className="plan-card" to={{search:query.toString()}} state={{fromPlans:true}}>
        <PlanName days={d}/>
        <span className="plan-rate"><small>{t('s.apr')}</small><strong>{low===high?low:low+'–'+high}%</strong></span>
        <small>{tr('최소 '+min,'Min. '+min,'最低 '+min,'Tối thiểu '+min)}</small>
      </Link>;
    })}
    <p>{tr('예치하는 CT 수량에 따라 연이율이 달라져요. 만기 전에는 원금을 찾을 수 없어요.',
      'Your rate depends on how much you stake. You can’t withdraw before maturity.',
      '預ける数量によって年利が変わります。満期までは引き出せません。',
      'Lãi suất tùy thuộc vào số CT bạn stake. Bạn không thể rút trước hạn.')}</p>
  </section>;
}
