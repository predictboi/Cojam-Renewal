import {Worker,MessageChannel,receiveMessageOnPort} from 'node:worker_threads';
import {compile} from './sql.mjs';
import {schemas} from './client.mjs';
import {unavailable} from './supervise.mjs';

// One physical connection, including the leader lock, for the lifetime of the
// process. Keep the existing synchronous, non-interleavable transaction boundary.
export function session(url,role){
  if(!['api','settlement'].includes(role))throw Error('invalid_role');
  const {port1,port2}=new MessageChannel();
  const signal=new Int32Array(new SharedArrayBuffer(4));
  const thread=new Worker(new URL('./thread.mjs',import.meta.url),{
    workerData:{url,role,port:port2,signal},env:{},execArgv:[],transferList:[port2]
  });
  let closed=false,active=role==='api';
  function stop(){closed=true;port1.close();void thread.terminate()}
  thread.on('error',()=>{if(!closed)process.exit(1)});
  thread.on('exit',code=>{if(!closed)process.exit(code===unavailable?unavailable:1)});
  function call(message){
    if(closed)throw Error('closed');
    if(Atomics.exchange(signal,0,0)===-1)process.exit(unavailable);
    port1.postMessage(message);
    if(Atomics.wait(signal,0,0,25000)==='timed-out'||Atomics.load(signal,0)===-1)process.exit(unavailable);
    const {value,error,position}=receiveMessageOnPort(port1).message;
    if(error){
      const failure=Error('postgres_'+error);
      if(!process.env.RENDER&&process.env.COJAM_SQL_DEBUG==='1')console.error(error,position,message.query?.text);
      throw failure;
    }
    return value;
  }
  try{call({op:'init'})}catch(e){stop();throw e}
  const store=key=>{
    const query=q=>{
      if(!active)throw Error('standby');
      return call({key,query:q});
    };
    return {postgres:true,location:()=>null,close:()=>{},
      exec:text=>query({text}),
      snapshot:read=>{
        query({text:'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY'});
        try{const result=read();query({text:'COMMIT'});return result}
        catch(error){query({text:'ROLLBACK'});throw error}
      },
      prepare:source=>{
        const bind=compile(source);
        return {iterate:(...args)=>query(bind(args)).rows.values(),get:(...args)=>query(bind(args)).rows[0],all:(...args)=>query(bind(args)).rows,
          run:(...args)=>({changes:query(bind(args)).changes})};
      }};
  };
  return {...Object.fromEntries(schemas.map(k=>[k,store(k)])),
    ready:()=>call({op:'ready'}),
    claim:()=>active||(active=call({op:'claim'})),
    close(){if(!closed)try{call({op:'close'})}finally{stop()}}};
}
