// Temporary release of the COJAM report. No build dependencies.
// When taking it down, remove the report folder, unset COJAM_REPORT_BUILD_31
// and restore the normal static build command. Other site files are untouched.
const {createDecipheriv,createHash}=require('node:crypto');
const {gunzipSync,inflateRawSync}=require('node:zlib');
const {mkdirSync,existsSync,readFileSync,writeFileSync}=require('node:fs');
const {join}=require('node:path');
const root=join(__dirname,'../../site/predict-report');
const env=process.env.COJAM_REPORT_BUILD_31;
if(!env||!existsSync(join(root,'pack-0.bin'))||process.env.IS_PULL_REQUEST==='true'){
 console.log('Static site ready. No report build requested.');
 process.exit(0);
}
const key=Buffer.from(env,'base64url');
const sha=data=>createHash('sha256').update(data).digest('hex');
const out=join(root,sha(key).slice(0,32));
function open(dir,name){
 const data=readFileSync(join(dir,name));
 const decrypt=createDecipheriv('aes-256-gcm',key,data.subarray(0,12));
 decrypt.setAAD(Buffer.from(name));
 decrypt.setAuthTag(data.subarray(-16));
 return Buffer.concat([decrypt.update(data.subarray(12,-16)),decrypt.final()]);
}
const report=JSON.parse(gunzipSync(open(__dirname,'web.bin')));
const archive=Buffer.concat(Array.from({length:6},(_,i)=>open(root,'pack-'+i+'.bin')));
if(sha(archive)!=='4590aebe2bc60ed88e22095bc4fcd36305669248541f4ed6c433dc9aae560f28')throw Error('Unexpected report version');
mkdirSync(join(out,'media'),{recursive:true});
mkdirSync(join(out,'images'),{recursive:true});
for(const [file,content] of Object.entries(report)){
 if(!/^(?:index\.html|images\/(?:view-\d\d\.webp|mark\.svg))$/.test(file))throw Error('Unexpected web file');
 writeFileSync(join(out,file),Buffer.from(content,'base64'));
}
writeFileSync(join(out,'COJAM-Predict-Mainnet-Guide-KO.zip'),archive);
let offset=0,files=0;
while(archive.readUInt32LE(offset)===0x04034b50){
 const size=archive.readUInt32LE(offset+18),expected=archive.readUInt32LE(offset+22);
 const nameEnd=offset+30+archive.readUInt16LE(offset+26);
 const name=archive.toString('utf8',offset+30,nameEnd);
 const start=nameEnd+archive.readUInt16LE(offset+28);
 if(/^(?:COJAM-Predict-Mainnet-Guide-KO\.pdf|media\/COJAM-(Guide|Full|Promo|Short)-KO\.(mp4|srt))$/.test(name)){
  if(archive.readUInt16LE(offset+8)!==8)throw Error('Unexpected ZIP method');
  const body=inflateRawSync(archive.subarray(start,start+size),{maxOutputLength:expected});
  if(body.length!==expected)throw Error('Missing bytes');
  writeFileSync(join(out,name),body);
  files++;
 }
 offset=start+size;
}
if(files!==9)throw Error('Incomplete media set');
// Support previously shared fragment links without disclosing the new path in the repository.
const index=join(root,'index.html');
const page=readFileSync(index,'utf8');
const redirect=`async function useStaticReport(){
 if(!/^[a-zA-Z0-9_-]{43}$/.test(access)||!window.crypto?.subtle)return false;
 const bytes=Uint8Array.from(atob(access.replace(/-/g,'+').replace(/_/g,'/')+'='),s=>s.charCodeAt(0));
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('').slice(0,32);
 const page='/predict-report/'+hash+'/';
 if(action==='zip'||action==='pdf'){
  const url=page+'COJAM-Predict-Mainnet-Guide-KO.'+action;
  const box=document.getElementById('state');
  const item=document.createElement('a');
  item.href=url;item.download='';item.textContent=action==='zip'?'전체 자료 다운로드 (62 MB)':'PDF 다운로드';
  const view=document.createElement('a');view.href=page;view.textContent='보고서 열기';
  box.replaceChildren(item,document.createElement('br'),view);
  item.click();
 }else location.replace(page+(/^p[0-9]{2}$/.test(action)?'#'+action:''));
 return true;
}
useStaticReport().then(ok=>{if(!ok)start()},()=>start());`;
if(!page.includes('\nstart();\n'))throw Error('Missing fallback');
writeFileSync(index,page.replace('\nstart();\n',()=>'\n'+redirect+'\n'));
console.log('Prepared report, ZIP, PDF, four videos and subtitles.');
