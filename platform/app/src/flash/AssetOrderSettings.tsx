import { GripVertical, ListOrdered } from 'lucide-react';
import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { useLang } from '../i18n';
import { inlineText } from '../i18n/inline';
import { AssetLogo } from './AssetLogo';
import { orderedAssets, saveAssetOrder, useAssetOrder } from './asset-order';
import type { FlashAsset } from './flash-types';
import './win-settings.css';

type Drag = {
  id:number; from:number; to:number; startY:number; y:number; height:number;
  sheet:HTMLElement; scroll:number; frame:number; offset:number; row:HTMLElement;
};

export function AssetOrderSettings({ assets }: { assets: FlashAsset[] }) {
  const {lang}=useLang(), tr=inlineText(lang);
  const order=useAssetOrder();
  const items=orderedAssets(assets,order);
  const drag=useRef<Drag|null>(null);
  const [preview,setPreview]=useState<{from:number;to:number}|null>(null);
  const [picked,setPicked]=useState<number|null>(null);
  const [message,setMessage]=useState('');
  const skipClick=useRef(false);
  useEffect(()=>()=>{ if(drag.current)cancelAnimationFrame(drag.current.frame); },[]);

  function move(from:number,to:number){
    setPicked(null);
    if(from===to||to<0||to>=items.length)return;
    const ids=items.map(a=>a.id);
    ids.splice(to,0,...ids.splice(from,1));
    saveAssetOrder({ids});
    const name=items[from].symbol.replace(/^xyz:/,'');
    setMessage(tr(name+' · '+(to+1)+'번째로 옮겼어요.',name+' moved to position '+(to+1)+'.',
      name+'を'+(to+1)+'番目に移動しました。','Đã chuyển '+name+' đến vị trí '+(to+1)+'.'));
  }

  // Keep the pointer captured on the same element. Shift the neighbouring
  // rows visually, and commit a single order only on a successful drop.
  function follow(d:Drag){
    cancelAnimationFrame(d.frame);
    if(drag.current!==d)return;
    const box=d.sheet.getBoundingClientRect();
    const edge=52;
    const speed=Math.min(1,Math.max(0,(d.y-box.bottom+edge)/edge))
      -Math.min(1,Math.max(0,(box.top+edge-d.y)/edge));
    const old=d.sheet.scrollTop;
    if(speed)d.sheet.scrollTop+=Math.sign(speed)*Math.ceil(10*Math.abs(speed));
    d.offset=Math.max(-d.from*d.height,Math.min((items.length-1-d.from)*d.height,d.y-d.startY+d.sheet.scrollTop-d.scroll));
    d.row.style.transform='translateY('+d.offset+'px)';
    const to=d.from+Math.round(d.offset/d.height);
    if(to!==d.to){
      d.to=to;
      setPreview({from:d.from,to});
    }
    if(old!==d.sheet.scrollTop)d.frame=requestAnimationFrame(()=>follow(d));
  }

  function start(e:PointerEvent<HTMLButtonElement>,from:number){
    if(!e.isPrimary||e.button!==0||drag.current)return;
    // Touch drags may finish without a click. A new tap starts clean.
    skipClick.current=false;
    if(e.pointerType==='touch'&&!(e.target as Element).closest('svg'))return;
    const row=e.currentTarget.closest('li')!,sheet=row.closest<HTMLElement>('#sheet');
    if(!sheet)return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current={id:e.pointerId,from,to:from,startY:e.clientY,y:e.clientY,height:row.offsetHeight,
      sheet,scroll:sheet.scrollTop,frame:0,offset:0,row};
  }
  function track(e:PointerEvent<HTMLButtonElement>){
    const d=drag.current;
    if(!d||d.id!==e.pointerId)return;
    d.y=e.clientY;
    if(!skipClick.current){
      if(Math.abs(d.y-d.startY)<4)return;
      skipClick.current=true;
      setPicked(null);
      setPreview({from:d.from,to:d.from});
    }
    follow(d);
  }
  function finish(e:PointerEvent<HTMLButtonElement>){
    const d=drag.current;
    if(!d||d.id!==e.pointerId)return;
    drag.current=null;
    cancelAnimationFrame(d.frame);
    d.row.style.transform='';
    setPreview(null);
    if(!skipClick.current)return;
    const to=e.type==='pointerup'?d.to:d.from;
    move(d.from,to);
    if(!matchMedia('(prefers-reduced-motion: reduce)').matches){
      const dy=d.offset-(to-d.from)*d.height;
      d.row.animate([{transform:'translateY('+dy+'px) scale(1.025)'},{transform:'none'}],
        {duration:210,easing:'cubic-bezier(.2,.8,.25,1)'});
    }
  }
  const hint=picked!==null?tr('옮길 자리를 눌러 주세요.','Tap a destination.','移動先をタップしてください。','Chạm vào vị trí bạn muốn chuyển đến.')
    :tr('손잡이를 끌어 순서를 바꿔 보세요. 종목을 선택한 뒤 옮길 자리를 눌러도 돼요.','Drag the handle, or tap an asset and then its destination.',
      'ハンドルをドラッグして並べ替えます。銘柄を選んでから移動先をタップすることもできます。','Kéo biểu tượng bên cạnh tài sản để sắp xếp, hoặc nhấn vào tài sản rồi chọn vị trí mới.');
  return <>
    <button type="button" className="fm-effect" role="switch" aria-checked={order.enabled}
      aria-controls="fm-order-list" onClick={()=>{setPicked(null);saveAssetOrder({enabled:!order.enabled});}}>
      <ListOrdered size={19} aria-hidden="true"/>
      <span>{tr('종목 순서 바꾸기','Custom asset order','銘柄の並べ替え','Sắp xếp tài sản')}</span>
      <i aria-hidden="true"/>
    </button>
    <div id="fm-order-list" hidden={!order.enabled}>
      <p id="asset-order-hint" aria-live="polite">{hint}</p>
      <ol data-moving={!!preview||undefined}>
        {items.map(({id,symbol},index)=>{
          const ticker=symbol.replace(/^xyz:/,'');
          const shift=!preview?0:index>preview.from&&index<=preview.to?-1:index<preview.from&&index>=preview.to?1:0;
          const active=preview?.from===index;
          return <li key={id} data-dragging={active||undefined} style={shift?{transform:'translateY('+shift*100+'%)'}:undefined}>
            <button type="button" className="fm-grip" aria-pressed={picked===index} aria-describedby="asset-order-hint"
              onPointerDown={e=>start(e,index)} onPointerMove={track} onPointerUp={finish} onPointerCancel={finish} onLostPointerCapture={finish}
              onKeyDown={e=>{
                if(e.key==='Escape'){setPicked(null);return}
                if(e.key!=='ArrowUp'&&e.key!=='ArrowDown')return;
                e.preventDefault();
                move(index,index+(e.key==='ArrowUp'?-1:1));
                const button=e.currentTarget;
                requestAnimationFrame(()=>{button.focus({preventScroll:true});button.scrollIntoView({block:'nearest'});});
              }}
              onClick={e=>{
                if(e.detail&&skipClick.current){skipClick.current=false;return}
                if(picked===null)setPicked(index);else move(picked,index);
              }}>
              <GripVertical size={18} aria-hidden="true"/>
              <AssetLogo id={id} symbol={symbol} size={22}/><b>{ticker}</b>
            </button>
          </li>;
        })}
      </ol>
      <span className="sr-only" role="status">{message}</span>
      {order.ids.length>0&&<button type="button" className="fm-order-reset" onClick={()=>{setPicked(null);saveAssetOrder({ids:[]});}}>
        {tr('기본 순서로 되돌리기','Reset order','元の順序に戻す','Khôi phục thứ tự mặc định')}
      </button>}
    </div>
  </>;
}
