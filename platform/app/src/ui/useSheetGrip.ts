import { useLayoutEffect, useRef, type PointerEvent, type RefObject } from 'react';
import { sheet } from '../state/ui';
import { sheetOffset, shouldDismiss } from './astryx/motion';

type Sample = { y: number; time: number };
type Drag = { id: number; origin: number; start: number; height: number; samples: Sample[] };

export function useSheetGrip(ref: RefObject<HTMLDivElement>, seq?: number) {
  const drag = useRef<Drag | null>(null);
  useLayoutEffect(() => {
    const node = ref.current!;
    drag.current = null;
    node.removeAttribute('data-drag');
    if (seq != null) node.style.removeProperty('--pull');
  }, [seq, ref]);

  function start(e: PointerEvent) {
    if (!e.isPrimary || e.button !== 0 || drag.current || !sheet.isOpen() || !sheet.closable()) return;
    const node = ref.current!;
    e.currentTarget.setPointerCapture(e.pointerId);
    // Catch a sheet already in motion at its current visual position.
    const offset = node.getBoundingClientRect().top - node.offsetTop;
    drag.current = { id: e.pointerId, origin: e.clientY, start: e.clientY - offset, height: node.offsetHeight,
      samples: [{ y: e.clientY, time: e.timeStamp }] };
    node.style.setProperty('--pull', offset + 'px');
    node.dataset.drag = 'active';
  }
  function move(e: PointerEvent) {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    d.samples.push({ y: e.clientY, time: e.timeStamp });
    while (d.samples.length > 1 && d.samples[0].time < e.timeStamp - 90) d.samples.shift();
    ref.current!.style.setProperty('--pull', sheetOffset(e.clientY - d.start, d.height) + 'px');
  }
  function finish(e: PointerEvent) {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    const node = ref.current!;
    const sample = d.samples[0];
    const dt = e.timeStamp - sample.time;
    const speed = dt >= 12 && dt <= 140 ? (e.clientY - sample.y) * 1000 / dt : 0;
    if (e.type === 'pointerup' && e.clientY - d.origin >= 12 && sheet.closable() &&
        shouldDismiss(e.clientY - d.start, d.height, speed)) {
      sheet.close();
      return;
    }
    node.dataset.drag = 'return';
    node.style.removeProperty('--pull');
  }
  return { onPointerDown: start, onPointerMove: move, onPointerUp: finish,
    onPointerCancel: finish, onLostPointerCapture: finish };
}
