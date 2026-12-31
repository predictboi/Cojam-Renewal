// Reveal the new panel only after an explicit open. Never chase asynchronous
// replies or a resize: the reader may already have started scrolling.
export function revealAnalysis(panel: HTMLElement) {
  const frame=requestAnimationFrame(()=>{
    if(!panel.isConnected || !panel.offsetHeight || panel.closest('dialog'))return;
    let owner=panel.parentElement;
    while(owner && owner!==document.body){
      if(/auto|scroll/.test(getComputedStyle(owner).overflowY)&&owner.scrollHeight>owner.clientHeight)break;
      owner=owner.parentElement;
    }
    const local=owner && owner!==document.body ? owner:null;
    const vv=window.visualViewport;
    const area=local?.getBoundingClientRect();
    const mast=document.querySelector<HTMLElement>('.mast');
    const top=Math.max(vv?.offsetTop??0,area?.top??0,mast?.offsetHeight??0)+8;
    let bottom=Math.min((vv?.height??innerHeight)+(vv?.offsetTop??0),area?.bottom??Infinity);
    for(const el of document.querySelectorAll<HTMLElement>('.tb,.install-offer,.pin')){
      const rect=el.getBoundingClientRect();
      if(rect.height&&rect.top>top&&rect.top<bottom&&/fixed|sticky/.test(getComputedStyle(el).position))bottom=rect.top;
    }
    bottom-=14;
    const box=panel.getBoundingClientRect();
    if(box.bottom<=bottom&&box.top>=top)return;
    const delta=box.top<top ? box.top-top : Math.min(box.top-top,box.bottom-bottom);
    if(Math.abs(delta)>1)(local??window).scrollBy({top:delta,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
  });
  return ()=>cancelAnimationFrame(frame);
}
