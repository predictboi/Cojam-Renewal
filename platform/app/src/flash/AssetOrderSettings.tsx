import { ArrowDown, ArrowUp, GripVertical, ListOrdered } from 'lucide-react';
import { useRef, useState, type PointerEvent } from 'react';
import { useLang } from '../i18n';
import { inlineText } from '../i18n/inline';
import { AssetLogo } from './AssetLogo';
import { orderedAssets, saveAssetOrder, useAssetOrder } from './asset-order';
import type { FlashAsset } from './flash-types';

export function AssetOrderSettings({ assets }: { assets: FlashAsset[] }) {
  const { lang } = useLang();
  const tr = inlineText(lang);
  const order = useAssetOrder();
  const items = orderedAssets(assets, order);
  const pointer = useRef<number | null>(null);
  const [drag, setDrag] = useState<{ from: number; to: number } | null>(null);

  function move(from: number, to: number) {
    if (from === to || !items[to]) return;
    const ids = items.map(a => a.id);
    ids.splice(to, 0, ...ids.splice(from, 1));
    saveAssetOrder({ ids });
  }

  function preview(e: PointerEvent) {
    if (!drag || pointer.current !== e.pointerId) return;
    const list = e.currentTarget.closest('ol')!;
    const sheet = list.closest('.sheet');
    if (sheet) {
      const { top, bottom } = sheet.getBoundingClientRect();
      if (e.clientY < top + 38) sheet.scrollTop -= 12;
      if (e.clientY > bottom - 38) sheet.scrollTop += 12;
    }
    const rect = list.getBoundingClientRect();
    const index = Math.floor((e.clientY - rect.top) / rect.height * items.length);
    const to = Math.min(items.length - 1, Math.max(0, index));
    if (to !== drag.to) setDrag({ ...drag, to });
  }

  function finish(e: PointerEvent) {
    if (pointer.current !== e.pointerId) return;
    pointer.current = null;
    if (drag && e.type === 'pointerup') move(drag.from, drag.to);
    setDrag(null);
  }

  return <>
    <button type="button" className="fm-effect" role="switch" aria-checked={order.enabled}
      aria-controls="fm-order-list" onClick={() => saveAssetOrder({ enabled: !order.enabled })}>
      <ListOrdered size={19} aria-hidden="true"/>
      <span>{tr('종목 순서 직접 설정', 'Custom asset order', '銘柄を並べ替える', 'Tự sắp xếp tài sản')}</span>
      <i aria-hidden="true"/>
    </button>
    <div id="fm-order-list" hidden={!order.enabled}>
      <p>{tr('왼쪽 손잡이를 끌거나 화살표를 누르세요. 차트와 멀티에 함께 적용돼요.',
        'Drag a handle or tap an arrow. The order applies to Chart and Multi.',
        '左のハンドルをドラッグするか、矢印をタップしてください。チャートとマルチの両方に反映されます。',
        'Kéo biểu tượng bên trái hoặc nhấn mũi tên để đổi thứ tự trên cả hai thẻ Biểu đồ và Nhiều mã.')}</p>
      <ol>{items.map(({ id, symbol }, index) => {
        const ticker = symbol.replace(/^xyz:/, '');
        const target = drag?.to === index && drag.from !== index;
        return <li key={id} data-dragging={drag?.from === index || undefined}
          data-drop={target ? drag.from > index ? 'before' : 'after' : undefined}>
          <span className="fm-grip" aria-hidden="true" onPointerDown={e => {
            if (!e.isPrimary || e.button !== 0 || pointer.current !== null) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            pointer.current = e.pointerId;
            setDrag({ from: index, to: index });
          }} onPointerMove={preview} onPointerUp={finish} onPointerCancel={finish} onLostPointerCapture={finish}>
            <GripVertical size={20}/>
          </span>
          <AssetLogo id={id} symbol={symbol} size={20}/><b>{ticker}</b>
          <button type="button" aria-label={ticker+' '+tr('위로', 'move up', 'を上へ', 'lên trên')} disabled={!index}
            onClick={() => move(index, index - 1)}><ArrowUp size={18}/></button>
          <button type="button" aria-label={ticker+' '+tr('아래로', 'move down', 'を下へ', 'xuống dưới')} disabled={index === items.length - 1}
            onClick={() => move(index, index + 1)}><ArrowDown size={18}/></button>
        </li>;
      })}</ol>
      <button type="button" className="fm-order-reset" disabled={!order.ids.length} onClick={() => saveAssetOrder({ ids: [] })}>
        {tr('기본 순서로 되돌리기', 'Reset order', '元の順序に戻す', 'Khôi phục thứ tự mặc định')}
      </button>
    </div>
  </>;
}
