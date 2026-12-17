import { useEffect, useRef } from 'react';

// React StrictMode replays effects synchronously on mount. Only a real departure
// should release held answers, including when Undo moves from Home to Done.
export function useOnLeave(onLeave: () => void) {
  const active = useRef(false);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      queueMicrotask(() => { if (!active.current) onLeave(); });
    };
  }, [onLeave]);
}
