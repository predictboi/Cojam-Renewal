import { api, queryClient } from '../api';
import { call } from '../api/client';
import { mockChain, DESIGN } from '../api/mock';
import { account, post } from '../api/mock/extraClient';
import { QA_ROUND } from '../api/mock/qaRound';
import { CONFIG } from '../config';
import { missionState, type MissionState, type VisitKind } from '../../../shared/src/missions.ts';

type DemoLedger = { claims: Record<string,number>; visits: Record<string,VisitKind[]>; completed: Record<string,boolean> };
function ledger(wallet:string) {
  const key='cjp.missions.v15.'+wallet.toLowerCase();
  const data:DemoLedger=JSON.parse(localStorage.getItem(key) || '{"claims":{},"visits":{},"completed":{}}');
  return {data,save:()=>localStorage.setItem(key,JSON.stringify(data))};
}

// The demo has only six days of chain history. Keep observed completions for the longer streaks.
async function demo(wallet:string, key?:string) {
  const results=await api.results();
  const chain=mockChain();
  const {data,save}=ledger(wallet);
  const hits=new Map<number,number>();
  for(const d of results.days) if(d.dayId<chain.day) {
    data.completed[d.dayId]??=d.completed;
    hits.set(d.dayId,d.rows.filter(r=>r.outcome==='hit').length);
  }
  Object.assign(data.completed,chain.past,{[chain.day]:chain.paid});
  const history=Object.entries(data.completed).map(([id,completed])=>({dayId:Number(id),completed,hits:hits.get(Number(id))??0}));
  const state=()=>missionState(chain.day,history,data.visits[chain.day]??[],data.claims);
  if(key) {
    const task=state().tasks.find(t=>t.key===key);
    if(!task || task.progress<task.goal) throw new Error('Mission unavailable');
    data.claims[key]??=task.reward;
  }
  save();
  return state();
}

export const loadMissions=(wallet:string)=>QA_ROUND ? post<MissionState>(account(),{action:'missions'}) : CONFIG.mockApi ? demo(wallet) : call<MissionState>('GET','/v1/missions');
export const claimMission=(wallet:string,key:string)=>QA_ROUND ? post<MissionState>(account(),{action:'missionClaim',key}) : CONFIG.mockApi ? demo(wallet,key) : call<MissionState>('POST','/v1/missions/claim',{key});

async function record(kind:VisitKind) {
  if(QA_ROUND) await post(account(),{action:'missionVisit',kind});
  else if(CONFIG.mockApi) {
    const {data,save}=ledger(DESIGN.user.address);
    const visits=data.visits[mockChain().day]??=[];
    if(!visits.includes(kind)) visits.push(kind);
    save();
  } else await call('POST','/v1/missions/visit',{kind});
  await queryClient.invalidateQueries({queryKey:['missions']});
}

// A failed visit must never block reading the results or fabricate award eligibility.
export function markVisit(kind: VisitKind) {
  return record(kind).then(()=>true,()=>false);
}
