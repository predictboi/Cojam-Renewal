// Network identity used by production and by sign-in on isolated staging.
export const KAIA = {
  id: 8217, rpc: 'https://public-en.node.kaia.io', explorer: 'https://kaiascan.io',
} as const;

// A wallet QR may carry the public chain ID. The demo ledger has no live RPC or explorer.
export const STAGING_LEDGER = {
  network: 'kaia', chainId: KAIA.id, rpcUrl: '/qa-disabled', explorer: '/qa-disabled',
} as const;
