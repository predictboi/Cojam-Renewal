import type { ConfigResponse } from '../../../shared/src/api.ts';
import { kaiaReleaseIssue } from '../../../shared/addresses/kaiaRelease.ts';
import { addressesFor } from '../../../shared/addresses/index.ts';
import { reducedRewards } from '../../../shared/src/rewardPolicy.ts';

function https(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password;
  } catch { return false; }
}

// Validate the raw API response before the display adapter can substitute defaults.
// Contracts recorded in the release manifest must match the configured endpoints.
export function checkKaiaConfig(c: ConfigResponse, privyAppId: string) {
  const release = addressesFor('kaia');
  const issue = kaiaReleaseIssue(release);
  if (issue) throw Error('Invalid Kaia release manifest: '+issue);
  if (c.network !== release.network || c.chainId !== release.chainId || !https(c.rpcUrl) ||
      !https(c.explorerUrl) || !privyAppId || c.privyAppId !== privyAppId) throw Error('Unexpected Kaia endpoint or login provider');
  const addresses = new Set<string>();
  for (const role of ['ct','predict','staking'] as const) {
    const address = c.contracts[role]?.toLowerCase();
    if (!address || !/^0x[\da-f]{40}$/.test(address) || /^0x0+$/.test(address) || addresses.has(address) ||
        release[role]?.toLowerCase() !== address) throw Error('Invalid Kaia contract '+role);
    addresses.add(address);
  }
  if (!c.maintenance?.on && (c.params?.completionPoints !== reducedRewards.completionPoints ||
      c.params.hitPoints !== reducedRewards.hitPoints || c.params.settleDelaySeconds !== 3600 ||
      c.params.pointsPerCT !== 1000)) throw Error('Unexpected Kaia reward policy');
}
