import {useRef, useState, type PointerEvent, type ReactNode} from 'react';
import {releaseSpeed, swipeSide, type Sample} from '../deck/swipe';

type Drag = {id:number; x:number; y:number; width:number; locked:boolean; points:Sample[]};
type Props = {
  busy:boolean;
  left:string;
  right:string;
  pick:(side:1|2)=>Promise<void>;
  children:ReactNode;
};

// Keyed by question. A refresh or expiry cannot transfer a drag to another question.
export function SwipeCard({busy,left,right,pick,children}:Props) {
  const drag = useRef<Drag|null>(null);
  const [preview,setPreview] = useState<{side:1|2; armed:boolean}|null>(null);

  function start(e:PointerEvent<HTMLElement>) {
    if (busy || !e.isPrimary || e.button !== 0 || drag.current ||
        (e.target as Element).closest('button,a,input,textarea,select')) return;
    const card = e.currentTarget;
    card.setPointerCapture(e.pointerId);
    drag.current = {id:e.pointerId,x:e.clientX,y:e.clientY,width:card.offsetWidth,
      locked:false,points:[{x:e.clientX,t:e.timeStamp}]};
  }

  function move(e:PointerEvent<HTMLElement>) {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const dx = e.clientX-d.x, dy = e.clientY-d.y;
    if (!d.locked) {
      if (Math.abs(dy)>=10 && Math.abs(dy)>=Math.abs(dx)) { drag.current=null; return; }
      if (Math.abs(dx)<10) return;
      d.locked=true;
      e.currentTarget.classList.add('is-drag');
    }
    d.points.push({x:e.clientX,t:e.timeStamp});
    if (d.points.length>8) d.points.shift();
    // Keep both choices visible. Use the full gesture distance for the decision.
    const lean = Math.tanh(dx / 90);
    e.currentTarget.style.transform = `translateX(${lean*8}px) rotate(${lean*0.6}deg)`;
    const side = dx<0 ? 1 : 2;
    const armed = swipeSide(dx,dy,d.width)!==null;
    setPreview(prev => Math.abs(dx)<10 ? null :
      prev?.side===side && prev.armed===armed ? prev : {side,armed});
  }

  async function finish(e:PointerEvent<HTMLElement>) {
    const d = drag.current;
    if (!d || d.id!==e.pointerId) return;
    drag.current=null;
    if (!d.locked) return;
    const card = e.currentTarget;
    card.classList.remove('is-drag');
    const dx=e.clientX-d.x, dy=e.clientY-d.y;
    const side = swipeSide(dx,dy,d.width,releaseSpeed(d.points,e.timeStamp,dx));
    card.style.transform='';
    if (e.type!=='pointerup' || !side || busy) {
      setPreview(null);
      return;
    }
    setPreview({side,armed:true});
    try {
      await pick(side);
    } finally {
      setPreview(null);
    }
  }

  return <div className="ex-swipe">
    <article className="ex-card" aria-busy={busy} onPointerDown={start} onPointerMove={move}
      onPointerUp={finish} onPointerCancel={finish} onLostPointerCapture={finish}
      onDragStart={e=>e.preventDefault()}>
      {preview && <span aria-hidden="true" className={'qstamp qstamp--'+(preview.side===1?'l':'r')+(preview.armed?' is-armed':'')}>
        {preview.side===1?left:right}
      </span>}
      {children}
    </article>
  </div>;
}
