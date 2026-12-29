import {PageSkeleton} from '../ui/PageSkeleton';
import {ChevronLeft, ChevronRight} from 'lucide-react';
import {generatePageRange} from '../ui/astryx/pageRange';
import {useState} from 'react';
import {keepPreviousData,useQuery} from '@tanstack/react-query';
import {account,post,type Journal} from '../api/mock/extraClient';
import {useWalletStore} from '../wallet/wallet';
import {inlineText} from '../i18n/inline';
import {useLang} from '../i18n';
import {F} from '../lib/fmt';
import {creditLabel} from './creditLabel';

type Page={entries:Journal['entries'];start:string|null;pages:number};

function JournalPage({owner}:{owner:string}){
  const {lang}=useLang(),tr=inlineText(lang);
  const [{page,start},setCursor]=useState<{page:number;start?:string}>({page:1});
  const {data,isError,isPlaceholderData,refetch}=useQuery({
    queryKey:['pointHistory',owner,start,page],
    queryFn:({signal})=>post<Page>(owner,{action:'pointHistory',page,start},signal),
    enabled:owner!=='pending',refetchOnWindowFocus:false,retry:1,placeholderData:keepPreviousData,
  });
  const change=(to:number)=>{
    if(!data?.start||isPlaceholderData||to===page)return;
    setCursor({page:to,start:data.start});
    const heading=document.querySelector<HTMLElement>('.ex-journal summary');
    heading?.focus({preventScroll:true});
    heading?.scrollIntoView({block:'start'});
  };
  return <>
    <div aria-live="polite" aria-busy={isPlaceholderData}>
      {isError?<button className="ex-retry" onClick={()=>void refetch()}>{tr('다시 시도','Try again','再試行','Thử lại')}</button>
        :!data?<PageSkeleton kind="rows"/>
        :data.entries.length?<ul>{data.entries.map(e=><li key={e.id}>
          <div className="ex-line"><b>{creditLabel(e.id,lang)}</b><strong data-debit={e.amount<0||undefined}>{e.amount>0?'+':''}{F.int(e.amount)}P</strong></div>
          <time dateTime={new Date(e.at).toISOString()}>{F.date(e.at,true)}</time>
        </li>)}</ul>:<p>{tr('아직 내역이 없어요.','No entries yet.','まだ履歴はありません。','Chưa có giao dịch.')}</p>}
    </div>
    {data&&data.pages>1&&<nav className="ex-pages" aria-label={tr('포인트 내역 페이지','Point history pages','ポイント履歴のページ','Trang lịch sử điểm')}>
      <button type="button" disabled={page===1||isPlaceholderData} onClick={()=>change(page-1)}
        aria-label={tr('이전 페이지','Previous page','前のページ','Trang trước')}><ChevronLeft size={19}/></button>
      {generatePageRange(page,data.pages,0).map((n,i)=>n==='...'
        ? <span key={'gap'+i} aria-hidden="true">…</span>
        : <button key={n} type="button" aria-current={page===n?'page':undefined}
            aria-label={tr(n+' 페이지','Page '+n,n+' ページ','Trang '+n)}
            disabled={isPlaceholderData} onClick={()=>change(n)}>{n}</button>)}
      <button type="button" disabled={page===data.pages||isPlaceholderData} onClick={()=>change(page+1)}
        aria-label={tr('다음 페이지','Next page','次のページ','Trang sau')}><ChevronRight size={19}/></button>
    </nav>}
  </>;
}

export function PointJournal(){
  const owner=useWalletStore(()=>account());
  const {lang}=useLang(),tr=inlineText(lang);
  const [open,setOpen]=useState(false);
  return <details className="ex-journal" onToggle={e=>setOpen(e.currentTarget.open)}>
    <summary>{tr('예측 포인트 내역','Prediction points','予想ポイント履歴','Lịch sử điểm dự đoán')}</summary>
    {open&&<JournalPage owner={owner} key={owner}/>}
  </details>;
}
