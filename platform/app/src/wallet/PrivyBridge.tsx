import {rememberPasskey} from './returnLogin';
// Privy, as proven by the spike (platform/spike/web): email login with our own form (useLoginWithEmail),
// createWallet() after login (the headless flow does not create one), raw hash signing through the embedded
// provider's `secp256k1_sign` (no confirmation UI path), user paid transfers through sendTransaction with
// showWalletUIs off. Publishes the wallet into useWalletStore.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  useLinkWithPasskey, useLoginWithPasskey, useUnlinkPasskey,
  PrivyProvider, usePrivy, useLoginWithSiwe, useLoginWithTelegram, useWallets, useLoginWithEmail, useCreateWallet, useSendTransaction, type ConnectedWallet,
} from '@privy-io/react-auth';
import { defineChain, toHex, type Address, type Hex } from 'viem';
import { signInExternal } from './external';
import { QA_ROUND } from '../api/mock/qaRound';
import { CONFIG } from '../config';
import { ConsentBoundary } from './Consent';
import { useWalletStore } from './wallet';
import { readAppSettings } from './consentPolicy';
import { hasFallback, passkeyManager } from './passkeys';
import { supportsPasskeys } from '../lib/native';

const chain = defineChain({
  id: CONFIG.chain.id,
  name: QA_ROUND || CONFIG.network === 'kaia' ? 'Kaia' : 'Kaia Kairos',
  nativeCurrency: { name: 'KAIA', symbol: 'KAIA', decimals: 18 },
  rpcUrls: { default: { http: [CONFIG.chain.rpc] } },
  blockExplorers: { default: { name: 'Kaiascan', url: CONFIG.chain.explorer } },
});

function Bridge() {
  const { ready, authenticated, user, logout, getAccessToken, exportWallet } = usePrivy();
  const { wallets, ready: walletsReady } = useWallets();
  const { createWallet } = useCreateWallet();
  const { sendTransaction } = useSendTransaction();
  const email = useLoginWithEmail();
  const telegram = useLoginWithTelegram();
  const siwe = useLoginWithSiwe();
  const { loginWithPasskey } = useLoginWithPasskey();
  const { linkWithPasskey } = useLinkWithPasskey();
  const { unlink } = useUnlinkPasskey();
  const [settings, setSettings] = useState<Record<string,unknown>>({});
  useEffect(() => {
    const request = new AbortController();
    readAppSettings(CONFIG.privyAppId, request.signal).then(data => {
      if (!request.signal.aborted && data) setSettings(data);
    }).catch(() => { /* Leave other sign-in methods available. */ });
    return () => request.abort();
  }, []);
  const embedded: ConnectedWallet | undefined = wallets.find((w) => w.walletClientType === 'privy');
  const active=useRef<string|null>(null);
  active.current=authenticated && user && embedded ? user.id+':'+embedded.address : null;
  const warmed = useRef<string | null>(null);
  const hasPasskey = user?.linkedAccounts.some(a => a.type === 'passkey');
  useEffect(() => {
    if (ready && authenticated && hasPasskey !== undefined && settings.passkey_auth === true && supportsPasskeys()) {
      rememberPasskey(hasPasskey);
    }
  }, [ready, authenticated, hasPasskey, settings.passkey_auth]);

  useEffect(() => {
    const session=active.current;
    const passkeysEnabled = settings.passkey_auth === true && supportsPasskeys();
    useWalletStore.setState({
      kind: 'privy',
      telegramOff: settings.telegram_auth === false,
      loginPasskey: passkeysEnabled && ready && !authenticated ? () => loginWithPasskey() : undefined,
      passkeys: passkeysEnabled && ready && walletsReady && session && user && embedded
        ? passkeyManager(user.linkedAccounts, hasFallback(user.linkedAccounts, settings, embedded.address),
            () => active.current === session, () => linkWithPasskey(),
            credentialId => unlink({credentialId}), user.id)
        : undefined,
      loginKind: user?.email ? 'email' : user?.telegram ? 'telegram' : 'wallet',
      loginTelegram: async () => { await telegram.login(); },
      loginExternal: async (provider,progress) => { await signInExternal(provider,siwe,progress,QA_ROUND ? chain.id : undefined); },
      exportEmbedded: session && embedded && authenticated && user?.email?.address ? async () => {
        if (active.current!==session) throw Error('Account changed');
        await exportWallet({address:embedded.address});
      } : undefined,
      ready: ready && (!authenticated || walletsReady),
      authenticated,
      address: (embedded?.address as Address) || null,
      email: user?.email?.address || null,
      sendCode: async (e) => { await email.sendCode({ email: e }); },
      loginWithCode: async (c) => { await email.loginWithCode({ code: c }); },
      logout: async () => { await logout(); },
      createWallet: async () => {
        const have = wallets.find((w) => w.walletClientType === 'privy');
        if (have) return have.address as Address;
        const w = await createWallet();
        return w.address as Address;
      },
      getAccessToken: () => getAccessToken(),
      signHash: async (hash: Hex) => {
        if (!embedded) throw new Error('No embedded wallet yet');
        if (CONFIG.mockApi) throw Error('Test mode');
        const provider = await embedded.getEthereumProvider();
        return (await provider.request({ method: 'secp256k1_sign', params: [hash] })) as Hex;
      },
      sendTransaction: async (tx) => {
        if (!embedded) throw new Error('No embedded wallet yet');
        if (CONFIG.mockApi) throw Error('Test mode');
        const out = await sendTransaction(
          { to: tx.to, data: tx.data, value: tx.value !== undefined ? toHex(tx.value) : undefined, chainId: tx.chainId },
          { uiOptions: { showWalletUIs: false }, address: embedded.address },
        );
        return out.hash as Hex;
      },
      warmUp: async () => {
        if (!embedded) return;
        const p = await embedded.getEthereumProvider();
        await p.request({ method: 'eth_chainId' }).catch(() => {});
      },
    });
  }, [ready, authenticated, walletsReady, embedded, user, email, logout, createWallet, sendTransaction, getAccessToken, wallets, telegram.login, siwe.generateSiweMessage, siwe.loginWithSiwe, exportWallet, settings, loginWithPasskey, linkWithPasskey, unlink]);

  // Warm the wallet iframe up in the background after launch: the first signature after a cold start took 1.3 s
  // on the phone (spike RESULTS run 2). Loading the provider and one cheap read costs no Privy signature.
  useEffect(() => {
    if (!embedded || warmed.current === embedded.address) return;
    warmed.current = embedded.address;
    const t = setTimeout(() => { void useWalletStore.getState().warmUp?.().catch(() => {}); }, 400);
    return () => clearTimeout(t);
  }, [embedded]);
  return null;
}

export function PrivyRoot({ children }: { children: ReactNode }) {
  return (
    <PrivyProvider
      appId={CONFIG.privyAppId}
      config={{
        loginMethods: ['email', 'telegram', 'wallet', 'passkey'],
        passkeys: { shouldUnenrollMfaOnUnlink: false },
        defaultChain: chain,
        supportedChains: [chain],
        embeddedWallets: { ethereum: { createOnLogin: 'users-without-wallets' }, showWalletUIs: false },
        appearance: { theme: 'light', accentColor: '#124CC4', showWalletLoginFirst: false },
      }}
    >
      <ConsentBoundary>
        <Bridge />
        {children}
      </ConsentBoundary>
    </PrivyProvider>
  );
}
