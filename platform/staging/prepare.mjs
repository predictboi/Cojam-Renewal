import {writeFileSync,readdirSync} from 'node:fs';
import {childEnv} from './child-env.mjs';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
if(process.env.VITE_QA_ROUND==='1' && process.env.RENDER==='true'){
  const here=fileURLToPath(new URL('.',import.meta.url));
  const env=childEnv();
  if(process.env.COJAM_ROLE==='settlement'){
    // Staging settlement also runs a fixture-only probe of the release code.
    execFileSync('npm',['ci','--omit=dev','--ignore-scripts','--no-audit','--no-fund'],{
      cwd:fileURLToPath(new URL('../api/',import.meta.url)),stdio:'inherit',env
    });
  }
  const contracts=fileURLToPath(new URL('../../contracts/',import.meta.url));
  for(const cwd of [here,contracts])execFileSync('npm',['ci','--include=dev','--ignore-scripts','--no-audit','--no-fund'],{cwd,stdio:'inherit',env});
  execFileSync(process.execPath,['node_modules/hardhat/internal/cli/cli.js','compile','--config','hardhat.staging.config.js'],{cwd:contracts,stdio:'inherit',env});
  // Fail the candidate build before the running instance is replaced. No production credentials or data.
  const tests=readdirSync(here).filter(name=>name.endsWith('.test.mjs')).sort();
  if(!tests.length)throw Error('Missing regression tests');
  execFileSync(process.execPath,['--test','--test-concurrency=2',...tests],{cwd:here,stdio:'inherit',env});
  execFileSync('npm',['test','--','--maxWorkers=2','--minWorkers=1'],{cwd:fileURLToPath(new URL('../app/',import.meta.url)),stdio:'inherit',env});
  writeFileSync(new URL('./.engine-build',import.meta.url),String(Date.now()));
  console.log('COJAM_REGRESSION verified');
}
