import {expect, test} from 'vitest';
import {qrRecipient,recipientError} from '../src/lib/recipient';
import {KAIA, STAGING_LEDGER} from '../src/chain/kaia';
test('staging accepts Kaia addresses without enabling transactions',()=>{
  expect(KAIA.id).toBe(8217);
  expect(STAGING_LEDGER).toEqual({network:'kaia',chainId:8217,rpcUrl:'/qa-disabled',explorer:'/qa-disabled'});
  expect(qrRecipient('kaia:'+address+'@1001',STAGING_LEDGER.chainId)).toBe('');
  expect(qrRecipient('kaia:'+address+'@8217',STAGING_LEDGER.chainId)).toBe(address);
});
const address='0x52908400098527886E0F7030069857D2E4169EE7';
test('only plain address and address-only URIs on the active chain are accepted',()=>{
  expect(qrRecipient(' '+address+'\n',8217)).toBe(address);
  expect(qrRecipient('ethereum:'+address+'@8217',8217)).toBe(address);
  expect(qrRecipient('kaia:'+address,8217)).toBe(address);
  for(const value of ['ethereum:'+address+'@1','ethereum:'+address+'?value=1','ethereum:'+address+'/transfer?address='+address,'https://example.org/'+address,address+'abcd','javascript:'+address]){
    expect(qrRecipient(value,8217)).toBe('');
  }
});
test('QR and manually entered recipients share withdrawal validation',()=>{
  const check=(a:string,own='',contracts:string[]=[])=>recipientError(a,own,contracts);
  expect(check(address)).toBe('');
  expect(check(address.toLowerCase())).toBe('');
  expect(check('0x'+'0'.repeat(40))).toBe('x.e.zero');
  expect(check(address.replace('E','e'))).toBe('pp.x.sum');
  expect(check(address,address.toLowerCase())).toBe('x.e.own');
  expect(check(address,'',[address])).toBe('x.e.contract');
  expect(check('<html>')).toBe('x.e.bad');
});
