import {useState} from 'react';
import {keepPreviousData,useQuery} from '@tanstack/react-query';
import {account,post,type Journal} from '../api/mock/extraClient';
import {useWalletStore} from '../wallet/wallet';
import {inlineText} from '../i18n/inline';
import {useLang} from '../i18n';
import {F} from '../lib/fmt';
import {creditLabel} from './creditLabel';

type Page={entries:Journal['entries'];next:string|null};

function JournalPage({owner}:{owner:string}){
  const {lang}=useLang(),tr=inlineText(lang);
  const [anchors,setAnchors]=useState<string[]>([]);
  const before=anchors.at(-1);
  const {data,isError,isPlaceholderData,refetch}=useQuery({
    queryKey:['pointHistory',owner,before],
    queryFn:({signal})=>post<Page>(owner,{action:'pointHistory',before},signal),
    enabled:owner!=='pending',refetchOnWindowFocus:false,retry:1,placeholderData:keepPreviousData,
  });
  const next=data?.next;
  const change=(trail:string[])=>{
    setAnchors(trail);
    const heading=document.querySelector<HTMLElement>('.ex-journal summary');
    heading?.focus({preventScroll:true});
    heading?.scrollIntoView({block:'start'});
  };
  return <>
    <div aria-live="polite" aria-busy={isPlaceholderData}>
      {isError?<button className="ex-retry" onClick={()=>void refetch()}>{tr('다시 시도','Try again','再試行','Thử lại')}</button>
        :!data?<p>{tr('불러오는 중…','Loading…','読み込み中…','Đang tải…')}</p>
        :data.entries.length?<ul>{data.entries.map(e=><li key={e.id}>
          <div className="ex-line"><b>{creditLabel(e.id,lang)}</b><strong>{e.amount>0?'+':''}{F.int(e.amount)}P</strong></div>
          <time dateTime={new Date(e.at).toISOString()}>{F.date(e.at,true)}</time>
        </li>)}</ul>:<p>{tr('아직 내역이 없어요.','No entries yet.','まだ履歴はありません。','Chưa có giao dịch.')}</p>}
    </div>
    {(anchors.length>0||next)&&<div className="ex-pages">
      <button type="button" disabled={!anchors.length||isPlaceholderData} onClick={()=>change(anchors.slice(0,-1))}>
        {tr('이전','Previous','前へ','Trước')}
      </button>
      <span aria-current="page">{anchors.length+1}</span>
      <button type="button" disabled={!next||isPlaceholderData} onClick={()=>next&&change([...anchors,next])}>
        {tr('다음','Next','次へ','Tiếp')}
      </button>
    </div>}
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
