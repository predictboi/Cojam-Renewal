import { create } from 'zustand';

type Effect = 'sound' | 'vibration';
const key = (effect: Effect) => 'cjp.flash.' + effect;
function enabled(effect: Effect) {
  try { return localStorage.getItem(key(effect)) !== 'off'; }
  catch { return true; }
}

export const useWinFeedback = create(() => ({
  sound: enabled('sound'),
  vibration: enabled('vibration'),
}));

export function setWinEffect(effect: Effect, on: boolean) {
  useWinFeedback.setState({ [effect]: on });
  try { localStorage.setItem(key(effect), on ? 'on' : 'off'); } catch { /* Session only. */ }
  if (effect === 'sound' && on) prepareWinSound();
}

let context: AudioContext | undefined;

// Mobile browsers may only unlock audio during the tap that starts a pick.
export function prepareWinSound() {
  if (!useWinFeedback.getState().sound || typeof AudioContext === 'undefined') return;
  try {
    if (!context || context.state === 'closed') context = new AudioContext();
    if (context.state !== 'running') void context.resume().catch(() => {});
  } catch { /* Audio may be blocked by the device. */ }
}

export function playWinFeedback() {
  if (document.hidden) return;
  const { sound, vibration } = useWinFeedback.getState();
  if (vibration) {
    try { navigator.vibrate?.(16); } catch { /* Optional on mobile. */ }
  }
  // Never queue a missed chime to play later when the browser unlocks.
  if (!sound || context?.state !== 'running') return;
  try {
    const start = context.currentTime;
    for (const [frequency, delay] of [[659.25, 0], [987.77, 0.085]]) {
      const at = start + delay;
      const note = context.createOscillator();
      const volume = context.createGain();
      note.frequency.value = frequency;
      volume.gain.setValueAtTime(0, at);
      volume.gain.linearRampToValueAtTime(0.055, at + 0.009);
      volume.gain.exponentialRampToValueAtTime(0.0001, at + 0.24);
      note.connect(volume).connect(context.destination);
      note.start(at);
      note.stop(at + 0.25);
    }
  } catch { /* A closed audio device must not interrupt the result. */ }
}
