import {revealAnalysis} from '../ui/revealAnalysis';
import {useLayoutEffect,useRef,useState} from 'react';
import {useLang} from '../i18n';
import {inlineText} from '../i18n/inline';
import {Icon} from '../ui/kit';
import {useExtra,type Detail} from './useExtra';

const hm=(ms:number)=>new Date(ms+32400000).toISOString().slice(11,16);
function Chart({item}:{item:Detail}){
  const {lang}=useLang(),tr=inlineText(lang);
  const {series,count,yes}=item;
  const start=series[0]?.[0],end=series.at(-1)?.[0]??start;
  const value=count?Math.round(100*yes/count):0;
  return <section className="ex-chart">
    <div className="ex-line"><b>{tr('참여자 예측','How others voted','参加者の予想','Dự đoán của mọi người')}</b>
      <small>{tr(count+'명',count===1?'1 vote':count+' votes',count+'人',count+' lượt')}</small>
    </div>
    {count>0 ? <>
      <div className="ex-line ex-shares">
        <b>{tr('예','Yes','はい','Có')} {value}%</b><b>{tr('아니요','No','いいえ','Không')} {100-value}%</b>
      </div>
      <div className="ex-distribution" aria-hidden><i style={{width:value+'%'}}/></div>
    </> : <small>{tr('아직 참여자가 없어요.','No votes yet.','まだ投票がありません。','Chưa có lượt dự đoán nào.')}</small>}
    {count>0 && end>start && <details className="ex-disclosure ex-trend">
      <summary>{tr('‘예’ 선택 비율 추이','Share of Yes votes over time','「はい」の割合の推移','Tỷ lệ chọn Có theo thời gian')}</summary>
      <svg viewBox="0 0 300 80" role="img" aria-label={series.map(([time,y])=>hm(time)+' '+y+'%').join(', ')}>
        <path d="M4 40H258" stroke="#9cadd4" strokeDasharray="4 4"/>
        <text x="296" y="44" fontSize="12" textAnchor="end" fill="currentColor">50%</text>
        <polyline fill="none" stroke="#00795c" strokeLinecap="round" strokeWidth="3"
          points={series.map(([time,y])=>[4+254*(time-start)/(end-start),6+68*(100-y)/100].join(',')).join(' ')} />
      </svg>
      <small className="ex-line"><span>{hm(start)}</span><span>{tr('누적 · 5분 단위','Cumulative · 5 min','累積・5分ごと','Lũy kế · 5 phút')}</span><span>{hm(end)} KST</span></small>
    </details>}
  </section>;
}
export function Discussion({item,focused=false}:{item?:Detail;focused?:boolean}){
  const {thread,open,busy,send,failed,retry}=useExtra();
  const {lang}=useLang(),tr=inlineText(lang);
  const [text,setText]=useState('');
  const panel=useRef<HTMLElement>(null);
  const requested=useRef(false);
  const visible=!!item&&thread===item.id;
  useLayoutEffect(()=>{
    if(!visible||!requested.current||!panel.current)return;
    requested.current=false;
    return revealAnalysis(panel.current);
  },[visible]);
  if(!item)return null;
  const side=(value:number)=>value===2?tr('예','Yes','はい','Có'):tr('아니요','No','いいえ','Không');
  return <section ref={panel} className="ex-thread">
    {!focused&&<button className="ex-expand" aria-expanded={visible} onClick={()=>{requested.current=!visible;open(visible?'':item.id)}}>
      <Icon name="chart" size={18}/>{tr('토론과 예측 분석','Discussion & analysis','コメントと分析','Thảo luận và phân tích')}<Icon name="chev" size={16}/>
    </button>}
    {visible&&<div className="ex-body">
      {item.opinion&&<div className="ex-opinion">
        <div className="ex-line"><b><Icon name="spark" size={16}/> {tr('AI 예측','AI pick','AIの予想','Dự đoán của AI')}</b>
          <span className="ex-lean" data-side={item.opinion.side}>{item.opinion.side==='even'?tr('반반','Even','五分五分','Ngang nhau'):side(item.opinion.side==='yes'?2:1)}
            {item.opinion.yes!=null&&' '+Math.max(item.opinion.yes,100-item.opinion.yes)+'%'}</span>
        </div>
        <p>{item.opinion[lang]}</p>
      </div>}
      <Chart item={item}/>
      <details className="ex-disclosure ex-comments" open={!focused}>
      <summary>{tr('토론','Discussion','コメント','Thảo luận')}{item.comments && ' · '+item.comments.length}</summary>
      <form onSubmit={async e=>{e.preventDefault();if(text.trim()&&await send('comment',{text:text.trim()}))setText('')}}>
        <label>{tr('왜 그렇게 예측했나요?','Why did you pick that?','予想の理由','Lý do bạn chọn')}
          <textarea value={text} disabled={busy} maxLength={200} rows={2} onChange={e=>setText(e.target.value)}
            placeholder={tr('개인정보를 제외하고 의견을 남겨 주세요','Share your thoughts without personal details','個人情報は書かないでください','Không ghi thông tin cá nhân trong bình luận')}/>
        </label>
        <div className="ex-line"><small>{tr('전체 공개','Public','全体公開','Công khai')} · {text.length}/200</small>
          <button className="ex-post" disabled={busy||!text.trim()}>{tr('등록','Post','投稿','Đăng')}</button>
        </div>
      </form>
      {!item.comments?(failed?<button className="ex-expand" onClick={()=>void retry()}>{tr('다시 시도','Retry','再試行','Thử lại')}</button>:<div className="skel ex-wait"/>):
        !item.comments.length?<small>{tr('첫 의견을 남겨 보세요.','Be the first to comment.','最初のコメントを投稿してみませんか？','Hãy là người đầu tiên bình luận.')}</small>:
        item.comments.map(c=><article key={c.n} className="ex-comment">
          <div className="ex-line"><b>{c.mine?tr('나','Me','自分','Tôi'):c.author} · {side(c.choice)}</b><small>{hm(c.at)} KST</small></div>
          <p>{c.body}</p>
          <div className="ex-line">
            <button className="ex-like" disabled={busy||c.mine} aria-pressed={!!c.liked} onClick={async e=>{
              const button=e.currentTarget;
              if(await send(c.liked?'unlike':'like',{n:c.n}) && !c.liked) button.classList.add('has-burst');
            }} onAnimationEnd={e=>e.currentTarget.classList.remove('has-burst')}>
              <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
                <circle cx="12" cy="12" r="10" fill="none" stroke="currentColor" strokeWidth="2" strokeDasharray="2 5.85" />
                <path d="M12 21C10 19 2 14 2 8.5A5.5 5.5 0 0 1 12 5.3 5.5 5.5 0 0 1 22 8.5C22 14 14 19 12 21Z"
                  stroke="currentColor" strokeWidth="2" strokeLinejoin="round"/>
              </svg>
              {tr('공감','Like','いいね','Thích')} <span>{c.likes}</span>
            </button>
            <button disabled={busy} onClick={()=>void send(c.mine?'delete':'report',{n:c.n})}>
              {c.mine?tr('삭제','Delete','削除','Xóa'):tr('신고 및 숨기기','Report & hide','通報・非表示','Báo cáo và ẩn')}</button>
          </div>
        </article>)}
      </details>
    </div>}
  </section>;
}
export function DailyDiscussion({index}:{index:number}){
  const {feed}=useExtra();
  return <Discussion key={feed?.daily[index]?.id} item={feed?.daily[index]}/>;
}
