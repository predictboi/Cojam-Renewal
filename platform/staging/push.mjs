// Device opt-in is separate from in-app alerts. Read only committed predictions
// and journal rows. Delivery, including retries, never mutates the ledger.
import {createHash,ECDH} from 'node:crypto';
import webpush from 'web-push';

const MIN=60000, DAY=1440*MIN;
const kinds=['daily','reminder','results','extra','flash','friends'];
const copy={
  ko:['오늘의 예측 5문제가 공개됐어요.','곧 오늘의 예측이 마감돼요. 남은 문제를 풀어 보세요.','예측 결과와 포인트 내역을 확인하세요.','추가 예측에 새 문제가 나왔어요.','플래시 예측을 맞혔어요!','가입한 친구와 초대 보너스를 확인해 보세요.'],
  en:['Today’s 5 questions are ready.','There’s still time to finish today’s picks.','Check your prediction results and points.','New questions are available in Extra predictions.','You got your Flash prediction right!','See who joined and check your invite bonuses.'],
  ja:['今日の予想5問が公開されました','締切が近づいています。残りの予想をチェックしましょう。','予想結果とポイントを確認しましょう。','追加予想が公開されました','フラッシュ予想が的中しました！','友達の登録と招待ボーナスを確認しましょう。'],
  vi:['Đã mở 5 dự đoán hôm nay','Sắp hết giờ. Hãy hoàn tất dự đoán hôm nay.','Xem kết quả dự đoán và điểm của bạn.','Có dự đoán bổ sung mới','Bạn đã thắng Flash!','Xem bạn bè đã đăng ký và thưởng giới thiệu.']
};
function check(ok,code=400){if(!ok)throw Object.assign(Error('push rejected'),{code})}
function device(sub){
  check(typeof sub?.endpoint==='string'&&sub.endpoint.length<=2048&&/^https:\/\/[a-z0-9.-]+\/[a-zA-Z0-9._~:/%=-]+$/.test(sub.endpoint));
  const {hostname,pathname}=new URL(sub.endpoint);
  check((hostname==='fcm.googleapis.com'&&/^\/(fcm\/send|wp)\/.+/.test(pathname))||
    (hostname==='updates.push.services.mozilla.com'&&pathname.startsWith('/wpush/'))||
    hostname==='web.push.apple.com'||hostname.endsWith('.notify.windows.com'));
  const {p256dh,auth}=sub.keys??{};
  check(typeof p256dh==='string'&&/^[\w-]{87}$/.test(p256dh)&&Buffer.from(p256dh,'base64url')[0]===4&&
    typeof auth==='string'&&/^[\w-]{22}$/.test(auth));
  const key=Buffer.from(p256dh,'base64url');
  check(key.toString('base64url')===p256dh&&Buffer.from(auth,'base64url').toString('base64url')===auth);
  ECDH.convertKey(key,'prime256v1'); // Reject invalid device keys before scheduling a delivery.
  const subscription=JSON.stringify({endpoint:sub.endpoint,keys:{p256dh,auth}});
  return {id:createHash('sha256').update(subscription).digest('hex'),subscription};
}
const formatters=new Map();
function clock(zone){
  if(!formatters.has(zone))formatters.set(zone,new Intl.DateTimeFormat('en-GB',{timeZone:zone,hourCycle:'h23',hour:'2-digit',minute:'2-digit'}));
  return formatters.get(zone);
}
function validate(p){
  const time=v=>typeof v==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(v);
  check(p&&kinds.every(k=>typeof p[k]==='boolean')&&typeof p.quiet==='boolean'&&
    time(p.start)&&time(p.end)&&p.start!==p.end&&typeof p.zone==='string'&&p.zone.length<=64&&
    typeof p.lang==='string'&&Object.hasOwn(copy,p.lang));
  clock(p.zone);
}
// Milliseconds left until quiet time. Re-evaluate local wall time on every tick.
export function remaining(p,now){
  if(!p.quiet)return DAY;
  const minutes=v=>Number(v.slice(0,2))*60+Number(v.slice(3));
  const m=minutes(clock(p.zone).format(now)),start=minutes(p.start),end=minutes(p.end);
  if(start<end?m>=start&&m<end:m>=start||m<end)return 0;
  return ((start-m+1440)%1440)*MIN-now%MIN;
}

export function createPush(db,rounds,{send=webpush.sendNotification.bind(webpush),now=Date.now}={}){
  if(!db.postgres)db.exec(`
    CREATE TABLE IF NOT EXISTS push_config(id INTEGER PRIMARY KEY, pair TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS push_devices(
      id TEXT PRIMARY KEY, player TEXT NOT NULL, subscription TEXT NOT NULL,
      prefs TEXT NOT NULL, cursors TEXT NOT NULL, retry INTEGER DEFAULT 0, failures INTEGER DEFAULT 0);
    CREATE INDEX IF NOT EXISTS push_owner ON push_devices(player);
    CREATE INDEX IF NOT EXISTS push_results ON daily_market_settlement(settled);
    CREATE INDEX IF NOT EXISTS push_published ON questions(published);
    CREATE INDEX IF NOT EXISTS push_answered ON questions(answered);
  `);
  if(!db.prepare('SELECT 1 FROM push_config WHERE id=1').get())
    db.prepare('INSERT OR IGNORE INTO push_config VALUES(1,?)').run(JSON.stringify(webpush.generateVAPIDKeys()));
  const pair=JSON.parse(db.prepare('SELECT pair FROM push_config WHERE id=1').get().pair);
  const lookup=db.prepare('SELECT * FROM push_devices WHERE id=?');
  const drop=db.prepare('DELETE FROM push_devices WHERE id=? AND player=?');
  function request(player,{action,subscription:sub,prefs,lang,zone}){
    const base={publicKey:pair.publicKey,prefs:null};
    if(action==='pushState'&&!sub)return base;
    const {id,subscription}=device(sub);
    const row=lookup.get(id);
    if(action==='pushState')return {...base,prefs:row?.player===player?JSON.parse(row.prefs):null,otherOwner:!!row&&row.player!==player};
    check(!row||row.player===player,409);
    if(action==='pushRemove'){drop.run(id,player);return base}
    if(action==='pushLocale'){
      check(row,404);
      const updated={...JSON.parse(row.prefs),lang,zone};
      validate(updated);
      db.prepare('UPDATE push_devices SET prefs=? WHERE id=?').run(JSON.stringify(updated),id);
      return {...base,prefs:updated};
    }
    check(action==='pushSave');
    validate(prefs);
    prefs=Object.fromEntries([...kinds,'quiet','start','end','lang','zone'].map(k=>[k,prefs[k]]));
    if(!row)check(db.prepare('SELECT count(*) n FROM push_devices WHERE player=?').get(player).n<8,429);
    const old=row&&JSON.parse(row.prefs), cursors=row?JSON.parse(row.cursors):{};
    for(const k of kinds)if(!old?.[k]||!prefs[k])cursors[k]=now()+1;
    db.prepare(`INSERT INTO push_devices(id,player,subscription,prefs,cursors) VALUES(?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET prefs=excluded.prefs,cursors=excluded.cursors`)
      .run(id,player,subscription,JSON.stringify(prefs),JSON.stringify(cursors));
    return {...base,prefs};
  }
  const picks=db.prepare("SELECT count(*) n FROM picks WHERE player=? AND id BETWEEN ?||'#0' AND ?||'#4'");
  const extra=db.prepare(`SELECT 1 FROM questions q WHERE published BETWEEN ? AND ? AND closes>? AND answer IS NULL
    AND NOT EXISTS(SELECT 1 FROM picks WHERE player=? AND id=q.id) LIMIT 1`);
  const results=db.prepare(`SELECT coalesce(sum(amount),0) points,count(*) n FROM (
    SELECT c.amount FROM daily_market_settlement s JOIN picks p ON p.id=s.round||'#'||s.slot
      LEFT JOIN credits c ON c.player=p.player AND c.id='hit/'||p.id
      WHERE p.player=?1 AND s.settled BETWEEN ?2 AND ?3 AND s.round GLOB 'world-????-??-??'
    UNION ALL SELECT c.amount FROM questions q JOIN picks p ON p.id=q.id
      LEFT JOIN credits c ON c.player=p.player AND c.id=p.id
      WHERE p.player=?1 AND q.answered BETWEEN ?2 AND ?3
    UNION ALL SELECT amount FROM credits WHERE player=?1 AND at BETWEEN ?2 AND ?3 AND id GLOB 'complete/*')`);
  const flash=db.prepare(`SELECT sum(f.net) points,count(*) n FROM credits c JOIN flash_rounds f ON f.id=substr(c.id,14) AND f.player=c.player
    WHERE c.player=? AND c.at BETWEEN ? AND ? AND c.id GLOB 'flash/payout/*' AND json_extract(f.body,'$.status')='WON'`);
  const friends=db.prepare(`SELECT sum(amount) points,count(*) n FROM (
    SELECT amount FROM credits WHERE player=? AND at BETWEEN ? AND ? AND id GLOB 'ref/*'
    UNION ALL SELECT 0 FROM participants WHERE inviter=? AND linked BETWEEN ? AND ?)`);
  function pending(k,user,since,t,p,r){
    if(k==='daily'||k==='reminder'){
      if(!r||picks.get(user,r.id,r.id).n>=5)return;
      const open=Date.parse(r.openedAt),close=Date.parse(r.closesAt),at=close-60*MIN;
      if(!(open<=t&&t<close))return;
      if(k==='daily')return open>=since&&t<at?{expires:at}:null;
      // If the one-hour reminder would be silenced, give a five-minute heads-up.
      const early=t<at&&remaining(p,at)===0&&remaining(p,t)<=5*MIN;
      return at>=since&&(t>=at||early)?{expires:close,cursor:at+1}:null;
    }
    if(k==='extra')return extra.get(since,t,t,user);
    const event=k==='results'?results.get({'1':user,'2':since,'3':t}):
      k==='flash'?flash.get(user,since,t):friends.get(user,since,t,user,since,t);
    return event.n?event:null;
  }
  async function processDevice(id,r){
    for(const k of kinds){
      const row=lookup.get(id),t=now();
      if(!row||row.retry>t)return;
      const p=JSON.parse(row.prefs),cursors=JSON.parse(row.cursors),left=remaining(p,t);
      if(left<1000)return;
      if(!p[k])continue;
      const event=pending(k,row.player,Math.max(t-DAY,cursors[k]),t,p,r);
      if(!event)continue;
      const ttl=Math.floor(Math.min(5*MIN,left,(event.expires??Infinity)-t)/1000);
      if(ttl<1)continue;
      const body=copy[p.lang][kinds.indexOf(k)]+(event.points>0?'  +'+event.points+'P':'');
      try{
        const subscription=JSON.parse(row.subscription);
        // Recheck previously saved destinations against the current provider policy.
        check(device(subscription).id===id);
        await send(subscription,JSON.stringify({kind:k,body}),{
          TTL:ttl,timeout:8000,vapidDetails:{...pair,subject:'https://cojam-daily-qa-6h.onrender.com'}
        });
      }catch(e){
        if([404,410].includes(e.statusCode))drop.run(id,row.player);
        else db.prepare('UPDATE push_devices SET retry=?,failures=failures+1 WHERE id=? AND player=?')
          .run(t+Math.min(3600000,30000*2**Math.min(7,row.failures)),id,row.player);
        return;
      }
      // Re-read after network I/O so concurrent preference changes are preserved.
      const current=lookup.get(id);
      if(current?.player!==row.player)return;
      const next=JSON.parse(current.cursors);
      next[k]=Math.max(next[k],t+1,event.cursor??0);
      db.prepare('UPDATE push_devices SET cursors=?,retry=0,failures=0 WHERE id=?').run(JSON.stringify(next),id);
    }
  }
  let busy=false;
  async function tick(){
    if(busy)return;
    busy=true;
    try{
      const ids=db.prepare('SELECT id FROM push_devices WHERE retry<=?').all(now());
      if(!ids.length)return;
      const r=rounds().find(v=>v.kind==='daily'&&v.status==='open'&&/^world-\d{4}-\d\d-\d\d$/.test(v.id));
      async function worker(){
        while(ids.length){
          try{await processDevice(ids.pop().id,r)}catch{console.error('COJAM_PUSH delivery unavailable')}
        }
      }
      await Promise.all(Array.from({length:Math.min(ids.length,8)},worker));
    }finally{busy=false}
  }
  return {request,tick};
}
