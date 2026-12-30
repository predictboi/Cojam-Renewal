import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {expect,test,vi} from 'vitest';
import {PickComparison} from '../src/ui/PickComparison';
import {resolvedPick} from '../src/insights/report';
import type {ResultRow} from '../src/api/types';

vi.mock('../src/i18n',()=>({useLang:()=>({lang:'ko',t:(key:string)=>key==='r.x.answer'?'정답':key})}));

test('labels stay outside the badges and equal answers remain separately labeled',()=>{
  const html=renderToStaticMarkup(createElement(PickComparison,{pick:'아니요',answer:'아니요'}));
  expect(html).toContain('내 답 <b data-tone="no">아니요</b>');
  expect(html).toContain('정답 <b data-tone="no">아니요</b>');
});

test('the confirmed answer and the pick each use their own color',()=>{
  const html=renderToStaticMarkup(createElement(PickComparison,{pick:'예',answer:'아니요'}));
  expect(html).toContain('내 답 <b data-tone="yes">예</b>');
  expect(html).toContain('정답 <b data-tone="no">아니요</b>');
});

test('unresolved, void and unanswered markets do not show a correct answer',()=>{
  for(const outcome of ['wait','void','none'] as const){
    expect(resolvedPick({choice:'l',outcome,answer:'r'} as ResultRow)).toEqual([]);
  }
  expect(renderToStaticMarkup(createElement(PickComparison,{pick:'예'}))).not.toContain('정답');
});
