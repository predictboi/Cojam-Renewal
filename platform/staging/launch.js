// Staging only. The app validates the existing Privy session itself.
// Never include an account, credential or a redirect provided by a visitor.
(function () {
  const launch=document.querySelector('#launch'),signin=document.querySelector('#site-signin');
  const requested=new URLSearchParams(location.search).get('lang');
  let language=requested;
  try{language=language||localStorage.getItem('cjp.lang')||localStorage.getItem('cj.lang')}catch{}
  if(!['ko','en','ja','vi'].includes(language))language='en';
  CJ.setLang(language==='vi'?'en':language);
  document.addEventListener('cj:lang',()=>{language=CJ.lang()});
  function update(){
    const lang=CJ.lang(),ko=lang==='ko',ja=lang==='ja';
    const url=new URL('/login',location.origin);
    url.searchParams.set('lang',language);
    url.searchParams.set('topics','1');
    const invite=new URLSearchParams(location.search).get('invite');
    if(invite && /^[a-z0-9]{4,32}$/i.test(invite))url.searchParams.set('invite',invite);
    launch.href=url.href;
    url.searchParams.set('from','site');
    signin.href=url.href;
    signin.textContent=ko?'로그인':ja?'ログイン':'Log in';
    // UI hint only. Launch still rechecks Privy after logout or expiry.
    try{signin.hidden=localStorage.getItem('cjp.qa.signed-in')==='1'}catch{}
    document.querySelector('#qa-warning').textContent=ko?'테스트용 홈페이지 · 실제 자산을 보내지 마세요':ja?'テスト用サイト · 実際の資産は送金しないでください':'Staging preview · Do not send funds';
    document.querySelectorAll('#cj-menu a').forEach(a=>{
      const href=a.getAttribute('href');
      if(href && !href.startsWith('https:'))a.href=new URL(href,'https://cojam.app/').href;
    });
  }
  update();
  document.addEventListener('cj:lang',update);
  window.addEventListener('pageshow',update);
  window.addEventListener('storage',event=>{
    if(event.key==='cjp.lang' && ['ko','ja','en','vi'].includes(event.newValue))language=event.newValue;
    update();
  });
  new MutationObserver(update).observe(document.querySelector('#cj-menu'),{childList:true});
  signin.addEventListener('click',event=>{
    if(event.button||event.metaKey||event.ctrlKey||event.altKey||event.shiftKey)return;
    try{sessionStorage.setItem('cjp.passkey.requested',String(Date.now()))}catch{}
  });
  launch.addEventListener('click',event=>{
    if(event.button||event.metaKey||event.ctrlKey||event.altKey||event.shiftKey||
       !matchMedia('(min-width: 660px) and (pointer: fine) and (hover: hover)').matches)return;
    const w=430,h=Math.min(880,Math.max(480,screen.availHeight-96));
    const x=Math.round(window.screenX+(window.outerWidth-w)/2);
    const y=Math.round(window.screenY+Math.max(0,(window.outerHeight-h)/2));
    const popup=window.open('','_blank','popup=yes,resizable=yes,scrollbars=yes,width='+w+',height='+h+',left='+x+',top='+y);
    if(!popup)return; // blocked popups follow the ordinary same-tab link
    popup.opener=null;
    popup.location.replace(launch.href);
    event.preventDefault();
  });
})();
