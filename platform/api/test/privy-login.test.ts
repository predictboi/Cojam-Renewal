import { test, expect } from 'vitest';
import { generateKeyPair, exportSPKI, SignJWT } from 'jose';
import { AuthFailed, createPrivyVerifier, profileFromPrivyUser } from '../src/auth/privy.ts';
const wallet={type:'wallet',chain_type:'ethereum',address:'0x1111111111111111111111111111111111111111',verified_at:41};
const embedded={...wallet,address:'0x2222222222222222222222222222222222222222',wallet_client_type:'privy',connector_type:'embedded'};
const tg={type:'telegram',telegram_user_id:'10123',verified_at:32};
const profile=(...linked_accounts:unknown[])=>profileFromPrivyUser({linked_accounts});
test('trusted login methods keep the player address distinct',()=>{
 expect(profile(wallet,embedded)).toEqual({verifiedLogin:'wallet',email:null,wallet:embedded.address});
 expect(profile(tg,embedded)).toEqual({verifiedLogin:'telegram',email:null,wallet:embedded.address});
 expect(profile(wallet).wallet).toBeNull();
 expect(profile(embedded).verifiedLogin).toBeUndefined();
 expect(profile({...tg,verified_at:null},embedded).verifiedLogin).toBeUndefined();
 expect(profile({...wallet,verified_at:0},embedded).verifiedLogin).toBeUndefined();
});

test('Privy verifies a disposable player token and rejects expired or cross-app sessions', async () => {
  // Local SDK verification only. Both apps share this ephemeral verification key
  // so this specifically tests audience separation, independent of key rotation.
  const { privateKey, publicKey } = await generateKeyPair('ES256');
  const verificationKey = await exportSPKI(publicKey);
  const player = createPrivyVerifier({ appId: 'test-player', verificationKey });
  const admin = createPrivyVerifier({ appId: 'test-admin', verificationKey });
  const token = (app: string, expiry: number) => new SignJWT({ sid: 'local-session' })
    .setProtectedHeader({ alg: 'ES256', typ: 'JWT' })
    .setIssuer('privy.io').setSubject('did:privy:local').setAudience(app)
    .setIssuedAt().setExpirationTime(expiry).sign(privateKey);
  const now = Math.floor(Date.now() / 1000);
  const access = await token('test-player', now + 60);
  await expect(player.verify(access)).resolves.toEqual({ privyUserId: 'did:privy:local' });
  await expect(admin.verify(access)).rejects.toThrow(AuthFailed);
  await expect(player.verify(await token('test-admin', now + 60))).rejects.toThrow(AuthFailed);
  await expect(player.verify(await token('test-player', now - 1))).rejects.toThrow(AuthFailed);
});

test('only a verified email is eligible for an invitation', () => {
  const email = {type:'email',address:'operator@example.org'};
  expect(profile(email).email).toBeNull();
  expect(profile({...email,verified_at:0}).email).toBeNull();
  expect(profile({...email,first_verified_at:42}).email).toBe(email.address);
  expect(profile(email,{...email,address:'other@example.org',verified_at:50}).email).toBe('other@example.org');
});
