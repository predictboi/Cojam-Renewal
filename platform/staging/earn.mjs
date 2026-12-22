// Staging only. Integers are micro-USDT or whole demo yen. No signing, RPC or CT/P credits.
export const vault='eip155:8217:0x2e4e573d86c70688cd97d76bc5ddc1bb265bf5d6';
const year=365*86400000, cooldown=60000;
const check=(ok,code=400)=>{if(!ok)throw Object.assign(Error('wallet_rejected'),{code})};
let quote,expires=0,loading;
export function readApy(body,now){
  const row=body?.data?.[0],rate=Number(row?.apy),at=Date.parse(row?.at);
  check(body?.meta?.scope?.vaults?.[0]===vault && row?.quality?.status==='complete' &&
    typeof row.apy==='string' && row.apy.trim() && Number.isFinite(rate) && rate>=0 && rate<=1 &&
    Math.abs(now-at)<86400000,503);
  return {rate,at};
}
export async function earnQuote(){
  if(Date.now()<expires)return quote;
  if(!loading)loading=(async()=>{
    try{
      const res=await fetch('https://api.superearn.io/v1/apy?vault='+encodeURIComponent(vault),{redirect:'error',signal:AbortSignal.timeout(6000)});
      check(res.ok,503);
      quote=readApy(await res.json(),Date.now());
      expires=Date.now()+300000;
    }catch{quote=null;expires=Date.now()+30000}
    finally{loading=null}
    return quote;
  })();
  return loading;
}
// A redemption exits the position immediately. Claiming it later is not another exit.
const snapshotSql=`
  INSERT INTO qa_earn_snapshots(player,revision,updated,invested,rate,earned)
  SELECT a.player,a.revision,a.updated,a.invested,a.rate,
    a.invested+SUM(CASE WHEN e.kind='earnRedeem' THEN e.amount ELSE -e.amount END)
  FROM qa_assets a JOIN qa_asset_events e ON a.player=e.player
  WHERE e.kind IN ('earnDeposit','earnRedeem')`;

export function migrateEarn(db){
  db.exec(`
    CREATE TABLE IF NOT EXISTS qa_assets(
      player TEXT PRIMARY KEY, usdt INTEGER NOT NULL DEFAULT 1000000000, jpyc INTEGER NOT NULL DEFAULT 100000,
      invested INTEGER NOT NULL DEFAULT 0, rate REAL NOT NULL DEFAULT 0, updated INTEGER NOT NULL DEFAULT 0,
      revision INTEGER NOT NULL DEFAULT 0, CHECK(usdt>=0 AND jpyc>=0 AND invested>=0));
    CREATE TABLE IF NOT EXISTS qa_asset_events(
      player TEXT, id TEXT, kind TEXT, asset TEXT, amount INTEGER, recipient TEXT, at INTEGER,
      ready INTEGER, claimed INTEGER, PRIMARY KEY(player,id));
    CREATE INDEX IF NOT EXISTS qa_asset_activity ON qa_asset_events(player,at);
    CREATE TABLE IF NOT EXISTS qa_earn_snapshots(
      player TEXT, revision INTEGER, updated INTEGER NOT NULL, invested INTEGER NOT NULL,
      rate REAL NOT NULL, earned INTEGER NOT NULL, PRIMARY KEY(player,revision));
    -- Older accounts only retain the last applied APY and position.
    ${snapshotSql} AND NOT EXISTS(SELECT 1 FROM qa_earn_snapshots s WHERE s.player=a.player)
      GROUP BY a.player;
  `);
}
function positionAt(row,now){
  return row.invested*Math.exp(Math.log1p(row.rate)*Math.max(0,now-row.updated)/year);
}
function valueAt(row,now){
  return Math.floor(positionAt(row,now));
}
const day=86400000,kst=9*3600000;
function earnings(db,user,now){
  const snapshots=db.prepare('SELECT updated,invested,rate,earned FROM qa_earn_snapshots WHERE player=? ORDER BY revision DESC').all(user);
  const first=snapshots.at(-1);
  const start=first?.earned?db.prepare("SELECT MIN(at) AS at FROM qa_asset_events WHERE player=? AND kind='earnDeposit'").get(user).at:first?.updated;
  function accrued(at){
    if(!first||at<=start)return 0;
    const s=snapshots.find(s=>s.updated<=at);
    // Do not apply today's rate to a period whose original rate was never stored.
    if(!s)return first.earned===0?0:null;
    return s.earned+valueAt(s,at)-s.invested;
  }
  const total=accrued(now);
  function delta(from,to){
    const a=accrued(from),b=accrued(to);
    return a==null||b==null?null:b-a;
  }
  const local=new Date(now+kst);
  const today=Math.floor((now+kst)/day)*day-kst;
  const monday=today-((local.getUTCDay()+6)%7)*day;
  const series=boundary=>Array.from({length:12},(_,i)=>{
    const from=boundary(i-11);
    return {from,amount:delta(from,i===11?now:boundary(i-10))};
  });
  return {total,last7:delta(now-7*day,now),
    day:series(i=>today+i*day),week:series(i=>monday+i*7*day),
    month:series(i=>Date.UTC(local.getUTCFullYear(),local.getUTCMonth()+i,1)-kst)};
}
// Called inside the same transaction for the available balance, vault and receipts.
export function earn(db,user,input,now,apy){
  const {action,requestId:id,amount,asset,recipient=null}=input;
  const row=db.prepare('SELECT * FROM qa_assets WHERE player=?').get(user) ??
    {usdt:1000000000,jpyc:100000,invested:0,updated:now,rate:0,revision:0};
  const current=valueAt(row,now);
  if(action!=='assets'){
    check(['earnDeposit','earnRedeem','earnClaim','assetSend'].includes(action));
    check(typeof id==='string'&&/^[a-zA-Z0-9-]{16,64}$/.test(id));
    check(asset==='USDT'||(action==='assetSend'&&asset==='JPYC'));
    check(Number.isSafeInteger(amount)&&amount>0);
    if(action==='assetSend')check(typeof recipient==='string'&&/^0x[0-9a-fA-F]{40}$/.test(recipient)&&!/^0x0{40}$/.test(recipient));
    else check(recipient===null);
    const previous=db.prepare('SELECT * FROM qa_asset_events WHERE player=? AND id=?').get(user,id);
    if(previous){
      check(previous.kind===action&&(previous.amount===amount||(action==='earnRedeem'&&input.all===true&&previous.amount>=amount))&&previous.asset===asset&&previous.recipient===recipient,409);
    }else{
      check(input.revision===row.revision,409);
      const booked=action==='earnRedeem'&&input.all===true?current:amount;
      if(action==='earnClaim'){
        const claimed=db.prepare('UPDATE qa_asset_events SET claimed=? WHERE player=? AND kind=? AND ready<=? AND claimed IS NULL RETURNING amount')
          .all(now,user,'earnRedeem',now);
        check(claimed.length>0&&claimed.reduce((n,e)=>n+e.amount,0)===amount,409);
        row.usdt+=amount;
      }else if(action==='assetSend'){
        const key=asset.toLowerCase();
        check(row[key]>=amount,409);
        row[key]-=amount;
      }else{
        const deposit=action==='earnDeposit';
        if(deposit){
          check(apy&&apy.rate===input.rate,409);
          check(amount<=row.usdt,409);
          row.usdt-=amount;
          row.rate=apy.rate;
        }else check(amount<=current,409);
        row.invested=current+(deposit?amount:-booked);
        row.updated=now;
      }
      db.prepare('INSERT OR REPLACE INTO qa_assets(player,usdt,jpyc,invested,rate,updated,revision) VALUES(?,?,?,?,?,?,?)')
        .run(user,row.usdt,row.jpyc,row.invested,row.rate,row.updated,++row.revision);
      db.prepare('INSERT INTO qa_asset_events VALUES(?,?,?,?,?,?,?,?,NULL)')
        .run(user,id,action,asset,booked,recipient,now,action==='earnRedeem'?now+cooldown:null);
      if(action==='earnDeposit'||action==='earnRedeem'){
        db.prepare(snapshotSql+' AND a.player=? GROUP BY a.player').run(user);
      }
    }
  }
  const history=db.prepare('SELECT id,kind,asset,amount,recipient,at FROM qa_asset_events WHERE player=? ORDER BY at DESC,rowid DESC LIMIT 30').all(user);
  const pending=db.prepare("SELECT ready,amount FROM qa_asset_events WHERE player=? AND kind='earnRedeem' AND claimed IS NULL ORDER BY ready").all(user);
  // The display can interpolate between reads. Never book or redeem a fraction of a micro-USDT.
  const position=positionAt(row,now),invested=Math.floor(position);
  return {usdt:row.usdt,jpyc:row.jpyc,invested,rate:row.rate,revision:row.revision,now,history,pending,
    earnings:{...earnings(db,user,now),microFraction:position-invested}};
}
