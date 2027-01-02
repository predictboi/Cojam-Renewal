import { CONFIG } from '../config';

// Separate opt-in release. A QA chain identifier alone never enables wallet writes.
export const liveEarnEnabled = import.meta.env.PROD && import.meta.env.MODE === 'production'
  && import.meta.env.VITE_SUPEREARN_ENABLED === '1' && import.meta.env.VITE_NETWORK === 'kaia'
  && CONFIG.network === 'kaia' && !CONFIG.mockApi && !CONFIG.mockWallet && !CONFIG.devUser;
