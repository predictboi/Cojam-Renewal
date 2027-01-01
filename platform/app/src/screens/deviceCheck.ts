// Local-only instrumentation for the staging maintenance route. No user IDs,
// network uploads or persistent storage. Record draw submissions, not GPU FPS.
export const diagnostic = import.meta.env.VITE_QA_ROUND==='1' &&
  location.pathname==='/system/maintenance' &&
  new URLSearchParams(location.search).get('measure')==='1';

type Mode='WebGL'|'SVG'|'WebP';
export function measure(button:HTMLButtonElement){
  const panel=button.parentElement!.querySelector<HTMLElement>('[data-readout]')!;
  const start=performance.now();
  const ua=navigator.userAgent;
  const os=/Android/.test(ua)?'Android':/iPhone/.test(ua)?'iPhone':'기타';
  const standalone=matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & {standalone?:boolean}).standalone===true;
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  const report=panel.querySelector('output')!;
  const copy=panel.querySelector('button')!;
  let first=0, last=0, end=0, interrupt=false, tapped=false;
  let mode:Mode='SVG', tapMode:Mode='SVG';
  const intervals:number[]=[],ui:number[]=[];
  let raf=0, previous=0;
  const ms=(n:number)=>Math.round(n)+'ms';
  function cadence(gaps:number[]){
    if(gaps.length<2)return '표본 부족';
    const avg=gaps.reduce((a,b)=>a+b,0)/gaps.length;
    return (1000/avg).toFixed(1)+'회/초 · 100ms 초과 '+gaps.filter(v=>v>100).length+'회 · 최장 '+ms(Math.max(...gaps));
  }
  function display(){
    const lines=[os+' · '+(standalone?'설치 앱':'브라우저')+' · '+(navigator.serviceWorker?.controller?'SW 연결':'SW 없음'),
      '화면 진입 '+ms(start)+' · '+(first?'3D 준비 +'+ms(first-start):'3D 미확인'),
      '표시 '+({WebGL:'실시간 3D',WebP:'경량 3D',SVG:'기본 애니메이션'})[mode]+(reduced.matches?' · 동작 줄이기':'')];
    if(interrupt)lines.push('화면을 벗어났어요. 다시 측정해 주세요.');
    else if(!end)lines.push(tapped?'애니메이션 측정 중…':'글자를 한 번 눌러 주세요.');
    else {
      lines.push('터치 후 '+tapMode+' · 복구 '+ms(end-tappedAt));
      if(!reduced.matches){
        if(tapMode!=='WebP')lines.push('그리기 '+cadence(intervals));
        lines.push('화면 갱신 신호 '+cadence(ui));
      }
    }
    report.textContent=lines.join('\n');
    copy.hidden=!end || interrupt;
    copy.textContent='결과 복사';
  }
  let tappedAt=0;
  function sample(now:number){
    if(previous && now>previous)ui.push(now-previous);
    previous=now;
    raf=requestAnimationFrame(sample);
  }
  function begin(){
    if(interrupt || (tapped && !end))return;
    tapped=true;
    tappedAt=performance.now();
    tapMode=mode;
    last=previous=end=0;
    ui.length=intervals.length=0;
    raf=requestAnimationFrame(sample);
    display();
  }
  const events=new MutationObserver(()=>{
    if(button.hasAttribute('data-working')){
      begin();
      return;
    }
    if(tapped && !end){
      end=performance.now();
      cancelAnimationFrame(raf);
      display();
    }
  });
  events.observe(button,{attributes:true,attributeFilter:['data-working']});
  const stop=()=>{
    if(document.hidden && !end){
      interrupt=true;
      cancelAnimationFrame(raf);
      display();
    }
  };
  document.addEventListener('visibilitychange',stop);
  async function copyResult(){
    try{
      await navigator.clipboard.writeText(report.textContent||'');
      copy.textContent='복사했어요';
    }catch{copy.textContent='화면을 캡처해 주세요'}
  }
  copy.addEventListener('click',copyResult);
  display();
  return {
    draw(next:Mode){
      const now=performance.now();
      if(next==='WebGL'&&!first)first=now;
      if(next!==mode){mode=next;display()}
      if(tapped && !end && !interrupt && next===tapMode){
        if(last)intervals.push(now-last);
        last=now;
      }
    },
    close(){
      events.disconnect();
      cancelAnimationFrame(raf);
      document.removeEventListener('visibilitychange',stop);
      copy.removeEventListener('click',copyResult);
    }
  };
}
