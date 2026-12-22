import {isAddress, zeroAddress} from 'viem';

export function recipientError(value:string, own:string, contracts:readonly string[]) {
  if (!value) return 'x.e.empty';
  if (!/^0x[0-9a-fA-F]{40}$/.test(value)) return 'x.e.bad';
  if (!isAddress(value, {strict:true})) return 'pp.x.sum';
  const lower=value.toLowerCase();
  if (lower===zeroAddress) return 'x.e.zero';
  if (lower===own.toLowerCase()) return 'x.e.own';
  if (contracts.some(addr=>addr.toLowerCase()===lower)) return 'x.e.contract';
  return '';
}

// Only an address is accepted. Never extract substrings from links, payment
// instructions, function calls, or QR codes for a different chain.
export function qrRecipient(raw:string, chainId:number|undefined) {
  const value=raw.trim();
  if (/^0x[0-9a-fA-F]{40}$/.test(value)) return value;
  const uri=/^(?:ethereum|kaia):(0x[0-9a-fA-F]{40})(?:@(\d+))?$/.exec(value);
  if (!uri || (uri[2] && (!chainId || uri[2]!==String(chainId)))) return '';
  return uri[1];
}
