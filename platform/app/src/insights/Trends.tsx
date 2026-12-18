import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useConfig } from '../api';
import type { Today } from '../api/types';
import { useLang } from '../i18n';
import { Icon, Shell } from '../ui/kit';
import { trendRows } from './trendStats';
import './trends.css';

export function Trends({day}:{day:Today}) {
  const {lang,t}=useLang();
  const tr=(ko:string,en:string,ja:string)=>lang==='ko'?ko:lang==='ja'?ja:en;
  const [closeFirst,setCloseFirst]=useState(false);
  const reward=useConfig().data?.params?.completionPoints;
  const {rows,same,decided,tight,ties}=trendRows(day.markets);
  const sorted=closeFirst?[...rows].sort((a,b)=>(a.gap??101)-(b.gap??101)):rows;
  const title=tr('오늘의 예측 동향','Today’s picks','今日の予想動向');
  const stamp=day.checkedAt && new Date(day.checkedAt).toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit',second:'2-digit'});
  const counts=rows.map(r=>r.m.split?.players);
  const count=counts.every(n=>n===counts[0])?counts[0]:null;
  const ids=tight.join('·');
  const closest=ties?tr(ids+'번은 동률이에요.', 'Tied · '+ids, ids+'番は同率です。')
    :tight.length===5?tr('모든 문제의 득표율 차이가 같아요.','Every question has the same margin.','全問の得票率の差が同じです。')
    :tr(ids+'번에서 의견이 가장 팽팽해요.', 'Closest split · '+ids, ids+'番が最も接戦です。');
  return <Shell tab="home" badges={{home:0}} cls="trend-home" docTitle={title}>
    <div className="trend-heading">
      <h1>{title}</h1>
      <span><Icon name="check" size={16}/>5/5{reward!=null && ' · +'+reward+'P'}</span>
    </div>
    <section className="trend-summary">
      <div><Icon name="chartRing" size={16}/>{tr('COJAM 선택 분석','COJAM breakdown','COJAM 予想分析')}</div>
      <h2>{decided?<>{tr('다수와 같은 선택','With the majority','多数派と一致')} <em>{same} / {decided}</em></>
        :ties?tr('아직 우세한 쪽이 없어요','No majority yet','まだ差がありません'):t('daily.counting')}</h2>
      {!!tight.length && <p>{closest}</p>}
    </section>
    <div className="trend-tools">
      <div>
        <strong>{count?tr('문제당 테스트 지갑 '+count+'개',count+' test wallets per pick','各問テスト用ウォレット'+count+'件'):tr('테스트 지갑 집계','Test wallets','テスト集計')}</strong>
        {stamp && <small>{tr(stamp+' 확인 · 15초마다 갱신','Checked '+stamp+' · every 15s',stamp+' 確認 · 15秒ごとに更新')}</small>}
      </div>
      <button type="button" aria-pressed={closeFirst} onClick={()=>setCloseFirst(!closeFirst)}>
        <Icon name={closeFirst?'check':'list'} size={16}/>{tr('접전순','Closest first','接戦順')}
      </button>
    </div>
    <ol className="trend-list">
      {sorted.map(({m,right,gap})=>{
        const q=m.text[lang], mine=m.choice.chain;
        const side=(n:1|2)=><span className={mine===n?'is-mine':''}>
          {mine===n&&<b>{tr('나','Me','自分')}</b>}{n===1?q.left:q.right}
          {right!=null && <strong>{n===1?100-right:right}%</strong>}
        </span>;
        return <li key={m.marketId}>
          <button type="button" className="trend-card" data-ai-info={m.marketId} aria-haspopup="dialog">
            <span className="trend-cap">
              <span>{m.n} · {t('cat.'+m.category)}</span>
              {gap===0?<b>{tr('동률','Tie','同率')}</b>:tight.length<5 && tight.includes(m.n) && <b>{tr('최대 접전','Closest','最も接戦')}</b>}
              <Icon name="chev" size={16}/>
            </span>
            <span className="trend-title">{q.title}</span>
            {right==null?<span>{t('daily.counting')}</span>:
              <span className="trend-bar" aria-hidden="true"><i style={{width:right+'%'}}/></span>}
            <span className="trend-labels">{side(1)}{side(2)}</span>
          </button>
        </li>;
      })}
    </ol>
    <p className="trend-note">{tr('비율은 테스트 지갑이 선택한 비중이에요. 내 답은 비교용으로만 표시돼요.',
      'Shares reflect test wallets. Your picks are shown for comparison only.',
      'テスト用ウォレットの選択割合です。自分の回答は比較用で、集計には含まれません。')}</p>
    <div className="trend-actions">
      <Link className="btn" to="/results">{tr('내 예측 결과','My results','予想結果')}</Link>
      <Link className="btn btn-primary" to="/ranking">{t('d.rank')}</Link>
    </div>
    <div className="done-more"><Link to="/missions">{t('tab.missions')}</Link><Link to="/share?from=done">{t('daily.past')}</Link></div>
  </Shell>;
}
