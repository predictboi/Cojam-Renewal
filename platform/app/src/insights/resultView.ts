import type {ResultRow} from '../api/types';

export function resultKind(row:ResultRow){
  if(row.outcome==='wait')return 'wait';
  if(row.outcome==='none'||row.outcome==='void')return 'other';
  if(row.answer&&row.choice)return row.answer===row.choice?'hit':'miss';
  if(row.outcome==='corr')return 'other';
  return row.outcome==='miss'?'miss':'hit';
}
export function evidenceLink(value?:string){
  if(!value)return;
  try{
    const url = new URL(value);
    if (url.protocol==='https:'&&!url.username&&!url.password) return url;
  } catch { /* Missing or invalid links never prevent showing a result. */ }
}

export function choiceTone(label:string) {
  const text=label.trim().toLowerCase();
  if(['예','네','yes','はい','có'].includes(text))return 'yes';
  if(['아니오','아니요','no','いいえ','không'].includes(text))return 'no';
  return 'neutral';
}
