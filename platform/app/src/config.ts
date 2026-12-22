import { QA_ROUND } from './api/mock/qaRound';
// Build time configuration (Vite env). Every value here is public.
const env = import.meta.env;
const q = new URLSearchParams(location.search);
const PROD = env.PROD && env.MODE === 'production';
/** Release id and environment, in one place for Sentry (not wired yet), the update check and support reports. */
export const RELEASE = {
  id: (env.VITE_RELEASE as string) || 'dev',
  environment: PROD ? ((env.VITE_NETWORK as string) === 'kaia' ? 'production' : 'beta') : (env.MODE as string),
  sentryDsn: (env.VITE_SENTRY_DSN as string) || '',
};
/** Local only: the API's dev bypass (X-Dev-User). The whole branch is dropped from production builds, where MODE is
 *  'production' and the condition is a constant false. */
const DEV_USER = env.MODE !== 'production' ? ((!PROD && q.get('devuser')) || (env.VITE_DEV_USER as string) || '') : '';

export type Network = 'kaia' | 'kairos' | 'local';
const NET = QA_ROUND ? 'local' : ((!PROD && q.get('net')) || env.VITE_NETWORK || 'kairos') as Network;

// Privy on staging is opt-in. Never sign real transactions from the local demo.
export const qaLogin = QA_ROUND && (() => {
  const entering = /^\/i\/P[A-F0-9]{7}$/i.test(location.pathname) || location.pathname==='/login' || q.get('auth')==='privy';
  try {
    if (q.get('demo')==='1') sessionStorage.removeItem('cjp.qa.privy');
    if (entering) sessionStorage.setItem('cjp.qa.privy','1');
    return entering || sessionStorage.getItem('cjp.qa.privy')==='1';
  } catch { return entering; }
})();
export const CONFIG = {
  network: NET,
  apiUrl: ((env.VITE_API_URL as string) || 'http://localhost:8790').replace(/\/$/, ''),
  privyAppId: (env.VITE_PRIVY_APP_ID as string) || 'cmwxqqrt0017p0gl5hi2gewh7',
  swapUrl: QA_ROUND ? '/qa-disabled' : (env.VITE_SWAP_URL as string) || 'https://cojam.app/migrate/',
  release: RELEASE.id,
  /** Dev bypass user name (X-Dev-User header, wallet key derived like the API's devWalletKey). Empty in production. */
  devUser: DEV_USER,
  appVersion: '1.6.0',
  /** Every screen runs on the in app mock adapter fed from the design's mock data. */
  mockApi: env.VITE_API_MOCK === '1',
  /** Privy is replaced by a local throwaway wallet. */
  mockWallet: !qaLogin && (env.VITE_WALLET_MOCK === '1' || env.VITE_API_MOCK === '1' || !!DEV_USER),
  /** Non production builds honour ?standalone=1 (play in a browser tab) and ?state= presets. */
  dev: !QA_ROUND && (!PROD || env.VITE_API_MOCK === '1'),
  supportEmail: 'help@cojam.app',
  appUrl: QA_ROUND ? location.origin+'/' : 'https://app.cojam.app/',
  /** Chain defaults until GET /v1/config answers (the server is the source of truth). */
  chain: QA_ROUND && !qaLogin ? { id:31337, rpc:'/qa-disabled', explorer:'/qa-disabled' } : NET === 'kaia'
    ? { id: 8217, rpc: 'https://public-en.node.kaia.io', explorer: 'https://kaiascan.io' }
    : qaLogin || NET === 'kairos'
      ? { id: 1001, rpc: 'https://public-en-kairos.node.kaia.io', explorer: 'https://kairos.kaiascan.io' }
      : { id: 31337, rpc: 'http://localhost:8545', explorer: 'https://kaiascan.io' },
};
