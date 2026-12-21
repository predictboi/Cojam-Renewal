// The Terms of Use and the Privacy Policy (/terms, /privacy): plain pages in the paper's cover style, reachable from the
// login sentence and from Profile, Help. Both are drafts marked as such until the founder's lawyer has reviewed them.
import { t, useLang, ENABLED_LANG_NAMES, currentLang } from '../i18n';
import { F } from '../lib/fmt';
import { icon, langSelect, SUPPORT_MAIL } from '../ui/h';
import { Html, Shell } from '../ui/kit';

const SECTIONS = { terms: 7, privacy: 5 } as const;
/** the date of the draft (shown on the page; change it with the text) */
const UPDATED = Date.UTC(2026, 11, 18, 3);

export default function Legal({ kind }: { kind: 'terms' | 'privacy' }) {
  useLang();
  const mail = '<a href="mailto:' + SUPPORT_MAIL + '" translate="no">' + SUPPORT_MAIL + '</a>';
  const body = Array.from({ length: SECTIONS[kind] }, (_, i) => '<section><h2>' + t(kind + '.' + (i + 1) + '.h') + '</h2><p>' + t(kind + '.' + (i + 1) + '.b', { mail }) + '</p></section>').join('');
  const other = kind === 'terms' ? ['/privacy', 'a.privacy'] : ['/terms', 'a.terms'];
  const raw =
    '<article class="legal" id="legal"><p class="legal-draft" role="note">' + icon('info', 16) + '<span>' + t('legal.draft') + '</span></p>' +
    '<p class="legal-date">' + t('legal.updated', { date: F.dateLong(UPDATED) }) + '</p>' + body +
    '<p class="legal-other"><a class="linkish" href="' + other[0] + '">' + t(other[1]) + icon('chev', 16) + '</a></p></article>';
  return <Shell bare back="/login" title={t(kind + '.h')}
    headerAction={<Html as="span" className="mast-language" html={langSelect(currentLang(), ENABLED_LANG_NAMES)} />}>
    <Html style={{display:'contents'}} html={raw} />
  </Shell>;
}
