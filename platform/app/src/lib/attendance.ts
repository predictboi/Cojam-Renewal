import type { Lang } from '../i18n/langs';
import type { ResultDay, Today } from '../api/types';

export function attendance(today: Today, days: Pick<ResultDay,'dayId'|'completed'>[]) {
  const recorded = new Map(days.map(d => [d.dayId, d.completed]));
  recorded.set(today.dayId, today.completed);
  return Array.from({length:7}, (_,i) => {
    const id = today.dayId - 6 + i;
    return { id, done:recorded.get(id), date:new Date(id * 86400000).getUTCDate() };
  });
}

// Stable UID makes repeated calendar imports refer to the same series.
export function dailyCalendar(next: number, lang: Lang) {
  const stamp = (ms:number) => new Date(ms).toISOString().replace(/[-:]/g,'').slice(0,15)+'Z';
  return ['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Cojam//Daily//EN','BEGIN:VEVENT',
    'UID:daily-picks@cojam.app','DTSTAMP:'+stamp(Date.now()),'DTSTART:'+stamp(next),
    'DURATION:PT5M','RRULE:FREQ=DAILY','SUMMARY:'+({ko:'COJAM 오늘의 예측',en:'COJAM Daily predictions',ja:'COJAM 今日の予想',vi:'COJAM · Dự đoán hôm nay'})[lang],
    'BEGIN:VALARM','TRIGGER:PT0S','ACTION:DISPLAY','DESCRIPTION:Cojam Daily',
    'END:VALARM','END:VEVENT','END:VCALENDAR',''].join('\r\n');
}

// World QA reports the 23:59 KST cutoff as nextOpenAt. The reward day resets at midnight.
// Other rounds and the live API already carry their own schedule.
export function rewardResetAt(nextOpenAt: number, roundId: string) {
  return /^world-\d{4}-\d{2}-\d{2}$/.test(roundId) && nextOpenAt % 86400000 === (14 * 60 + 59) * 60000
    ? nextOpenAt + 60000 : nextOpenAt;
}
