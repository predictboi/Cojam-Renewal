import {useState, type ReactNode} from 'react';
import {useLang} from '../i18n';
import {inlineText} from '../i18n/inline';

// For bounded, already downloaded lists. The full points ledger uses server pages.
export function RecentRows<T>({items,children}:{items:T[];children:(item:T)=>ReactNode}){
  const {lang}=useLang();
  const [limit,show]=useState(10);
  return <>
    {items.slice(0,limit).map(children)}
    {items.length>limit&&<button type="button" className="history-more" onClick={()=>show(n=>n+10)}>
      {inlineText(lang)('더 보기','Show more','もっと見る','Xem thêm')} · {limit}/{items.length}
    </button>}
  </>;
}
