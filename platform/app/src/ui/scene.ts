import {illustration} from './editorial';
import { cryptoScene, cryptoSubject } from './cryptoScene';

// Editorial artwork, never a price chart or a prediction. Local sheets are shared across cards.
export function scene(cat:string, img:string|null, title = '', overlay = '') {
  const pop=illustration(img,overlay);
  if(pop)return pop;
  const art:Record<string,string>={
    world:'<circle cx="160" cy="52" r="44" fill="#85ccff"/><ellipse cx="160" cy="52" rx="21" ry="44"/><path d="M116 52h88m-81-24q37 11 74 0m-74 48q37-11 74 0M160 8v88"/><path d="M85 42Q20 113 193 60Q284 29 215 21" stroke="#124cc4" stroke-width="5"/><circle cx="220" cy="48" r="10" fill="#d6ff3d"/>',
    politics:'<rect x="89" y="80" width="142" height="12" rx="5" fill="#124cc4"/><path d="M99 37h122v43H99Z" fill="#93caff"/><path d="M80 35L160 7l80 28v6H80Z" fill="#d6ff3d"/><circle cx="160" cy="26" r="7" fill="white"/><path d="M107 41h16v39h-16ZM137 41h16v39h-16ZM167 41h16v39h-16ZM197 41h16v39h-16Z" fill="white"/>',
    tech:'<path d="M79 31h164M79 51h164M79 71h164M140 4v95M160 4v95M180 4v95"/><rect x="119" y="12" width="82" height="80" rx="12" fill="#124cc4"/><rect x="130" y="23" width="60" height="58" rx="8" fill="#d6ff3d"/><path d="M160 31l5 15 15 6-15 5-5 16-5-16-15-5 15-6Z" fill="white"/>',
    weather:'<circle cx="216" cy="42" r="30" fill="#ffcf42"/><path d="M12 95V64h23v31m8 0V52h28v43m178 0V53h33v42m9 0V68h20v27" fill="#81bcff"/><path d="M91 94V64l6-19V23h5v22l6 19v30M91 43h17" fill="#124cc4"/><path d="M-4 99Q100 66 186 87T330 75V110H-4" fill="#7ad7bf"/><g fill="white" class="cloud"><path d="M119 78a15 15 0 1 1 5-30 29 29 0 0 1 57 3 14 14 0 1 1 6 27Z"/><path d="M20 33a7 7 0 0 1 7-12 14 14 0 0 1 26 0 7 7 0 0 1 6 12Z"/></g>',
    markets:'<g transform="rotate(-9 160 52)"><rect x="73" y="20" width="152" height="72" rx="8" fill="#68ccaa"/><rect x="73" y="13" width="152" height="72" rx="8" fill="#d6ff3d"/><circle cx="149" cy="49" r="26" fill="white"/><path d="M85 49h18m90 0h18"/></g><circle cx="227" cy="65" r="31" fill="#ffcf42"/><g stroke="none" fill="#0b1530" text-anchor="middle" font-weight="900" font-size="32"><text x="149" y="60">$</text><text x="227" y="76">₩</text></g>',
    sports:'<path d="M0 65h320v160H0" fill="#80dba9"/><path d="M20 100l80-35m120 0 80 35M137 87h66" stroke="white" stroke-width="4"/><circle cx="160" cy="51" r="42" fill="white"/><path d="M144 44l16-11 16 11-6 19h-20ZM152 11l8 9 8-9m-44 19 7 12-12 9m77-21-7 12 12 9m-64 33 7-10-16-2m55 12-7-10 16-2" fill="#0b1530"/><path d="M144 44l-13-2m29-22v13m16 11 13-2m-39 21-6 11m26-11 6 11"/>',
    culture:'<path d="M122 70V23l82-12v57" fill="none" stroke-width="8"/><g fill="#124cc4"><ellipse cx="105" cy="72" rx="20" ry="14"/><ellipse cx="187" cy="66" rx="20" ry="14"/></g>'
  };
  if(cat==='sports'&&title.startsWith('NHL'))art.sports='<path d="M84 9l64 79h68q17 0 13-15h-71L98 7Z" fill="#d6ff3d"/><path d="M164 46v14a26 9 0 0 0 52 0V46" fill="#124cc4"/><ellipse cx="190" cy="46" rx="26" ry="9" fill="#0b1530"/><path d="M63 93h198"/>';
  if(cat==='sports'&&title.startsWith('NBA'))art.sports='<circle cx="160" cy="52" r="43" fill="#ff9648"/><path d="M117 52h86M160 9v86M128 24q35 28 0 56M192 24q-35 28 0 56"/>';
  if(cat==='sports'&&title.startsWith('MLB'))art.sports='<circle cx="160" cy="52" r="43" fill="white"/><path stroke="#ff6038" stroke-width="5" stroke-dasharray="4 5" d="M128 24q35 28 0 56M192 24q-35 28 0 56"/>';
  return '<div class="daily-scene" aria-hidden="true"><svg preserveAspectRatio="xMidYMid meet" viewBox="0 0 320 104" xmlns="http://www.w3.org/2000/svg"><g stroke="#0b1530" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" fill="none">'+(cat === 'crypto' ? cryptoScene(cryptoSubject(title, img)) : Object.hasOwn(art, cat) ? art[cat] : art.culture)+'</g></svg>'+overlay+'</div>';
}
