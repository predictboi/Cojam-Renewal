// Local, deterministic editorial art. No request, no live price, no directional cues.
// Keep all 320 × 104 scenes inside the safe area, including their strokes.
const matchers = {
  btc: /\b(?:bitcoin|btc|xbt)(?:usd[ct]?)?\b|비트코인|ビットコイン/i,
  eth: /\b(?:ethereum|ether|eth)(?:usd[ct]?)?\b|이더리움|イーサリアム/i,
  sol: /\b(?:solana|sol)(?:usd[ct]?)?\b|솔라나|ソラナ/i,
  xrp: /\b(?:xrp|ripple)(?:usd[ct]?)?\b|리플|エックスアールピー|リップル/i,
  doge: /\b(?:dogecoin|doge)(?:usd[ct]?)?\b|도지코인|ドージコイン/i,
} as const;
export type CryptoSubject = keyof typeof matchers | 'neutral';

export function cryptoSubject(title: string, image: string | null): CryptoSubject {
  // A category fallback URL can point at a completely different coin.
  // A comparison of two assets also has to stay neutral.
  const path = (image || '').split(/[?#]/, 1)[0].replaceAll('_', '-');
  const sources = [title.normalize('NFKC')];
  if (!title || !/\/q[15]-(bitcoin|kaia)\.svg$/i.test(path)) sources.push(path);
  for (const source of sources) {
    const hits = (Object.keys(matchers) as (keyof typeof matchers)[]).filter(k => matchers[k].test(source));
    if (hits.length) return hits.length === 1 ? hits[0] : 'neutral';
  }
  return 'neutral';
}

const shadow = '<ellipse cx="160" cy="94" rx="74" ry="5" fill="#9fc7ec" stroke="none"/>';
const twinkles = '<path d="M73 25v12m-6-6h12M251 47v10m-5-5h10" stroke="#124cc4" stroke-width="3"/>';
const coin = (face: string, edge: string, rim: string, motif: string) =>
  '<g transform="rotate(9 160 51)"><circle cx="164" cy="51" r="42" fill="'+edge+'"/>' +
  '<circle cx="157" cy="51" r="42" fill="'+face+'"/><circle cx="157" cy="51" r="34" stroke="'+rim+'" stroke-width="4"/>' +
  motif + '</g>';
const tile = '<path d="M0 12L25 0L50 12V27L25 39L0 27Z" fill="#fff"/><path d="M0 12L25 24L50 12L25 0Z" fill="#d6ff3d"/><path d="M25 24V39"/>';

const art: Record<CryptoSubject, string> = {
  btc: shadow +
    '<g fill="none"><path d="M132 51H52M186 51H268M126 30H94L79 15H64M126 72H94L79 87H64M194 30H226L241 15H256M194 72H226L241 87H256" stroke="#124cc4"/></g>' +
    '<g fill="#97dbff"><circle cx="52" cy="51" r="6"/><circle cx="268" cy="51" r="6"/><circle cx="64" cy="15" r="5"/><circle cx="256" cy="15" r="5"/><circle cx="64" cy="87" r="5"/><circle cx="256" cy="87" r="5"/></g>' +
    coin('#ffda4c','#f59a19','#fff5aa',
      '<path fill="#0b1530" stroke="none" fill-rule="evenodd" d="M140 32H149V25H154V32H159V25H164V32Q179 33 175 45Q174 48 170 50Q181 53 176 64Q173 70 164 70V77H159V70H154V77H149V70H140V64H145V38H140ZM154 38V48H160Q167 48 167 43Q167 38 159 38ZM154 54V64H161Q169 64 169 59Q169 54 160 54Z"/>'),
  eth: shadow +
    '<path d="M91 57V34H125M229 68V78H196" stroke-dasharray="4 5"/>' +
    '<g transform="translate(66 53)">'+tile+'</g><g transform="translate(204 24)">'+tile+'</g>' +
    '<path d="M160 6L128 48L160 64L192 48Z" fill="white"/><path d="M160 6L192 48L160 64Z" fill="#397bfe"/>' +
    '<path d="M128 48L160 36L192 48L160 64Z" fill="#97dbff"/><path d="M160 36L192 48L160 64Z" fill="#124cc4"/>' +
    '<path d="M128 57L160 74L192 57L160 95Z" fill="white"/><path d="M160 74L192 57L160 95Z" fill="#397bfe"/>',
  sol: shadow +
    '<path d="M94 70a66 66 0 0 1 132 0" fill="#ffda4c"/><path d="M54 70H266" />' +
    '<path d="M74 79H107M213 79H246M91 87H111M209 87H229" stroke="#397bfe"/>' +
    '<path d="M74 34L85 39M89 11L97 19M246 34L235 39M231 11L223 19" stroke-width="4"/>' +
    '<g transform="translate(0 5)" fill="#124cc4"><rect x="116" y="21" width="88" height="16" rx="8"/><rect x="107" y="44" width="106" height="16" rx="8"/><rect x="116" y="67" width="88" height="16" rx="8"/></g>' +
    '<rect x="116" y="21" width="88" height="16" rx="8" fill="#7ad7bf"/><rect x="107" y="44" width="106" height="16" rx="8" fill="#97dbff"/><rect x="116" y="67" width="88" height="16" rx="8" fill="#bcafff"/>',
  xrp: '<ellipse cx="160" cy="80" rx="108" ry="20" fill="#97dbff"/><ellipse cx="160" cy="80" rx="75" ry="13" fill="white"/>' +
    '<ellipse cx="160" cy="80" rx="49" ry="7" fill="#397bfe"/>' +
    '<path d="M85 40Q75 29 77 26Q82 21 90 36ZM235 40Q245 29 243 26Q238 21 230 36Z" fill="white"/>' +
    '<g transform="translate(16 0) scale(.9)">' +
    coin('white','#397bfe','#97dbff','<path d="M135 33C145 33 146 45 157 45S169 33 179 33M135 69C145 69 146 57 157 57S169 69 179 69" stroke-width="7"/>') +
    '</g>',
  doge: shadow + twinkles +
    '<circle cx="165" cy="52" r="42" fill="#f59a19"/><circle cx="159" cy="52" r="42" fill="#ffda4c"/><circle cx="159" cy="52" r="34" stroke="#fff5aa" stroke-width="4"/>' +
    '<path d="M130 47Q128 31 134 21Q142 23 148 31Q159 28 170 31Q178 23 185 21Q191 34 188 47C201 92 117 92 130 47Z" fill="#f7a844"/>' +
    '<path d="M136 38L137 30L143 34M175 34L181 30L182 38" fill="#ffddbb" stroke="none"/>' +
    '<path d="M133 56Q144 46 159 56Q174 46 185 56C185 82 133 82 133 56" fill="white" stroke="none"/>' +
    '<g stroke="none" fill="#0b1530"><circle cx="146" cy="47" r="3"/><circle cx="172" cy="47" r="3"/><path d="M153 56Q159 53 165 56Q165 61 159 62Q153 61 153 56Z"/></g>' +
    '<path d="M150 63Q154 67 159 62Q164 67 168 63" stroke-width="2"/>',
  neutral: shadow + twinkles + coin('#97dbff','#397bfe','white','<g transform="translate(132 31)">'+tile+'</g>'),
};

export function cryptoScene(subject: CryptoSubject): string {
  return art[subject];
}
