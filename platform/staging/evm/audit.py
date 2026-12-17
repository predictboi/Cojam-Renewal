"""Independent public-evidence audit. Reads only local files, never touches a key or an RPC."""
from pathlib import Path
import argparse, hashlib, json, re
from decimal import Decimal
from datetime import datetime, timezone

base=Path(__file__).resolve().parent
def read(path):
    return json.loads((base/path).read_text(), parse_float=Decimal)

def need(condition,label):
    if not condition:
        raise ValueError(label)

def when(iso):
    return int(datetime.fromisoformat(iso.replace("Z","+00:00")).timestamp())

def audit(observed=False,replay=False):
    phase="observed" if observed else "synthetic"
    src=Path('replay') if replay else Path('.')
    raw=(base/'participants.json').read_bytes()
    ballots=read(src/'participants.json')
    votes=read(src/'votes.json')
    r=read('../round.json')
    report=read(src/(phase+'.json'))
    commitment=hashlib.sha256(raw).hexdigest()
    need(commitment==r['ballotHash'] and ballots==read('participants.json'),'ballot commitment')
    need(r['stagingOnly'] and votes['chainId']==report['chainId']==31337 and report['tag']==phase,'scope')
    need(report['contracts']==votes['contracts'] and report['mode']==('replay' if replay else 'watch'),'contracts')
    need(votes['source']==('local-address-replay' if replay else 'new-random-wallets'),'wallet mode')
    need(when(r['closesAt'])-when(r['openedAt'])==21600 and when(r['resolvesAt'])-when(r['closesAt'])==69,'timing')
    need(when(r['closesAt'])+votes['chainTimeOffsetSeconds']==votes['chainClosedAt'] and votes['lastVoteChainTime']<votes['chainClosedAt'],'voting window')
    need(all(v['closesAt']==votes['chainClosedAt'] and v['resolvesAt']==votes['chainClosedAt']+69 for v in votes['inputs']),'contract times')
    addresses=[b['address'] for b in ballots]
    need(len(ballots)==len(set(a.lower() for a in addresses))==30 and all(re.fullmatch('0x[0-9a-fA-F]{40}',a) for a in addresses),'wallet set')
    need(len(votes['votes'])==len(set((v['i'],v['j']) for v in votes['votes']))==150,'pick count')
    need(len(set(v['from'].lower() for v in votes['votes']))==30,'play keys')
    for v in votes['votes']:
        need(v['choice'] in [1,2] and 0<=v['i']<30 and 0<=v['j']<5 and v['choice']==ballots[v['i']]['choices'][v['j']],'pick')
    for i,b in enumerate(ballots):
        need(b['invitedBy']==(None if i<5 else addresses[i%5]),'referral graph')
        need(len({v['from'] for v in votes['votes'] if v['i']==i})==1,'play key mapping')
    for j,m in enumerate(r['markets']):
        need(m['votes']==[sum(b['choices'][j]==code for b in ballots) for code in (1,2)],'vote split')
    need(votes['totalPoints']==5750 and votes['welcomePoints']==2500 and votes['invitePoints']==250,'initial balance')
    outcomes=report['outcomes']
    if observed:
        need(when(report['initiatedAt'])>=when(r['resolvesAt']),'premature settlement')
        baseline=read('../evidence/baseline.json')
        final=read('../evidence/final.json')
        need(len(baseline)==len(final)==len(r['markets'])==5,'source count')
        for j,m in enumerate(r['markets']):
            need(m['symbol']==baseline[j]['symbol']==final[j]['symbol'],'symbol')
            for data,ts in [(baseline[j],(when(r['openedAt'])//60-1)*60000),(final[j],(when(r['resolvesAt'])-60)*1000)]:
                need(data['minute']==ts and data['binance'][0]==ts and data['binance'][6]==ts+59999 and data['binance'][8]>0,'candle timing and volume')
            need(Decimal(baseline[j]['binance'][4])==m['threshold'],'reference')
            a=Decimal(final[j]['binance'][4]); q=final[j]['okx']
            need(a>0 and q and int(q[0])==final[j]['minute'] and q[8]=='1' and abs(a-Decimal(q[4]))/a<=Decimal('.005'),'cross-check')
            need(a==m['price'] and outcomes[j]==m['outcome']==(2 if a>m['threshold'] else 1),'observed outcome')
    else:
        need(outcomes==[2,1,2,1,1],'fixture')
    hits=[sum(a==b for a,b in zip(v['choices'],outcomes)) for v in ballots]
    scores=[100+50*n for n in hits]
    referrals=[sum(scores[j]//10 for j,b in enumerate(ballots) if b['invitedBy']==a) for a in addresses]
    totals=[s+referrals[i]+100*(i>=5) for i,s in enumerate(scores)]
    need(len(report['accounts'])==30,'settlement count')
    for i,d in enumerate(report['accounts']):
        need(d['i']==i and d['address']==addresses[i] and d['hits']==hits[i] and d['ranked']==scores[i] and d['referralPoints']==referrals[i] and d['total']==totals[i],'individual balance')
    need(sum(totals)==report['totals']['points'] and sum(referrals)==report['totals']['referralPoints'],'aggregate')
    top=sorted(range(30),key=lambda i:(-scores[i],i))[:10]
    need([v['address'] for v in report['weekly']]==[addresses[i] for i in top],'ranking excludes welcome and referrals')
    need([v['ct'] for v in report['weekly']]==[3000,2000,1500,1000,700,500,400,300,300,300],'weekly')
    need(report['convert']['burnedPoints']==1000 and report['convert']['ct']==1,'conversion')
    stake=report['staking']
    interest=3000*10**18*1300*90//(10000*365)
    need(int(Decimal(stake['totalInterestCT'])*10**18)==interest,'stake formula')
    hashes=[votes['createdTx'],*votes['playBindings'],*[v['tx'] for v in votes['votes']],*report['resolutionTx'],report['settleTx'],report['airdropTx'],*report['transferTx'],report['convert']['tx'],stake['open'],stake['claim'],stake['withdrawal']]
    need(len(votes['playBindings'])==30 and len(report['transferTx'])==30 and len(hashes)==len(set(hashes)) and all(re.fullmatch('0x[0-9a-f]{64}',tx) for tx in hashes),'receipt references')
    need(all(report['supplyChecks'].values()),'conservation')
    return {'phase':phase,'mode':report['mode'],'verifiedAt':datetime.now(timezone.utc).isoformat(),'ballotHash':commitment,'verifiedLocalReport':True,'transactionReferences':len(hashes),'wallets':len(ballots),'answered':150,'invites':25,'pointsAfterPicks':5750,'settled':report['totals'],'weeklyDistributedCT':10000,'oneCTTransfers':30,'stakedCT':3000,'stakeInterestCT':stake['totalInterestCT'],'expectedRejections':sum(report['revertChecks'].values()),'distinctReasons':len(report['revertChecks'])}

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--observed',action='store_true')
    parser.add_argument('--replay',action='store_true')
    args=parser.parse_args()
    result=audit(args.observed,args.replay)
    target=base/('replay' if args.replay else '.')/('audit-'+result['phase']+'.json')
    target.write_text(json.dumps(result,indent=2)+'\n')
    print(target)
