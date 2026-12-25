// Run from platform/app with Playwright + Chromium installed. The app components use
// real Chromium WebAuthn, with an in-memory test account in place of the Privy service.
// The login tap uses tab storage. No network or provider credentials are required.
const {chromium} = require('playwright');
const {build} = require('esbuild');
const assert = require('node:assert/strict');
const path = require('node:path');

async function run() {
  const {outputFiles} = await build({
    entryPoints: ['e2e/passkeys.fixture.tsx'], bundle:true, write:false, outdir:'out',
    format:'esm', jsx:'automatic', target:'es2022',external:['/assets/*'], loader:{'.woff2':'empty'},
    define:{'import.meta.env':JSON.stringify({MODE:'test',VITE_API_MOCK:'1'}),'process.env.NODE_ENV':'"production"'}
  });
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM||undefined});
  try {
    for(const [lang,width] of [['ko',390],['en',320],['ja',360],['vi',320]]){
      const page=await browser.newPage({viewport:{width,height:800}});
      page.setDefaultTimeout(7000);
      const errors=[];
      page.on('pageerror',e=>errors.push(e.name));
      const session=await page.context().newCDPSession(page);
      await session.send('WebAuthn.enable');
      await session.send('WebAuthn.addVirtualAuthenticator',{options:{
        protocol:'ctap2',transport:'internal',hasResidentKey:true,hasUserVerification:true,
        isUserVerified:true,automaticPresenceSimulation:true,
      }});
      await page.route('**/*',route=>{
        const url=new URL(route.request().url());
        if(url.origin!=='http://localhost:4127')return route.abort();
        const file=outputFiles.find(f=>'/'+path.basename(f.path)===url.pathname);
        if(file)return route.fulfill({body:file.text,contentType:file.path.endsWith('css')?'text/css':'application/javascript'});
        return route.fulfill({contentType:'text/html',body:'<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/passkeys.fixture.css"><div id="root"></div><script type="module" src="/passkeys.fixture.js"></script>'});
      });
      await page.goto('http://localhost:4127/?lang='+lang);
      const press = s=>page.locator(s).click();
      const fits = async()=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),lang);
      await press('#passkey-add');
      await page.waitForSelector('.passkey-item');
      await fits();
      await press('#signout');
      assert.deepEqual(await page.evaluate(()=>window.operations),['link']);
      await press('#start');
      await page.waitForFunction(()=>window.operations.includes('cancel'));
      await page.waitForSelector('#passkey-login:enabled');
      assert.equal(await page.locator('[role=alert]').count(),0);
      assert.deepEqual(await page.evaluate(()=>window.operations),['link','cancel']);
      assert.equal(await page.locator('#wallet-login').isEnabled(),true);
      await fits();
      if(lang==='ko'){
        await press('#passkey-login');
      }else{
        // A second explicit login on a returning device needs no extra passkey tap.
        await press('#back');
        await press('#start');
      }
      await page.waitForSelector('.passkey-item');
      await press('.passkey-item button');
      await fits();
      await press('#sheet .btn-danger');
      await page.waitForSelector('.passkey-item',{state:'detached'});
      await press('#signout');
      await press('#start');
      await page.waitForSelector('#passkey-login:enabled');
      assert.equal(await page.evaluate(()=>localStorage.getItem('cjp.passkey.ready')),null);
      assert.deepEqual(errors,[]);
      assert.deepEqual(await page.evaluate(()=>window.operations),['link','cancel','login','unlink']);
      await page.close();
      console.log(lang,width,'returning login, cancellation, retry, removal, first visit and fit OK');
    }
  } finally { await browser.close() }
}
run().catch(e=>{console.error(e);process.exitCode=1});
