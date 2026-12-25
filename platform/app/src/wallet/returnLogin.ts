// One device hint, no account or credential identifiers. Privy still verifies every sign-in.
const available = 'cjp.passkey.ready';
const requested = 'cjp.passkey.requested'; // also written by the staging landing page
const lifetime = 30_000;

export function rememberPasskey(hasPasskey: boolean) {
  try {
    if (hasPasskey) localStorage.setItem(available, '1');
    else localStorage.removeItem(available);
  } catch { /* Private browsing still supports manual sign-in. */ }
}

export function requestPasskey(event: {button:number;metaKey:boolean;ctrlKey:boolean;altKey:boolean;shiftKey:boolean}) {
  if (event.button || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
  try { sessionStorage.setItem(requested, String(Date.now())); } catch {}
}

// A login tap may cross a full document load. Never prompt on a plain visit or after logout.
export function takePasskeyRequest() {
  try {
    const time = Number(sessionStorage.getItem(requested));
    sessionStorage.removeItem(requested);
    if (time > 0 && time <= Date.now() && localStorage.getItem(available) === '1') return time + lifetime;
  } catch {}
  return 0;
}
