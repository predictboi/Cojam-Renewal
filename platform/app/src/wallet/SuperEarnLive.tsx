import {useEffect,useMemo,useRef,useState} from 'react';
import {useQuery} from '@tanstack/react-query';
import {createPublicClient,http,formatUnits,formatEther,type Address,type Hex,type PublicClient} from 'viem';
import {Navigate} from 'react-router-dom';
import {Shell} from '../ui/kit';
import {PageSkeleton} from '../ui/PageSkeleton';
import {t,useLang} from '../i18n';
import {inlineText} from '../i18n/inline';
import {api,useConfig,useMe} from '../api';
import {useWalletStore,walletApi} from './wallet';
import {liveEarnEnabled} from './earnGate';
import {amountOf,fill,holdings,netReceived,profile,review,sameOrder,withdrawals,
  type Order,type Intent,type Step} from './earnProtocol';
import './earn.css';

type Pending={hash:Hex;step:Step;to:Address;input:string;min:string};
type Report={hash:Hex;step:Step;received:bigint;input:bigint;failed:boolean};
const qty=(x:bigint)=>formatUnits(x,6);
const key=(a:Address)=>'cojam.earn.8217.'+a.toLowerCase();
const short=(h:Hex)=>h.slice(0,8)+'…'+h.slice(-6);
function pending(a:Address):Pending|null{
  const stored=localStorage.getItem(key(a));
  if(!stored)return null;
  const x=JSON.parse(stored);
  if(!/^0x[0-9a-f]{64}$/i.test(x?.hash)||!['approve','reset','deposit','redeem','claim'].includes(x.step)
    ||!/^0x[0-9a-f]{40}$/.test(x.to)||!/^\d{1,78}$/.test(x.input)||!/^\d{1,78}$/.test(x.min))throw Error('storage');
  return x as Pending;
}

export function SuperEarnLive(){
  const wallet=useWalletStore();
  const cfg=useConfig();
  const me=useMe(liveEarnEnabled&&wallet.authenticated);
  if(!liveEarnEnabled||wallet.kind!=='privy'||!wallet.authenticated||!wallet.address)return <Navigate to="/wallet" replace/>;
  if(!me.data||!cfg.data)return <Shell tab="wallet" title="SUPEREARN" back="/wallet">
    {me.isError||cfg.isError?<button className="btn btn-block" onClick={()=>{void cfg.refetch();void me.refetch()}}>{t('common.retry')}</button>:<PageSkeleton kind="earn"/>}
  </Shell>;
  const owner=wallet.address;
  if(cfg.data.network!=='kaia'||cfg.data.chainId!==profile.chainId||me.data.wallet.toLowerCase()!==owner.toLowerCase())
    return <Navigate to="/wallet" replace/>;
  return <Shell tab="wallet" title="SUPEREARN" back="/wallet">
    <Vault key={owner+cfg.data.rpcUrl} owner={owner} url={cfg.data.rpcUrl} disabled={me.data.frozen||cfg.data.flags.maintenance||me.isError||cfg.isError}/>
  </Shell>;
}

export type Simulator={client:PublicClient;source:(path:string)=>Promise<unknown>;send:(order:Order)=>Promise<Hex>};
export function Vault({owner,url,disabled,simulator}:{owner:Address;url:string;disabled:boolean;simulator?:Simulator}){
  if(!simulator&&!liveEarnEnabled)throw Error('No live SuperEarn access');
  const tr=inlineText(useLang().lang);
  const c=useMemo<PublicClient>(()=>simulator?.client??createPublicClient({transport:http(url,{timeout:8500,retryCount:1})}),[url]);
  const [raw,setRaw]=useState('');
  const [redeem,setRedeem]=useState(false);
  const [pages,setPages]=useState(['']);
  const cursor=pages[pages.length-1];
  const [order,setOrder]=useState<Order>();
  const [busy,setBusy]=useState(false);
  const [failure,setFailure]=useState('');
  const [result,setResult]=useState<Report>();
  const [tx,setTx]=useState<Pending|null>(null);
  const [storageReady,storage]=useState(!!simulator);
  const reviewBox=useRef<HTMLElement>(null);
  useEffect(()=>{if(order)reviewBox.current?.scrollIntoView({block:'nearest'})},[order]);
  const lock=useRef(false);
  const active=useRef(true);
  useEffect(()=>{active.current=true;return()=>{active.current=false}},[]);
  const balance=useQuery({queryKey:['earn',url,owner],queryFn:()=>holdings(c,owner),refetchInterval:30000,retry:1});
  const queue=useQuery({queryKey:['withdrawals',url,owner,cursor],refetchInterval:25000,retry:1,queryFn:async()=>{
    const list=await withdrawals(owner,cursor,simulator?.source);
    const rows=await Promise.all(list.rows.map(async row=>{
      if(!row.payment)return {...row,verified:false};
      try{
        const receipt=await c.getTransactionReceipt({hash:row.payment});
        const verified=receipt.status==='success'&&receipt.transactionHash===row.payment
          &&receipt.logs.some(l=>l.address.toLowerCase()===profile.cooldown)
          &&netReceived(receipt,owner,profile.usdt)===row.paid;
        return {...row,verified};
      }catch{return {...row,verified:false}}
    }));
    return {...list,rows};
  }});
  const refresh=()=>{void balance.refetch();void queue.refetch()};
  useEffect(()=>{
    if(simulator)return;
    const read=()=>{try{setTx(pending(owner));storage(true)}catch{storage(false)}};
    read();
    const listen=(e:StorageEvent)=>{if(e.key===key(owner)){read();setOrder(undefined);refresh()}};
    addEventListener('storage',listen);return()=>removeEventListener('storage',listen);
  },[owner,cursor]);

  // Once submitted, only poll the hash. Never resubmit on timeouts, reloads or account changes.
  const receipt=useQuery({queryKey:['earn-receipt',url,owner,tx?.hash],enabled:!!tx,refetchInterval:6000,retry:false,
    queryFn:async():Promise<Report>=>{
      if(!tx)throw Error();
      const r=await c.getTransactionReceipt({hash:tx.hash});
      if(r.from.toLowerCase()!==owner.toLowerCase()||r.to?.toLowerCase()!==tx.to||r.transactionHash!==tx.hash)throw Error('receipt');
      const failed=r.status!=='success',received=failed?0n:fill(r,owner,tx.step);
      if(!failed&&(tx.step==='deposit'||tx.step==='claim')&&received<BigInt(tx.min))throw Error('receipt');
      if(!failed&&tx.step==='redeem'&&received>BigInt(tx.input))throw Error('receipt');
      return {hash:tx.hash,step:tx.step,received,input:BigInt(tx.input),failed};
    }});
  useEffect(()=>{
    if(!receipt.data||!tx||tx.hash!==receipt.data.hash)return;
    try{if(!simulator&&pending(owner)?.hash===tx.hash)localStorage.removeItem(key(owner))}catch{storage(false)}
    setResult(receipt.data);setTx(null);setPages(['']);
    if(!receipt.data.failed&&tx.step!=='approve'&&tx.step!=='reset')setRaw('');
    refresh();
  },[receipt.data,tx,owner]);

  const blocked=busy||!!tx;
  const notAllowed=blocked||disabled||balance.isError||!storageReady;
  const run=async(intent:Intent,approved?:Order)=>{
    if(lock.current||notAllowed)return;
    lock.current=true;setBusy(true);setFailure('');setResult(undefined);
    const execute=async()=>{
      const current=()=>{
        if(simulator)return;
        const s=useWalletStore.getState();
        if(!active.current||!liveEarnEnabled||s.kind!=='privy'||!s.authenticated||s.address!==owner||pending(owner))throw Error('account');
      };
      current();
      if(approved&&!simulator){
        const [cfg,me]=await Promise.all([api.config(),api.me()]);
        if(cfg.flags.maintenance||cfg.chainId!==8217||cfg.rpcUrl!==url||me.frozen||me.wallet.toLowerCase()!==owner.toLowerCase())throw Error('account');
      }
      const fresh=await review(c,owner,intent,simulator?.source);
      current();
      if(!approved||!sameOrder(approved,fresh)){
        setOrder(fresh);
        if(approved)setFailure('changed');
        return;
      }
      // Test storage before opening the wallet so unavailable storage fails closed.
      if(!simulator){localStorage.setItem(key(owner)+'.probe','1');localStorage.removeItem(key(owner)+'.probe');}
      const hash=simulator?await simulator.send(fresh):await walletApi().sendTransaction({chainId:profile.chainId,to:fresh.to,data:fresh.data,value:0n});
      const sent={hash,step:fresh.step,to:fresh.to,input:String(intent.action==='claim'?0n:intent.n),min:String(fresh.min)};
      setTx(sent);setOrder(undefined);
      if(!simulator)localStorage.setItem(key(owner),JSON.stringify(sent));
    };
    try{
      if(!simulator&&approved&&navigator.locks){
        await navigator.locks.request(key(owner),{ifAvailable:true},async granted=>{
          if(!granted)throw Error('pending');
          await execute();
        });
      }else await execute();
    }catch(e){setOrder(undefined);setFailure((e as Error)?.message||'error');refresh()}
    finally{setBusy(false);lock.current=false}
  };
  const book=balance.data;
  if(!book)return balance.isError?<button className="btn btn-block" onClick={refresh}>{t('common.retry')}</button>:<PageSkeleton kind="earn"/>;
  const available=redeem?(book.shares<book.limit?book.shares:book.limit):book.assets;
  const amount=amountOf(raw),unit=redeem?'EarnUSDT':'USDT',outUnit=redeem?'USDT':'EarnUSDT';
  const name={
    deposit:tr('예치','Deposit','預け入れ','Gửi'),
    redeem:tr('인출 신청','Request withdrawal','引き出しを申請','Yêu cầu rút'),
    reset:tr('기존 승인 해제','Revoke allowance','既存の承認を解除','Hủy hạn mức cũ'),
    approve:tr('사용 승인','Approve spending','利用を承認','Cấp hạn mức'),
    claim:tr('수령','Claim','受け取り','Nhận')
  };
  const errors:Record<string,string>={
    gas:tr('수수료를 낼 KAIA가 부족해요.','Insufficient KAIA for fees.','手数料分のKAIAが不足しています。','Không đủ KAIA trả phí.'),
    changed:tr('거래 조건이 바뀌었어요. 다시 확인해 주세요.','Terms changed. Review again.','条件が変わりました。再度ご確認ください。','Điều kiện đã thay đổi. Vui lòng kiểm tra lại.'),
    funding:tr('아직 받을 수 없어요. 잠시 후 다시 확인해 주세요.','Not funded yet. Check again later.','まだ受け取れません。しばらくしてからご確認ください。','Chưa thể nhận. Vui lòng kiểm tra lại sau.'),
  };
  const retry=<button className="btn btn-block" onClick={refresh}>{t('common.retry')}</button>;
  return <div className="se-page" style={{overflowWrap:'anywhere'}}>
    <section className="se-account">
      <div><span>{tr('예치 자산 평가액','Position value','預入資産の評価額','Giá trị khoản gửi')}</span><span>Kaia · {short(owner)}</span></div>
      <strong>{qty(book.value)} <small>USDT</small></strong>
      <span>{qty(book.shares)} EarnUSDT</span>
    </section>
    {balance.isError&&retry}
    {!storageReady&&<p role="alert">{tr('저장된 거래 정보를 확인할 수 없어요.','Saved transaction details are unavailable.','保存された取引情報を確認できません。','Không thể đọc thông tin giao dịch đã lưu.')}</p>}
    {tx&&<div role="status" className="se-preview"><b>{tr('거래 확인 중','Confirming transaction','取引を確認中','Đang xác nhận giao dịch')}</b>
      {!simulator&&<a href={'https://kaiascan.io/tx/'+tx.hash} target="_blank" rel="noreferrer">{short(tx.hash)} ↗</a>}</div>}
    {result&&<div role="status" className="se-preview">
      <div><b>{name[result.step]} · {result.failed?tr('실패','Failed','失敗','Thất bại'):tr('확인 완료','Confirmed','確認済み','Đã xác nhận')}</b>
      {!simulator&&<a href={'https://kaiascan.io/tx/'+result.hash} target="_blank" rel="noreferrer">{short(result.hash)} ↗</a>}</div>
      {result.received>0n&&<strong>{qty(result.received)} {result.step==='claim'?'USDT':'EarnUSDT'}</strong>}
      {!result.failed&&result.step==='redeem'&&<span>{result.received<result.input
        ?tr('일부만 접수됐어요. 남은 수량은 지갑에 있어요.','Partially filled. Unused shares are in your wallet.','一部のみ受け付けました。残りはウォレットにあります。','Đã khớp một phần. Số còn lại vẫn trong ví.')
        :tr('신청 내역이 반영될 때까지 잠시 기다려 주세요.','Your withdrawal may take a moment to appear.','申請の反映まで少しお待ちください。','Yêu cầu sẽ sớm xuất hiện.')}</span>}
    </div>}
    {!order&&!tx&&<>
      <div className="se-tabs" style={{gridTemplateColumns:'1fr 1fr'}}>
        {[name.deposit,name.redeem].map((n,i)=><button key={n} disabled={blocked} aria-pressed={redeem===!!i} onClick={()=>{setRedeem(!!i);setRaw('');setFailure('')}}>{n}</button>)}
      </div>
      <div className="se-amount">
        <div><strong>{t('x.amount')}</strong><span>{t('w.avail')} {qty(available)} {unit}</span></div>
        <div className="se-input">
          <input inputMode="decimal" aria-label={t('x.amount')} value={raw} placeholder="0" disabled={blocked}
            onChange={e=>{if(/^\d{0,18}([.,]\d{0,6})?$/.test(e.target.value))setRaw(e.target.value)}}/>
          <b>{unit}</b><button disabled={blocked||!available} onClick={()=>setRaw(qty(available))}>{tr('최대','Max','最大','Tối đa')}</button>
        </div>
      </div>
      <button className="btn btn-primary btn-block" disabled={notAllowed||amount<=0n||amount>available}
        onClick={()=>void run({action:redeem?'redeem':'deposit',n:amount})}>{busy?'…':tr('거래 내용 확인','Review transaction','取引内容を確認','Kiểm tra giao dịch')}</button>
    </>}
    {order&&<section ref={reviewBox} className="se-preview" style={{scrollMarginBlock:'100px'}}>
      {order.step==='approve'&&<small>{tr('이번 금액만 슈퍼언에서 사용할 수 있도록 승인해요. 승인 후 거래를 한 번 더 확인해 주세요.',
        'Approve this amount for SuperEarn, then review the transaction separately.',
        '今回の金額のみSuperEarnでの利用を承認します。承認後に取引内容をもう一度ご確認ください。',
        'Chỉ cấp quyền sử dụng số tiền này cho SuperEarn. Sau đó, hãy kiểm tra lại giao dịch.')}</small>}
      <div><b>{name[order.step]}</b><span>Kaia · {short(order.to)}</span></div>
      {order.intent.action!=='claim'&&<div>{t('x.amount')}<b>{order.step==='reset'?'0':qty(order.intent.n)} {unit}</b></div>}
      {order.step!=='approve'&&order.step!=='reset'&&<>
        <div>{tr('예상 수령액','Estimated output','受取見込み','Dự kiến nhận')}<strong>{qty(order.output)} {order.step==='claim'?'USDT':outUnit}</strong></div>
        <div>{tr('최소 수령액','Minimum output','最低受取額','Tối thiểu nhận')} ({order.step==='claim'?'0%':'0.5%'})<b>{qty(order.min)} {order.step==='claim'?'USDT':outUnit}</b></div>
      </>}
      <div>{tr('예상 수수료','Estimated fee','手数料の目安','Phí ước tính')}<b>{formatEther(order.gasWei)} KAIA</b></div>
      <button disabled={notAllowed} className="btn btn-primary btn-block" onClick={()=>void run(order.intent,order)}>{busy?'…':name[order.step]}</button>
      <button className="btn btn-block" disabled={blocked} onClick={()=>{setOrder(undefined);setFailure('')}}>{tr('취소','Cancel','キャンセル','Hủy')}</button>
    </section>}
    {failure&&<p role="alert">{errors[failure]??tr('거래를 진행할 수 없어요. 잔액과 거래 내역을 확인해 주세요.','Unable to proceed. Check your balance and activity.','取引を進められません。残高と履歴をご確認ください。','Không thể tiếp tục. Hãy kiểm tra số dư và lịch sử.')}</p>}
    <p className="se-note">{tr('수익률은 변동되며 원금 손실이 발생할 수 있어요. 인출은 일부만 처리될 수 있고, 자금이 준비되면 지갑으로 자동 지급돼요.',
      'Returns vary and you may lose principal. Withdrawals may fill partially. Funds are normally sent automatically when available.',
      '利回りは変動し、元本割れの可能性があります。出金は一部のみ処理される場合があり、資金が確保され次第、自動で支払われます。',
      'Lợi suất thay đổi và có thể mất vốn. Yêu cầu rút có thể được khớp một phần. Tiền thường tự động về ví khi có đủ thanh khoản.')}</p>
    <section className="se-queue">
      <h2>{tr('인출 내역','Withdrawals','引き出し履歴','Lịch sử rút tiền')}</h2>
      {(queue.isError||queue.data?.complete===false)&&retry}
      {queue.data?.rows.map(r=><section key={String(r.id)} className="se-preview">
        <div><b>#{String(r.id)} · {qty(r.verified?r.paid:r.assets)} USDT</b>
          <span>{r.verified?tr('수령 완료','Paid','受取済み','Đã nhận'):r.status==='claimed'?tr('확인 중','Verifying','確認中','Đang xác minh'):
            r.ready?tr('수령 가능','Ready','受取可能','Có thể nhận'):tr('대기 중','Pending','待機中','Đang chờ')}</span></div>
        {r.ends&&r.status==='pending'&&<small>{tr('대기 기간 종료 예정','Cooldown ends','待機期間の終了予定','Hết thời gian chờ')} · {new Date(r.ends).toLocaleString()}</small>}
        {r.ready&&!order&&<button className="btn btn-block" disabled={notAllowed||queue.isError||!queue.data?.complete}
          onClick={()=>void run({action:'claim',request:r,cursor})}>{name.claim}</button>}
        {!simulator&&<a href={'https://kaiascan.io/tx/'+(r.verified?r.payment:r.tx)} target="_blank" rel="noreferrer">
          {short(r.verified?r.payment!:r.tx)} ↗</a>}
      </section>)}
      {!queue.isError&&queue.data?.complete&&!queue.data.rows.length&&<small className="se-note">{tr('인출 내역이 없어요.','No withdrawals yet.','引き出し履歴はありません。','Chưa có giao dịch rút tiền.')}</small>}
      {pages.length>1&&<button className="btn" disabled={blocked||!!order} onClick={()=>setPages(pages.slice(0,-1))}>{tr('이전','Previous','前へ','Trước')}</button>}
      {queue.data?.next&&<button className="btn" disabled={blocked||!!order} onClick={()=>setPages([...pages,queue.data!.next!])}>{tr('다음','Next','次へ','Tiếp')}</button>}
    </section>
  </div>;
}
