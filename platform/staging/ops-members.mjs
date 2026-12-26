// Only the public P-code of a verified participant is searchable. It is never
// accepted as proof of identity. Each state transition is its own audit entry.
import {createHash} from 'node:crypto';
import {participant} from './activity.mjs';
import {guard,role} from './controls.mjs';
import {totals} from './ledger.mjs';

const verified=user=>typeof user==='string'&&/^privy:[a-f0-9]{64}$/.test(user);
const latest=db=>db.prepare('SELECT * FROM ops_member_events WHERE ref=? ORDER BY revision DESC LIMIT 1');
const gates=new WeakMap();
export function migrateMembers(db){
  if(!db.postgres)db.exec(`CREATE TABLE IF NOT EXISTS ops_member_events(
    ref TEXT NOT NULL, revision INTEGER NOT NULL, at INTEGER NOT NULL, ends INTEGER NOT NULL,
    kind TEXT NOT NULL CHECK(kind IN ('restrict','lift','submit','accept','deny')),
    actor TEXT NOT NULL, note TEXT NOT NULL, PRIMARY KEY(ref,revision));
    CREATE INDEX IF NOT EXISTS ops_pending_appeals ON ops_member_events(at) WHERE kind='submit';
    CREATE INDEX IF NOT EXISTS ops_member_credits ON credits(player,at);`);
  gates.set(db,db.prepare(`SELECT ends FROM ops_member_events WHERE ref=(SELECT code FROM participants WHERE player=?)
    ORDER BY revision DESC LIMIT 1`));
}
export function participationAllowed(db,user,now=Date.now()){
  return !verified(user)||(gates.get(db).get(user)?.ends??0)<=now;
}
export function ensureParticipation(db,user,now=Date.now()){
  guard(participationAllowed(db,user,now),403);
}
function message(note){
  guard(typeof note==='string');
  const text=note.normalize('NFKC').trim().replace(/\r?\n/g,' ');
  guard(text.length>=4&&text.length<=240&&/[\p{L}]/u.test(text)&&
    !/[<>@\p{Cc}\p{Cf}]|https?:|www\.|privy:|0x[0-9a-f]{8}|[a-z0-9_-]{24}|(?:\d[ .()-]*){9}/iu.test(text),422);
  return text;
}
function status(db,ref,now){
  const last=latest(db).get(ref);
  if(!last)return {ref,now,active:false,revision:0};
  const {ends,kind,revision}=last;
  const reason=db.prepare("SELECT note FROM ops_member_events WHERE ref=? AND kind='restrict' ORDER BY revision DESC LIMIT 1").get(ref).note;
  return {ref,now,active:ends>now,ends,kind,revision,reason,
    response:['accept','deny','lift'].includes(kind)?last.note:undefined};
}
// A tied timestamp is common in multi-market orders. Keep a keyset cursor,
// never a ledger id (which may contain a third-party tag or a request id).
const labels=new Map([
  ['complete','데일리 완료'],['hit','데일리 적중'],['ref','친구 초대'],['welcome','가입 보너스'],
  ['convert','포인트 전환'],['flash/stake','플래시 참여'],['flash/payout','플래시 적중'],['flash/refund','플래시 환불']
]);
function ledgerKind(id){
  if(/^x\d+$/.test(id))return '추가 예측 적중';
  const parts=id.split('/');
  return labels.get(parts[0]==='flash'?parts.slice(0,2).join('/'):parts[0])??'기타';
}
function details(db,target,now,access,before){
  const {code:ref,player,registered}=target;
  const cursor=before===undefined?[Number.MAX_SAFE_INTEGER,Number.MAX_SAFE_INTEGER]:before;
  guard(Array.isArray(cursor)&&cursor.length===2&&cursor.every(v=>Number.isSafeInteger(v)&&v>0));
  const rows=db.prepare(`SELECT rowid,id,amount,at FROM credits WHERE player=? AND (at,rowid)<(?,?)
    ORDER BY at DESC,rowid DESC LIMIT 21`).all(player,...cursor);
  const next=rows.length>20?[rows[19].at,rows[19].rowid]:null;
  const entries=rows.slice(0,20).map(({id,amount,at})=>({kind:ledgerKind(id),amount,at}));
  const history=db.prepare(`SELECT revision,at,ends,kind,actor,CASE WHEN kind='submit' AND ?=0 THEN NULL ELSE note END AS note
    FROM ops_member_events WHERE ref=? ORDER BY revision DESC LIMIT 20`).all(+(access==='owner'),ref);
  return {...status(db,ref,now),registered,points:totals(db,player).points,entries,next,history};
}
function appeals(db){
  const rows=db.prepare(`SELECT a.ref,a.at,a.ends FROM ops_member_events a WHERE a.kind='submit'
    AND NOT EXISTS(SELECT 1 FROM ops_member_events b WHERE b.ref=a.ref AND b.revision>a.revision)
    ORDER BY a.at,a.ref LIMIT 51`).all();
  return {items:rows.slice(0,50),more:rows.length>50};
}

// Caller wraps writes in BEGIN IMMEDIATE like other account/ops mutations.
export function memberAction(db,user,input,now=Date.now(),env=process.env){
  guard(verified(user),403);
  const {action}=input;
  const self=action==='mySupport'||action==='submitAppeal';
  const access=role(user,env);
  guard(self||access,403);
  if(action==='opsAppeals')return appeals(db);
  let target;
  if(self)target=participant(db,user,now);
  else{
    guard(typeof input.ref==='string'&&/^P[A-F0-9]{7}$/.test(input.ref));
    target=db.prepare('SELECT player,code,registered FROM participants WHERE code=?').get(input.ref);
    guard(verified(target?.player),404);
  }
  const {code:ref}=target;
  if(action==='mySupport')return status(db,ref,now);
  const manageable=access==='owner'&&!role(target.player,env);
  if(action==='opsMember')return {...details(db,target,now,access,input.before),manageable};
  guard(self||manageable,403);
  const last=latest(db).get(ref);
  const revision=last?.revision??0;
  guard(input.revision===revision,409);
  let ends=last?.ends??0,kind;
  if(action==='submitAppeal'){
    guard(last?.kind==='restrict'&&ends>now,409);
    kind='submit';
  }else if(action==='opsRestrict'){
    guard([0,1,24,72,168].includes(input.hours));
    // Do not stack penalties or sidestep a pending appeal, even after expiry.
    guard(last?.kind!=='submit'&&(input.hours===0?ends>now:ends<=now),409);
    kind=input.hours?'restrict':'lift';
    ends=input.hours?now+input.hours*3600000:0;
  }else{
    guard(action==='opsReview'&&['accept','deny'].includes(input.decision));
    guard(last?.kind==='submit'&&input.appealId===revision,409);
    kind=input.decision;
    if(kind==='accept')ends=0;
  }
  const actor=self?'회원':createHash('sha256').update('audit/'+user).digest('hex').slice(0,10);
  db.prepare('INSERT INTO ops_member_events(ref,revision,at,ends,kind,actor,note) VALUES(?,?,?,?,?,?,?)')
    .run(ref,revision+1,now,ends,kind,actor,message(input.note));
  return self?status(db,ref,now):{...details(db,target,now,access),manageable};
}
