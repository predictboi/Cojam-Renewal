// Presentation hints only. The OS verifies app/domain ownership and Privy verifies credentials.
export const inNativeApp = (ua = navigator.userAgent) => /\bCojam(?:Android|IOS)\/1\b/.test(ua);

export function supportsPasskeys() {
  const ua = navigator.userAgent;
  return window.isSecureContext && window.top === window.self &&
    typeof window.PublicKeyCredential === 'function' &&
    typeof navigator.credentials?.create === 'function' && typeof navigator.credentials.get === 'function' &&
    (!inNativeApp(ua) || /\bCojamPasskeys\/1\b/.test(ua));
}
