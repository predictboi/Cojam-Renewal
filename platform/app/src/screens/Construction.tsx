import {diagnostic, measure} from './deviceCheck';
import {useEffect, useRef} from 'react';
import {Hand} from 'lucide-react';
import {currentLang} from '../i18n';
import {inlineText} from '../i18n/inline';
import './construction.css';
import idleUrl from './siteIdle.webp';
import liftUrl from './siteLift.webp';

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
const sites=[90,179,282,394,486];
const workSpots=[60,151,250,423,519];
const sizes=[1.1,.94,1.14,.96,1.07];
const degrees=Math.PI/180;
const mix=(a:number,b:number,t:number)=>a+(b-a)*t;
const translate=(x:number,y:number)=>'translate('+x+' '+y+')';
const aroundTower=(scale:number,slope:number)=>
  'matrix('+scale+' '+slope+' 0 1 '+(382*(1-scale))+' '+(-382*slope)+')';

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
      <g data-head=""><rect x="-15" y="-53" width="30" height="23" rx="10" fill="url(#cjSuit)" stroke="#142244"/>
      <rect x="-12" y="-47" width="24" height="14" rx="7" fill="#081224"/>
      <path d="M-10 -43Q-6 -46 7 -45" fill="none" stroke="#6f8ba8" strokeWidth="1.6"/>
      <path d="M-5 -41v4M4 -41v4" stroke="#fff" strokeLinecap="round" strokeWidth="2.6"/>
      <path d="M-16 -49C-17 -70 16 -70 16 -49" fill="url(#cjCap)" stroke="#99b712"/>
      <path d="M-4 -51V-63Q0 -66 4 -63V-51" fill="#dcff39" stroke="#b0d519" strokeWidth="1.5"/>
      <rect x="-19" y="-51" width="38" height="5" rx="2.5" fill="url(#cjSteel)" stroke="#90a823"/>
      <path d="M-12 -55Q-12 -58 -9 -59" fill="none" stroke="white" strokeWidth="2.2" strokeLinecap="round"/>
      </g>
      {[-1,1].map(d=><g data-arm="" key={d} transform={'translate('+d*12+' -30)'}>
        <path d={'M0 0l'+d*3+' 6v6'} stroke="#233653" strokeWidth="7" strokeLinecap="round" fill="none"/>
        {d===(index%2?-1:1) && <g data-tool="" transform={translate(d*3,12)}>
          {index===2 ? <g transform="rotate(23)"><path d="M0 2V24" stroke="#12345c" strokeWidth="6"/><path d="M0 8V24" stroke="#ff733f" strokeWidth="5"/></g> :
           index===1 || index===4 ? <g transform="rotate(-14)"><path d="M0 0V22" stroke="#26385b" strokeWidth="5"/><rect x="-10" y="16" width="20" height="9" rx="2" fill="url(#cjChrome)" stroke="#1b3256" strokeWidth="2"/></g> :
           <path d="M0 1v19m-5 4q0-10 10-5v5" stroke="#6a86a2" strokeWidth="5" strokeLinecap="round"/>}
        </g>}
        <circle cx={d*3} cy="12" r="4.6" fill="#3460a6" stroke="#102344" strokeWidth="1.6"/>
      </g>)}
    </g>
  </g>;
}

function Scene(){
  return <svg aria-hidden="true" viewBox="0 -48 580 430" fill="none" preserveAspectRatio="xMidYMid meet">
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
    <g data-sky="">
    <g transform="translate(-18 0) scale(1.07 1)" fill="#dbe4f3" opacity=".8">
      <path d="M0 244v-84h25v-21h30v26h18v-51h26v92h20v-76h41v60h44v21h35v54H0M445 264V151h35v-28h17v43h38v-40h24v73h21v65"/>
      <path stroke="#d2deee" strokeWidth="3" d="M86 120V91M134 136v-25M552 135V99"/>
    </g>
    <g stroke="#aabbd1" strokeWidth="2" opacity=".6" transform="translate(25 97) scale(.72)">
      <path d="M46 140V0h15v140M0 0h182v11H0zM4 0l49 -18L165 0M149 10v38M46 11l15 15 -15 15 15 15-15 15 15 15-15 15 15 15"/>
    </g>
    </g>
    <g data-ground="">
      <ellipse cx="290" cy="300" rx="283" ry="67" fill="url(#cjShadow)" opacity=".16"/>
      <g stroke="#9bb1ce" strokeWidth="1.2" opacity=".28">
        {Array.from({length:11},(_,i)=><path key={i} d={'M'+(130+i*32)+' 254L'+(5+i*57)+' 361'}/>)}
        {[264,279,301,329,361].map((y,i)=><path key={i} d={'M'+(88-16*i)+' '+y+'h'+(404+32*i)}/>)}
      </g>
    </g>
    <g data-stage="">
    <g transform="translate(0 -38)" stroke="#586665" strokeWidth="2.5">


      <path d="M372 83H393V295H372Z" fill="url(#cjSteel)" stroke="#889f1a"/>
      <path d="M375 85L391 101 375 117 391 133 375 149 391 165 375 181 391 197 375 213 391 229 375 245 391 261 375 277 391 293" stroke="#7d9416" strokeWidth="4"/>
      <path d="M393 85l7 5v205h-7Z" fill="#7f9814" stroke="#6d7d25"/>
      <g data-boom="">
      <path d="M90 64L382 17 554 64M240 64L382 17 500 64"/>
      <path d="M348 66L382 17 416 66" stroke="#9bb720" strokeWidth="6"/>
      <path d="M80 66L89 58H556L567 65" fill="#efff97" stroke="#bad334"/>
      <rect x="80" y="64" width="487" height="16" fill="url(#cjTruss)" stroke="#b7da16" strokeWidth="5"/>
      <path d="M78 82H569" stroke="#80911c" strokeWidth="2"/>
      <rect x="523" y="83" width="41" height="20" rx="2" fill="url(#cjSuit)"/>
      <path d="M524 91H563M524 98H563" stroke="#7892a3"/>
      </g>
      <path d="M339 83H415V116H339Z" fill="url(#cjSteel)" stroke="#93ab1c"/>
      <path d="M344 88H366V110H344ZM370 88H381V110H370Z" fill="url(#cjSuit)" stroke="#23334a"/>
      <path d="M345 100L355 89M349 107L364 91" stroke="#86a6c5"/>
      <path d="M388 91h21M388 97h21M388 103h21" stroke="#90a52c"/>
      <circle className="build-light" cx="382" cy="15" r="5" fill="#ff733f" stroke="white"/>
    </g>
    <ellipse cx="291" cy="271" rx="277" ry="18" fill="url(#cjShadow)" opacity=".45"/>
    {type.map(([x,shape],i)=><g key={i} transform={'translate('+x+' '+floor+')'}>
      <ellipse data-shade="" rx="61" ry="11" fill="url(#cjShadow)" opacity=".74"/>
      <g data-letter="" strokeWidth="30" strokeLinecap="round" strokeLinejoin="round">
        <g data-depth="">
          <path d={shape} transform="translate(5 7)" stroke="#1a2941" strokeWidth="32"/>
          <path d={shape} transform="translate(4 5)" stroke="#74839a" strokeWidth="31"/>
          <path d={shape} transform="translate(2 3)" stroke="#364354" strokeWidth="31"/>
        </g>
        <path d={shape} stroke="#253448" strokeWidth="32"/>
        <path d={shape} stroke="url(#cjChrome)"/>
        <path d={shape} stroke="white" strokeOpacity=".75" strokeWidth="24"/>
        <path d={shape} stroke="url(#cjChrome)" strokeWidth="22"/>
        <path d={shape} stroke="white" opacity=".54" strokeWidth="3" transform="translate(-5 -6)"/>
      </g>
    </g>)}
    <g data-dust="" fill="#fff" stroke="#b2c5df" strokeWidth="1">
      {sites.map((x,i)=><g key={x} transform={translate(x,292)}><g data-puff="">
        <circle cx="-35" cy="-2" r="10"/><circle cx="-21" cy="-7" r="14"/><circle cx="21" cy="-3" r="9"/><circle cx="33" cy="-6" r="12"/><circle cx="41" cy="-21" r="4"/>
      </g></g>)}
    </g>
    <g data-hoist="" transform="translate(287 83)">
      <rect x="-18" width="36" stroke="#152643" height="10" fill="url(#cjStripes)" rx="1"/>
      <path data-cable="" d="M-4 8V42M4 8V42" stroke="#374355" strokeWidth="2"/>
      <g data-hook="" transform="translate(0 42)">
        <path d="M-5 16L-23 34H23L5 16" stroke="#425370" strokeWidth="2"/>
        <rect x="-29" y="32" width="58" height="12" rx="3" fill="url(#cjStripes)" stroke="#122644" strokeWidth="2"/>
        <path d="M-29 32h58" stroke="#eaff79" strokeWidth="2"/>
        <rect x="-10" width="20" height="12" rx="3" fill="url(#cjSteel)" stroke="#77911d"/>
        <path d="M0 11v5a5 5 0 1 0 6 5" stroke="#203049" strokeWidth="3" strokeLinecap="round"/>
      </g>
    </g>
    </g>
    <g data-near="">
    <use href="#cjCone" x="22" y="293"/><use href="#cjCone" x="556" y="298"/>
    <g transform="translate(359 320)"><ellipse rx="25" ry="6" fill="url(#cjShadow)"/><rect x="-19" y="-18" width="38" height="18" rx="3" fill="#194799"/><rect x="-19" y="-16" width="38" height="6" fill="url(#cjStripes)"/><path d="M-6 -18v-5H6v5" stroke="#25314e" strokeWidth="3"/></g>
    </g>
    {sites.map(x=><path key={x} data-rope="" stroke="#24395e" strokeWidth="2.7"/>)}
    {[1,3,4,0,2].map(i=><g key={i} data-person={i}><Worker index={i}/></g>)}
    <g data-front="">
      <use href="#cjCone" transform="translate(126 366) scale(1.26)"/>
      <use href="#cjCone" transform="translate(453 371) scale(1.42)"/>
    </g>
  </svg>;
}

export default function Construction(){
  const scene=useRef<HTMLButtonElement>(null);
  const tr=inlineText(currentLang());
  useEffect(()=>{
    const button=scene.current!;
    const meter=diagnostic?measure(button):null;
    const motion=matchMedia('(prefers-reduced-motion: reduce)');
    const one=(key:string)=>button.querySelector<SVGElement>('[data-'+key+']')!;
    const all=(key:string)=>Array.from(button.querySelectorAll<SVGElement>('[data-'+key+']'));
    const letters=all('letter'), shades=all('shade'), depths=all('depth'), puffs=all('puff'), ropes=all('rope');
    const sky=one('sky'), front=one('front'), near=one('near'), stage=one('stage');
    const boom=one('boom'), hoist=one('hoist'), hook=one('hook'), cable=one('cable');
    const workers=sites.map((_,i)=>{
      const person=button.querySelector('[data-person="'+i+'"]')!;
      const part=(name:string)=>person.querySelector('[data-'+name+']')!;
      return {root:part('builder'),body:part('body'),head:part('head'),feet:part('feet'),
        arms:person.querySelectorAll('[data-arm]'),tool:part('tool')};
    });
    const move=(node:Element,value:string)=>node.setAttribute('transform',value);
    const canvas=button.querySelector('canvas')!;
    const svg=button.querySelector('svg')!;
    let site:ReturnType<typeof import('./siteCrew').createSite>=null;
    let stopped=false,visible=true;
    // Software WebGL may take hundreds of ms per frame. On persistent stalls
    // only, switch to an animated render of this same scene between gestures.
    const clip=button.querySelector('img')!;
    let cached=false,preparing=false,failed=false,ready=false;
    let idle:HTMLImageElement|undefined,lift:HTMLImageElement|undefined;
    let timer=0;
    function switchToClip(){
      if(!ready || stopped || failed || cached || started!==null || motion.matches ||
         !visible || document.hidden || !idle?.naturalWidth || !lift?.naturalWidth)return;
      cached=true;
      site?.dispose();
      site=null;
      cancelAnimationFrame(frame);
      clip.src=idleUrl;
      button.setAttribute('data-3d','');
      button.setAttribute('data-clip','');
      meter?.draw('WebP');
    }
    function prepareClips(){
      if(preparing || failed || motion.matches || !site ||
         (navigator as Navigator & {connection?:{saveData?:boolean}}).connection?.saveData)return;
      preparing=true;
      idle=new Image();
      lift=new Image();
      idle.src=idleUrl;
      lift.src=liftUrl;
      Promise.all([idle.decode(),lift.decode()]).then(()=>{
        ready=true;
        switchToClip();
      }).catch(()=>{failed=true});
    }
    function resetClip(){
      clearTimeout(timer);
      button.removeAttribute('data-working');
      if(cached && !stopped)clip.src=idleUrl;
    }
    function clipError(){
      failed=true;
      cached=false;
      resetClip();
      button.removeAttribute('data-clip');
      fallback();
    }
    clip.addEventListener('error',clipError);
    let level=0, slow=0, samples=0,previous=0,stalls=0;
    // Cap retina cost, then step down only after sustained missed frames.
    // Use the actual visible area, including short landscape screens.
    function sizeCanvas(){
      const rect=(site?canvas:svg).getBoundingClientRect();
      const width=Math.min(rect.width,rect.height*58/43);
      if(width<=0)return;
      const density=Math.min(window.devicePixelRatio||1,1.65);
      const pixels=Math.round(Math.min(700,width*density)*[1,.82,.68][level]);
      if(pixels!==canvas.width){
        canvas.width=pixels;
        canvas.height=Math.round(pixels*43/58);
      }
    }
    function fallback(){
      if(cached)return;
      failed=true;
      site?.dispose();
      site=null;
      button.removeAttribute('data-3d');
      resume();
    }
    canvas.addEventListener('webglcontextlost',fallback);
    import('./siteCrew').then(({createSite})=>{
      if(stopped)return;
      sizeCanvas();
      site=createSite(canvas);
      if(site){
        paint(performance.now());
        button.setAttribute('data-3d','');
      }
    }).catch(()=>{if(!stopped)fallback()});
    let frame=0, started:number|null=null, first=2, last=0;
    function paint(now:number){
      const still=motion.matches;
      const elapsed=started===null?10:Math.max(0,(now-started)/1000);
      const t=still?10:elapsed;
      const clock=still?0:now/1000;
      if(site){
        site.paint(elapsed,clock,first,still);
        meter?.draw('WebGL');
        return;
      }
      meter?.draw('SVG');
      const wave=Math.sin(clock*1.12);
      const focus=ease(t/.85)-ease((t-3.75)/1.14);
      const impact=Math.max(0,t-.48);
      const shake=t>.48?Math.sin(impact*42)*Math.exp(-impact*6)*6:0;
      // The lens follows the fall. Closer props travel faster than the skyline.
      const pan=(first-2)*5*focus+wave*3;
      move(sky,translate(-pan*.28,3*focus));
      move(stage,translate(pan*.45,shake));
      move(near,translate(pan,focus*6));
      move(front,translate(pan*1.7,focus*8));
      const dock=ease(t/1.2)-ease((t-3.78)/1.05);
      const yaw=mix(.84+.15*wave,.96,dock);
      const pitch=mix(.047*Math.cos(clock*1.12),-.028,dock);
      move(boom,aroundTower(yaw,pitch));
      letters.forEach((letter,i)=>{
        const local=t-Math.abs(i-first)*.065;
        const drop=clamp(local/.46);
        const bounce=Math.max(0,local-.46);
        const rebound=.21*Math.abs(Math.sin(bounce*15))*Math.exp(-bounce*5);
        const pull=.44*ease((local-1.52)/.66)+.56*ease((local-2.46)/.91);
        const amount=still && elapsed<.24 ? .21 : Math.max(0,drop*drop-rebound-pull);
        const side=i%2===0?1:-1;
        const angle=side*amount*7;
        const rad=angle*degrees;
        const squash=Math.cos(amount*1.28);
        const rise=(i===2?18:7)*Math.sin(Math.PI*clamp((local-3.1)/.55));
        const z=amount*33-rise;
        const stretch=1+.06*amount;
        move(letter,translate(0,z)+' rotate('+angle+') scale('+stretch+' '+squash+')');
        // Keep a visible bevel even when the face lies almost flat on the floor.
        move(depths[i],translate(amount*2,-amount*18/squash));
        move(shades[i],translate(0,amount*21)+' scale(1 '+(1+amount*1.65+rise*.02)+')');
        const dust=clamp(bounce/.48);
        move(puffs[i],translate(0,-25*dust)+' scale('+(1+dust*.5)+')');
        puffs[i].setAttribute('opacity',String(.86*Math.sin(Math.PI*dust)));
        // Project the attachment point with the same matrix as the letter.
        const u=[-14,0,23,0,39][i]*stretch;
        const v=-[97,100,100,102,100][i]*squash;
        const ax=type[i][0]+u*Math.cos(rad)-v*Math.sin(rad);
        const ay=floor+z+u*Math.sin(rad)+v*Math.cos(rad);
        if(i===2){
          // Trolley travels along the rotating jib. Its spreader locks onto the J.
          const idleX=382+(-179+101*Math.sin(clock*1.32))*yaw;
          const x=mix(idleX,ax,dock);
          const y=45+pitch*(x-382)/yaw;
          const reach=mix(42+16*Math.cos(clock*2.64),ay-y-44,dock);
          const sway=10*Math.cos(clock*1.32)*(1-dock);
          move(hoist,translate(x,y));
          move(hook,translate(sway,reach)+' rotate('+(sway*-.7)+')');
          cable.setAttribute('d','M-5 8L'+(sway-5)+' '+reach+'M5 8L'+(sway+5)+' '+reach);
        }
        const approach=ease((local-.18)/1.05)-ease((local-3.87)/1.06);
        const effort=ease((local-1.11)/.38)-ease((local-3.25)/.34);
        const tug=Math.sin(Math.PI*clamp((local-1.52)/.66))+
          Math.sin(Math.PI*clamp((local-2.46)/.91));
        const cheer=Math.sin(Math.PI*clamp((local-3.52)/.43));
        const phase=clock*1.63+i*1.47;
        const patrol=still?0:Math.sin(phase);
        const walk=still?0:Math.abs(Math.cos(phase))*(1-approach)+Math.sin(approach*Math.PI);
        const stride=walk*Math.sin(clock*14+i);
        const facing=i<3?1:-1;
        const x=mix(sites[i]+patrol*(i===2?36:24),workSpots[i],approach)-facing*tug*11;
        const y=mix(333+(i%2?-15:9)+patrol*9,351-(i%2)*11,approach);
        const size=sizes[i]*(1+approach*.11+patrol*.038);
        const lean=facing*effort*(22-48*tug)+stride*5;
        const crouch=effort*(9-13*tug)-Math.abs(stride)*4-16*cheer;
        const {root,body,feet,arms,tool,head}=workers[i];
        move(root,translate(x,y)+' scale('+size+')');
        move(body,translate(0,crouch)+' rotate('+lean+' 0 -16)');
        move(head,'rotate('+((still?0:Math.sin(phase*2)*9)-lean*.6)+' 0 -34)');
        tool.setAttribute('opacity',String(1-approach));
        let endX=x, endY=y;
        const work=still?0:(.5+.5*Math.sin(clock*(i===2?3:5)+i))**2;
        for(let n=0;n<2;n++){
          const d=n?1:-1;
          move(feet.children[n],translate(d*6,-18-Math.max(0,stride*d)*5-15*cheer)+' rotate('+(stride*d*37+d*effort*14)+')');
          const swing=d*stride*33-(n===i%2?0:d*(28+95*work));
          const reach=mix(swing,-d*(117+41*tug),effort)*(1-cheer)-d*138*cheer;
          if(d===facing){
            // Rotate the glove first around the shoulder, then around the hip.
            const a=reach*degrees, b=lean*degrees;
            const px=d*12+d*3*Math.cos(a)-12*Math.sin(a);
            const py=-14+d*3*Math.sin(a)+12*Math.cos(a);
            endX=x+size*(px*Math.cos(b)-py*Math.sin(b));
            endY=y+size*(crouch-16+px*Math.sin(b)+py*Math.cos(b));
          }
          move(arms[n],translate(d*12,-30)+' rotate('+reach+')');
        }
        const slack=(1-effort)*19+5*(1-tug);
        ropes[i].setAttribute('d','M'+(ax+pan*.45)+' '+(ay+shake)+' Q'+((ax+endX)/2)+' '+((ay+endY)/2+slack)+' '+endX+' '+endY);
        ropes[i].setAttribute('opacity',String(i===2?0:effort));
      });
    }
    function tick(now:number){
      frame=0;
      if(stopped||document.hidden||!visible||cached)return;
      if(started!==null && now-started>=(motion.matches?260:5250)){
        started=null;
        button.removeAttribute('data-working');
        switchToClip();
        if(cached)return;
      }
      if(now-last>=30 || motion.matches || last===0){
        if(site && !motion.matches && !preparing){
          // A severely stalled renderer should not need 30 frames to recover.
          stalls=previous && now-previous>105?stalls+1:0;
          if(stalls===4 && level<2){
            level=2;
            sizeCanvas();
            prepareClips();
          }
          if(previous && now-previous>(level===2?72:48))slow++;
          previous=now;
          if(++samples===10){
            if(slow>=6){
              if(level<2){level++;sizeCanvas()}
              else prepareClips();
            }
            samples=slow=0;
          }
        }
        paint(now);
        last=now;
      }
      if(!motion.matches || started!==null)frame=requestAnimationFrame(tick);
    }
    function resume(){
      cancelAnimationFrame(frame);
      stalls=previous=last=0;
      if(cached && motion.matches){
        cached=false;
        resetClip();
        clip.removeAttribute('src');
        button.removeAttribute('data-clip');
        button.removeAttribute('data-3d');
      }
      switchToClip();
      if(cached)return;
      if(!stopped && !document.hidden && visible)frame=requestAnimationFrame(tick);
    }
    const observer=typeof IntersectionObserver==='undefined'?null:new IntersectionObserver(([entry])=>{
      visible=entry.isIntersecting;
      resume();
    });
    observer?.observe(button);
    const resize=()=>{if(!cached)sizeCanvas();resume()};
    window.addEventListener('resize',resize);
    document.addEventListener('visibilitychange',resume);
    function begin(e:MouseEvent){
      if(cached){
        if(button.hasAttribute('data-working'))return;
        button.setAttribute('data-working','');
        clip.src=liftUrl;
        timer=window.setTimeout(resetClip,5250);
        return;
      }
      if(started!==null)return;
      const rect=(site?canvas:svg).getBoundingClientRect();
      first=e.detail?Math.max(0,Math.min(4,Math.floor((e.clientX-rect.left)*5/rect.width))):2;
      started=performance.now();
      button.setAttribute('data-working','');
      resume();
    }
    paint(performance.now());
    motion.addEventListener('change',resume);
    button.addEventListener('click',begin);
    resume();
    return ()=>{
      cancelAnimationFrame(frame);
      stopped=true;
      meter?.close();
      clearTimeout(timer);
      clip.removeEventListener('error',clipError);
      observer?.disconnect();
      document.removeEventListener('visibilitychange',resume);
      window.removeEventListener('resize',resize);
      site?.dispose();
      canvas.removeEventListener('webglcontextlost',fallback);
      motion.removeEventListener('change',resume);
      button.removeEventListener('click',begin);
    };
  },[]);
  return <><button type="button" ref={scene} className="build-scene">
    <Scene/>
    <canvas aria-hidden="true" width="406" height="301"/>
    <img alt="" aria-hidden="true" width="356" height="264"/>
    <span><Hand size={16} aria-hidden="true"/>{tr('COJAM 글자를 톡 눌러 보세요','Tap the COJAM letters','COJAMの文字をタップしてみてね','Chạm vào chữ COJAM thử nhé')}</span>
  </button>
  {diagnostic && <section data-readout="" style={{margin:'0 0 10px',background:'#fff',color:'#101a37',padding:'12px 14px',borderRadius:16}}>
    <strong style={{fontSize:15}}>3D 성능 측정</strong>
    <output style={{display:'block',fontSize:13,lineHeight:1.6,whiteSpace:'pre-line',fontVariantNumeric:'tabular-nums'}}/>
    <button type="button" hidden style={{border:0,background:'#164bc2',color:'white',padding:'12px 18px',borderRadius:12,marginTop:6,fontWeight:700}}>결과 복사</button>
  </section>}</>;
}
