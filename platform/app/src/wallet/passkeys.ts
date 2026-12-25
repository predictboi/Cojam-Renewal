import type { User } from '@privy-io/react-auth';

type Account = User['linkedAccounts'][number];
export type Passkey = Pick<Extract<Account, {type:'passkey'}>,
  'credentialId' | 'authenticatorName' | 'createdWithOs' | 'firstVerifiedAt' | 'enrolledInMfa'>;
export type PasskeyManager = {
  items: Passkey[];
  link: () => Promise<void>;
  unlink?: (credentialId:string) => Promise<void>;
};

// An embedded wallet follows the account. It cannot be used to get back into it.
export function hasFallback(accounts: Account[], settings: Record<string,unknown>, embedded: string) {
  return accounts.some(a => {
    if (!a.firstVerifiedAt && !a.latestVerifiedAt) return false;
    if (a.type === 'email') return !!a.address && settings.email_auth === true;
    if (a.type === 'telegram') return settings.telegram_auth === true;
    return a.type === 'wallet' && settings.wallet_auth === true && a.chainType === 'ethereum' &&
      !!a.connectorType && a.connectorType !== 'embedded' && !a.walletClientType?.startsWith('privy') &&
      a.address.toLowerCase() !== embedded.toLowerCase();
  });
}

export function passkeyManager(
  accounts: Account[], fallback: boolean, current: () => boolean,
  link: () => Promise<void>, unlink: (id:string) => Promise<Pick<User,'id'|'linkedAccounts'>>, userId: string,
): PasskeyManager {
  const items = accounts.filter(a => a.type === 'passkey');
  return {
    items,
    async link() {
      if (!current()) throw Error('Account changed');
      await link();
      if (!current()) throw Error('Account changed');
    },
    unlink: fallback ? async id => {
      const key = items.find(a => a.credentialId === id);
      if (!current() || !key || key.enrolledInMfa !== false) throw Error('Cannot remove this passkey');
      const updated = await unlink(id);
      if (!current() || updated.id !== userId ||
          updated.linkedAccounts.some(a => a.type === 'passkey' && a.credentialId === id)) {
        throw Error('Passkey removal not confirmed');
      }
    } : undefined,
  };
}

export function passkeyError(error: unknown) {
  const e = error as { name?: string; code?: string; privyErrorCode?: string } | null;
  if (e?.name === 'NotAllowedError' || e?.name === 'AbortError' ||
      e?.code === 'passkey_not_allowed' || e?.privyErrorCode === 'passkey_not_allowed') return 'interrupted';
  if (e?.name === 'InvalidStateError') return 'duplicate';
  return 'failed';
}
