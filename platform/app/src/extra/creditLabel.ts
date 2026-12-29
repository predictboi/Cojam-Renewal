import { inlineText } from '../i18n/inline';
import type { Lang } from '../i18n/langs';

export function creditLabel(id: string, lang: Lang): string {
  const tr = inlineText(lang);
  const [type, action = '', reason] = id.split('/');
  switch (type) {
    case 'ref':
      if (reason === 'five') return tr('친구가 예측 5문제 완료','5 picks by a friend','友だちが5問に回答','Bạn bè trả lời đủ 5 câu');
      if (action === 'pick') return tr('친구 예측 참여','Friend’s pick','友だちの予想','Bạn bè tham gia dự đoán');
      if (reason === 'hit') return tr('친구 데일리 적중','Friend’s correct pick','友だちの予想が的中','Bạn bè đoán đúng');
      return tr('친구 데일리 완료','Friend’s daily completion','友だちが今日の5問に回答','Bạn bè trả lời đủ 5 câu trong ngày');
    case 'welcome':
      return tr('초대 환영 보너스','Welcome bonus','招待特典','Thưởng chào mừng');
    case 'complete':
      return tr('데일리 5문제 완료','All 5 daily picks completed','今日の5問に回答','Trả lời đủ 5 câu trong ngày');
    case 'hit': {
      const [round, slot] = action.split('#');
      const date = /^world-\d{4}-(\d{2})-(\d{2})$/.exec(round);
      const day = date ? (lang === 'vi' ? date[2]+'/'+date[1] : date[1]+'/'+date[2])+' · ' : '';
      if (!/^[0-4]$/.test(slot)) return day + tr('오늘의 예측 적중','Correct daily pick','デイリー予想的中','Đoán đúng câu');
      const n = Number(slot) + 1;
      return day + tr(n+'번 문제 적중','Correct pick #'+n,'デイリー予想的中 '+n,'Đoán đúng câu '+n);
    }
    case 'flash':
      if (action === 'stake') return tr('플래시 참여','Flash entry','フラッシュに参加','Chơi Flash');
      if (action === 'payout') return tr('플래시 적중','Flash payout','フラッシュで的中','Thưởng thắng Flash');
      if (action === 'refund') return tr('플래시 환급','Flash refund','フラッシュのポイント返還','Hoàn điểm Flash');
      break;
    case 'convert':
      return tr('테스트 CT 전환','Test CT conversion','テストCTに交換','Đổi CT thử nghiệm');
  }
  if (/^x\d+$/.test(id)) return tr('추가 예측 적중','Correct extra pick','追加予想が的中','Đoán đúng câu dự đoán thêm');
  return tr('포인트 내역','Points activity','ポイント履歴','Giao dịch điểm');
}
