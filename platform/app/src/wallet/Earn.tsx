import {PageSkeleton} from '../ui/PageSkeleton';
import {RecentRows} from '../ui/RecentRows';
import {Portfolio,YieldSummary} from './Earnings';
import {VaultChart,useVaultMetrics} from './VaultChart';
import {useState} from 'react';
import {Navigate,useParams} from 'react-router-dom';
import {ScanQrCode,Clock3} from 'lucide-react';
import {Shell} from '../ui/kit';
import {t} from '../i18n';
import {F} from '../lib/fmt';
import {sheet,toast} from '../state/ui';
import {useWallet,useConfig} from '../api';
import {qrRecipient,recipientError} from '../lib/recipient';
import {RecipientScanner} from '../screens/RecipientScanner';
import {useAssets,units,qty,inputValue,week,percent,type Stable} from './assetBook';

function Amount({asset,limit,raw,set,max,disabled}:{asset:Stable;limit:number;raw:string;set:(s:string)=>void;max:string;disabled:boolean}){
  return <div className="se-amount">
    <div><strong>{t('x.amount')}</strong><span>{t('w.avail')} <b>{qty(limit,asset)} {asset}</b></span></div>
    <div className="se-input">
      <input aria-label={t('x.amount')} inputMode={asset==='JPYC'?'numeric':'decimal'} placeholder="0" value={raw} disabled={disabled}
        onChange={e=>{const s=e.target.value;if((asset==='JPYC'?/^\d{0,9}$/:/^\d{0,9}([.,]\d{0,6})?$/).test(s))set(s)}}/>
      <b>{asset}</b><button type="button" disabled={disabled||!limit} onClick={()=>set(inputValue(limit,asset))}>{max}</button>
    </div>
  </div>;
}

function History({asset}:{asset?:Stable}){
  const {data,tr}=useAssets(false);
  const labels={earnDeposit:tr('예치','Deposit','預入','Gửi'),earnRedeem:tr('인출 신청','Withdrawal requested','引出申請','Yêu cầu rút'),
    earnClaim:tr('수령','Claim','受取','Nhận'),assetSend:t('w.withdraw')};
  const items=data?.history.filter(e=>asset?e.asset===asset&&e.kind==='assetSend':e.kind!=='assetSend')??[];
  if(!items.length)return null;
  return <section className="se-history"><h2>{tr('최근 내역','Recent activity','最近の履歴','Giao dịch gần đây')}</h2>
    <RecentRows items={items}>{e=><div key={e.id}><div><b>{labels[e.kind]}</b><small>{F.date(e.at,true)} {e.recipient&&' · '+e.recipient.slice(0,6)+'…'+e.recipient.slice(-4)}</small></div>
      <strong>{qty(e.amount,e.asset)} {e.asset}</strong></div>}</RecentRows></section>;
}

export function SuperEarn(){
  const {data:d,owner,quote,rate,ratePending,book,update,tr,retry,demo,error}=useAssets();
  const metrics=useVaultMetrics(owner);
  const [tab,mode]=useState(0);
  const redeem=tab===2;
  const [raw,set]=useState('');
  const limit=(redeem?d?.invested:d?.usdt)??0;
  const n=units(raw),busy=update.isPending;
  const valid=n>0&&n<=limit;
  const deposit=tr('예치','Deposit','預入','Gửi');
  const request=tr('인출 신청','Request withdrawal','引出申請','Yêu cầu rút');
  const claim=tr('수령하기','Claim','受け取る','Nhận');
  const ready=d?.pending.reduce((sum,p)=>sum+(p.ready<=d.now?p.amount:0),0)??0;
  const wait=d?.pending.filter(p=>p.ready>d.now)??[];
  const after=(d?.invested??0)+(valid?(redeem?-n:n):0);
  const projection=valid&&!redeem?rate:d?.rate;
  const done=()=>{mode(0);set('');toast(tr('테스트 잔액에 반영했어요.','Test balance updated.','テスト残高に反映しました。','Đã cập nhật số dư thử nghiệm.'))};
  if(!d)return <Shell tab="wallet" back="/wallet" title="SUPEREARN">
    {book.isError ? <button className="btn btn-block" onClick={retry}>{t('common.retry')}</button> : <PageSkeleton kind="earn"/>}
  </Shell>;
  return <Shell tab="wallet" back="/wallet" title="SUPEREARN">
    <div className="se-page">
      <YieldSummary key={owner} book={d} syncedAt={book.dataUpdatedAt}/>
      <div className="se-tabs">{[tr('내 자산','Portfolio','資産','Tài sản'),deposit,tr('인출','Withdraw','引出','Rút')].map((name,i)=>
        <button key={name} disabled={busy} aria-pressed={tab===i} onClick={()=>{mode(i);set('');update.reset()}}>{name}</button>)}</div>
      {(book.isError||(rate==null&&!ratePending))&&<button className="btn" onClick={retry}>{book.isError?error:'APY —'} · {t('common.retry')}</button>}
      {!!d?.pending.length&&<section className="se-queue">
        {!!ready&&<button className="btn btn-primary btn-block" disabled={busy} onClick={()=>update.mutate({action:'earnClaim',asset:'USDT',amount:ready},{onSuccess:done})}>{qty(ready)} USDT · {claim}</button>}
        {wait.map((p,i)=><div key={i}><Clock3 size={16}/><b>{qty(p.amount)} USDT</b><span>{tr('수령 가능','Claim at','受取可能','Nhận lúc')} {new Date(p.ready+9*3600000).toISOString().slice(11,19)} KST</span></div>)}
      </section>}
      {tab===0?<>
        <Portfolio book={d} rate={rate} ratePending={ratePending}/>
        <VaultChart metrics={metrics} quote={quote}/>
      </>:<>
        <Amount asset="USDT" limit={limit} raw={raw} set={set} disabled={busy} max={tr('최대','Max','最大','Tối đa')}/>
        {n>limit&&<p role="alert">{tr('잔액이 부족해요.','Insufficient balance.','残高不足です。','Số dư không đủ.')}</p>}
        <div className="se-preview">
          {!!after&&projection!=null&&<div><span>{tr('테스트 APY','Simulated APY','適用APY（テスト）','APY mô phỏng')}</span><b>{percent(projection)}</b></div>}
          <div><span>{redeem?tr('인출 후 예치 잔액','Balance after withdrawal','引出後の残高','Số dư sau khi rút'):tr('예치 후 총액','Balance after deposit','預入後の残高','Số dư sau khi gửi')}</span><b>{d?qty(after):'—'} USDT</b></div>
          <div><span>{tr('7일 예상 수익','Estimated earnings for 7 days','7日間の予想収益','Lãi ước tính 7 ngày')}</span><strong>{projection==null?'—':'+'+qty(week(after,projection))} USDT</strong></div>
        </div>
        <button className="btn btn-primary btn-block" disabled={busy||!valid||(!redeem&&rate==null)||book.isError}
          onClick={()=>update.mutate({action:redeem?'earnRedeem':'earnDeposit',asset:'USDT',amount:n,rate,all:redeem&&n===limit},{onSuccess:done})}>
          {busy?'…':redeem?request:deposit} {valid&&qty(n)+' USDT'}</button>
        {update.isError&&<p role="alert">{error}</p>}
        <p className="se-note">{tr('테스트에서는 인출을 신청한 뒤 1분이 지나면 받을 수 있어요. 마지막 예치 시점의 APY가 전체 예치 잔액에 적용돼요. 실제 수익률은 달라질 수 있어요.',
          'You can claim a test withdrawal 1 minute after requesting it. The APY from your most recent deposit applies to your entire deposited balance. Actual returns may vary.',
          'テストでは引き出しを申請してから1分後に受け取れます。最後に預け入れた時点のAPYが預入残高全体に適用されます。実際の利回りは変動します。',
          'Trong bản thử nghiệm, có thể nhận tiền sau khi yêu cầu rút 1 phút. APY tại lần gửi gần nhất áp dụng cho toàn bộ số dư đã gửi. Lợi suất thực tế có thể thay đổi.')}</p>
      </>}
      <p className="se-note">{demo}</p>
      <History/>
    </div>
  </Shell>;
}

export function AssetSend(){
  const {asset}=useParams();
  const {data:d,update,tr,error,demo,book,retry}=useAssets(false);
  const wallet=useWallet(),cfg=useConfig().data;
  const [raw,set]=useState(''),[address,setAddress]=useState(''),[review,confirm]=useState(false);
  if(asset!=='USDT'&&asset!=='JPYC')return <Navigate to="/wallet" replace/>;
  const limit=(asset==='USDT'?d?.usdt:d?.jpyc)??0;
  const validate=(s:string)=>recipientError(s,wallet.data?.address??'',Object.values(cfg?.contracts??{}).filter(Boolean));
  const to=address.trim(),issue=validate(to),amount=units(raw,asset),busy=update.isPending;
  const scan=()=>sheet.open(<RecipientScanner accept={raw=>{
    const v=qrRecipient(raw,cfg?.chainId);
    if(!v)return 'x.qr.invalid';
    const problem=validate(v);
    if(!problem)setAddress(v);
    return problem;
  }}/>);
  if(!d)return <Shell tab="wallet" back="/wallet" title={asset+' · '+t('w.withdraw')}>
    {book.isError ? <button className="btn btn-block" onClick={retry}>{t('common.retry')}</button> : <PageSkeleton kind="send"/>}
  </Shell>;
  return <Shell tab="wallet" back="/wallet" title={asset+' · '+t('w.withdraw')}>
    <div className="se-page">
      <p className="se-note">{demo}</p>
      {book.isError&&<button className="btn" onClick={retry}>{t('common.retry')}</button>}
      <b>{t('x.to')}</b>
      {!review&&<div className="se-input se-to">
        <input aria-label={t('x.to')} autoComplete="off" value={address} placeholder="0x…" onChange={e=>setAddress(e.target.value)}/>
        <button onClick={async()=>{try{setAddress(await navigator.clipboard.readText())}catch{toast(t('x.paste.error'))}}}>{t('x.paste')}</button>
        <button aria-label={t('x.qr.title')} onClick={scan}><ScanQrCode size={20}/></button>
      </div>}
      {to&&<p className="se-address">{issue?t(issue):to}</p>}
      <Amount {...{asset,limit,raw,set}} disabled={review} max={tr('최대','Max','最大','Tối đa')}/>
      {amount>limit&&<p role="alert">{tr('잔액이 부족해요.','Insufficient balance.','残高不足です。','Số dư không đủ.')}</p>}
      <button className="btn btn-primary btn-block" disabled={busy||!!issue||!amount||amount>limit||book.isError||!wallet.data}
        onClick={()=>review?update.mutate({action:'assetSend',asset,amount,recipient:to},{onSuccess:()=>{
          confirm(false);set('');setAddress('');toast(tr('테스트 출금을 완료했어요.','Test withdrawal complete.','テスト出金を記録しました。','Đã ghi nhận rút thử.'))
        }}):confirm(true)}>
        {review?tr('테스트 출금 확정','Confirm test withdrawal','テスト出金を確定する','Xác nhận rút thử')
          :t('x.review')}
      </button>
      {review&&<button className="btn" disabled={busy} onClick={()=>confirm(false)}>{t('common.cancel')}</button>}
      {update.isError&&<p role="alert">{error}</p>}
      <History asset={asset}/>
    </div>
  </Shell>;
}
