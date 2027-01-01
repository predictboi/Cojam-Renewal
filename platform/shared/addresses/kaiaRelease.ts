// One reviewed record for both server processes and the wallet-facing app.
// The deployer writes this only after receipts and post-deploy checks pass.
import type { PlatformAddresses } from './index.ts';
const contracts = ['ct', 'predictLogic', 'predict', 'staking'] as const;
const roles = ['owner', 'treasury', 'operator', 'pauser'] as const;
function valid(a: unknown): a is string {
  return typeof a === 'string' && /^0x[0-9a-f]{40}$/i.test(a) && !/^0x0{40}$/i.test(a);
}
export function kaiaReleaseIssue(a: PlatformAddresses, payer?: string): string | undefined {
  if (a.network !== 'kaia' || a.chainId !== 8217) return 'wrong network';
  for (const key of [...contracts, ...roles]) {
    if (!valid(a[key])) return 'missing or invalid ' + key;
  }
  if (a.stakingShortLock != null || a.stakingShortLockDeployBlock != null || a.stakingShortLockSecondsPerDay != null)
    return 'test staking deployment';
  for (const block of [a.predictDeployBlock, a.stakingDeployBlock]) {
    if (block === null || !Number.isSafeInteger(block) || block <= 0) return 'invalid deployment block';
  }
  const deployed = new Set(contracts.map(key => a[key]!.toLowerCase()));
  if (deployed.size !== contracts.length) return 'duplicate contract';
  const [owner, treasury, operator, pauser] = roles.map(key => a[key]!.toLowerCase());
  const wallets = [owner, treasury, operator, pauser];
  if (wallets.some(w => deployed.has(w))) return 'contract used as a wallet';
  // The deployment supports owner = treasury and operator = staking pauser.
  if ([owner, treasury].includes(operator)) return 'operator shares an admin or treasury wallet';
  if (payer !== undefined && (!valid(payer) || wallets.includes(payer.toLowerCase()) || deployed.has(payer.toLowerCase())))
    return 'fee payer must be a separate wallet';
  return undefined;
}
