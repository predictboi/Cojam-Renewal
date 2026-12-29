// After building with VITE_QA_ROUND=1 VITE_API_MOCK=1 VITE_WALLET_MOCK=1,
// run node e2e/home-view.cjs. Serve the compiled app and all test responses in memory.
const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');

const dist = path.resolve(__dirname, '../dist');
const origin = 'https://cojam.test';
const now = Date.now(), close = Math.floor(now / 60000) * 60000 + 3600000;
const iso = n => new Date(n).toISOString();
const symbols = ['BTC','ETH','SOL','XRP','DOGE'];
function question(symbol, i) {
  const level = (100+i*5).toFixed(2);
  const text = {
    ko:{title:symbol+' 종가가 '+level+' USDT를 넘을까요?',rule:'1분봉 종가 기준 · 같으면 아니요',left:'아니요',right:'예'},
    en:{title:'Will '+symbol+' close above '+level+' USDT?',rule:'A tie counts as No.',left:'No',right:'Yes'},
    ja:{title:symbol+'の終値は'+level+' USDTを上回る？',rule:'同値なら「いいえ」',left:'いいえ',right:'はい'},
    vi:{title:'Giá đóng cửa của '+symbol+' có vượt '+level+' USDT không?',rule:'Nếu bằng mức này, đáp án là Không.',left:'Không',right:'Có'},
  };
  return {symbol,threshold:Number(level),votes:[15,15],text};
}
const round = {id:'test-round',source:'OKX',quote:'USDT',stagingOnly:true,stage:'voted',
  openedAt:iso(close-7200000),closesAt:iso(close),resolvesAt:iso(close+60000),markets:symbols.map(question)};

async function exercise(browser, lang, width, delayed=null) {
  const page=await browser.newPage({viewport:{width,height:840},serviceWorkers:'block'});
  const errors=[], picks=[];
  let completed=false;
  let release;
  const receipt=new Promise(resolve=>{release=resolve});
  let releaseFeed;
  const feedReady=new Promise(resolve=>{releaseFeed=resolve});
  let releaseFlash;
  const firstQuote=new Promise(resolve=>{releaseFlash=resolve});
  const visits=[];
  page.on('framenavigated',f=>{if(f===page.mainFrame())visits.push(new URL(f.url()).pathname)});
  page.setDefaultTimeout(8500);
  page.on('pageerror',e=>errors.push(e.message));
  const items=round.markets.slice(0,3).map((q,i)=>({...q,id:'extra-'+i,category:'crypto',closes:close,due:close+60000,
    choice:null,answer:null,picked:0,series:[],count:0,yes:0,opinion:null,reward:15}));
  await page.route('**/*', async route=>{
    const req=route.request(), url=new URL(req.url());
    if(url.origin!==origin)return route.abort();
    if(['/topics/round.json','/round.json'].includes(url.pathname))return route.fulfill({json:round});
    if(url.pathname==='/qa/extra'){
      const {action,id,side,expectedReward}=req.postDataJSON();
      if(action==='flash'){
        await firstQuote;
        if(page.isClosed())return;
        const ids=['btc','eth','bnb','sol','nvda','skhynix','tsla','nasdaq100','gold','wti'];
        const tickers=['BTC','ETH','BNB','SOL','xyz:NVDA','xyz:SKHX','xyz:TSLA','xyz:XYZ100','xyz:GOLD','xyz:CL'];
        const time=Date.now();
        const assets=ids.map((id,i)=>({id,symbol:tickers[i],name:id,open:true,price:125,priceAt:iso(time),
          series:Array.from({length:61},(_,j)=>({t:time-60000+j*1000,p:119+j/10}))}));
        const config={assets,enabled:true,minStake:10,maxStake:100,durationSec:60,lockBeforeEndSec:15,
          changeFeeBps:1000,maxChanges:1,payoutMultiplierBps:20000,maxConcurrentPerUser:10,dailyStakeCapPerUser:0,serverNow:iso(time)};
        return route.fulfill({json:{config,rounds:[],points:75,revision:2}});
      }
      if(action==='daily'){
        await receipt;
        if(page.isClosed())return;
        completed=true;
      }
      if(delayed&&(action==='join'||action==='feed'))await feedReady;
      if(action==='pick'){
        picks.push({id,side,expectedReward});
        const q=items.find(m=>m.id===id);
        q.choice=side;q.picked=Date.now();
      }
      return route.fulfill({json:{id:'test',code:'test',revision:completed?2:1,verified:false,points:completed?75:0,
        answers:completed?[1,2,1,2,1]:delayed?[1,2,1,2]:[],entries:[],enabled:true,next:close,now:Date.now(),items,daily:[],
        stats:{joined:0,today:picks.length,earned:0,decided:0,nextReward:15}}});
    }
    if(url.pathname.startsWith('/qa/')||url.pathname.startsWith('/topics/'))return route.fulfill({json:[]});
    const file=path.resolve(dist,'.'+url.pathname);
    if(file.startsWith(dist+path.sep)&&fs.statSync(file,{throwIfNoEntry:false})?.isFile())return route.fulfill({path:file});
    return req.isNavigationRequest()?route.fulfill({path:path.join(dist,'index.html')}):route.abort();
  });
  const click = sel=>page.locator(sel).click();
  const visible = sel=>page.locator(sel).first().waitFor();
  const settings = async () => {
    await click('.menu-toggle');
    await visible('.quick-menu');
    assert.equal(await page.locator('#sheet .lang-options').count(),0);
    await click('.quick-menu a[href="/profile"]');
    await visible('.profile-prefs');
    await visible('.profile-language:not([open]) summary');
    assert.equal(await page.locator('.lang-options button:visible').count(),0);
  };
  const home = () => click('[data-tab="home"]');
  const fits = async () => assert.deepEqual(await page.evaluate(()=>[...document.querySelectorAll('main,.pg,.term,.ex-list,.ex-question,.profile-prefs')].filter(el=>el.scrollWidth>el.clientWidth+2).map(el=>el.className)),[]);
  try {
    await page.goto(origin+'/?demo=1&topics=1&lang='+lang);
    await visible('.is-home .deck');
    await settings();
    if(!delayed){
      const summary=page.locator('.profile-language summary');
      for(const to of [lang,lang==='en'?'ja':'en',lang]){
        await summary.click();
        await visible('.profile-language[open] .lang-options button');
        assert.equal(await page.locator('.lang-options button:visible').count(),4);
        await fits();
        await click('.lang-options [data-value='+to+']');
        await visible('html[lang='+to+'] .profile-language:not([open]) strong[lang='+to+']');
        assert.equal(await page.locator('.lang-options button:visible').count(),0);
        assert.ok(await summary.evaluate(el=>document.activeElement===el));
        await fits();
      }
      await summary.press('Enter');
      await visible('.profile-language[open]');
      await page.keyboard.press('Escape');
      await visible('.profile-language:not([open])');
    }
    await click('.profile-prefs [data-value=term]');
    await home();
    await visible('#term .trow');
    assert.equal(await page.locator('#term .trow').count(),5);
    await fits();
    if(delayed){
      // Hold the fifth receipt across a Home tap and a reload. A rehydrated
      // outbox must never replay the completion transition on its own.
      const fifth='#term [data-pick="5"][data-dir="l"]';
      await click(fifth);
      await click('#term [data-undo="5"]');
      await visible(fifth);
      await page.waitForTimeout(450);
      await click(fifth);
      if(delayed==='manual')await click('#finish');
      else await visible('#finish');
      await page.waitForURL('**/done?moment=1');
      await home();
      await visible('#term .trow:nth-child(5).is-done');
      await page.reload();
      await visible('#term .trow:nth-child(5).is-done');
      await page.waitForTimeout(950);
      assert.equal(new URL(page.url()).pathname,'/list');
      assert.equal(await page.locator('#term .is-done').count(),5);
      assert.equal(await page.locator('#term-end [role="status"]').count(),1);
      assert.equal(await page.locator('#term-end a[href="/done"]').count(),1);
      assert.equal(await page.locator('.daily-count').textContent(),"4/5");
      assert.equal(await page.locator('#term-end a[href*="moment"]').count(),0);
      assert.equal(visits.filter(path=>path==='/done').length,1);
      release();
      await visible('.ex[aria-busy=true] .ex-placeholder-list');
      assert.equal(await page.locator('.ex button,.ex-list,.ex-card').count(),0);
      await fits();
      releaseFeed();
      await visible('.ex-list');
      assert.equal(await page.locator('.ex-loading').count(),0);
      await home();
      await visible('.ex-list');
      assert.equal(new URL(page.url()).pathname,'/list');
      assert.deepEqual(errors,[]);
      console.log(lang,width,delayed,'undo, fifth pick, pending receipt, returning Home and reload OK');
      return;
    }
    await page.reload();
    await visible('#term .trow');
    await click('.daily-switch a[href="/"]');
    await visible('.is-home .deck');
    await page.reload();
    await visible('.is-home .deck');
    await click('.daily-switch a[href="/list"]');
    await visible('#term');
    await settings();
    await visible('.profile-prefs [data-value=term][aria-pressed=true]');
    completed=true;
    await page.goto(origin+'/?topics=1&mission=extra#test');
    await visible('.ex-list');
    assert.equal(new URL(page.url()).search,'?topics=1&mission=extra');
    assert.equal(new URL(page.url()).hash,'#test');
    await fits();
    assert.equal(await page.locator('.ex-question').count(),3);
    await page.locator('.ex-question').nth(1).click();
    await click('.ex-list .ex-choices button:last-child');
    await visible('.ex-list:has(> li:nth-child(2):last-child)');
    assert.deepEqual(picks,[{id:'extra-1',side:2,expectedReward:15}]);
    await settings();
    await click('.profile-prefs [data-value=card]');
    await home();
    await visible('.ex-swipe .ex-card');
    await page.reload();
    await visible('.ex-swipe .ex-card');
    // Test with browser controls consuming part of the Android viewport.
    await page.setViewportSize({width,height:540});
    await click('.fm-entry');
    await visible('.load-flash[aria-busy=true]');
    await visible('.load-dock');
    assert.equal(await page.locator('.fm-dock .flash-go').count(),0);
    assert.equal(await page.locator('.load-flash button,.load-flash input').count(),0);
    const tabsTop=await page.locator('.fm-tabs').evaluate(el=>el.getBoundingClientRect().top);
    releaseFlash();
    await visible('.fm-dock .flash-go');
    assert.equal(await page.locator('.ui-loading').count(),0);
    assert.equal(await page.locator('.fm-tabs').evaluate(el=>el.getBoundingClientRect().top),tabsTop);
    const markets=page.locator('.fm-assets button');
    assert.equal(await markets.count(),10);
    assert.ok(await markets.evaluateAll(nodes=>new Set(nodes.map(n=>n.offsetTop)).size===1));
    const directions=page.locator('.fm-dock .flash-go');
    assert.equal(await directions.count(),2);
    assert.ok(await directions.evaluateAll(nodes=>nodes.every(node=>{
      const r=node.getBoundingClientRect();
      return r.left>=0 && r.right<=innerWidth && r.bottom<=innerHeight &&
        node.contains(document.elementFromPoint(r.left+r.width/2,r.bottom-5));
    })), 'Both direction controls must be reachable above navigation');
    await markets.last().click();
    await click('.fm-selection');
    const field=page.locator('.mx-field input');
    assert.ok(await field.evaluate(node=>document.activeElement!==node));
    await page.locator('.fm-adjust input[type=range]').press('ArrowLeft');
    assert.equal(await field.inputValue(),'24');
    await field.click();
    assert.ok(await field.evaluate(node=>document.activeElement===node));
    await field.fill('23');
    assert.equal(await page.locator('.fm-selection b').innerText(),'23P');
    await click('.mx-presets button:nth-child(3)');
    assert.equal(await page.locator('.fm-dock [data-dir=UP]').getAttribute('aria-label'),'wti UP 50P');
    await click('.fm-tabs button:nth-child(2)');
    assert.equal(await page.locator('.fm-dock').count(),0);
    await click('.fm-settings-open');
    await click('button[aria-controls="fm-order-list"]');
    const handles=page.locator('#fm-order-list .fm-grip');
    const grip=await handles.nth(1).boundingBox();
    await page.mouse.move(grip.x+grip.width-25,grip.y+22);
    await page.mouse.down();
    await page.mouse.move(grip.x+grip.width-25,grip.y-24,{steps:6});
    assert.equal(await page.locator('#fm-order-list [data-dragging] b').innerText(),'ETH');
    await page.mouse.up();
    assert.equal(await handles.first().innerText(),'ETH');
    await handles.first().click();
    await handles.nth(1).click();
    assert.equal(await handles.first().innerText(),'BTC');
    await handles.nth(1).press('ArrowUp');
    assert.equal(await page.locator('#fm-order-list li:first-child b').innerText(),'ETH');
    await click('.fm-settings-title button');
    assert.equal(await page.locator('.mx-row:first-child .mx-asset strong').innerText(),'ETH');
    await page.reload();
    await visible('.fm-assets button');
    assert.equal(await markets.first().innerText(),'ETH');
    await click('.fm-settings-open');
    await click('button[aria-controls="fm-order-list"]');
    await click('.fm-settings-title button');
    assert.equal(await markets.first().innerText(),'BTC');
    assert.deepEqual(errors,[]);
    console.log(lang,width,'menu, profile, daily switch, refresh, mission link, extra picks and Flash controls OK');
  }catch(e){console.error(lang,errors,page.url());throw e}
  finally{release();releaseFeed();releaseFlash();await page.close()}
}
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM||undefined});
  try{
    for(const method of ['manual','auto'])await exercise(browser,'ko',390,method);
    for(const [lang,width] of [['ko',390],['en',320],['ja',360],['vi',768]])await exercise(browser,lang,width);
  }
  finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
