import {frame,identity,renderer,type Frame} from './siteRenderer';
import {radians} from './siteGeometry';

const clamp=(x:number)=>Math.max(0,Math.min(x,1));
function ease(x:number){x=clamp(x);return x*x*(3-2*x)}
const mix=(a:number,b:number,t:number)=>a+(b-a)*t;
const lime=0xdafa0e,olive=0x819502,navy=0x293149,black=0x12151f,white=0xfafbef;
const pos=(x:number,y:number,z:number)=>frame(identity,x,y,z);
const xs=[-211,-104,-11,87,202];
const patrol=[-190,-105,-7,90,185];
const stations=[-198,-119,-43,114,201];

export function createSite(canvas:HTMLCanvasElement){
  const gpu=renderer(canvas);
  if(!gpu)return null;
  const {draw,render,dispose}=gpu;
  const ball=(p:Frame,x:number,y:number,z:number,c:number,g=0)=>draw('ball',p,x,y,z,c,g);
  const block=(p:Frame,x:number,y:number,z:number,c:number,g=0)=>draw('block',p,x,y,z,c,g);
  const shadow=(x:number,z:number,w:number,h:number,a:number)=>draw('shadow',pos(x,.02,z),w,1,h,0,-a);
  function bar(a:Frame,b:Frame,r:number,c:number,g=0){
    const x=b[9]-a[9],y=b[10]-a[10],z=b[11]-a[11];
    const length=Math.hypot(x,y,z);
    if(length<.001)return;
    const mid=frame(identity,a[9]+x/2,a[10]+y/2,a[11]+z/2,
      Math.atan2(Math.hypot(x,z),y),Math.atan2(x,z));
    draw('rod',mid,r,length/2,r,c,g);
  }
  function tower(time:number,dock:number,target:Frame){
    const base=pos(104,0,-94);
    const mast=(x:number,y:number,z:number)=>frame(base,x,y,z);
    block(mast(0,6,0),24,6,23,navy);
    shadow(104,-94,69,47,.73);
    for(const side of [-11,11]){
      for(const z of [-10,10])bar(mast(side,0,z),mast(side,224,z),2.6,lime,.2);
      for(let i=0;i<10;i++){
        const a=i%2?11:-11;
        bar(mast(a,i*22,side),mast(-a,i*22+22,side),1.8,side<0?olive:lime);
      }
    }
    // The slewing angle and trolley radius converge on the actual lifting lug.
    const dx=target[9]-base[9],dz=target[11]-base[11];
    const angle=mix(.32+.36*Math.sin(time*1.15),Math.atan2(dz,-dx),dock);
    const jib=frame(base,0,228,0,0,angle);
    const point=(x:number,y:number,z=0)=>frame(jib,x,y,z);
    const girder=(x1:number,y1:number,x2:number,y2:number,r:number,c:number,z=0)=>
      bar(point(x1,y1,z),point(x2,y2,z),r,c,.18);
    for(const side of [-8,8]){
      girder(-260,0,129,0,2.6,side<0?olive:lime,side);
      girder(-260,16,129,16,2.6,lime,side);
      for(let i=0;i<24;i++){
        const x=-260+i*16, y=i%2?16:0;
        girder(x,y,x+16,16-y,1.9,side<0?olive:lime,side);
        bar(point(x,y,-8),point(x,y,8),1.3,lime);
      }
    }
    for(const x of [-254,-132,124])girder(x,16,0,57,1.15,navy);
    for(const x of [-23,23])girder(x,16,0,57,3,lime);
    ball(point(0,58),4,4,4,0xff5820,.9);
    block(point(105,-12),20,12,12,navy);
    for(let i=0;i<3;i++)block(point(105,-5-i*7),21,1,13,0x71767b);
    block(point(-6,-16,12),34,16,13,lime);
    block(point(-24,-14,14),14,12,13,0x253040,.72);
    block(point(-24,-14,27),1,13,1,lime);
    for(let i=0;i<4;i++)block(point(12,-7-i*5,25),9,1,1,olive);
    const travel=mix(161+80*Math.sin(time*1.37),Math.hypot(dx,dz),dock);
    const cart=point(-travel,-3);
    block(cart,16,5,11,black);
    const hook=pos(cart[9]+(1-dock)*9*Math.cos(time*1.37),mix(159+17*Math.sin(time*2),target[10]+21,dock),cart[11]);
    for(const d of [-1,1]){
      bar(frame(cart,5*d,0,0),frame(hook,4*d,0,0),1,black);
      bar(hook,frame(hook,18*d,-16,0),1.15,black);
    }
    ball(hook,7,8,6,lime,.5);
    block(frame(hook,0,-17,0),23,4,5,black);
    for(let i=-2;i<3;i++)block(frame(hook,i*9,-17,5,0,0,-.4),2.1,4.2,1,lime);
  }

  function worker(i:number,t:number,clock:number,still:boolean,anchor:Frame){
    const approach=ease((t-.22)/.98)-ease((t-3.86)/1.03);
    const pull=ease((t-1.06)/.39)-ease((t-3.29)/.34);
    const tug=Math.sin(Math.PI*clamp((t-1.52)/.66))+Math.sin(Math.PI*clamp((t-2.46)/.91));
    const phase=clock*1.6+i*1.5, sway=still?0:Math.sin(phase);
    const cheers=Math.sin(Math.PI*clamp((t-3.56)/.44));
    const facing=i<3?1:-1;
    const x=mix(patrol[i]+sway*(i===2?32:20),stations[i],approach)-facing*7*tug;
    const z=mix([92,149,114,156,86][i]+9*sway,144+(i%2)*25,approach)+tug*14;
    const step=still?0:Math.sin(clock*12+i)*(Math.abs(Math.cos(phase))*(1-approach)+Math.sin(approach*Math.PI));
    const turn=mix(.87*Math.cos(phase)+facing*.3,Math.atan2(anchor[9]-x,anchor[11]-z),approach);
    const ground=frame(identity,x,0,z,0,turn);
    const root=frame(ground,0,12*cheers,0);
    shadow(x,z,42,29,.4);
    const torso=frame(root,0,17+Math.abs(step)*2-pull*(5-6*tug),0,.11+( .43-.81*tug)*pull,0,step*.09);
    for(const d of [-1,1]){
      const foot=frame(root,d*6,4+Math.max(0,step*d)*5,d*step*10+2);
      const hip=frame(torso,d*5,0,0);
      bar(hip,foot,4.8,navy);
      ball(foot,6,4.4,8.4,black,.18);
      shadow(foot[9],foot[11],14,17,.55*(1-cheers));
    }
    ball(frame(torso,0,8,0),12.5,14,9.8,navy,.08);
    draw('rod',frame(torso,0,5,0),12.4,1.9,10.2,lime);
    draw('rod',frame(torso,0,1,0),12.1,2,10,black);
    block(frame(torso,0,1,10),3,1.8,1,0xabb2bd,.4);
    for(const side of [-1,1]){
      block(frame(torso,6*side,11,7.9,-.16,0,-.12*side),1.6,7,1,lime);
      block(frame(torso,6*side,11,-7.9,.16,0,-.12*side),1.6,7,1,lime);
      block(frame(torso,11*side,2,0),2.5,4,4,0x584a39);
    }
    const head=frame(torso,0,27,0,-.07-.24*pull,.36*Math.sin(phase*1.4),-.07*sway);
    ball(head,15.5,15,14.5,0x242634,.38);
    ball(frame(head,0,-2.6,5.6),14.8,10.2,11,0x0c101d,.75);
    for(const d of [-1,1]){
      ball(frame(head,d*5,-3,16),1.45,2.8,1,white,.2);
      ball(frame(head,d*15,-3,0),2.3,5,4,black,.2);
    }
    draw('hat',frame(head,0,3,0),19,15.5,18.7,lime,.7);
    ball(frame(head,0,3,2),20.5,2.4,21.4,lime,.63);
    ball(frame(head,0,3.7,0),3.1,16.2,19.5,0xccea09,.62);
    ball(frame(head,0,6,18.6),4,4,.9,navy);
    ball(frame(head,0,6,19.3),2.1,2.1,.6,white);
    for(const d of [-1,1]){
      const active=d===(i%2?1:-1);
      const wave=active&&!still?(.5+.5*Math.sin(clock*4.8+i))**2:0;
      const arm=frame(torso,11*d,14,0,mix(step*d*.61-.3-wave*1.35,-1.55-tug*.63,pull)-cheers*1.94,0,d*mix(.27,.07,pull));
      const elbow=frame(arm,0,-9,0),glove=frame(elbow,0,-7,5,-.65);
      bar(arm,elbow,4.6,navy);ball(arm,4.8,4.8,4.8,navy);
      ball(elbow,4.6,4.6,4.6,navy);
      bar(elbow,glove,4.1,navy);
      ball(glove,5,4.8,4.8,0x414659,.24);
      if(active && approach<.92){
        const length=(1-approach)*15;
        const tip=frame(glove,0,-length,0);
        bar(glove,tip,2.2,i===2?0xff8526:0x9e6837);
        if(i!==2)block(tip,3,3.6,9,0xb5bdc9,.63);
      }
      if(active && i!==2 && pull>.03)
        bar(glove,anchor,1.1*pull,0x483c2c);
    }
  }

  function paint(elapsed:number,clock:number,first:number,still:boolean){
    const t=still?10:elapsed;
    const focus=ease(t/.95)-ease((t-3.7)/1.22);
    const yaw=.084+.052*Math.sin(clock*.89)+.044*focus*(first-2);
    const pitch=.233+.145*focus;
    const hit=Math.max(0,t-.46);
    const shake=Math.sin(39*hit)*Math.exp(-6*hit)*5;
    for(let i=0;i<5;i++){
      const local=t-Math.abs(i-first)*.065;
      const fall=clamp(local/.46),bounce=Math.max(0,local-.46);
      const rise=.44*ease((local-1.52)/.66)+.56*ease((local-2.46)/.91);
      const down=still&&elapsed<.24?.18:Math.max(0,fall*fall-rise-.18*Math.abs(Math.sin(16*bounce))*Math.exp(-bounce*5));
      const angle=down*89*radians;
      const height=[51,52,52,51,52][i];
      const hop=(i===2?16:5)*Math.sin(Math.PI*clamp((local-3.1)/.55));
      const center=frame(identity,xs[i],Math.hypot(height*Math.cos(angle),18*Math.sin(angle))+hop,
        height*Math.sin(angle),angle,0,.035*Math.sin(i*5)*down);
      draw(i,center,1,1,1,0xffffff,2);
      shadow(xs[i],center[11],106,46+down*55,.45);
      shadow(xs[i],center[11],78,15+down*65,.76-hop*.025);
      const anchor=frame(center,[-12,0,26,0,38][i],height,0);
      if(i===2)tower(clock,ease(t/1.1)-ease((t-3.82)/1.05),anchor);
      worker(i,local,clock,still,anchor);
      if(bounce>0&&bounce<.48){
        const b=bounce/.48;
        for(let j=0;j<6;j++){
          const size=(1-b)*(4+j%3);
          ball(pos(xs[i]+(j-2.5)*17,5+b*(19+j%3*10),87+22*b),size,size,size,0xe6e1d6);
        }
      }
    }
    for(const [x,z] of [[-153,173],[148,190],[-247,44],[240,43]]){
      const base=pos(x,2,z);
      shadow(x,z,30,23,.55);
      block(base,11,2,11,black);
      for(let j=0;j<7;j++)draw('rod',frame(base,0,3+j*3,0),9-j,1.65,9-j,j===3||j===4?white:lime,.28);
    }
    render(yaw,pitch,shake-7-5*focus);
  }
  return {paint,dispose};
}
