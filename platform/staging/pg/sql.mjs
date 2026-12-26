// Only application-owned statements come through this adapter. Never interpolate a value.
const replacements={
  notices:'(player) DO UPDATE SET enabled=excluded.enabled',
  ops_heartbeat:'(id) DO UPDATE SET at=excluded.at',
  qa_assets:'(player) DO UPDATE SET '+['usdt','jpyc','invested','rate','updated','revision'].map(k=>k+'=excluded.'+k).join(',')
};
const aliases=/\b(openedAt|closesAt|eligibleHits|matchedHits|completionCount|completionPoints|rewardedHits|hitPoints|paidPoints|matchedCompletions|ledgerNet)\b/g;
export function compile(source){
  let text=source.trim().replace(/;$/,'');
  if(/^SELECT 1 FROM sqlite_(master|schema) WHERE type='table' AND name='flash_rounds'$/.test(text))text='SELECT 1';
  if(/^INSERT OR IGNORE /.test(text))text=text.replace(' OR IGNORE','')+' ON CONFLICT DO NOTHING';
  const table=text.match(/^INSERT OR REPLACE INTO (\w+)/)?.[1];
  if(table){
    if(!Object.hasOwn(replacements,table))throw Error('unsupported_replace');
    text=text.replace(' OR REPLACE','')+' ON CONFLICT '+replacements[table];
  }
  text=text.replace(/\bGLOB 'world-'\|\|((?:p\.)?day)\|\|'#\[0-4\]'/g,"~ ('^world-'||$1||'#[0-4]$$')")
    .replaceAll("GLOB 'x[0-9]*'","~ '^x[0-9]'")
    .replace(/\bGLOB '([\w/?*#:\-]+)'/g,(_,glob)=>"LIKE '"+glob.replaceAll('*','%').replaceAll('?','_')+"'")
    .replace(/json_extract\(([\w.]+),'\$\.([\w.]+)'\)/g,(_,field,path)=>{
      const expr="("+field+"::jsonb #>> '{"+path.replaceAll('.',',')+"}')";
      return /^(stake|initialStake|payout|rewards.points)$/.test(path)?expr+'::bigint':expr;
    })
    .replace("typeof(c.amount)='integer'",'c.amount IS NOT NULL')
    .replace('WHERE reason<>excluded.reason','WHERE settlement_issues.reason<>excluded.reason')
    .replace('? IS NULL','?::text IS NULL')
    .replaceAll('substr(id,-1)','right(id,1)')
    .replaceAll('sum(choice=2)','sum((choice=2)::int)')
    .replaceAll('sum(choice=? AND at>=? AND at<?)','sum((choice=? AND at>=? AND at<?)::int)')
    .replaceAll('sum(net>0)','sum((net>0)::int)')
    .replace(/sum\((\(body::jsonb #>> '\{status\}'\)!='REFUNDED'|right\(id,1\)='\d')\)/g,'sum(($1)::int)')
    .replace(/'(?:''|[^'])*'|\b\w+\b/g,s=>s.startsWith("'")?s:s.replace(aliases,'"$1"'));
  const bindings=[];
  let i=0;
  text=text.replace(/'(?:''|[^'])*'|::\w+|\?(\d*)|:(\w+)/g,(s,n,key)=>{
    if(s.startsWith("'")||s.startsWith('::'))return s;
    const index=bindings.push(key??(n||i++));
    return '$'+index+(key==='points'?'::bigint':'');
  });
  return args=>({text,values:bindings.map(k=>typeof k==='number'?args[k]:args[0][k])});
}
