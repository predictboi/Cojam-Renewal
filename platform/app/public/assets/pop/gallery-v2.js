const el=selector=>document.querySelector(selector);
const search=el('input'),field=el('select'),gallery=el('#gallery');
function panel(n,v){
  const old=v===0&&n>=66,cols=old?2:3,rows=old?3:4;
  const index=old?n-66:n+168*v,page=Math.floor(index/(cols*rows));
  const fig=document.createElement('figure');
  const bleed=old?1.025:1.04;
  const pos=(i,max)=>100*((i+.5)*bleed-.5)/(max*bleed-1)+'%';
  fig.style.backgroundImage='url('+(old?'v1-':'p2-')+page+'.webp)';
  fig.style.backgroundSize=cols*bleed*100+'% '+rows*bleed*100+'%';
  fig.style.backgroundPosition=pos(index%cols,cols)+' '+pos(Math.floor(index/cols)%rows,rows);
  return fig;
}
async function init(){
  const rows=await (await fetch('titles.json')).json();
  const items=rows.map(([name,group,terms],n)=>({name,group,n,terms:[name,group,terms].join(' ').toLowerCase()}));
  for(const group of new Set(items.map(item=>item.group)))field.add(new Option(group,group));
  let page=0;
  const size=12;
  function show(){
    const q=search.value.trim().toLowerCase();
    const found=items.filter(item=>(!field.value||field.value===item.group)&&item.terms.includes(q));
    const pages=Math.max(1,Math.ceil(found.length/size));
    el('output').textContent=found.length+'개 주제 · '+found.length*3+'장';
    gallery.replaceChildren();
    for(const {name,group,n} of found.slice(page*size,(page+1)*size)){
      const a=document.createElement('article'),head=document.createElement('h2'),label=document.createElement('small'),box=document.createElement('div');
      label.textContent=group;
      head.append(name,label);
      box.className='row';
      for(let i=0;i<3;i++)box.append(panel(n,i));
      a.append(head,box);
      gallery.append(a);
    }
    el('footer span').textContent=(page+1)+' / '+pages;
    el('#previous').disabled=page===0;
    el('#next').disabled=page===pages-1;
    if(!found.length)gallery.textContent='검색 결과가 없어요.';
    scrollTo(0,0);
  }
  field.onchange=search.oninput=()=>{page=0;show()};
  el('#previous').onclick=()=>{page--;show()};
  el('#next').onclick=()=>{page++;show()};
  show();
}
init().catch(()=>{gallery.textContent='이미지 목록을 불러오지 못했어요. 새로고침해 주세요.'});
