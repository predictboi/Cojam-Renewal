import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {createReadStream,lstatSync,readFileSync,readdirSync,mkdirSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {connect,stores} from '../pg/client.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex');
const check=(ok,code)=>{if(!ok)throw Error(code)};
const disk='dsk-dcic9tlbedkc73ec4n2g';
const max=32*1024*1024;
const tar=args=>execFileSync('tar',args,{stdio:'pipe',timeout:90000,env:{PATH:process.env.PATH,LC_ALL:'C'}});
async function inventory(dir){
  const files=[],dev=lstatSync(dir).dev;
  async function walk(path){
    for(const name of readdirSync(join(dir,path),{encoding:'buffer'}).sort(Buffer.compare)){
      check(Buffer.from(name.toString()).equals(name),'invalid_path');
      const rel=join(path,name.toString()),full=join(dir,rel),s=lstatSync(full);
      check(s.dev===dev&&(s.isFile()||s.isDirectory()),'unsupported_entry');
      if(s.isDirectory()){
        files.push([rel,'dir',s.mode]);await walk(rel);
      }else{
        const hash=createHash('sha256');
        for await(const block of createReadStream(full))hash.update(block);
        files.push([rel,s.size,s.mode,hash.digest('hex')]);
      }
    }
  }
  await walk('');
  return {manifest:sha(JSON.stringify(files)),files:files.filter(x=>x.length===4).length,
    raw:files.reduce((n,f)=>n+(f.length===4?f[1]:0),0)};
}
function verifySqlite(dir,counts){
  let tables=0,rows=0;
  for(const [key,file] of Object.entries(stores)){
    const db=new DatabaseSync(join(dir,file),{readOnly:true,allowExtension:false});
    try{
      db.exec('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON; BEGIN');
      const checkRows=db.prepare('PRAGMA integrity_check').all();
      check(checkRows.length===1&&checkRows[0].integrity_check==='ok','integrity_failed');
      const names=db.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%'").all();
      check(names.length===Object.keys(counts[key]).length,'schema_drift');
      for(const {name} of names){
        check(/^[a-z][a-z0-9_]*$/.test(name)&&Object.hasOwn(counts[key],name),'unexpected_table');
        const n=db.prepare('SELECT count(*) AS n FROM "'+name+'"').get().n;
        check(n===counts[key][name],'migration_drift');tables++;rows+=n;
      }
    }finally{db.close()}
  }
  return {sqlite:Object.keys(stores).length,tables,rows};
}
async function withClient(url,fn){
  const db=await connect(url,'cojam-disk-retirement');
  try{return await fn(db)}finally{await db.end()}
}
export async function backup(root,url){
  const source=readFileSync(join(root,'pg-cutover-v1'),'utf8');
  const meta=await withClient(url,async db=>{
    const query=await db.query('SELECT source,counts,pg_database_size(current_database()) AS used FROM cojam_meta.cutover WHERE version=1 AND active AND id=1');
    check(query.rows[0]?.source===source,'wrong_source');
    return query.rows[0];
  });
  const work=mkdtempSync(join(tmpdir(),'cojam-check-'));
  try{
    const packed=join(work,'copy.tgz'),dst=join(work,'restore');
    const before=await inventory(root);
    check(before.raw<=512*1024*1024,'source_large');
    tar(['--one-file-system','--numeric-owner','-czf',packed,'-C',root,'.']);
    const size=lstatSync(packed).size;
    check(size>0&&size<=max&&meta.used+8*size<750*1024*1024,'capacity_limit');
    check(before.manifest===(await inventory(root)).manifest,'source_changed');
    const body=readFileSync(packed),digest=sha(body);
    await withClient(url,async db=>{
      await db.query('BEGIN');
      await db.query(`SET LOCAL synchronous_commit=on;
        CREATE SCHEMA IF NOT EXISTS cojam_disk_backup;
        REVOKE ALL ON SCHEMA cojam_disk_backup FROM PUBLIC;
        CREATE TABLE IF NOT EXISTS cojam_disk_backup.archives (
          disk text NOT NULL, source uuid NOT NULL, created timestamptz NOT NULL DEFAULT now(),
          manifest text NOT NULL, sha256 text NOT NULL, payload bytea NOT NULL, PRIMARY KEY(disk,source)
        );
        REVOKE ALL ON cojam_disk_backup.archives FROM PUBLIC`);
      await db.query('INSERT INTO cojam_disk_backup.archives(disk,source,manifest,sha256,payload) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (disk,source) DO NOTHING',
                    [disk,source,before.manifest,digest,body]);
      await db.query('COMMIT');
    });
    const stored=await withClient(url,async db=>{
      await db.query('BEGIN READ ONLY');
      return (await db.query('SELECT created,manifest,sha256,payload FROM cojam_disk_backup.archives WHERE disk=$1 AND source=$2',[disk,source])).rows[0];
    });
    check(stored.manifest===before.manifest&&stored.sha256===sha(stored.payload),'stored_mismatch');
    const copy=join(work,'readback.tgz');
    writeFileSync(copy,stored.payload,{mode:0o600,flag:'wx'});
    mkdirSync(dst,{mode:0o700});
    tar(['--no-same-owner','-xzpf',copy,'-C',dst]);
    check((await inventory(dst)).manifest===before.manifest,'restore_mismatch');
    const counts=verifySqlite(dst,meta.counts);
    check(before.manifest===(await inventory(root)).manifest,'final_drift');
    return {created:stored.created.toISOString(),sha256:stored.sha256,bytes:stored.payload.length,...before,...counts};
  }finally{rmSync(work,{recursive:true,force:true})}
}
