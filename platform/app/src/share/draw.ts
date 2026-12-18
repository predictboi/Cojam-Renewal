import type { Lang } from '../i18n/langs';
import { inlineText } from '../i18n/inline';
import type { Score, Mark, Format } from './score';

const white='#fff', blue='#124cc4', lime='#d6ff3d', sky='#97dbff', navy='#0b1530';
const names:Record<Mark,[string,string,string,string]> = {
  hit:['적중','Hit','的中','Đúng'], miss:['미적중','Miss','外れ','Sai'], wait:['대기','Pending','判定待ち','Đang chờ'], none:['미응답','Skipped','未回答','Bỏ qua'], void:['무효','Void','無効','Đã hủy'],
};
export const face='"Pretendard Variable", "Pretendard JP Variable", Pretendard, system-ui, sans-serif';

export function drawScore(canvas:HTMLCanvasElement, score:Score, format:Format, lang: Lang, code:string, mock:boolean) {
  const w=1080, story=format==='story', h=story?1920:1080, top=story?324:0;
  canvas.width=w;
  canvas.height=h;
  const ctx=canvas.getContext('2d');
  if (!ctx) throw new Error('No drawing context');
  const labels = inlineText(lang);
  const line = (x1:number,y1:number,x2:number,y2:number,stroke:string,width:number) => {
    ctx.beginPath();ctx.moveTo(x1,y1);ctx.lineTo(x2,y2);ctx.strokeStyle=stroke;ctx.lineWidth=width;ctx.stroke();
  };
  const circle = (x:number,y:number,r:number,color:string) => {
    ctx.fillStyle=color;ctx.beginPath();ctx.arc(x,y,r,0,2*Math.PI);ctx.fill();
  };
  const text = (str:string, x:number,y:number,size:number,color:string,weight=750,align:CanvasTextAlign='left',max=w) => {
    ctx.fillStyle=color;ctx.font=weight+' '+size+'px '+face;
    ctx.textAlign=align;ctx.fillText(str,x,y,max);
  };
  ctx.fillStyle=blue;
  ctx.fillRect(0,0,w,h);
  for(let x=0;x<=w;x+=90) line(x,0,x,h,'#ffffff20',2);
  for(let y=0;y<=h;y+=90) line(0,y,w,y,'#ffffff20',2);
  ctx.translate(0,top);
  // Branded open ring and centre disc, hand-drawn with the app icon's proportions.
  const logo=(x:number,y:number,r:number,ink:string,bg:string) => {
    circle(x,y,r,ink);
    circle(x,y,r*.56,bg);
    circle(x,y,r*.25,ink);
    ctx.fillStyle=bg;
    ctx.fillRect(x+r*.32,y-r*.13,r*.7,r*.26);
  }
  logo(120,110,48,white,blue);
  text('COJAM',185,131,58,white,900);
  text(score.date.replaceAll('-','.'),1008,126,42,white,700,'right');
  line(72,189,1008,189,'#ffffff66',3);
  const titleY=story?321:290;
  text(labels('나의 예측 결과','My predictions','予想結果','Kết quả dự đoán'),72,titleY,62,white,800);
  if (mock) text(labels('데모','DEMO','デモ','DEMO'),1008,titleY,34,sky,800,'right');
  const mid=story?540:464, base=mid+125;
  text(String(score.correct),60,base,342,lime,900);
  text('/ '+score.decided,304,base-10,132,white,750);
  text(labels('판정된 문제 중 적중','Correct on resolved picks','判定済みの予想のうち正解した数','Số câu đúng trong các câu đã có kết quả'),76,base+71,42,white,650);
  // Orbit is decorative. The numeric score is always based on resolved rows.
  ctx.save();ctx.translate(846,mid+3);ctx.rotate(-.26);
  ctx.strokeStyle=sky;ctx.lineWidth=5;
  [164,194,224].forEach(r=>{ctx.beginPath();ctx.ellipse(0,0,r,88,0,0,Math.PI*2);ctx.stroke()});
  logo(0,0,132,lime,blue);
  circle(204,-34,20,white);
  ctx.restore();

  const y=story?824:724, gap=16, width=(w-144-gap*(score.marks.length-1))/score.marks.length;
  score.marks.forEach((m,i)=>{
    const x=72+i*(width+gap), cx=x+width/2, cy=y+68;
    const fill=m==='hit'?lime:m==='miss'?white:sky;
    ctx.fillStyle=fill;
    ctx.beginPath();ctx.roundRect(x,y,width,172,32);ctx.fill();
    ctx.lineCap='round';
    if(m==='hit'){
      line(cx-28,cy,cx-7,cy+21,navy,14);line(cx-7,cy+21,cx+30,cy-24,navy,14);
    }else if(m==='miss'){
      line(cx-22,cy-22,cx+22,cy+22,navy,14);line(cx+22,cy-22,cx-22,cy+22,navy,14);
    }else if(m==='wait'){
      ctx.beginPath();ctx.arc(cx,cy,30,0,Math.PI*2);ctx.strokeStyle=navy;ctx.lineWidth=8;ctx.stroke();
      line(cx,cy,cx,cy-17,navy,7);line(cx,cy,cx+14,cy+6,navy,7);
    }else line(cx-23,cy,cx+23,cy,navy,9);
    text(labels(...names[m]),cx,y+141,36,navy,750,'center',width-24);
  });
  const foot=story?1168:1004;
  if(story)line(72,1080,1008,1080,'#ffffff66',3);
  text('cojam.app',72,foot,44,white,850);
  text(code?labels('초대 코드 ','Invite code ','招待コード ','Mã mời ')+code:labels('매일 새로운 예측 5개','Five new picks each day','毎日新しい予想が5問','5 câu dự đoán mới mỗi ngày'),1008,foot,36,code?lime:white,700,'right',630);
}
