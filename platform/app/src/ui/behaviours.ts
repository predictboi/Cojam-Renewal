// Global behaviours of the prototype (components.js), installed once: press feedback, copy controls, sheet close,
// focus trap, the language select, in app links, and the "enhance" pass that brings countdowns,
// "Updated n s ago" stamps and interest tickers to life wherever they appear (a MutationObserver finds them).
import { currentLang, setLang, t, type Lang } from '../i18n';
import { F, reduceMotion } from '../lib/fmt';
import { icon } from './h';
import { live, sheet, toast } from '../state/ui';
import { INFO } from './info';

type Nav = (to: string) => void;
const hooks: { nav: Nav; reload: () => void; ai: (id: string) => void; offline: () => boolean } = {
  nav: (to) => { location.href = to; },
  reload: () => location.reload(),
  ai: () => {},
  offline: () => false,
};
export function setBehaviourHooks(h: Partial<typeof hooks>) { Object.assign(hooks, h); }
/** an in app navigation from code outside React (a toast action) */
export function appNav(to: string) { hooks.nav(to); }

const $ = <E extends Element = HTMLElement>(sel: string, root: ParentNode = document) => root.querySelector(sel) as E | null;
const $$ = <E extends Element = HTMLElement>(sel: string, root: ParentNode = document) => Array.from(root.querySelectorAll(sel)) as E[];

/* ---------- enhance: countdowns, stamps, tickers ---------- */
/** a countdown ticks like a date stamp: only the digit that changed is replaced, and it drops into place */
type DgEl = HTMLElement & { _dg?: HTMLElement[]; _s?: string };
export function digits(el: DgEl, str: string) {
  if (!el._dg || el._s!.length !== str.length || !el._dg[0]?.isConnected) {
    el.innerHTML = str.replace(/./g, (c) => '<i class="' + (/\d/.test(c) ? 'dg' : c === ':' ? 'dgs dgc' : 'dgs') + '">' + c + '</i>');
    el._dg = Array.from(el.children) as HTMLElement[]; el._s = str; return;
  }
  for (let i = 0; i < str.length; i++) if (str[i] !== el._s![i]) {
    const n = el._dg[i]; n.textContent = str[i];
    if (!reduceMotion() && !document.hidden) { n.classList.remove('tk'); void n.offsetWidth; n.classList.add('tk'); }
  }
  el._s = str;
}
/** the spoken countdown: one complete sentence, updated once a minute ("Closes in 3 hours 11 minutes") */
export function spokenCountdown(key: string, h: number, m: number): string {
  return t(key) + ' ' + (currentLang() === 'en' ? h + (h === 1 ? ' hour ' : ' hours ') + m + (m === 1 ? ' minute' : ' minutes') : t('pp.hm', { h, m }));
}
function enhance(root: ParentNode) {
  $$('[data-cd]', root).forEach((el) => {
    const x = el as HTMLElement & { _cd?: number };
    if (x._cd) return;
    const endAttr = el.getAttribute('data-cd-end');
    const end = endAttr ? +endAttr : Date.now() + +el.getAttribute('data-cd')! * 1000;
    const fmt = el.getAttribute('data-cd-fmt') || 'inline';
    let lastMin = -1, zero = false;
    const tick = () => {
      if (!el.isConnected) { clearInterval(x._cd); return; }
      const remaining = (end - Date.now()) / 1000;
      const s = Math.max(0, fmt === 'weekly' ? Math.floor(remaining) : Math.round(remaining)), p = F.hms(s);
      const host = (el.closest('.dateline-live') || el.parentNode?.parentNode || el.parentNode) as ParentNode | null;
      const sr = (host?.querySelector('[data-cd-sr]') || el.parentNode?.querySelector('[data-cd-sr]')) as (HTMLElement & { _k?: string }) | null;
      if (sr && (+p[1] !== lastMin || sr._k !== (sr.getAttribute('data-cd-sr') || ''))) {
        lastMin = +p[1]; sr._k = sr.getAttribute('data-cd-sr') || '';
        sr.textContent = sr._k ? spokenCountdown(sr._k, +p[0], +p[1]) : t('d.next.sr', { h: +p[0], m: +p[1] });
      }
      if (fmt === 'weekly') el.toggleAttribute('data-urgent', s < 86400);
      if (fmt === 'clock') { const sp = $$('span', el); sp[0].textContent = p[0]; sp[1].textContent = p[1]; sp[2].textContent = p[2]; }
      else if (fmt === 'weekly' && s >= 86400) {
        const label = t('k.dh', { d: Math.floor(s / 86400), h: Math.floor((s % 86400) / 3600) });
        if (el.textContent !== label) el.textContent = label;
      } else {
        digits(el, p.join(':'));
      }
      if (s === 0 && !zero) { zero = true; el.dispatchEvent(new CustomEvent('cd:zero', { bubbles: true })); }
    };
    tick();
    x._cd = window.setInterval(tick, 1000);
  });
  $$('[data-stamp]', root).forEach((el) => {
    const x = el as HTMLElement & { _st?: number };
    if (x._st) return;
    let n = +el.getAttribute('data-stamp')!;
    x._st = window.setInterval(() => { if (!el.isConnected) { clearInterval(x._st); return; } n = n >= 59 ? 1 : n + 1; el.textContent = t('common.updated', { n }); }, 1000);
  });
  /* interest tickers: data-tick="start value|per second|cap"; every digit sits in a cell of one width so the line does not shake */
  $$('[data-tick]', root).forEach((el) => {
    const x = el as HTMLElement & { _tk?: number };
    if (x._tk || hooks.offline()) return;
    const p = el.getAttribute('data-tick')!.split('|'), v = +p[0], rate = +p[1], t0 = Date.now(), cap = p[2] ? +p[2] : Infinity;
    const put = () => { el.innerHTML = F.ctAmount(Math.min(cap, v + (rate * (Date.now() - t0)) / 1000)).replace(/\d/g, '<i class="dg">$&</i>'); };
    put();
    x._tk = window.setInterval(() => { if (!el.isConnected) { clearInterval(x._tk); return; } put(); }, reduceMotion() ? 10000 : 1000);
  });
}

/** the reason a key was refused: a short line under the field (also announced), gone after a moment. The value is never changed. */
function refuse(el: HTMLElement, why: string) {
  const f = el.closest('.field'); if (!f) return;
  let n = f.querySelector('.field-refuse') as (HTMLElement & { _t?: number }) | null;
  if (!n) { n = document.createElement('p'); n.className = 'field-refuse'; n.setAttribute('role', 'status'); const box = f.querySelector('.field-box'); box?.parentNode?.insertBefore(n, box.nextSibling); }
  n.textContent = why; clearTimeout(n._t); const m = n; n._t = window.setTimeout(() => m.remove(), 2600);
}

/* An answer label never breaks inside a word, in any language: it wraps only at a space or a phrase boundary (CSS), and a
   label that still does not fit steps its size down (both answers of a pair together) until it does. */
export function fitChoices(root: ParentNode = document) {
  $$('.choices', root).forEach((pair) => {
    const bs = $$<HTMLElement>('.choice', pair); if (!bs.length || !bs[0].getClientRects().length) return;
    bs.forEach((b) => { b.style.fontSize = ''; });
    let size = parseFloat(getComputedStyle(bs[0]).fontSize);
    const over = () => bs.some((b) => { const sp = b.querySelector('span'); return !!sp && sp.scrollWidth > sp.clientWidth + 1; });
    while (over() && size > 12) { size -= 1; bs.forEach((b) => { b.style.fontSize = size + 'px'; }); }
  });
}
// Let the stamp wrap first. Keep every digit and shrink only a figure that
// still exceeds the entire row, accounting for the fixed-size wallet unit.
const amountSelector = '.sheet-done-fig, .se-wallet #available strong, #total .fig, .mstake-top .fig';
function fitAmounts() {
  $$<HTMLElement>(amountSelector).forEach((figure) => {
    figure.style.fontSize = '';
    const width = figure.parentElement?.clientWidth;
    const natural = figure.scrollWidth;
    if (!width || natural <= width) return;
    const size = parseFloat(getComputedStyle(figure).fontSize);
    const unit = figure.querySelector('small')?.offsetWidth ?? 0;
    figure.style.fontSize = Math.max(12, Math.floor(size * (width - unit - 2) / (natural - unit))) + 'px';
  });
}
let fitRaf = 0;
const runFit = () => { if (fitRaf) return; fitRaf = requestAnimationFrame(() => { fitRaf = 0; fitChoices(); fitAmounts(); }); };

/* A figure never parts from its unit, in any language: the space between a number and a unit ("12,000 CT", "24 hours",
   "21:40 KST") and between 오전 or 오후 and the hour becomes a no break space. Korean and Japanese also keep a figure with
   the particle or the unit that follows it ("10%를", "5問", "3秒間"): a word joiner (U+2060) is set between them. Every text
   node is treated, also text that arrives later. */
const WJ = String.fromCharCode(0x2060), NBSP = String.fromCharCode(0xA0), CJK = '぀-ヿ㐀-鿿가-힣';
const GLUE_RE = new RegExp('([0-9][0-9,.:]*(?:%|℃|°C|[A-Za-z]{1,4})?)(?=[' + CJK + '])', 'g'), HEAD = new RegExp('^[' + CJK + ']'), TAIL = /[0-9%](?:[A-Za-z]{1,4})?$/;
const UNIT_RE = /([0-9]) (?=(?:CT|KAIA|KRW|KST|P|days?|hours?|minutes?|seconds?|weeks?|times?|%)(?![A-Za-z]))/g;
const AMPM_RE = /(오전|오후) (?=[0-9])/g;
const UNIT_HEAD = /^ (?=(?:CT|KAIA|KST|P|days?|hours?)(?![A-Za-z]))/, UNIT_AT = /^(?:CT|KAIA|KST|P|days?|hours?)(?![A-Za-z])/;
function glue(root: Node) {
  const lang = currentLang(), cjk = lang === 'ko' || lang === 'ja';
  if (root.nodeType === 1 && (root as Element).closest?.('script, style, textarea, .mono, [data-dg], .dg, [data-cd], [data-tick]')) return;
  const list: Text[] = [];
  if (root.nodeType === 3) list.push(root as Text);
  else { const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); let n: Node | null; while ((n = w.nextNode())) list.push(n as Text); }
  for (const n of list) {
    const p = n.parentNode as Element | null;
    if (!p || /^(SCRIPT|STYLE|TEXTAREA|OPTION)$/.test(p.nodeName) || p.closest?.('.mono, .dg, [data-cd], [data-tick], [contenteditable]')) continue;
    const v = n.nodeValue || ''; let o = v.replace(UNIT_RE, '$1' + NBSP);
    // the figure and the unit in two nodes: "<b>500</b> CT", "12,000 <small>CT</small>"
    const ps = n.previousSibling, ns = n.nextSibling;
    if (ps && /[0-9]$/.test(ps.textContent || '') && UNIT_HEAD.test(o)) o = NBSP + o.slice(1);
    if (ns && / $/.test(o) && /[0-9] $/.test(o) && UNIT_AT.test(ns.textContent || '')) o = o.slice(0, -1) + NBSP;
    if (cjk) {
      o = o.replace(AMPM_RE, '$1' + NBSP).replace(GLUE_RE, '$1' + WJ);
      const prev = n.previousSibling;
      if (prev && prev.nodeType === 1 && HEAD.test(o) && TAIL.test(prev.textContent || '') && !/^(BR|DIV|P|LI)$/.test(prev.nodeName) && o.charAt(0) !== WJ) o = WJ + o;
    }
    if (o !== v) n.nodeValue = o;
  }
}

let installed = false;
export function installBehaviours() {
  if (installed) return;
  installed = true;
  enhance(document);
  glue(document.body);
  runFit(); window.addEventListener('resize', runFit); void document.fonts?.ready.then(runFit); document.fonts?.addEventListener?.('loadingdone', runFit);
  new MutationObserver((list) => {
    for (const m of list) {
      if (m.type === 'characterData') {
        glue(m.target);
        if (m.target.parentElement?.matches(amountSelector)) runFit();
        continue;
      }
      m.addedNodes.forEach((n) => { if (n.nodeType === 1) enhance(n as Element); glue(n); });
      if (m.addedNodes.length) runFit();
    }
  }).observe(document.body, { childList: true, subtree: true, characterData: true });

  /* a focused control is never left behind the tab bar, a pinned bar or the masthead */
  document.addEventListener('focusin', (e) => {
    const el = e.target as HTMLElement;
    if (!el?.getBoundingClientRect || el.id === 'main' || el.closest('#sheet, .tb, .pin, .mast') || el.getBoundingClientRect().height > innerHeight * 0.5) return;
    const tb = $('.tb'), pin = $('.app > .pin'), mast = $('.mast');
    const low = innerHeight - (tb ? tb.offsetHeight : 0) - (pin && !pin.classList.contains('is-away') && !pin.classList.contains('is-flow') ? pin.offsetHeight : 0) - 12, high = (mast ? mast.offsetHeight : 0) + 8, r = el.getBoundingClientRect();
    if (r.bottom > low) window.scrollBy(0, r.bottom - low); else if (r.top < high) window.scrollBy(0, r.top - high);
  });
  window.addEventListener('offline', () => toast(t('off.bar'), { key: 'net' }));
  window.addEventListener('online', () => toast(t('off.back'), { key: 'net' }));

  /* amount fields: a key that cannot be part of an amount is refused as it is typed (letters, signs, a second point);
     a paste is still checked by the form. Enter in a field of a screen with one pinned action runs that action's check. */
  document.addEventListener('beforeinput', (e) => {
    const el = e.target as HTMLInputElement; const ie = e as InputEvent;
    if (!el?.closest?.('.field-box--fig') || ie.inputType !== 'insertText' || !ie.data) return;
    const bad = !/^[0-9０-９.,．，]+$/.test(ie.data), twice = !bad && /[.．]/.test(ie.data) && /[.．]/.test(el.value) && el.selectionStart === el.selectionEnd;
    if (bad || twice) { e.preventDefault(); refuse(el, t(bad ? 'pp.numonly' : 'pp.onepoint')); }
  });
  // the next accepted key clears the reason
  document.addEventListener('input', (e) => { const f = (e.target as Element)?.closest?.('.field'), n = f?.querySelector('.field-refuse') as (HTMLElement & { _t?: number }) | null; if (n) { clearTimeout(n._t); n.remove(); } });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.isComposing) return; const el = e.target as HTMLElement;
    if (!el || el.tagName !== 'INPUT' || !el.closest('.field-box') || el.closest('form, #sheet')) return;
    const go = $<HTMLButtonElement>('#go'); if (go) { e.preventDefault(); if (!go.disabled) go.click(); }
  });

  document.addEventListener('visibilitychange', () => document.documentElement.classList.toggle('is-hidden', document.hidden));

  /* press feedback */
  document.addEventListener('pointerdown', (e) => {
    const el = (e.target as Element).closest?.('.btn, .choice, .seg-btn, .field-max, .period button, .undo') as HTMLButtonElement | null;
    if (!el || el.disabled || el.getAttribute('aria-disabled') === 'true') return;
    el.classList.add('is-pressed');
    const t0 = Date.now();
    const up = () => {
      setTimeout(() => el.classList.remove('is-pressed'), Math.max(0, 90 - (Date.now() - t0)));
      window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
    };
    window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
  });

  document.addEventListener('click', async (e) => {
    const target = e.target as Element;
    const c = target.closest?.('[data-copy]') as HTMLElement | null;
    if (c) {
      const text = c.getAttribute('data-copy')!;
      try { await navigator.clipboard.writeText(text); } catch { toast(t('earn.copy'));return; }
      if (!c.isConnected || c.getAttribute('data-copy') !== text) return;
      if (c.hasAttribute('data-toast')) toast(c.getAttribute('data-toast')!);
      if (c.classList.contains('is-done')) return;
      const dn = c.getAttribute('data-done'), lab = $('span', c), old = lab?.textContent;
      const chip = c.classList.contains('addr-chip');
      // Code blocks already have both icons. Keep the original size on compact address chips.
      const svg = c.classList.contains('code-block') ? null : $('svg', c);
      const was = svg?.outerHTML;
      if (chip) c.style.minWidth = c.offsetWidth + 'px';
      if (svg) svg.outerHTML = icon('check', chip ? 16 : 18);
      if (dn && lab) {
        lab.textContent = dn;
        if (!c.hasAttribute('data-toast')) live(dn);
      }
      c.classList.add('is-done');
      setTimeout(() => {
        if (dn && lab) lab.textContent = old ?? '';
        c.classList.remove('is-done');
        const check = $('svg', c);
        if (check && was) check.outerHTML = was;
        if (chip) c.style.minWidth = '';
      }, 2000);
      return;
    }
    if (target.closest?.('[data-sheet-scrim]') && sheet.closable()) { sheet.close(); return; }
    if (target.closest?.('[data-sheet-close]')) { sheet.close(); return; }
    if (target.closest?.('[data-reload]')) { e.preventDefault(); hooks.reload(); return; }
    const tm = target.closest?.('[data-toast-msg]'); if (tm) toast(tm.getAttribute('data-toast-msg')!);
    const ai = target.closest?.('[data-ai-info]'); if (ai) { hooks.ai(ai.getAttribute('data-ai-info')!); return; }
    const inf = target.closest?.('[data-info]'); if (inf && INFO[inf.getAttribute('data-info')!]) { e.preventDefault(); sheet.open(INFO[inf.getAttribute('data-info')!]()); return; }
    /* in app links rendered inside HTML strings */
    const a = target.closest?.('a[href]') as HTMLAnchorElement | null;
    if (a && !e.defaultPrevented && !a.target && !a.hasAttribute('download') && !e.metaKey && !e.ctrlKey && !e.shiftKey && e.button === 0) {
      const href = a.getAttribute('href')!;
      if (href.startsWith('/') && !href.startsWith('//') && !a.hasAttribute('data-rr')) { e.preventDefault(); hooks.nav(href); }
    }
  });

  document.addEventListener('change', (e) => {
    const el = e.target as HTMLSelectElement;
    if (el.matches?.('[data-lang]')) setLang(el.value as Lang);
  });

  document.addEventListener('keydown', (e) => {
    const open = $('#sheet-root.is-open');
    if (e.key === 'Escape' && open) {
      if (sheet.closable()) sheet.close();
      else { const vb = $<HTMLButtonElement>('#sheet [data-tx="cancel"], #sheet [data-tx="hide"]'); vb?.click(); }
    }
    if (e.key === 'Tab' && open) {
      const f = $$<HTMLElement>('a[href], button:not([disabled]), input, select, textarea, summary, [tabindex]', $('#sheet')!)
        .filter(el => el.tabIndex >= 0 && !el.matches(':disabled') && !el.closest('[hidden],[inert]') && el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden');
      if (!f.length) { e.preventDefault(); return; }
      const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && (document.activeElement === first || document.activeElement === $('#sheet'))) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  });

  // Only navigate view selectors. Arrow keys must never place a pick or change a stake.
  document.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey ||
        !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
    const button = e.target;
    if (!(button instanceof HTMLButtonElement) ||
        !button.parentElement?.matches('.fm-tabs,.fm-period,.se-tabs,.seg:not(.lang-options),.ms-tasks nav,.period')) return;
    const items = Array.from(button.parentElement.querySelectorAll<HTMLButtonElement>(
      ':scope > button[aria-pressed]:enabled:not([aria-disabled="true"])'));
    const i = items.indexOf(button);
    if (i < 0) return;
    e.preventDefault();
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 :
      (i + (e.key === 'ArrowLeft' ? -1 : 1) + items.length) % items.length;
    items[next].focus({ preventScroll: true });
    if (next !== i) items[next].click();
  });
}
