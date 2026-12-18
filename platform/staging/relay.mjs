// Optional single-use integration adapter for a separate staging Claude runner.
// No API key leaves the runner. The verifier is never a wallet or an EVM signer.
import {createPublicKey,randomUUID,verify} from 'node:crypto';
import {model} from './claude.mjs';
export function bridge(publicKey,id,deadlineMs=6*60000){
  const key=createPublicKey({key:Buffer.from(publicKey,'base64'),format:'der',type:'spki'});
  if(key.asymmetricKeyType!=='ed25519')throw Error('wrong_relay_key');
  let waiting=null;
  return {
    job:()=>waiting?.job??null,
    ask(stage,input){
      if(waiting)throw Error('busy');
      return new Promise((resolve,reject)=>{
        const job={id,stage,nonce:randomUUID(),input,expires:Date.now()+deadlineMs};
        const timeout=setTimeout(()=>{waiting=null;reject(Error('relay_timeout'))},deadlineMs);
        waiting={job,accept:data=>{clearTimeout(timeout);waiting=null;resolve(data)}};
      });
    },
    accept(raw,signature){
      if(!waiting||!signature||raw.length>16384||Date.now()>=waiting.job.expires)return false;
      try{
        if(!verify(null,raw,key,Buffer.from(signature,'base64')))return false;
        const msg=JSON.parse(raw.toString());
        if(msg.id!==id||msg.stage!==waiting.job.stage||msg.nonce!==waiting.job.nonce||msg.model!==model||
            !/^dep-[a-z0-9]{12,40}$/.test(msg.deployment)||!msg.result)return false;
        waiting.accept({model,stage:msg.stage,at:new Date().toISOString(),delivery:'signed-render-job',
          deployment:msg.deployment,result:msg.result,tokens:msg.tokens});
        return true;
      }catch{return false}
    }
  };
}
