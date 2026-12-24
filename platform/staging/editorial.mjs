import { languages, isLocalizedLine } from '../shared/src/languagePack.ts';
import { topicVi } from './topic-vi.mjs';

export const localizedSchema = Object.fromEntries(languages.map(lang=>[lang,{type:'string'}]));

// Derive missing Vietnamese before publication. Never rewrite an existing question or its predicate.
export function localizedMarket(row) {
  const m = {...row,text:{...row.text}};
  m.text.vi ??= topicVi(m);
  return m;
}

export function completeQuestion(m) {
  return languages.every(lang => {
    const copy = m.text?.[lang];
    return ['title','rule','left','right','settle'].every(field => typeof copy?.[field] === 'string' && copy[field].trim())
      && copy.left !== copy.right;
  });
}

// Optional model-generated copy must never change the selected event or block a valid question.
export function readCopy(row, kind) {
  const heading = kind === 'heading';
  const result = {};
  for (const lang of languages) {
    if (!isLocalizedLine(row?.[lang],lang,heading ? 22 : 120)) return null;
    const text = row[lang].trim().normalize('NFC');
    if (heading && !/^[\p{L}\p{M} ・&.'’-]+$/u.test(text)) return null;
    if (!heading && /[\p{N}%％]|확실히|무조건|guaranteed|definitely|必ず|確実に|chắc chắn|đảm bảo/iu.test(text)) return null;
    result[lang] = text;
  }
  if (new Set(Object.values(result)).size !== languages.length) return null;
  return result;
}
