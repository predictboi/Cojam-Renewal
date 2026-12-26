import pg from 'pg';
import {readFileSync} from 'node:fs';
export const stores=Object.freeze({
  ledger:'extra-v1.sqlite',world:'world-v1.sqlite',legacy:'cojam-qa.sqlite',checks:'qa-live-check-v1.sqlite'
});
export const schemas=Object.keys(stores);
export const sql=name=>readFileSync(new URL(name+'.sql',import.meta.url),'utf8');
export const schema=key=>{
  if(!schemas.includes(key))throw Error('unexpected_store');
  return 'cojam_'+key;
};
export const leaderKey=673920471;
export const importKey=673920472;
export const writerKey=673920473;
const integer=x=>{
  const n=Number(x);
  if(!Number.isSafeInteger(n))throw Error('inexact_integer');
  return n;
};
const networkErrors=new Set(['EAI_AGAIN','ENOTFOUND','ENETDOWN','ENETUNREACH','EHOSTUNREACH',
  'ETIMEDOUT','ECONNREFUSED','ECONNRESET','EPIPE','ENOENT']);
export function unavailableError(error){
  return networkErrors.has(error.code)||/^(08[A-Z0-9]{3}|57P0[1235]|53300)$/.test(error.code)||
    ['timeout expired','Connection terminated','Connection terminated unexpectedly'].includes(error.message);
}
export async function connect(url,application_name){
  if(!url)throw Error('database_required');
  const client=new pg.Client({connectionString:url,application_name,connectionTimeoutMillis:5000,
    keepAlive:true,keepAliveInitialDelayMillis:5000,statement_timeout:12000,lock_timeout:5000,
    idle_in_transaction_session_timeout:30000});
  client.setTypeParser(20,integer);
  client.setTypeParser(1700,Number);
  await client.connect();
  return client;
}
export async function ready(c){
  const {rows}=await c.query("SELECT to_regclass('cojam_meta.cutover') AS marker");
  if(!rows[0].marker)return false;
  const r=await c.query('SELECT version FROM cojam_meta.cutover WHERE id=1');
  if(r.rows[0]?.version!==1)throw Error('schema_mismatch');
  return true;
}
