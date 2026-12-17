import { cryptoScene, cryptoSubject } from './cryptoScene';

// Editorial artwork, never a price chart or a prediction. No network request as the deck advances.
export function scene(cat:string, img:string|null, title = '') {
  const art:Record<string,string>={
    weather:'<circle cx="216" cy="42" r="30" fill="#ffcf42"/><path d="M12 95V64h23v31m8 0V52h28v43m178 0V53h33v42m9 0V68h20v27" fill="#81bcff"/><path d="M91 94V64l6-19V23h5v22l6 19v30M91 43h17" fill="#124cc4"/><path d="M-4 99Q100 66 186 87T330 75V110H-4" fill="#7ad7bf"/><g fill="white" class="cloud"><path d="M119 78a15 15 0 1 1 5-30 29 29 0 0 1 57 3 14 14 0 1 1 6 27Z"/><path d="M20 33a7 7 0 0 1 7-12 14 14 0 0 1 26 0 7 7 0 0 1 6 12Z"/></g>',
    markets:'<g transform="rotate(-9 160 52)"><rect x="73" y="20" width="152" height="72" rx="8" fill="#68ccaa"/><rect x="73" y="13" width="152" height="72" rx="8" fill="#d6ff3d"/><circle cx="149" cy="49" r="26" fill="white"/><path d="M85 49h18m90 0h18"/></g><circle cx="227" cy="65" r="31" fill="#ffcf42"/><g stroke="none" fill="#0b1530" text-anchor="middle" font-weight="900" font-size="32"><text x="149" y="60">$</text><text x="227" y="76">₩</text></g>',
    sports:'<path d="M0 65h320v40H0" fill="#80dba9"/><path d="M20 100l80-35m120 0 80 35M137 87h66" stroke="white" stroke-width="4"/><circle cx="160" cy="51" r="42" fill="white"/><path d="M144 44l16-11 16 11-6 19h-20ZM152 11l8 9 8-9m-44 19 7 12-12 9m77-21-7 12 12 9m-64 33 7-10-16-2m55 12-7-10 16-2" fill="#0b1530"/><path d="M144 44l-13-2m29-22v13m16 11 13-2m-39 21-6 11m26-11 6 11"/>',
    culture:'<path d="M122 70V23l82-12v57" fill="none" stroke-width="8"/><g fill="#124cc4"><ellipse cx="105" cy="72" rx="20" ry="14"/><ellipse cx="187" cy="66" rx="20" ry="14"/></g>'
  };
  return '<div class="daily-scene" aria-hidden="true"><svg preserveAspectRatio="xMidYMax meet" viewBox="0 0 320 104" xmlns="http://www.w3.org/2000/svg"><g stroke="#0b1530" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" fill="none">'+(cat === 'crypto' ? cryptoScene(cryptoSubject(title, img)) : Object.hasOwn(art, cat) ? art[cat] : art.culture)+'</g></svg></div>';
}
