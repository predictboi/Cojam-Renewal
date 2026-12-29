import {PageSkeleton} from '../ui/PageSkeleton';
import {useState} from 'react';
import {Link} from 'react-router-dom';
import {ArrowLeftRight} from 'lucide-react';
import {t,currentLang} from '../i18n';
import {F} from '../lib/fmt';
import {useAssets,qty,percent,type Asset} from './assetBook';
import './earn.css';

export function WalletAssets({ct,offline}:{ct?:number;offline:boolean}){
  const {data,rate,tr,owner,book,retry}=useAssets();
  const storage='cojam.available.'+owner;
  const [asset,select]=useState<Asset>(()=>{
    const saved=localStorage.getItem(storage);
    return saved==='USDT'||saved==='JPYC'?saved:'CT';
  });
  if(ct===undefined)return <PageSkeleton kind="balance"/>;
  const balance=(a:Asset)=>a==='CT'?F.ctAmount(ct):!data?'—':qty(a==='USDT'?data.usdt:data.jpyc,a);
  const next=asset==='CT'?'USDT':asset==='USDT'?'JPYC':'CT';
  const choose=()=>{
    select(next);
    localStorage.setItem(storage,next);
  };
  const ready=data?.pending.some(p=>p.ready<=data.now);
  const caption=ready?tr('수령 가능','Ready to claim','受取可能','Có thể nhận'):
    data?.earnings?.total?<>{tr('누적 수익','Earned','累計収益','Lãi tích lũy')} <span>+{qty(data.earnings.total)} USDT</span></>:
    data?.invested?qty(data.invested)+'\u00a0USDT':tr('USDT 예치','Deposit USDT','USDTを預ける','Gửi USDT');
  return <section className="msec se-wallet">
    <button id="available" type="button" onClick={choose}>
      <span>{t('w.avail')} <ArrowLeftRight size={16} strokeWidth={2.5}/></span>
      {asset==='CT'?(currentLang()==='ko'&&<small>{F.krw(ct)}</small>):<small>Kaia</small>}
      <strong key={asset} id={asset==='CT'?'ct-fig':'stable-fig'}>{asset!=='CT' && !data && book.isPending ? <span className="skel" aria-label={t('common.loading')} style={{display:'inline-block',width:'4em',height:'0.8em'}}/> : balance(asset)} <small>{asset}</small></strong>
      <span className="sr-only">{tr('다음 자산','Next asset','次の資産','Tài sản tiếp theo')} {next}</span>
    </button>
    {book.isError&&<button className="btn" onClick={retry}>{t('common.retry')}</button>}
    {offline||(!data&&asset!=='CT')?<button className="btn" disabled>{t('w.withdraw')}</button>:
      <Link className="btn" id="wd" to={asset==='CT'?'/withdraw':'/wallet/send/'+asset}>{t('w.withdraw')}</Link>}
    <Link to="/wallet/earn" className="se-banner">
      <span><b>SUPEREARN</b><small>{caption}</small></span>
      <span className="se-apr"><small>APY</small><strong>{rate==null?'—':percent(rate)}</strong></span>
    </Link>
  </section>;
}
