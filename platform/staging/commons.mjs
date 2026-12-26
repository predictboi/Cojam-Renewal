import assert from 'node:assert/strict';

const day=t=>new Date(t).toISOString().slice(0,10);
const dayLabel=t=>new Intl.DateTimeFormat('en-GB',{dateStyle:'full',timeZone:'UTC'}).format(t).replace(',','');
const search='https://commonsvotes-api.parliament.uk/data/divisions.json/search?';
export const votes=t=>search+'startDate='+day(t)+'&endDate='+day(t)+'&take=100';
const latest=search+'take=5';
const hansard=t=>'https://hansard.parliament.uk/commons/'+day(t);
const calendar=t=>'https://whatson.parliament.uk/commons/'+day(t);
export const commonsHosts=[votes(0),hansard(0),calendar(0)];

// Calendar pages contain links to many dates. Only trust the selected day.
function selected(body,t){
  return body.match(/<a\b[^>]*\bclass="date-item [^"]*\bselected\b[^"]*"[^>]*>/g)
    ?.some(a=>a.includes('title="'+dayLabel(t)+'"')&&a.includes('href="/commons/'+day(t)+'/"'));
}
export async function scheduledSitting(t,read){
  const body=await read.raw(calendar(t));
  return selected(body,t)&&body.includes('house-sitting-indicator-commons sitting"');
}

export async function divisions(t,read,urls,requireRecess){
  assert(urls[0]===votes(t),'invalid_divisions_url');
  const items=await read.json(urls[0]);
  assert(Array.isArray(items)&&items.length<100&&items.every(x=>Number.isInteger(x.DivisionId)&&
    x.Date?.startsWith(day(t)+'T')&&Number.isInteger(x.AyeCount)&&Number.isInteger(x.NoCount)),'incomplete_divisions');
  const detail={divisionIds:[...new Set(items.map(x=>x.DivisionId))]};
  if(!items.length){
    const recent=await read.json(latest);
    assert(Array.isArray(recent)&&recent.every(x=>Number.isInteger(x.DivisionId)&&
      typeof x.Date==='string'&&Number.isFinite(Date.parse(x.Date))),'incomplete_divisions');
    assert(!recent.some(x=>x.Date.slice(0,10)===day(t)),'source_conflict');
    urls.push(latest);
    if(requireRecess||!recent.some(x=>x.Date.slice(0,10)>day(t))){
      // During a long recess there may be no later division. An empty result
      // then needs two explicit, independently dated records of non-sitting.
      const [record,diary]=await Promise.all([read.raw(hansard(t)),read.raw(calendar(t))]);
      assert(record.includes('The House did not sit on '+dayLabel(t)+' due to Recess - Commons.')&&
        selected(diary,t)&&/house-sitting-indicator-commons not-sitting(?:"|\s)/.test(diary)&&
        diary.includes('The House of Commons is in recess.'),'unconfirmed_empty');
      detail.nonSittingDay=day(t);
      urls.push(hansard(t),calendar(t));
    }
  }
  return {value:detail.divisionIds.length,detail};
}

// The sealed archive can reopen only on the four-source recess proof.
// Do not accept an empty or late division feed by itself during recovery.
export function recessProof(t,f){
  const sources=[votes(t),latest,hansard(t),calendar(t)];
  return f?.value===0&&f.detail?.nonSittingDay===day(t)&&Array.isArray(f.detail.divisionIds)&&
    f.detail.divisionIds.length===0&&f.sources?.length===sources.length&&
    sources.every((url,i)=>f.sources[i]?.url===url&&/^[a-f0-9]{64}$/.test(f.sources[i].sha256));
}
