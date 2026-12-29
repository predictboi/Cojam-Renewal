import {PageSkeleton} from '../ui/PageSkeleton';
import {useState,useId} from 'react';
import {useQuery} from '@tanstack/react-query';
import {UsersRound,ChevronDown} from 'lucide-react';
import {post} from '../api/mock/extraClient';
import {useLang,t} from '../i18n';
import {inlineText} from '../i18n/inline';
import {F} from '../lib/fmt';
import {percent} from './assetBook';

type Sample={at:number;value:number;count?:number|null};
type Stats={tvl:Sample[];apy:Sample[];asOf:number};
const day=86400000;
const date=(at:number)=>F.chartDate(at,'UTC');
const dollars=(n:number)=>'$'+F.int(Math.round(n));

export function useVaultMetrics(owner:string){
  return useQuery({queryKey:['earnMetrics',owner],enabled:owner!=='pending',
    queryFn:({signal})=>post<Stats>(owner,{action:'earnMetrics'},signal),staleTime:240000,refetchInterval:300000,retry:1});
}

export function VaultChart({metrics,quote}:{metrics:ReturnType<typeof useVaultMetrics>;quote?:{at:number;rate:number}|null}){
  const tr=inlineText(useLang().lang);
  const [metric,choose]=useState<'tvl'|'apy'>('tvl');
  const [period,range]=useState(30);
  const [selection,focus]=useState<number|null>(null);
  const gradient=useId();
  const {data,isPending,refetch}=metrics;
  const tvl=data?.tvl?.at(-1);
  const caption=tr('볼트 규모','Vault size','総預入額','Tổng tiền gửi');
  const label=metric==='tvl'?caption:'APY';
  const format=metric==='tvl'?dollars:percent;
  const asOf=Math.max(data?.asOf??0,quote?.at??0);
  const first=Math.floor(asOf/day)-period+1;
  const series=(data?.[metric]??[]).filter(s=>Math.floor(s.at/day)>=first);
  if(metric==='apy'&&quote&&quote.at>(series.at(-1)?.at??0)){
    if(Math.floor(quote.at/day)===Math.floor((series.at(-1)?.at??0)/day))series.pop();
    series.push({at:quote.at,value:quote.rate});
  }
  const values=series.map(p=>p.value);
  const min=Math.min(...values),max=Math.max(...values);
  const axis=(n:number)=>metric==='tvl'&&n>=1e6?'$'+F.dec(n/1e6,2)+'M':format(n);
  const index=Math.min(selection??series.length-1,series.length-1);
  const selected=series[index];
  const x=(p:Sample)=>6+288*(Math.floor(p.at/day)-first)/(period-1);
  const y=(p:Sample)=>max===min?46:9+74*(max-p.value)/(max-min);
  const segments:Sample[][]=[];
  for(const point of series){
    const last=segments.at(-1)?.at(-1);
    if(!last||Math.floor(point.at/day)-Math.floor(last.at/day)>1)segments.push([]);
    segments.at(-1)!.push(point);
  }
  const inspect=(el:HTMLElement,clientX:number)=>{
    const rect=el.getBoundingClientRect();
    const pointer=300*(clientX-rect.left)/rect.width;
    focus(series.reduce((best,p,i)=>Math.abs(pointer-x(p))<Math.abs(pointer-x(series[best]))?i:best,0));
  };
  return <details className="se-vault">
    <summary>{caption}<strong>{tvl?dollars(tvl.value):'—'}</strong><ChevronDown size={18}/></summary>
    <section className="se-account"><div className="se-metrics">
    <div className="se-modes">
      <button aria-pressed={metric==='tvl'} onClick={()=>{choose('tvl');focus(null)}}>{caption}
        <strong>{tvl?dollars(tvl.value):'—'}</strong></button>
      <button aria-pressed={metric==='apy'} onClick={()=>{choose('apy');focus(null)}}>{tr('7일 기준 APY','7-day APY','7日間のAPY','APY trong 7 ngày')}
        <strong>{quote?percent(quote.rate):'—'}</strong></button>
    </div>
    <div className="se-legend">
      <span>{selected?date(selected.at)+' · '+format(selected.value):label}</span>
      <div>{[7,30].map(n=><button key={n} aria-pressed={period===n} onClick={()=>{range(n);focus(null)}}>{n}{tr('일','D','日',' ngày')}</button>)}</div>
    </div>
    {series.length>1?<div className="se-plot"><div className="se-chart" tabIndex={0} role="slider" aria-label={label+' · UTC'} aria-valuemin={1}
      aria-valuemax={series.length} aria-valuenow={index+1} aria-valuetext={date(selected.at)+' '+format(selected.value)}
      onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);inspect(e.currentTarget,e.clientX)}}
      onPointerMove={e=>{if(e.buttons||e.pointerType==='mouse')inspect(e.currentTarget,e.clientX)}}
      onPointerLeave={e=>{if(e.pointerType==='mouse')focus(null)}}
      onKeyDown={e=>{
        const target=({ArrowRight:index+1,ArrowUp:index+1,ArrowLeft:index-1,ArrowDown:index-1,Home:0,End:series.length-1} as Record<string,number>)[e.key];
        if(target!==undefined){e.preventDefault();focus(Math.max(0,Math.min(series.length-1,target)))}
      }}>
      <svg viewBox="0 0 300 92" preserveAspectRatio="none" aria-hidden="true">
        <defs><linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
          <stop stopColor="var(--lime)" stopOpacity=".32"/><stop offset="1" stopColor="var(--lime)" stopOpacity="0"/>
        </linearGradient></defs>
        <path d="M6 9H294M6 46H294M6 83H294" stroke="#ffffff42" strokeDasharray="3 4"/>
        {segments.map(run=>{
          const path='M'+run.map(p=>x(p)+' '+y(p)).join('L');
          return <g key={run[0].at}>
            <path d={path+'V92 H'+x(run[0])+'Z'} fill={'url(#'+gradient+')'}/>
            {run.length===1?<circle cx={x(run[0])} cy={y(run[0])} r={2} fill="var(--lime)"/>:
              <path d={path} stroke="var(--lime)" strokeWidth={2.5} fill="none" strokeLinecap="round" strokeLinejoin="round"/>}
          </g>;
        })}
        <path d={'M'+x(selected)+' 2V90'} stroke="white" strokeDasharray="3 3" opacity=".7"/>
      </svg>
      <i style={{left:x(selected)/3+'%',top:y(selected)/.92+'%'}}/>
    </div>
      <div className="se-scale" aria-hidden="true">{max===min?<span>{axis(max)}</span>:<>
        <span>{axis(max)}</span><span>{axis((max+min)/2)}</span><span>{axis(min)}</span>
      </>}</div>
      <div className="se-dates"><span>{date(first*day)}</span><span>{date((first+Math.floor(period/2))*day)}</span><span>{date(asOf)}</span></div>
    </div>:<div className="se-no-data">{isPending?<PageSkeleton kind="chart"/>:<button onClick={()=>void refetch()}>{tr('이력 없음','History unavailable','履歴なし','Chưa có dữ liệu')} · {t('common.retry')}</button>}</div>}
    <div className="se-foot">
      <span><UsersRound size={14}/>{tr('예치자','Depositors','預入者','Người gửi')} {tvl?.count==null?'—':F.int(tvl.count)}</span>
      <span>{selected?date(selected.at)+' '+new Date(selected.at).toISOString().slice(11,16)+' UTC':'UTC'}</span>
    </div>
    </div></section>
  </details>;
}
