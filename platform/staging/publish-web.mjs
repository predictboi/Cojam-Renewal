// This entry point runs only on the dedicated Render Static Site. Its public
// directory contains content-addressed browser assets and a signed manifest.
import {createPrivateKey,sign} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {readFileSync,readdirSync,statSync,writeFileSync,mkdirSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {compatibility,publicAsset,sha} from './web-channel.mjs';

export function publish(root,output,key,version,built=Date.now()){
  if(!/^[a-f0-9]{40}$/.test(version)||key.asymmetricKeyType!=='ed25519')throw Error('Missing release identity');
  mkdirSync(output,{recursive:true});
  const files=[];
  for(const path of readdirSync(root,{recursive:true}).sort()){
    if(path.startsWith('.vite/'))continue;
    const file=join(root,path);
    const stat=statSync(file);
    if(!stat.isFile())continue;
    if(!publicAsset(path))throw Error('Unsupported public asset');
    const data=readFileSync(file),hash=sha(data);
    files.push([path,hash,data.length]);
    writeFileSync(join(output,hash+'.bin'),data);
  }
  const payload=JSON.stringify({format:1,compat:compatibility(),version,built,files});
  const signature=sign(null,Buffer.from(payload),key).toString('base64');
  const raw=JSON.stringify({payload,signature});
  const digest=sha(raw);
  writeFileSync(join(output,digest+'.json'),raw);
  writeFileSync(join(output,'channel.txt'),digest);
  return digest;
}

if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  const {RENDER_GIT_COMMIT:version,RENDER_GIT_BRANCH:branch,QA_WEB_SIGN:key}=process.env;
  if(branch!=='staging'||!key||!version)throw Error('Only the staging publisher can build here');
  // Keep the signing credential out of npm, dependency hooks, Vite and tests.
  delete process.env.QA_WEB_SIGN;
  const env={...process.env,RENDER:'true',VITE_QA_ROUND:'1',VITE_API_MOCK:'1',
    VITE_WALLET_MOCK:'1',VITE_NETWORK:'local',NODE_OPTIONS:'--max-old-space-size=4096'};
  const run=(...args)=>execFileSync('npm',['--prefix','platform/app',...args],{env,stdio:'inherit'});
  run('ci','--ignore-scripts','--no-audit','--no-fund');
  run('run','build:mock');
  const signing=createPrivateKey({key:Buffer.from(key,'base64'),format:'der',type:'pkcs8'});
  publish('platform/app/dist','web-publish',signing,version);
  console.log('COJAM_WEB published',version);
}
