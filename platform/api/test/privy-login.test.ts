import { test, expect } from 'vitest';
import { profileFromPrivyUser } from '../src/auth/privy.ts';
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
