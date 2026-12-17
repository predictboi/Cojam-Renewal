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
export function dailyCalendar(next: number, ko:boolean) {
  const stamp = (ms:number) => new Date(ms).toISOString().replace(/[-:]/g,'').slice(0,15)+'Z';
  return ['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Cojam//Daily//EN','BEGIN:VEVENT',
    'UID:daily-picks@cojam.app','DTSTAMP:'+stamp(Date.now()),'DTSTART:'+stamp(next),
    'DURATION:PT5M','RRULE:FREQ=DAILY','SUMMARY:'+(ko?'코잼 오늘의 예측':'Cojam daily predictions'),
    'BEGIN:VALARM','TRIGGER:PT0S','ACTION:DISPLAY','DESCRIPTION:Cojam Daily',
    'END:VALARM','END:VEVENT','END:VCALENDAR',''].join('\r\n');
}
