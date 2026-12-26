// Run inside the private staging network with Node 24 and pg. Never writes to a live database or to /var/data.
import pg from 'pg';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {DatabaseSync} from 'node:sqlite';
import {mkdirSync,writeFileSync,mkdtempSync,readFileSync,realpathSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {strict as assert} from 'node:assert';
const expected=process.argv[2];
const disk='dsk-dcic9tlbedkc73ec4n2g';
async function read(){
  assert.match(expected,/^[a-f0-9]{64}$/);
  assert(process.env.DATABASE_URL);
  const db=new pg.Client({connectionString:process.env.DATABASE_URL,application_name:'read-only-disk-recovery',connectionTimeoutMillis:10000});
  await db.connect();
  try{
    await db.query('BEGIN READ ONLY');
    const res=await db.query('SELECT source, payload FROM cojam_disk_backup.archives WHERE disk=$1 AND sha256=$2',[disk,expected]);
    assert.equal(res.rowCount,1);
    return res.rows[0];
  }finally{await db.end()}
}
try{
  const {source,payload}=await read();
  assert.equal(createHash('sha256').update(payload).digest('hex'),expected);
  assert.equal(realpathSync(tmpdir()),'/tmp');
  const privateDir=mkdtempSync('/tmp/cojam-restore-');
  const archive=join(privateDir,'verified.tgz'), target=join(privateDir,'staging-copy');
  writeFileSync(archive,payload,{mode:0o600,flag:'wx'});
  mkdirSync(target,{mode:0o700});
  execFileSync('tar',['--no-same-owner','-xzpf',archive,'-C',target],{stdio:'pipe',timeout:90000,env:{PATH:process.env.PATH,LC_ALL:'C'}});
  assert.equal(readFileSync(join(target,'pg-cutover-v1'),'utf8'),source);
  let tables=0;
  for(const file of ['cojam-qa.sqlite','extra-v1.sqlite','qa-live-check-v1.sqlite','world-v1.sqlite']){
    const db=new DatabaseSync(join(target,file),{readOnly:true,allowExtension:false});
    try{
      db.exec('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON; BEGIN');
      const result=db.prepare('PRAGMA integrity_check').all();
      assert.equal(result.length,1);
      assert.equal(result[0].integrity_check,'ok');
      tables+=db.prepare("SELECT count(*) AS n FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%'").get().n;
    }finally{db.close()}
  }
  console.log('Verified private restore',privateDir,{sqlite:4,tables});
}catch{
  console.error('Recovery check failed. Do not replace the active ledger.');
  process.exitCode=1;
}
