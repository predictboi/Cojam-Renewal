import type {Mark} from '../share/score';

type Totals = {picks:number;hits:number;yes:number};
export type Bundle = {
  report:{
    today:string;
    picks:{day:string;hit:boolean;group:string;side:boolean;kind:'daily'|'extra'}[];
    days:{date:string;marks:Mark[]}[];
    instruments:{symbol:string;decided:number;hits:number;net:number;refunds:number}[];
    pending:number;
  };
  stats:{week:string;last:Totals;previous:Totals;daily:Totals;extra:Totals};
  enabled:boolean;minimum:number;analysis?:{pattern:string;practice:string};
};

const DAY=86400000;
export const rate=(hits:number,n:number)=>n?Math.round(hits*100/n)+'%':'—';
export const scoreText=(hits:number,n:number)=>n?hits+'/'+n+' · '+rate(hits,n):'—';
export function review(report:Bundle['report'],days:7|30){
  // KST calendar labels from the server are already dates. Never shift them to the device zone.
  const end=Date.parse(report.today);
  const start=end-(days-1)*DAY;
  const trend=Array.from({length:days},(_,i)=>({
    day:new Date(start+i*DAY).toISOString().slice(0,10),hits:0,count:0,
  }));
  // The API covers 30 days. Compare the two halves when viewing all 30 days.
  const span=days===7?7:15;
  const recent={hits:0,count:0},prior={hits:0,count:0};
  const map=new Map<string,{category:string;hits:number;count:number}>();
  let hits=0,count=0,run=0,best=0;
  for(const p of report.picks){
    const age=(end-Date.parse(p.day))/DAY;
    if(!Number.isInteger(age)||age<0||age>=2*span)continue;
    const period=age<span?recent:prior;
    period.count++;
    if(p.hit)period.hits++;
    if(age>=days)continue;
    const point=trend[days-1-age];
    point.count++;
    count++;
    const g=map.get(p.group)??{category:p.group,hits:0,count:0};
    if(p.hit){hits++;point.hits++;run++;g.hits++;best=Math.max(run,best)}
    else run=0;
    g.count++;
    map.set(p.group,g);
  }
  const groups=[...map.values()].sort((a,b)=>b.hits/b.count-a.hits/a.count||b.count-a.count);
  return {hits,count,run,best,groups,trend,recent,prior,strong:groups.find(g=>g.count>=3&&g.hits>0&&g.category!=='other')};
}
