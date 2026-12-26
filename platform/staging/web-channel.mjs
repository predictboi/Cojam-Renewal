// Static delivery only. No server module, database path or upstream-selected URL
// can be installed by this channel. A running engine always has a bundled UI.
import {createHash,createPublicKey,randomUUID,verify} from 'node:crypto';
import {readFileSync,readdirSync} from 'node:fs';
import {mkdtemp,readFile,writeFile,rename,rm,readdir,unlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

export const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const validHash=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const validCommit=s=>typeof s==='string'&&/^[a-f0-9]{40}$/.test(s);
const maxFile=6*1024*1024, maxRelease=96*1024*1024;
const ensure=ok=>{if(!ok)throw Error('web release rejected')};
export function publicAsset(path){
  return typeof path==='string'&&path.length<240&&(
    /^(index\.html|manifest\.webmanifest|sw\.js|push-sw\.js|workbox-[\w-]+\.js)$/.test(path)||
    /^(assets|icons|licenses)\/(?:[\w-]+\/)*[\w-][\w.-]*\.(?:html|css|js|svg|webp|woff2|png|json|ico)$/.test(path));
}
// Require the same runtime sources as the server. Any change here requires a
// coordinated engine deployment. The app cannot silently require a new API.
export function compatibility(){
  const hash=createHash('sha256');
  for(const rel of ['./','./pg/','../shared/src/']){
    const root=fileURLToPath(new URL(rel,import.meta.url));
    for(const file of readdirSync(root).sort()){
      if(!/\.(mjs|cjs|js|ts)$/.test(file)||file.includes('.test.'))continue;
      hash.update(rel+file+'\0'+sha(readFileSync(join(root,file)))+'\n');
    }
  }
  return hash.digest('hex');
}
export function parseManifest(raw,publicKey,compat,now){
  const {payload,signature}=JSON.parse(raw);
  ensure(typeof payload==='string'&&typeof signature==='string'&&
    verify(null,Buffer.from(payload),publicKey,Buffer.from(signature,'base64')));
  const m=JSON.parse(payload);
  ensure(m.format===1&&validCommit(m.version)&&m.compat===compat&&Number.isSafeInteger(m.built)&&m.built>0&&m.built<=now+300000);
  ensure(Array.isArray(m.files)&&m.files.length<=2000);
  const paths=new Set();
  let size=0;
  for(const [path,hash,length] of m.files){
    ensure(publicAsset(path)&&!paths.has(path)&&validHash(hash)&&Number.isSafeInteger(length)&&length>0&&length<=maxFile);
    paths.add(path);
    size+=length;
  }
  ensure(size<=maxRelease&&['index.html','sw.js','push-sw.js','manifest.webmanifest'].every(p=>paths.has(p)));
  return m;
}
async function download(url,max){
  const res=await fetch(url,{redirect:'error',credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(18000)});
  ensure(res.status===200&&res.body&&Number(res.headers.get('content-length')||0)<=max);
  let size=0;
  const parts=[];
  for await(const bytes of res.body){
    size+=bytes.length;
    ensure(size<=max);
    parts.push(bytes);
  }
  return Buffer.concat(parts,size);
}
async function validateShell(files){
  const text=async name=>readFile(files.get(name),'utf8');
  const html=await text('index.html'),sw=await text('sw.js');
  for(const pattern of [/src="\/(assets\/[\w.-]+\.js)"/,/href="\/(assets\/[\w.-]+\.css)"/]){
    const file=html.match(pattern)?.[1];
    ensure(file&&files.has(file)&&sw.includes(file));
  }
  ensure(html.includes('id="root"')&&sw.includes('index.html')&&JSON.parse(await text('manifest.webmanifest')).start_url);
  for(const match of sw.matchAll(/["'](workbox-[\w-]+)["']/g))ensure(files.has(match[1]+'.js'));
}

export function webChannel({root,origin,key,version,watermark,floor=0,fetchBytes=download}){
  const boot=randomUUID();
  const enabled=!!(origin&&key);
  let active={version,files:new Map(),built:floor},previous=null;
  let state=enabled?'starting':'bundled',last='',pending,cache,compat,publicKey;
  const assets=new Map();
  const info=()=>({web:active.version,engine:version,boot,state});
  const file=path=>active.files.get(path)??(/^(assets\/|workbox-)/.test(path)?previous?.files.get(path):undefined);
  async function load(){
    if(!enabled)return false;
    ensure(/^https:\/\/cojam-web-[a-z0-9-]+\.onrender\.com$/.test(origin));
    publicKey??=createPublicKey({key:Buffer.from(key,'base64'),format:'der',type:'spki'});
    ensure(publicKey.asymmetricKeyType==='ed25519');
    const digest=(await fetchBytes(origin+'/channel.txt',128)).toString().trim();
    ensure(validHash(digest));
    if(last===digest){state='ready';return false}
    const raw=await fetchBytes(origin+'/'+digest+'.json',512*1024);
    ensure(sha(raw)===digest);
    compat??=compatibility();
    const next=parseManifest(raw,publicKey,compat,Date.now());
    if(next.version===active.version){
      last=digest;state='ready';return false;
    }
    let saved;
    try{saved=typeof watermark==='string'?JSON.parse(await readFile(watermark,'utf8')):watermark.read()}catch(e){if(e.code!=='ENOENT')throw e}
    ensure(next.built>active.built&&(!saved||next.built>saved.built||digest===saved.digest));
    state='verifying';
    cache??=await mkdtemp(join(tmpdir(),'cojam-web-'));
    const files=new Map();
    const jobs=new Map();
    // Reuse immutable content across versions, including the local build.
    for(const [path,hash,length] of next.files){
      if(!assets.has(hash)&&!jobs.has(hash))jobs.set(hash,{path,length});
    }
    const queue=[...jobs.entries()];
    const worker=async()=>{
      for(;;){
        const entry=queue.pop();
        if(!entry)return;
        const [hash,{path,length}]=entry;
        const local=join(root,path);
        const bundled=await readFile(local).catch(()=>null);
        if(bundled?.length===length&&sha(bundled)===hash){assets.set(hash,local);continue}
        const data=await fetchBytes(origin+'/'+hash+'.bin',length);
        ensure(data.length===length&&sha(data)===hash);
        const target=join(cache,hash);
        await writeFile(target,data,{mode:0o600});
        assets.set(hash,target);
      }
    };
    let failed=false;
    try{
      await Promise.all(Array.from({length:5},()=>worker().catch(()=>{failed=true;queue.length=0})));
      ensure(!failed);
      for(const [path,hash] of next.files)files.set(path,assets.get(hash));
      await validateShell(files);
      // Don't race a newer build while downloading. A bad candidate never
      // changes the active pointer or clears a user's existing app.
      ensure((await fetchBytes(origin+'/channel.txt',128)).toString().trim()===digest);
      if(typeof watermark==='string'){
        await writeFile(watermark+'.tmp',JSON.stringify({built:next.built,digest}),{mode:0o600});
        await rename(watermark+'.tmp',watermark);
      }else ensure(watermark.update(next.built,digest));
      previous=active;
      active={version:next.version,files,built:next.built};
      state='ready';last=digest;
      return true;
    }finally{
      const keep=new Set([...active.files.values(),...(previous?.files.values()??[])]);
      for(const [h,f] of assets)if(!keep.has(f))assets.delete(h);
      for(const name of await readdir(cache).catch(()=>[])){
        if(validHash(name)&&!keep.has(join(cache,name)))await unlink(join(cache,name)).catch(()=>{});
      }
    }
  }
  function refresh(){
    pending??=load().catch(()=>{state='retained';return false}).finally(()=>{pending=null});
    return pending;
  }
  function start(){
    if(!enabled)return;
    const check=async()=>{
      const before=state;
      if(await refresh())console.log('COJAM_WEB switched',active.version);
      else if(before!==state)console.log('COJAM_WEB',state);
      setTimeout(check,state==='retained'?60000:30000).unref();
    };
    void check();
  }
  return {file,info,refresh,start,dispose:async()=>{if(cache)await rm(cache,{recursive:true,force:true})}};
}
