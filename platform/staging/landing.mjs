// Preview the actual home page without publishing the test link to cojam.app.
// Only public landing assets are served. Swap and docs always stay on the official site.
import {readFileSync} from 'node:fs';
const site = new URL('../../site/', import.meta.url);
const files = new Set(['favicon.svg','assets/pages/landing.css','assets/menu.css',
  'assets/cojam-mark.svg','assets/system.js','assets/network.js','assets/i18n/shell.js',
  'assets/i18n/landing.js','assets/menu.js','assets/pages/landing.js']);
const html = readFileSync(new URL('index.html',site),'utf8')
  .replace(/<script>if \(!matchMedia.*?<\/script>/,'')
  .replace(/<script src="assets\/price\.js[^"]*"><\/script>/,'')
  .replace(/href="(migrate\/|status\/|docs\/|admin\/|\/whitepaper\/[^"]*)"/g,(_,p)=>'href="'+new URL(p,'https://cojam.app').href+'"')
  .replace(/<span data-i18n="bar.text">.*?<\/span>/,'<span id="qa-warning">COJAM · Staging</span>')
  .replace(/<a class="btn sm" href="https:\/\/cojam.app\/migrate\/".*?<\/a>/,
   '<a class="btn sm ghost" id="site-signin" href="/login?topics=1&amp;from=site">Log in</a><a class="btn sm" id="launch" href="/login?topics=1" translate="no">Launch <span aria-hidden="true">↗</span></a>')
  .replace('</head>',`<style>
    .nav .end .btn{min-height:48px;gap:8px}
    @media(max-width:560px){.nav .logo .tag{display:none}.nav .end .btn{padding:0 12px}.nav .wrap{gap:8px}}
    @media(max-width:399px){.nav .end .btn{font-size:13px;padding:0 8px;gap:4px}.nav .logo .chip{padding-right:8px;gap:4px}}
    @media(max-width:359px){.nav .logo .chip{font-size:0;gap:0;padding:4px}.nav .wrap{padding-inline:0;width:calc(100% - 24px)}}
  </style></head>`)
  .replace('</body>','<script src="launch.js"></script></body>');
export function landing(path,res,reply,mime){
  if(path==='/launch'){res.setHeader('Location','/launch/');return reply(302)}
  if(path==='/launch/'||path==='/launch/index.html'){
    res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdn.jsdelivr.net; font-src 'self' https://fonts.gstatic.com https://cdn.jsdelivr.net; connect-src 'self' https://public-en.node.kaia.io; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
    return reply(200,html,mime['.html']);
  }
  const key=path.slice('/launch/'.length);
  if(key==='launch.js')return reply(200,readFileSync(new URL('./launch.js',import.meta.url)),mime['.js']);
  if(!files.has(key))return reply(404);
  const file=readFileSync(new URL(key,site));
  return reply(200,file,mime[key.slice(key.lastIndexOf('.'))]);
}
