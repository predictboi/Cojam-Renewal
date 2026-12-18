import { inlineText } from '../i18n/inline';
import type { Market } from '../api/types';
import { currentLang, t } from '../i18n';
import { esc, F } from '../lib/fmt';
import { sheet } from '../state/ui';
import { btn } from './h';
import { qOf } from './qcard';

export function crowdLine(m: Market): string {
  if (!m.split || !m.choice.chain) return '';
  const pct = m.split.rightShare;
  const share = pct == null ? null : m.choice.chain === 1 ? 100-pct : pct;
  const label = share == null ? t('daily.counting') : currentLang()==='ko'
    ? '<strong>'+share+'%</strong>가 나와 같은 선택을 했어요'
    : '<strong>'+share+'%</strong> '+t('daily.agree');
  return '<span class="crowd15-label">'+label+'</span>';
}

export function crowdDetails(m: Market) {
  if (!m.split || !m.choice.chain) return;
  const tr = inlineText(currentLang()), q = qOf(m);
  const bar = (label:string, right:number|null) =>
    '<div class="crowd15-group"><h3>'+label+'</h3>'+(right==null ?
    '<p>'+tr('참여자가 충분히 모이면 비율을 공개해요.','Percentages appear once enough people have answered.','回答が十分に集まると割合が表示されます。','Tỷ lệ sẽ hiển thị khi có đủ người trả lời.')+'</p>' :
    '<div class="crowd15-meter" aria-hidden="true"><i style="width:'+(100-right)+'%"></i></div><div class="crowd15-values"><span>'+esc(q.l)+' <b>'+(100-right)+'%</b></span><span>'+esc(q.r)+' <b>'+right+'%</b></span></div>')+'</div>';
  sheet.open('<h2>'+esc(q.title)+'</h2><p class="crowd15-mine">'+tr('내 선택','My pick','自分の予想','Lựa chọn của bạn')+' · '+esc(m.choice.chain===1?q.l:q.r)+'</p>'+
    bar(tr('전체 참여자 ','All players · ','参加者数 ','Số người tham gia · ')+F.int(m.split.players)+tr('명','','人',''),m.split.rightShare)+
    (m.split.topRightShare!=null ? bar(t('dr.x.top'),m.split.topRightShare) : '')+
    '<div class="sheet-acts">'+btn(t('common.close'),{block:true,attrs:'data-sheet-close'})+'</div>');
}
