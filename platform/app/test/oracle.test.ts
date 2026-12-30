import {afterEach, expect, test, vi} from 'vitest';
import type {ResultRow} from '../src/api/types';
import {report} from '../src/oracle/data';

vi.mock('../src/config',()=>({CONFIG:{mockApi:true}}));
vi.mock('../src/api/client',()=>({call:vi.fn()}));
afterEach(()=>vi.unstubAllGlobals());

const read = (patch:Partial<ResultRow>)=>{
  vi.stubGlobal('localStorage',{getItem:()=>null});
  return report('sample','key',{choice:'l',evidenceUrl:'https://example.org',
    briefing:{ko:'판정 요약'},...patch} as ResultRow);
};

test('unresolved and incomplete corrections do not invent a right-side answer or expose a rationale',async()=>{
  for (const patch of [{outcome:'wait',answer:'r'},{outcome:'corr'},{outcome:'none'}] as const) {
    expect(await read(patch)).toMatchObject({outcome:null,evidence:[],status:'published',briefing:undefined});
  }
});
test('oracle uses the same binary verdict, corrected answer and void state as history',async()=>{
  expect(await read({outcome:'hit'})).toMatchObject({outcome:1,briefing:{ko:'판정 요약'}});
  expect(await read({outcome:'miss'})).toMatchObject({outcome:2});
  expect(await read({outcome:'corr',answer:'l'})).toMatchObject({outcome:1,status:'corrected'});
  expect(await read({outcome:'void',answer:'r'})).toMatchObject({outcome:3,briefing:undefined});
});
