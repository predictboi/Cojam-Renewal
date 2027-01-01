import {useEffect, useRef} from 'react';
import {Hand} from 'lucide-react';
import {currentLang} from '../i18n';
import {inlineText} from '../i18n/inline';
import './construction.css';

// Local coordinates put the foot of each letter on the ground at y=265.
const type = [
  [81,'M28 -75 A40 40 0 1 0 28 -15'],
  [187,'M0 -85 A40 40 0 1 1 -0.01 -85Z'],
  [282,'M23 -85 V-31 A22 22 0 0 1 -21 -31'],
  [375,'M-37 -5 L-4 -84 Q0 -93 4 -84 L37 -5 M-22 -34 H22'],
  [493,'M-39 -5 V-85 L0 -32 L39 -85 V-5'],
] as const;
const floor=265;
const clamp=(v:number)=>Math.min(1,Math.max(0,v));
function ease(t:number){t=clamp(t);return t*t*(3-2*t)}
const sites=[92,201,296,380,498];

function Worker({index}:{index:number}){
  return <g data-builder="" transform={'translate('+sites[index]+' 309)'}>
    <ellipse cy="1" rx="22" ry="4" fill="url(#cjShadow)"/>
    <g data-feet="">
      {[-1,1].map(d=><g key={d} transform={'translate('+d*6+' -18)'}>
        <path d="M0 0V14" stroke="#1e3049" strokeWidth="9"/>
        <rect x={d===1?-5:-9} y="11" width="14" height="7" rx="3" fill="#10182a"/>
      </g>)}
    </g>
    <g data-body="">
      <rect x="-13" y="-37" width="26" height="25" rx="7" fill="url(#cjSuit)"/>
      <path d="M-8 -36L-6 -21H6L9 -36M-11 -19H11" stroke="#d1f632" strokeWidth="3" fill="none"/>
      <rect x="-15" y="-53" width="30" height="23" rx="10" fill="url(#cjSuit)" stroke="#142244"/>
      <rect x="-12" y="-47" width="24" height="14" rx="7" fill="#081224"/>
      <path d="M-10 -43Q-6 -46 7 -45" fill="none" stroke="#6f8ba8" strokeWidth="1.6"/>
      <path d="M-5 -41v4M4 -41v4" stroke="#fff" strokeLinecap="round" strokeWidth="2.6"/>
      <path d="M-16 -49C-17 -70 16 -70 16 -49" fill="url(#cjCap)" stroke="#99b712"/>
      <path d="M-4 -51V-63Q0 -66 4 -63V-51" fill="#dcff39" stroke="#b0d519" strokeWidth="1.5"/>
      <rect x="-19" y="-51" width="38" height="5" rx="2.5" fill="url(#cjSteel)" stroke="#90a823"/>
      <path d="M-12 -55Q-12 -58 -9 -59" fill="none" stroke="white" strokeWidth="2.2" strokeLinecap="round"/>
      {[-1,1].map(d=><g data-arm="" key={d} transform={'translate('+d*12+' -30)'}>
        <path d={'M0 0l'+d*3+' 6v6'} stroke="#233653" strokeWidth="7" strokeLinecap="round" fill="none"/>
        <circle cx={d*3} cy="12" r="4.6" fill="#3460a6" stroke="#102344" strokeWidth="1.6"/>
      </g>)}
    </g>
  </g>;
}

function Scene(){
  return <svg aria-hidden="true" viewBox="0 0 580 344" fill="none" preserveAspectRatio="xMidYMid meet">
    <defs>
      <linearGradient id="cjChrome" x2="0" y2="1">
        {['#333f50','#d3deed','#fff','#8796aa','#27303f','#f9ffff','#a1afbc','#28303e','#fff'].map((c,i)=>
          <stop key={i} offset={[0,.08,.25,.46,.5,.54,.74,.91,1][i]} stopColor={c}/>)}
      </linearGradient>
      <linearGradient id="cjSteel" x2="0" y2="1"><stop stopColor="#fbffc7"/><stop offset=".37" stopColor="#e2ff48"/><stop offset=".82" stopColor="#b9de16"/><stop offset="1" stopColor="#91a80c"/></linearGradient>
      <linearGradient id="cjSuit" x2="1" y2=".4"><stop stopColor="#547199"/><stop offset=".45" stopColor="#263b5e"/><stop offset="1" stopColor="#0a1831"/></linearGradient>
      <radialGradient id="cjCap" cx=".32" cy=".26" r=".75"><stop stopColor="#faffb0"/><stop offset=".6" stopColor="#dcff26"/><stop offset="1" stopColor="#a1c000"/></radialGradient>
      <radialGradient id="cjShadow"><stop stopColor="#1b2a45" stopOpacity=".55"/><stop offset="1" stopColor="#334f82" stopOpacity="0"/></radialGradient>
      <pattern id="cjTruss" patternUnits="userSpaceOnUse" width="32" height="16"><path d="M0 0L16 16 32 0" stroke="#758d0b" strokeWidth="4"/><path d="M0 0L16 16 32 0" stroke="#dbfc3c" strokeWidth="2.6"/></pattern>
      <pattern id="cjStripes" patternUnits="userSpaceOnUse" width="10" height="10" patternTransform="rotate(30)"><rect width="10" height="10" fill="#d9fa28"/><rect width="5" height="10" fill="#18213b"/></pattern>
      <g id="cjCone">
        <ellipse rx="18" ry="4" fill="url(#cjShadow)"/><path d="M-11 -1L-1 -30H1L11 -1" fill="url(#cjSteel)" stroke="#abc119"/>
        <path d="M-6 -10L-4 -17H4L6 -10" fill="white"/><rect x="-14" y="-4" width="28" height="5" rx="2" fill="#283544"/>
      </g>
    </defs>
    <g fill="#dbe4f3" opacity=".8">
      <path d="M0 244v-84h25v-21h30v26h18v-51h26v92h20v-76h41v60h44v21h35v54H0M445 264V151h35v-28h17v43h38v-40h24v73h21v65"/>
      <path stroke="#d2deee" strokeWidth="3" d="M86 120V91M134 136v-25M552 135V99"/>
    </g>
    <g stroke="#aabbd1" strokeWidth="2" opacity=".6" transform="translate(25 97) scale(.72)">
      <path d="M46 140V0h15v140M0 0h182v11H0zM4 0l49 -18L165 0M149 10v38M46 11l15 15 -15 15 15 15-15 15 15 15-15 15 15 15"/>
    </g>
    <g stroke="#586665" strokeWidth="2.5">
      <path d="M198 64L382 17 554 64M301 64L382 17 500 64"/>
      <path d="M348 66L382 17 416 66" stroke="#9bb720" strokeWidth="6"/>
      <path d="M372 83H393V255H372Z" fill="url(#cjSteel)" stroke="#889f1a"/>
      <path d="M375 85L391 101 375 117 391 133 375 149 391 165 375 181 391 197 375 213 391 229" stroke="#7d9416" strokeWidth="4"/>
      <rect x="188" y="64" width="379" height="16" fill="url(#cjTruss)" stroke="#b7da16" strokeWidth="5"/>
      <path d="M186 82H569" stroke="#80911c" strokeWidth="2"/>
      <rect x="523" y="83" width="41" height="20" rx="2" fill="url(#cjSuit)"/>
      <path d="M524 91H563M524 98H563" stroke="#7892a3"/>
      <path d="M339 83H415V116H339Z" fill="url(#cjSteel)" stroke="#93ab1c"/>
      <path d="M344 88H366V110H344ZM370 88H381V110H370Z" fill="url(#cjSuit)" stroke="#23334a"/>
      <path d="M345 100L355 89M349 107L364 91" stroke="#86a6c5"/>
      <path d="M388 91h21M388 97h21M388 103h21" stroke="#90a52c"/>
      <circle className="build-light" cx="382" cy="15" r="5" fill="#ff733f" stroke="white"/>
    </g>
    <ellipse cx="291" cy="271" rx="277" ry="18" fill="url(#cjShadow)" opacity=".45"/>
    {type.map(([x,shape],i)=><g key={i} transform={'translate('+x+' '+floor+')'}>
      <ellipse rx="61" ry="11" fill="url(#cjShadow)" opacity=".74"/>
      <g data-letter="" strokeWidth="30" strokeLinecap="round" strokeLinejoin="round">
        <path d={shape} transform="translate(2 4)" stroke="#374252" strokeWidth="31"/>
        <path d={shape} stroke="#253448" strokeWidth="32"/>
        <path d={shape} stroke="url(#cjChrome)"/>
        <path d={shape} stroke="white" strokeOpacity=".75" strokeWidth="24"/>
        <path d={shape} stroke="url(#cjChrome)" strokeWidth="22"/>
        <path d={shape} stroke="white" opacity=".54" strokeWidth="3" transform="translate(-5 -6)"/>
      </g>
    </g>)}
    <g data-hoist="" transform="translate(287 83)">
      <rect x="-15" width="30" height="8" fill="url(#cjStripes)" rx="1"/>
      <path data-cable="" d="M-4 8V42M4 8V42" stroke="#374355" strokeWidth="2"/>
      <g data-hook="" transform="translate(0 42)">
        <rect x="-8" width="16" height="11" rx="3" fill="url(#cjSteel)" stroke="#77911d"/>
        <path d="M0 11v5a5 5 0 1 0 6 5" stroke="#203049" strokeWidth="3" strokeLinecap="round"/>
      </g>
    </g>
    <use href="#cjCone" x="35" y="295"/><use href="#cjCone" x="553" y="308"/><use href="#cjCone" x="238" y="325"/>
    <g transform="translate(420 293)"><ellipse rx="25" ry="6" fill="url(#cjShadow)"/><rect x="-19" y="-18" width="38" height="18" rx="3" fill="#194799"/><rect x="-19" y="-16" width="38" height="6" fill="url(#cjStripes)"/><path d="M-6 -18v-5H6v5" stroke="#25314e" strokeWidth="3"/></g>
    {sites.map((_,i)=><g key={i}><path data-rope="" stroke="#314668" strokeWidth="2.3"/><Worker index={i}/></g>)}
  </svg>;
}

export default function Construction(){
  const scene=useRef<HTMLButtonElement>(null);
  const tr=inlineText(currentLang());
  useEffect(()=>{
    const button=scene.current!;
    const motion=matchMedia('(prefers-reduced-motion: reduce)');
    const one=(key:string)=>button.querySelector<SVGElement>('[data-'+key+']')!;
    const all=(key:string)=>Array.from(button.querySelectorAll<SVGElement>('[data-'+key+']'));
    const letters=all('letter'), crew=all('builder'), bodies=all('body'), arms=all('arm'), feet=all('feet'), ropes=all('rope');
    const hoist=one('hoist'), hook=one('hook'), cable=one('cable');
    const move=(node:Element,value:string)=>node.setAttribute('transform',value);
    const translate=(x:number,y:number)=>'translate('+x+' '+y+')';
    let frame=0, started=0, first=2;
    function paint(elapsed:number){
      const still=motion.matches;
      const t=still?4.5:elapsed;
      letters.forEach((letter,i)=>{
        const local=t-Math.abs(i-first)*.065;
        // Rotate towards the ground, then rebound on impact. The team lifts in two pulls.
        const drop=clamp(local/.43);
        const impact=Math.max(0,local-.43);
        const rebound=.18*Math.abs(Math.sin(impact*16))*Math.exp(-impact*6);
        const pull=.46*ease((local-1.4)/.56)+.54*ease((local-2.13)/.73);
        const amount=still && elapsed<.24 ? .24 : Math.max(0,drop*drop-rebound-pull);
        const side=(i%2===0?1:-1);
        const angle=amount*side*9;
        const squash=Math.cos(amount*1.33);
        move(letter,'rotate('+angle+') scale(1 '+squash+')');
        if(i===2){
          // Keep the hook coupled to the upper rim of the J throughout the lift.
          const latched=ease((local-.36)/.72)*(1-ease((local-2.88)/.63));
          const rad=angle*Math.PI/180;
          const x=282+23*Math.cos(rad)+98*squash*Math.sin(rad);
          const y=floor+23*Math.sin(rad)-98*squash*Math.cos(rad);
          const line=42+(y-83-23-42)*latched;
          move(hoist,translate(287+(x-287)*latched,83));
          move(hook,translate(0,line));
          cable.setAttribute('d','M-4 8V'+line+'M4 8V'+line);
        }
        const approach=ease((local-.3)/.75)-ease((local-3.05)/.8);
        const walking=(approach>0 && approach<1);
        const stride=walking?Math.sin(local*25):0;
        const x=sites[i]+(type[i][0]+side*12-sites[i])*approach;
        const y=309+(i%2?10:-6)+(i%2?-23:-14)*approach-Math.abs(stride)*3;
        const effort=approach*(1-ease((local-2.8)/.28));
        const lift=Math.sin(4*Math.PI*pull);
        const cheer=Math.sin(Math.PI*clamp((local-2.87)/.5));
        const lean=effort*(13-12*lift)*side+stride*4;
        move(crew[i],translate(x,y));
        move(bodies[i],'rotate('+lean+' 0 -16)');
        for(let n=0;n<2;n++){
          const d=n?1:-1;
          move(feet[i].children[n],translate(d*6,-18)+' rotate('+stride*d*30+')');
          move(arms[i*2+n],translate(d*12,-30)+' rotate('+(-d*(122*effort+12*effort*lift+132*cheer)+stride*28)+')');
        }
        const anchorX=i===2?24:0;
        const ax=type[i][0]+anchorX+side*12*amount*squash;
        const ay=floor-74*squash;
        const tension=ease((local-1.05)/.2)*(1-ease((local-2.78)/.22));
        const endX=x+Math.sin(lean*Math.PI/180)*22;
        ropes[i].setAttribute('d','M'+ax+' '+ay+' Q'+((ax+endX)/2)+' '+((ay+y-35)/2+12*(1-tension))+' '+endX+' '+(y-36));
        ropes[i].setAttribute('opacity',String(tension));
      });
    }
    function tick(now:number){
      const t=(now-started)/1000;
      if(t<(motion.matches ? .26 : 4.18)){
        paint(t);
        frame=requestAnimationFrame(tick);
      } else {
        paint(5);
        frame=0;
        button.removeAttribute('data-working');
      }
    }
    function begin(e:MouseEvent){
      if(frame)return;
      const rect=button.querySelector('svg')!.getBoundingClientRect();
      first=e.detail?Math.max(0,Math.min(4,Math.floor((e.clientX-rect.left)*5/rect.width))):2;
      started=performance.now();
      button.setAttribute('data-working','');
      frame=requestAnimationFrame(tick);
    }
    paint(5);
    button.addEventListener('click',begin);
    return ()=>{cancelAnimationFrame(frame);button.removeEventListener('click',begin)};
  },[]);
  return <button type="button" ref={scene} className="build-scene">
    <Scene/>
    <span><Hand size={16} aria-hidden="true"/>{tr('COJAM 글자를 톡 눌러 보세요','Tap the COJAM letters','COJAMの文字をタップしてみてね','Chạm vào chữ COJAM thử nhé')}</span>
  </button>;
}
