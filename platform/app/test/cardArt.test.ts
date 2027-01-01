import { afterEach, expect, it, vi } from 'vitest';
import { inventory, illustration, illustrationFrame } from '../src/ui/editorial';
import { existsSync } from 'node:fs';
afterEach(()=>vi.unstubAllEnvs());
it('addresses a separate build asset for every card and variant, prioritizing the lead',()=>{
  vi.stubEnv('CARD_ART_REV','abc123');
  const files=new Set<string>();
  for(const key of inventory)for(const variant of ['','@1','@2']){
    const art=illustrationFrame('editorial:'+key+variant)!;
    const [,page,cell]=art.src.match(/^\/assets\/cards\/abc123-((?:v1|p2)-\d+)-(\d+)\.webp$/)!;
    expect(existsSync('public/assets/pop/'+page+'.webp')).toBe(true);
    expect(Number(cell)).toBeLessThan(page.startsWith('v1')||page==='p2-5'?6:12);
    files.add(art.src);
  }
  expect(files.size).toBe(inventory.length*3);
  expect(illustration('editorial:btc')).toContain('fetchpriority="high"');
  expect(illustration('editorial:btc','',false)).toContain('fetchpriority="low"');
});
