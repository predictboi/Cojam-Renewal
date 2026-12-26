// Staging maintenance preload. No HTTP handler. Never pass the DB secret to the gateway.
import {Worker,isMainThread,workerData} from 'node:worker_threads';
if(isMainThread){
  const {RENDER,RENDER_GIT_BRANCH,RENDER_SERVICE_ID,COJAM_ROLE,QA_SCHEDULE,QA_MIGRATE,DATABASE_URL}=process.env;
  delete process.env.DATABASE_URL;
  if(RENDER==='true'&&RENDER_GIT_BRANCH==='staging'&&RENDER_SERVICE_ID==='srv-dci586k0916s73ai7qjg'&&COJAM_ROLE==='gateway'&&QA_SCHEDULE==='daily-v1'&&QA_MIGRATE==='off'&&DATABASE_URL){
    const worker=new Worker(new URL(import.meta.url),{execArgv:[],env:{PATH:process.env.PATH},workerData:DATABASE_URL});
    worker.on('error',()=>console.error('COJAM_DISK_ARCHIVE worker_error'));
  }else console.info('COJAM_DISK_ARCHIVE skipped');
}else{
  try{
    const {backup}=await import('./archive.mjs');
    const report=await backup('/var/data',workerData);
    console.log('COJAM_DISK_ARCHIVE verified '+JSON.stringify(report));
  }catch(e){
    const code=e.code||e.message;
    console.error('COJAM_DISK_ARCHIVE failed '+(/^[a-z_]{4,28}$|^[A-Z0-9_]{4,25}$/.test(code)?code:'unavailable'));
  }
}
