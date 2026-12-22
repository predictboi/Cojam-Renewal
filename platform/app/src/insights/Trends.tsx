import {QA_ROUND,archived} from '../api/mock/qaRound';
import {ExtraProvider} from '../extra/useExtra';
import {Extra} from '../extra/Extra';
import {DailyDiscussion} from '../extra/Discussion';
import { inlineText } from '../i18n/inline';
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
  const tr=inlineText(lang);
  const [closeFirst,setCloseFirst]=useState(false);
  const reward=useConfig().data?.params?.completionPoints;
  const {rows,same,decided,tight,ties}=trendRows(day.markets);
  const sorted=closeFirst?[...rows].sort((a,b)=>(a.gap??101)-(b.gap??101)):rows;
  const title=tr('오늘의 예측 동향','Today’s prediction trends','今日の予想傾向','Xu hướng hôm nay');
  const stamp=day.checkedAt && new Date(day.checkedAt).toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit',second:'2-digit'});
  const counts=rows.map(r=>r.m.split?.players);
  const count=counts.every(n=>n===counts[0])?counts[0]:null;
  const ids=new Intl.ListFormat(lang,{type:'conjunction'}).format(tight.map(String));
  const closest=ties?tr(ids+'번은 동률이에요.', 'Tied · '+ids, ids+'番は同率です。','Tỷ lệ ngang nhau ở câu '+ids+'.')
    :tight.length===5?tr('모든 문제에서 두 답변의 선택 비율 차이가 같아요.','Every question has the same margin.','どの問題も回答の割合の差が同じです。','Cả 5 câu đều có cùng mức chênh lệch.')
    :tr(ids+'번에서 의견이 가장 팽팽해요.', 'Closest split · '+ids, ids+'番が最も接戦です。','Tỷ lệ sát nhau nhất ở câu '+ids+'.');
  return <Shell tab="home" badges={{home:0}} cls="trend-home" docTitle={title}>
    <ExtraProvider day={day}>
    <div className="trend-heading">
      <h1>{tr('오늘의 예측 완료','Daily picks complete','今日の予想完了','Đã xong dự đoán hôm nay')}</h1>
      <span><Icon name="check" size={16}/>5/5{reward!=null && ' · +'+reward+'P'}</span>
    </div>
    {QA_ROUND&&!archived&&<Link className="fm-entry" to="/live">
      <span className="fm-bolt"><svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M14 1 3 14h8l-1 9 11-14h-8z"/></svg></span>
      <span><b>{tr('라이브 마켓','Live Market','ライブマーケット','Thị trường trực tiếp')}</b>
        <small>{tr('포인트로 60초 뒤 가격 예측','Predict the price in 60s with points','ポイントで60秒後の価格を予想','Dùng điểm dự đoán giá sau 60 giây')}</small></span>
      <strong>UP / DOWN</strong><Icon name="chev" size={18}/>
    </Link>}
    <Extra/>
    <h2 className="ex-daily-title">{title}</h2>
    <section className="trend-summary">
      <div><Icon name="chartRing" size={16}/>{tr('COJAM 예측 분석','COJAM trends','COJAMの予想分析','Xu hướng trên COJAM')}</div>
      <h2>{decided?<>{tr('다수와 일치한 예측','Agreed with the majority','多数派と一致','Cùng ý kiến với số đông')} <em>{same} / {decided}</em></>
        :ties?tr('아직 우세한 쪽이 없어요','No majority yet','まだ差がありません','Chưa có lựa chọn nào dẫn đầu'):t('daily.counting')}</h2>
      {!!tight.length && <p>{closest}</p>}
    </section>
    <div className="trend-tools">
      <div>
        <strong>{count?tr('문제당 테스트 지갑 '+count+'개',count+' test wallets per question','各問テスト用ウォレット'+count+'件',count+' ví thử nghiệm mỗi câu'):tr('테스트 지갑 집계','Test wallets','テスト集計','Ví thử nghiệm')}</strong>
        {stamp && <small>{tr(stamp+' 확인 · 15초마다 갱신','Checked '+stamp+' · every 15s',stamp+' 確認 · 15秒ごとに更新','Cập nhật lúc '+stamp+' · mỗi 15 giây')}</small>}
      </div>
      <button type="button" aria-pressed={closeFirst} onClick={()=>setCloseFirst(!closeFirst)}>
        <Icon name={closeFirst?'check':'list'} size={16}/>{tr('접전순','Closest first','接戦順','Sít sao nhất')}
      </button>
    </div>
    <ol className="trend-list">
      {sorted.map(({m,right,gap})=>{
        const q=m.text[lang] ?? m.text.en, mine=m.choice.chain;
        const side=(n:1|2)=><span className={mine===n?'is-mine':''}>
          {mine===n&&<b>{tr('나','Me','自分','Tôi')}</b>}{n===1?q.left:q.right}
          {right!=null && <strong>{n===1?100-right:right}%</strong>}
        </span>;
        return <li key={m.marketId}>
          <button type="button" className="trend-card" data-ai-info={m.marketId} aria-haspopup="dialog">
            <span className="trend-cap">
              <span>{m.n} · {t('cat.'+m.category)}</span>
              {gap===0?<b>{tr('동률','Tie','同率','Ngang nhau')}</b>:tight.length<5 && tight.includes(m.n) && <b>{tr('가장 팽팽해요','Closest','最も接戦','Sít sao nhất')}</b>}
              <Icon name="chev" size={16}/>
            </span>
            <span className="trend-title">{q.title}</span>
            {right==null?<span>{t('daily.counting')}</span>:
              <span className="trend-bar" aria-hidden="true"><i style={{width:right+'%'}}/></span>}
            <span className="trend-labels">{side(1)}{side(2)}</span>
          </button>
          <DailyDiscussion index={m.slot}/>
        </li>;
      })}
    </ol>
    <p className="trend-note">{tr('테스트 지갑의 선택만 집계한 비율이에요. 내 답은 비교할 수 있도록 따로 표시해요.',
      'Percentages include test wallets only. Your picks are shown for comparison.',
      'テスト用ウォレットの選択割合です。自分の回答は比較用で、集計には含まれません。','Tỷ lệ dựa trên lựa chọn của các ví thử nghiệm. Dự đoán của bạn chỉ dùng để so sánh.')}</p>
    <div className="trend-actions">
      <Link className="btn" to="/results">{tr('내 예측 결과','My results','予想結果','Kết quả của tôi')}</Link>
      <Link className="btn btn-primary" to="/ranking">{t('d.rank')}</Link>
    </div>
    <div className="done-more"><Link to="/missions">{t('tab.missions')}</Link><Link to="/share?from=done">{t('daily.past')}</Link></div>
    </ExtraProvider>
  </Shell>;
}
