import { expect, test } from 'vitest';
import { dayIdFromKstDate } from '../../../shared/src/time.ts';
import { languagePack, languages } from '../../../shared/src/languagePack.ts';
import { fakeDraft } from '../../src/ai/fake.ts';
import { draftSetZ, draftZ, resolutionZ } from '../../src/ai/schemas.ts';
import { DRAFT_SYSTEM, RESOLVE_SYSTEM, VALIDATE_SYSTEM } from '../../src/ai/prompts.ts';
import { checkDraft } from '../../src/ai/validate.ts';
import { supportedBriefing } from '../../src/ai/resolve.ts';
import { hashPayload } from '../../src/ai/contentHash.ts';

const dayId = dayIdFromKstDate('2026-11-26');
const ctx = {dayId, minResolveGapSec:3600};
test('guide is included for writing, review and player-facing summaries', () => {
  for (const prompt of [DRAFT_SYSTEM,VALIDATE_SYSTEM,RESOLVE_SYSTEM]) {
    for(const lang of languages) expect(prompt).toContain(languagePack[lang].terms);
  }
});
test('new model responses need Vietnamese, while stored drafts and original publications still load', () => {
  const original = fakeDraft(dayId,'Crypto',2);
  const {vi,...old} = original;
  expect(draftSetZ.safeParse({candidates:[old]}).success).toBe(false);
  expect(draftZ.safeParse(old).success).toBe(true);
  const base = {...old,closesAt:1,resolvesAt:2,sources:[old.primarySource]};
  expect(hashPayload(base)).not.toHaveProperty('vi');
  expect(hashPayload({...base,vi})).toHaveProperty('vi.title',vi!.title);
  for(const title of [vi!.title.replace('100.200','110.200'),vi!.title.replace('27/11','11/27'),
    vi!.title.replace('T6','T7'),vi!.title.replace('T6, 27/11','ngày mai'),old.en.title]){
    expect(checkDraft({...original,vi:{...vi!,title}},ctx).errors.join()).toMatch(/vi[. ]/);
  }
});
test('only complete summaries with the same figures grounded in the evidence are displayable', () => {
  const copy = {en:'The team scored 3 goals.',ko:'3골을 기록했어요.',ja:'3得点でした。',vi:'Đội đã ghi 3 bàn.'};
  expect(supportedBriefing(copy,['3 goals'])).toEqual(copy);
  expect(supportedBriefing(copy,['2 goals'])).toBeNull();
  expect(supportedBriefing({...copy,vi:'Đội đã ghi 2 bàn.'},['3 goals, 2 saves'])).toBeNull();
  expect(supportedBriefing({...copy,ko:'<div>3골</div>'},['3 goals'])).toBeNull();
  const r=resolutionZ.parse({outcome:'A',confidence:1,evidence:[],reasoningSummary:'Test',briefing:{en:'bad'},eventCancelled:false});
  expect(r.outcome).toEqual('A');
  expect(r.briefing).toBeUndefined();
});
