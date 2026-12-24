import {useQuery,useMutation,useQueryClient} from '@tanstack/react-query';
import {account,post} from '../api/mock/extraClient';
import {useWalletStore} from './wallet';
import {F} from '../lib/fmt';
import {useLang} from '../i18n';
import {inlineText} from '../i18n/inline';

export type Stable='USDT'|'JPYC';
export type Asset='CT'|Stable;
type Kind='earnDeposit'|'earnRedeem'|'earnClaim'|'assetSend';
type Change={action:Kind;asset:Stable;amount:number;all?:boolean;rate?:number;recipient?:string};
type Event={kind:Kind;amount:number;asset:Stable;recipient:string|null;at:number;id:string};
type YieldPeriod={from:number;amount:number|null};
export type Book={earnings:{total:number;microFraction?:number;last7:number|null;day:YieldPeriod[];week:YieldPeriod[];month:YieldPeriod[]};
  usdt:number;jpyc:number;invested:number;rate:number;revision:number;now:number;
  pending:{ready:number;amount:number}[];history:Event[]};
type Rate={quote:{rate:number;at:number}|null};
export const qty=(amount:number,asset:Stable='USDT')=>asset==='JPYC'?F.int(amount):F.dec(amount/1e6,6);
export const inputValue=(amount:number,asset:Stable)=>String(asset==='JPYC'?amount:amount/1e6);
export function units(raw:string,asset:Stable='USDT'){
  if(!/^\d{1,10}(?:[.,]\d{0,6})?$/.test(raw))return 0;
  const [whole,part='']=raw.split(/[.,]/);
  return asset==='JPYC'?(part?0:Number(whole)):Number(whole)*1e6+Number(part.padEnd(6,'0'));
}
export const week=(amount:number,rate:number)=>Math.round(amount*Math.expm1(Math.log1p(rate)*7/365));
export const percent=(rate:number)=>F.dec(rate*100,2)+'%';
export function useAssets(withRate=true){
  const owner=useWalletStore(()=>account());
  const client=useQueryClient();
  const key=['qaAssets',owner];
  const book=useQuery({queryKey:key,enabled:owner!=='pending',queryFn:({signal})=>post<Book>(owner,{action:'assets'},signal),
    refetchOnMount:'always',refetchInterval:q=>q.state.data?.pending.length?5000:30000});
  const rates=useQuery({queryKey:['earnRate',owner],enabled:withRate&&owner!=='pending',
    queryFn:({signal})=>post<Rate>(owner,{action:'earnRate'},signal),staleTime:60000,refetchInterval:300000});
  const update=useMutation({
    mutationFn:(change:Change)=>post<Book>(owner,{...change,requestId:crypto.randomUUID(),revision:book.data?.revision}),
    retry:false,
    onSuccess:async result=>{
      await client.cancelQueries({queryKey:key});
      client.setQueryData<Book>(key,prior=>prior&&prior.revision>result.revision?prior:result);
    },
    onError:()=>{void book.refetch();if(withRate)void rates.refetch()}
  });
  const tr=inlineText(useLang().lang);
  return {owner,book,data:book.data,quote:rates.data?.quote,ratePending:rates.isPending,rate:rates.data?.quote?.rate,update,tr,
    retry:()=>{void book.refetch();if(withRate)void rates.refetch()},
    error:tr('잔액과 입력한 수량을 다시 확인해 주세요.','Check your balance and the amount you entered.','残高と条件を再確認してください。','Kiểm tra lại số dư và điều kiện.'),
    demo:tr('테스트용 잔액이에요. 실제 자산은 이동하지 않아요.','This is a test balance. No real funds will be transferred.','テスト残高のみ。実際の資産は移動しません。','Tài sản thử nghiệm, không chuyển tiền thật.')};
}
