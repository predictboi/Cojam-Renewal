// One PWA origin. Never create a second manifest or service worker on the swap site.
(() => {
  const box=document.getElementById('predict-offer');
  if(!box || location.origin!=='https://cojam.app')return;
  const link=box.querySelector('a'),close=box.querySelector('button');
  let dismissed=false;
  const key='predict.home.closed';
  try{dismissed=sessionStorage.getItem(key)==='1'}catch{}
  function hide(){
    box.hidden=true;
    dismissed=true;
    try{sessionStorage.setItem(key,'1')}catch{}
  }
  function update(){
    let installed=false;
    try{installed=document.cookie.split(/;\s*/).includes('cj_predict_installed=1')}catch{}
    if(dismissed||installed||navigator.standalone||matchMedia('(display-mode: standalone)').matches){
      box.hidden=true;
      return;
    }
    const labels={
      ko:['하루 다섯 문제, 홈 화면에서 바로 시작하세요.','앱 설치','설치 안내 닫기'],
      en:['Five picks a day, right from your home screen.','Install app','Close installation guide'],
      ja:['毎日5問、ホーム画面からすぐに予想。','インストール','インストール案内を閉じる'],
      vi:['Dự đoán 5 câu mỗi ngày từ màn hình chính.','Cài ứng dụng','Đóng hướng dẫn cài đặt']
    };
    const lang=document.documentElement.lang.split('-')[0];
    const [copy,action,dismiss]=labels[lang]||labels.en;
    box.querySelector('p').textContent=copy;
    link.textContent=action;
    link.href='https://predict.cojam.app/?src=home&lang='+(Object.hasOwn(labels,lang)?lang:'en');
    close.setAttribute('aria-label',dismiss);
    box.hidden=false;
  }
  close.addEventListener('click',hide);
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!box.hidden)hide()});
  new MutationObserver(update).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
  window.addEventListener('pageshow',update);
  document.addEventListener('visibilitychange',update);
  update();
})();
