import { useLayoutEffect, useRef } from 'react';
import { sheet } from '../state/ui';

/** Move the masthead without resizing the document, including during a direction reversal. */
export function useScrollHeader(path: string) {
  const ref = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const bar = ref.current;
    if (!bar) return;
    const local = bar.parentElement?.classList.contains('is-home') ? bar.parentElement.querySelector('main') : null;
    const scroller = local ?? window;
    const position = () => local
      ? Math.max(0,Math.min(local.scrollTop,local.scrollHeight-local.clientHeight))
      : Math.max(0,Math.min(window.scrollY,document.documentElement.scrollHeight-innerHeight));
    let last = position(), travel = 0, frame = 0;
    const reveal = () => { travel = 0; bar.removeAttribute('data-hidden'); };
    const update = () => {
      frame = 0;
      const y = position(), delta = y - last;
      last = y;
      if (y < bar.offsetHeight || bar.querySelector(':focus-visible')) return reveal();
      if (sheet.isOpen() || !delta) return;
      travel = Math.sign(delta) === Math.sign(travel) ? travel + delta : delta;
      if (travel <= -8) reveal();
      if (travel >= 16) bar.setAttribute('data-hidden', '');
    };
    const scroll = () => { if (!frame) frame = requestAnimationFrame(update); };
    let width = innerWidth;
    const reset = () => {
      // A mobile browser's expanding address bar also triggers resize while scrolling.
      if (width === innerWidth) return;
      width = innerWidth;
      last = position(); reveal();
    };
    reveal();
    scroller.addEventListener('scroll',scroll,{passive:true});
    window.addEventListener('resize',reset);
    bar.addEventListener('focusin',reveal);
    return () => {
      cancelAnimationFrame(frame);
      scroller.removeEventListener('scroll',scroll);
      window.removeEventListener('resize',reset);
      bar.removeEventListener('focusin',reveal);
    };
  },[path]);
  return ref;
}
