import json,sys,time,concurrent.futures,datetime as dt
from urllib.request import urlopen,Request
from pathlib import Path
from decimal import Decimal
root=Path(__file__).resolve().parent
(root/"evidence").mkdir(exist_ok=True)
stamp=lambda s:int(dt.datetime.fromisoformat(s.replace('Z','+00:00')).timestamp()*1000)
opened='2026-12-17T21:16:51Z'
closed='2026-12-18T03:16:51Z'
resolve='2026-12-18T03:18:00Z'
coins='BTC ETH SOL XRP DOGE'.split()
def get(url):
 with urlopen(Request(url,headers={'User-Agent':'COJAM-staging/1.0 (public price verification)'}),timeout=12) as f:return json.load(f)
def candle(symbol,t):
 if time.time()*1000 < t+60000:raise ValueError('candle not closed')
 p=get(f'https://data-api.binance.vision/api/v3/klines?symbol={symbol}USDT&interval=1m&startTime={t}&endTime={t+59999}&limit=1')[0]
 assert p[0]==t and p[6]==t+59999 and Decimal(p[4])>0 and int(p[8])>0
 try:
  q=get(f'https://www.okx.com/api/v5/market/history-candles?instId={symbol}-USDT&bar=1m&after={t+60000}&limit=1')['data'][0]
  assert int(q[0])==t and q[8]=='1' and Decimal(q[4])>0
 except Exception:
  q=None
 return dict(symbol=symbol,minute=t,binance=p,okx=q)
def run(final):
 target=stamp(resolve)-60000 if final else (stamp(opened)//60000-1)*60000
 if final and time.time()*1000<stamp(resolve):raise SystemExit('Too early for final prices.')
 with concurrent.futures.ThreadPoolExecutor(5) as ex:src=list(ex.map(lambda symbol:candle(symbol,target),coins))
 dest=root/'evidence'/('final.json' if final else 'baseline.json')
 dest.write_text(json.dumps(src,indent=2))
 if not final:
  r=dict(openedAt=opened,closesAt=closed,resolvesAt=resolve,source='Binance',quote='USDT',markets=[dict(symbol=s['symbol'],threshold=float(s['binance'][4]),price=None) for s in src])
 else:
  r=json.loads((root/'round.json').read_text())
  for m,s in zip(r['markets'],src):
   assert m['symbol']==s['symbol']
   a=Decimal(s['binance'][4])
   b=Decimal(s['okx'][4]) if s['okx'] else None
   if not b or abs(a-b)/a>Decimal('.005'):raise SystemExit('Crosscheck pending: '+m['symbol'])
   m['price']=float(a)
   m['outcome']=2 if a>Decimal(str(m['threshold'])) else 1
 tmp=root/'round.tmp';tmp.write_text(json.dumps(r,indent=2,ensure_ascii=False));tmp.replace(root/'round.json')
 print([(m['symbol'],m['threshold'],m['price']) for m in r['markets']])
if __name__=='__main__':run('--resolve' in sys.argv)
