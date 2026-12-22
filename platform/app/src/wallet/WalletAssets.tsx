import {useState} from 'react';
import {Link} from 'react-router-dom';
import {Check,ChevronDown,ChevronRight,ArrowUpRight} from 'lucide-react';
import {sheet} from '../state/ui';
import {t,currentLang} from '../i18n';
import {F} from '../lib/fmt';
import {useAssets,qty,percent,type Asset} from './assetBook';
import './earn.css';

function Coin({asset}:{asset:Asset}){
  if(asset==='CT')return <img src="/assets/cojam-mark.svg" width="30" height="30" alt=""/>;
  return <span className="se-coin" data-coin={asset} aria-hidden="true">{asset==='USDT'?'₮':'¥'}</span>;
}

export function WalletAssets({ct,offline}:{ct:number;offline:boolean}){
  const {data,rate,tr,owner,book,retry}=useAssets();
  const storage='cojam.available.'+owner;
  const [asset,select]=useState<Asset>(()=>{
    const saved=localStorage.getItem(storage);
    return saved==='USDT'||saved==='JPYC'?saved:'CT';
  });
  const balance=(a:Asset)=>a==='CT'?F.dec(ct):!data?'—':qty(a==='USDT'?data.usdt:data.jpyc,a);
  const choose=()=>sheet.open(<div className="se-options">
    <h2>{tr('자산 선택','Select asset','資産を選択','Chọn tài sản')}</h2>
    {(['CT','USDT','JPYC'] as const).map(a=>
      <button key={a} type="button" aria-pressed={a===asset} onClick={()=>{
        select(a);sheet.close();localStorage.setItem(storage,a);
      }}><Coin asset={a}/><b>{a}</b><strong>{balance(a)}</strong>{a===asset&&<Check size={18}/>}</button>)}
  </div>);
  const ready=data?.pending.some(p=>p.ready<=data.now);
  const caption=ready?tr('수령 가능','Ready to claim','受取可能','Có thể nhận'):
    data?.invested?qty(data.invested)+' USDT':tr('USDT 예치','Deposit USDT','USDTを預ける','Gửi USDT');
  return <section className="msec se-wallet">
    <button id="available" type="button" aria-haspopup="dialog" onClick={choose}>
      <span>{t('w.avail')} <ChevronDown size={17} strokeWidth={2.8}/></span>
      {asset==='CT'?(currentLang()==='ko'&&<small>{F.krw(ct)}</small>):<small>Kaia · TEST</small>}
      <strong id={asset==='CT'?'ct-fig':'stable-fig'}>{balance(asset)} <small>{asset}</small></strong>
    </button>
    {book.isError&&<button className="btn" onClick={retry}>{t('common.retry')}</button>}
    {offline||(!data&&asset!=='CT')?<button className="btn" disabled>{t('w.withdraw')}</button>:
      <Link className="btn" id="wd" to={asset==='CT'?'/withdraw':'/wallet/send/'+asset}><ArrowUpRight size={18}/>{t('w.withdraw')}</Link>}
    <Link to="/wallet/earn" className="se-banner">
      <span><b>SUPEREARN</b><small>{caption}</small></span>
      <span className="se-apr"><small>APY</small><strong>{rate==null?'—':percent(rate)}</strong></span>
      <ChevronRight size={19}/>
    </Link>
  </section>;
}
