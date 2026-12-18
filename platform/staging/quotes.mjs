// All endpoints are fixed. Model-generated URLs never reach fetch.
export const coins = ['BTC','ETH','SOL','XRP','DOGE'];
export const okxURL=(coin,t,market='history-candles')=>{
  if(!coins.includes(coin)||!Number.isSafeInteger(t)||t%60000)throw Error('invalid_market');
  return 'https://www.okx.com/api/v5/market/'+market+'?instId='+coin+'-USDT&bar=1m&after='+(t+60000)+'&limit=1';
};
export const decimal=s=>typeof s==='string' && /^(0|[1-9]\d{0,9})(\.\d{1,12})?$/.test(s) && Number(s)>0;
export const units=s=>{
  if(!decimal(s))throw Error('price_format');
  const [a,b='']=s.split('.');
  return BigInt(a+b.padEnd(12,'0'));
};
export function parseOKX(doc,t,now=Date.now()){
  if(doc.code!=='0')throw Error('okx_code_'+String(doc.code).replace(/\D/g,'').slice(0,9));
  const c=doc.data?.find(x=>x[0]===String(t));
  if(!c)throw Error('missing_minute');
  if(t+60000>now||c[8]!=='1')throw Error('unconfirmed');
  if(!c.slice(1,6).every(decimal)||units(c[4])<units(c[3])||units(c[4])>units(c[2]))throw Error('bad_candle');
  return c;
}
async function read(url){
  const response=await fetch(url,{redirect:'manual',signal:AbortSignal.timeout(8000),headers:{'User-Agent':'COJAM-staging/1.0 (public price verification)','Accept':'application/json'}});
  if(!response.ok)throw Error('http_'+response.status);
  try{return await response.json()} catch{throw Error('non_json')}
}
export function reason(e){
  return String(e.cause?.code||e.message||e.name).replace(/[^a-zA-Z0-9_-]/g,'_').slice(0,56);
}
export async function okx(coin,t){
  const failures=[];
  for(const route of ['history-candles','candles']){
    try{
      const url=okxURL(coin,t,route);
      const candle=parseOKX(await read(url),t);
      return {coin,t,route,candle,close:candle[4],url};
    }catch(e){failures.push(route+'_'+reason(e))}
  }
  throw Error(coin+'_'+failures.join('_'));
}
export async function basket(t){
  const values=[];
  for(const c of coins) values.push(await okx(c,t));
  return values;
}
export async function diagnose(){
  const t=1797563820000;
  const result={};
  for(const coin of coins){
    const urls={binance:'https://data-api.binance.vision/api/v3/klines?symbol='+coin+'USDT&interval=1m&startTime='+t+'&endTime='+(t+59999)+'&limit=1',okx:okxURL(coin,t)};
    const record={};
    for(const [name,url] of Object.entries(urls)){
      try{
        const j=await read(url);
        if(name==='binance'&&!(j[0]?.[0]===t&&j[0][6]===t+59999&&j[0][8]>0))throw Error('missing_minute');
        record[name]=name==='okx'?parseOKX(j,t)[4]:j[0][4];
      }catch(e){record[name]=reason(e)}
    }
    result[coin]=record;
  }
  try{result.recentOKX=(await okx('BTC',Math.floor(Date.now()/60000)*60000-120000)).route}catch(e){result.recentOKX=reason(e)}
  console.log('COJAM_PROBE '+JSON.stringify(result));
  return result;
}
