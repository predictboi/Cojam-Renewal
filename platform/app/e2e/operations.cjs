// Local only. A fresh in-memory DB and synthetic roles exercise the real handlers without any provider.
const {chromium}=require('playwright');
const {build}=require('esbuild');
const assert=require('node:assert/strict');
const path=require('node:path');
const origin='http://localhost:4127';
async function run(){
  const {outputFiles}=await build({
    entryPoints:['e2e/operations.fixture.tsx'],bundle:true,write:false,outdir:'out',format:'esm',
    jsx:'automatic',target:'es2022',external:['/assets/*'],loader:{'.woff2':'empty'},
    define:{'import.meta.env':JSON.stringify({MODE:'test',VITE_API_MOCK:'1'}),'process.env.NODE_ENV':'"production"'}
  });
  const [{database,atomic},{dashboard,operatorCode,update},{recordActive,analytics},{sample,readAlerts,acknowledge},{memberAction},{allowedInput}]=
    await Promise.all(['extra-engine','controls','ops-analytics','ops-alerts','ops-members','request-policy'].map(x=>import('../../staging/'+x+'.mjs')));
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM||undefined});
  const ids=['1','2','3'].map(x=>'privy:'+x.repeat(64));
  const [owner,viewer,member]=ids,env={QA_OPS_OWNER_IDS:operatorCode(owner),QA_OPS_VIEWER_IDS:operatorCode(viewer)};
  try{
    for(const [width,height,user] of [[320,740,owner],[390,844,owner],[768,920,owner],[1360,900,viewer]]){
      const db=database(':memory:'),now=Date.now(),errors=[];
      const {ref}=memberAction(db,member,{action:'mySupport'},now,env);
      const day=new Date(now+32400000).toISOString().slice(0,10);
      for(let i=0;i<18;i++){
        const player='privy:'+String(i+11).padStart(64,'0');
        recordActive(db,player,now);
        for(let n=0;n<i%6;n++)db.prepare('INSERT INTO picks VALUES(?,?,?,?,?,0)').run(player,'world-'+day+'#'+n,1,now,day);
        if(i%6===5)db.prepare('INSERT INTO credits VALUES(?,?,75,?)').run(player,'complete/'+day,now);
      }
      db.prepare('INSERT INTO daily_settlement VALUES(?,null)').run('world-'+day);
      const rounds=[{id:'world-2026-12-23',status:'held'}];
      sample(db,rounds,now,{errors:1});
      const page=await browser.newPage({viewport:{width,height}});
      page.setDefaultTimeout(5500);
      page.on('pageerror',e=>errors.push(e.name));
      const click=name=>page.getByRole('button',{name,exact:true}).first().click();
      const wait=s=>page.getByText(s,{exact:false}).first().waitFor();
      const capture=async name=>{
        await page.waitForTimeout(120);
        const fit=await page.evaluate(()=>[document.documentElement,...document.querySelectorAll('.ops,.ops main')].every(e=>e.scrollWidth<=innerWidth+1));
        assert.ok(fit,name+' '+width);
        if(process.env.CAPTURES)await page.screenshot({path:path.join(process.env.CAPTURES,name+'-'+width+'.png')});
      };
      function respond(input){
        if(!allowedInput(input))throw Error('unexpected fields');
        const {action,id,scope}=input;
        switch(action){
          case 'operations':return dashboard(db,user,now,env,rounds);
          case 'opsAlerts':return readAlerts(db,user,now,env);
          case 'opsAck':return acknowledge(db,user,id,now,env);
          case 'opsAnalytics':return analytics(db,user,now,scope,env);
          case 'opsSave':update(db,user,input,now,env);return dashboard(db,user,now,env,rounds);
          default:return memberAction(db,['mySupport','submitAppeal'].includes(action)?member:user,input,now,env);
        }
      }
      await page.route('**/*',route=>{
        const req=route.request(),url=new URL(req.url());
        if(url.origin!==origin)return route.abort();
        if(url.pathname==='/assets/cojam-mark.svg')return route.fulfill({path:'public/assets/cojam-mark.svg',contentType:'image/svg+xml'});
        if(url.pathname==='/qa/release.json')return route.fulfill({json:{state:'ready',web:'ab12cd34',engine:'de56fa78'}});
        if(url.pathname==='/qa/extra'){
          try{return route.fulfill({json:atomic(db,()=>respond(req.postDataJSON()))})}
          catch(e){errors.push([req.postDataJSON().action,e.code]);return route.fulfill({status:400})}
        }
        const file=outputFiles.find(f=>'/'+path.basename(f.path)===url.pathname);
        if(file)return route.fulfill({body:file.text,contentType:file.path.endsWith('css')?'text/css':'application/javascript'});
        return route.fulfill({contentType:'text/html',body:'<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/operations.fixture.css"><div id="root"></div><script type="module" src="/operations.fixture.js"></script>'});
      });
      await page.goto(origin+'/?lang=ko');
      await wait('최근 7일 순발행');await wait('ab12cd34');await capture('overview');
      await page.waitForFunction(()=>document.querySelector('.ops-brand img')?.naturalWidth>0);
      assert.equal(await page.locator('.ops-kpis strong').count(),4);
      assert.equal(await page.locator('.ops nav button').count(),6);
      await page.locator('.ops-release').getByText(/30초마다 확인/).waitFor();
      await page.locator('.ops-release').scrollIntoViewIfNeeded();await capture('release');
      await page.locator('.ops nav button').nth(1).click();
      await wait('진행 중인 알림');await capture('alerts');
      if(user===owner){await click('확인 표시');await wait('담당자')}
      else assert.equal(await page.getByRole('button',{name:'확인 표시'}).count(),0);
      await click('서비스 분석');await wait('첫 활동부터');await capture('activity');
      await click('데모 계정');await click('전체');
      await page.locator('.ops-analytics section').last().scrollIntoViewIfNeeded();
      await capture('supply');
      await click('회원 관리');
      await page.locator('.ops-members input').first().fill(ref);
      await click('조회');await wait('포인트 내역');await capture('members');
      if(user===owner){
        const note=()=>page.locator('.ops-members input').nth(1);
        await note().fill('중복 참여 신고 검토 중');
        await click('24시간 참여 제한 검토');await click('24시간 참여 제한 확정');
        await wait('새 예측 제한 중');
        await page.goto(origin+'/support?lang=ko');
        await page.locator('textarea').fill('참여 내역을 확인해 주세요.');
        await page.locator('form button').last().click();
        await page.waitForFunction(()=>!document.querySelector('textarea'));
        await page.goto(origin+'/?lang=ko');await click('회원 관리');
        await click(ref+' 조회');await wait('이의 신청 검토 대기');
        await note().fill('참여 내역 정상 확인');
        await click('이의 수용 검토');await click('이의 수용 확정');
        await wait('회원별 참여 제한 없음');
        assert.equal(memberAction(db,member,{action:'mySupport'},now,env).active,false);
      }else assert.equal(await page.locator('.ops-members select').count(),0);
      await click('시스템 설정');await capture('settings');
      const toggle=page.locator('.ops input[type=checkbox]').first();
      if(user===owner){
        await toggle.click();await click('운영 현황');await click('시스템 설정');assert.equal(await toggle.isChecked(),false);
        await click('변경 1건 검토');await page.locator('input[placeholder*="개인정보"]').fill('테스트 계정 검수');
        await click('변경 적용');await wait('최근 변경 20건');
        assert.equal(dashboard(db,owner,now,env).revision,1);
      }else assert.ok(await toggle.isDisabled());
      assert.deepEqual(errors,[]);
      console.log(width,user===owner?'owner':'viewer','OK');
      db.close();await page.close();
    }
  }finally{await browser.close()}
}
run().catch(error=>{console.error(error);process.exitCode=1});
