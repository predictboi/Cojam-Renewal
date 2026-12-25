// https://docs.privy.io/security/implementation-guide/content-security-policy
// Outbound child frames are distinct from the sites allowed to embed COJAM.
const frames = 'https://auth.privy.io https://verify.walletconnect.com https://verify.walletconnect.org https://challenges.cloudflare.com https://oauth.telegram.org';
export const walletPolicy = [
  "default-src 'self'",
  "script-src 'self' https://challenges.cloudflare.com https://telegram.org",
  // React and the wallet UI set element styles. Inline scripts remain disabled.
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
  'child-src ' + frames,
  'frame-src ' + frames,
  "connect-src 'self' https://auth.privy.io https://*.rpc.privy.systems wss://relay.walletconnect.com wss://relay.walletconnect.org wss://www.walletlink.org https://explorer-api.walletconnect.com https://public-en.node.kaia.io https://challenges.cloudflare.com",
  "worker-src 'self'",
  "manifest-src 'self'",
].join('; ');

export function protect(res) {
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  // The QR scanner and passkey prompts belong to the first-party app.
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=(), display-capture=(), usb=(), publickey-credentials-create=(self), publickey-credentials-get=(self)');
  if (process.env.RENDER === 'true') res.setHeader('Strict-Transport-Security', 'max-age=15552000');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Content-Security-Policy', walletPolicy);
}
