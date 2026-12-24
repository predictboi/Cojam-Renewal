// Seeds the app's locale JSON from the approved design copy (platform/design/assets/i18n.js) plus the paper labels,
// then the app's own strings (scripts/app-i18n.mjs).
// Each entry there is [en, ko, ja]; placeholders are {name}. Run: npm run i18n
import { readFileSync, writeFileSync } from 'node:fs';
import vm from 'node:vm';
const src = readFileSync(new URL('../../design/assets/i18n.js', import.meta.url), 'utf8');
const store = {};
const sandbox = {
  window: {},
  location: { search: '', href: 'http://x/' },
  document: { documentElement: {} },
  localStorage: { getItem: () => null, setItem: (k, v) => (store[k] = v) },
  URLSearchParams,
  URL,
};
vm.runInNewContext(src, sandbox);
// the labels of the "Daily Paper" look (pp.*), written in EN, KO and JA in platform/design-variants/paper/assets/paper-i18n.js
vm.runInNewContext(readFileSync(new URL('../../design-variants/paper/assets/paper-i18n.js', import.meta.url), 'utf8'), sandbox);
const dict = sandbox.window.CJ_I18N.dict;
// strings of the app only (new keys and reviewed wording), merged last; a null Japanese entry keeps the existing Japanese, or reuses the English for a new key
const { S: APP } = await import('./app-i18n.mjs');
for (const [k, v] of Object.entries(APP)) { dict.en[k] = v[0]; dict.ko[k] = v[1]; dict.ja[k] = v[2] ?? (k in dict.ja ? dict.ja[k] : v[0]); }
const { reviewed } = await import('./reviewed-i18n.mjs');
// Vietnamese is maintained directly in vi.json. Parity is enforced in test/langs.test.ts.
for (const l of ['en', 'ko', 'ja']) {
  Object.assign(dict[l], reviewed[l]);
  const file = new URL(`../src/i18n/${l}.json`, import.meta.url);
  const content = JSON.stringify(dict[l], null, 1) + '\n';
  if (!process.argv.includes('--check')) writeFileSync(file, content);
  else if (readFileSync(file, 'utf8') !== content) throw new Error(`Regenerate ${l}.json with npm run i18n`);
  console.log(l, Object.keys(dict[l]).length, 'keys');
}
