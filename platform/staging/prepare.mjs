import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
if(process.env.VITE_QA_ROUND==='1' && process.env.RENDER==='true'){
  const here=fileURLToPath(new URL('.',import.meta.url));
  const contracts=fileURLToPath(new URL('../../contracts/',import.meta.url));
  const env={...process.env};
  delete env.ANTHROPIC_API_KEY;
  for(const cwd of [here,contracts])execFileSync('npm',['ci','--include=dev','--ignore-scripts','--no-audit','--no-fund'],{cwd,stdio:'inherit',env});
  execFileSync(process.execPath,['node_modules/hardhat/internal/cli/cli.js','compile','--config','hardhat.staging.config.js'],{cwd:contracts,stdio:'inherit',env});
}
