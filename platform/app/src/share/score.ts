import type { Lang } from '../i18n/langs';
import type { ResultDay, ResultRow } from '../api/types';

export type Mark = 'hit' | 'miss' | 'wait' | 'void' | 'none';
export type Score = { date: string; marks: Mark[]; correct: number; decided: number; waiting: number };
export type Format = 'square' | 'story';

/** Keep a strict allowlist of exportable fields. A match pending point credit is
 * already scored by the oracle. A pending outcome has no public answer yet. */
export function mark(row: Pick<ResultRow,'choice'|'outcome'|'answer'>): Mark {
  if (!row.choice || row.outcome === 'none') return 'none';
  if (row.outcome === 'wait' || row.outcome === 'void') return row.outcome;
  // The server returns the corrected answer, even when the reward for a previous decision was kept.
  if (row.answer) return row.choice === row.answer ? 'hit' : 'miss';
  if (row.outcome === 'corr') return 'wait';
  return row.outcome === 'miss' ? 'miss' : 'hit';
}
export function publicScore(day: ResultDay): Score {
  return scoreForMarks(new Date(day.dayId*86400000).toISOString().slice(0,10),day.rows.map(mark));
}
export function scoreForMarks(date:string,marks:Mark[]):Score {
  const count = (m:Mark) => marks.filter(x=>x === m).length;
  return {
    date,
    marks, correct: count('hit'), decided: count('hit') + count('miss'), waiting: count('wait'),
  };
}
export function optInCode(checked:boolean, held:boolean, code?:string) {
  return checked && !held && code && /^[A-Z0-9]{4,12}$/i.test(code) ? code : '';
}
export function summary(score:Score, lang: Lang) {
  const {correct,decided,waiting} = score;
  if (lang === 'ja') return `判定済みの${decided}問中${correct}問正解` + (waiting ? `、${waiting}問は判定待ち` : '');
  if (lang === 'vi') return `Đúng ${correct}/${decided} câu đã có kết quả` + (waiting ? `, còn ${waiting} câu đang chờ` : '');
  return lang === 'ko' ? `판정된 ${decided}문제 중 ${correct}문제 적중` + (waiting ? `, ${waiting}문제 대기 중` : '') :
    `${correct} of ${decided} resolved predictions correct` + (waiting ? `, ${waiting} pending` : '');
}

// Text exports are always anonymous, independently of the image's invite-code toggle.
export function shareText(score:Score, lang:Lang){
  return 'COJAM · '+score.date+' · '+summary(score,lang);
}
export function xIntent(score:Score,lang:Lang){
  return 'https://twitter.com/intent/tweet?'+new URLSearchParams({text:shareText(score,lang)});
}
