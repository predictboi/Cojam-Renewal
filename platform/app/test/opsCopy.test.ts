import { expect, test, vi } from 'vitest';
import { incidentText, op } from '../src/screens/opsCopy';
import { currentLang } from '../src/i18n';

vi.mock('../src/i18n', () => ({ currentLang: vi.fn(() => 'ko') }));

test('operator labels follow the language at render time and keep stable settings', () => {
  for (const lang of ['ko','vi','ja','en'] as const) {
    vi.mocked(currentLang).mockReturnValue(lang);
    expect(op('예측 참여자')).toBe({ko:'예측 참여자',en:'Participants',ja:'予想参加者',vi:'Người dự đoán'}[lang]);
    expect(op('newField')).toBe('newField');
    expect(op('toString')).toBe('toString');
    expect(op('방향 변경 수수료 (100bp = 1%)')).toContain('1%');
  }
});

test('localized incident descriptions retain time, identifiers, counts and amount', () => {
  for (const lang of ['ja','vi','en'] as const) {
    vi.mocked(currentLang).mockReturnValue(lang);
    for (const source of ['2026-12-29 문제 2 판정 보류','추가 예측 관측 지연 3건','데일리 정산 재검증 필요 1건','오늘 순발행 10,000P · 주의 기준 도달','서버 점검 공백 200초 후 재개','최근 점검 구간 서버 오류(5xx) 2건']) {
      const displayed = incidentText(source);
      expect(displayed).not.toMatch(/[가-힣]/);
      expect(displayed.match(/\d+/g)).toEqual(source.match(/\d+/g));
    }
  }
});

test('English operator messages distinguish results, settlement and actual payouts', () => {
  vi.mocked(currentLang).mockReturnValue('en');
  expect(op('운영자 대시보드')).toBe('Operations dashboard');
  expect(op('정산 완료')).toBe('Settled');
  expect(op('플래시 환불')).toBe('Flash refund');
  expect(op('버전 ') + 17 + op(' 저장 완료')).toBe('Version 17 saved');
  expect(incidentText('2026-12-29 문제 3 판정 보류')).toBe('2026-12-29 Question 3 · Result on hold');
  expect(incidentText('서버 점검 공백 1초 후 재개')).toBe('Monitoring resumed after 1 second');
  expect(incidentText('서버 점검 공백 30초 후 재개')).toBe('Monitoring resumed after 30 seconds');
  expect(incidentText('정산 서버가 30초 이상 응답하지 않았어요')).toContain('30 seconds');
  expect(incidentText('추가 예측 관측 지연 4건')).toBe('Delayed extra results · 4');
  expect(incidentText('알 수 없는 메시지')).toBe('알 수 없는 메시지');
});
