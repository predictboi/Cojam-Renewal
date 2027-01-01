import { inlineText } from '../i18n/inline';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useInvite, useResults } from '../api';
import { useLang } from '../i18n';
import { Icon, Btn, Seg, Shell } from '../ui/kit';
import { CONFIG } from '../config';
import { useHold, usePreset } from '../state/app';
import { QA_ROUND } from '../api/mock/qaRound';
import { usePerformance } from '../insights/usePerformance';
import { scoreForMarks, optInCode, publicScore, shareText, summary, xIntent, type Format, type Score } from '../share/score';
import { drawScore, face } from '../share/draw';
import '../share/share.css';

type ImageExport = { version:string; file: File; href: string; shareable: boolean };
type Day = { id: number; score: Score };

export default function Share() {
  const { lang } = useLang();
  const tr = inlineText(lang);
  const [params] = useSearchParams();
  const from = params.get('from');
  const classic = useResults(!QA_ROUND);
  const {query}=usePerformance();
  const results=QA_ROUND?query:classic;
  const preset = usePreset();
  const days = useMemo(() => (QA_ROUND ? (query.data?.report.days??[])
    .filter(d=>d.marks.length===5).map(d=>({id:Date.parse(d.date)/86400000,score:scoreForMarks(d.date,d.marks)}))
    : (classic.data?.days ?? [])
    .filter(d => d.rows.length > 0 && d.rows.length <= 5)
    .map(d => ({ id: d.dayId, score: publicScore(d) })))
    .filter(d => d.score.decided > 0), [classic.data,query.data]);
  return <Shell title={tr('결과 카드','Result card','結果カード','Thẻ kết quả')} back={from === 'results' ? '/results' : from === 'done' ? '/done' : '/insights'} cls="is-share15">
    <section className="cs15">
      {results.isError || preset === 'error' ? <>
        <p>{tr('예측 결과를 불러오지 못했어요.','Could not load your results.','予想結果を読み込めませんでした。','Không thể tải kết quả dự đoán.')}</p>
        <Btn block onClick={() => void results.refetch()}>{tr('다시 시도','Retry','再試行','Thử lại')}</Btn>
      </> : results.isPending || preset === 'loading' ?
        <div className="cs15-load" role="status" aria-label={tr('결과 불러오는 중','Loading results','結果を読み込み中','Đang tải kết quả')}>
          <div className="skel"/><div className="skel"/><div className="skel"/>
        </div> :
        !days.length || preset === 'empty' || preset === 'noset' ? <div className="studio-empty">
          <span className="studio-symbol"><Icon name="share" size={27}/></span>
          <h2>{tr('아직 공유할 결과가 없어요','No results to share yet','シェアできる結果はまだありません','Chưa có kết quả để chia sẻ')}</h2>
          <p>{tr('결과가 나온 예측이 하나라도 있으면 공유 카드를 만들 수 있어요.','You can create a card when at least one result is confirmed.','予想結果が1件以上あれば共有用のカードを作成できます。','Bạn có thể tạo thẻ chia sẻ ngay khi có ít nhất một kết quả dự đoán.')}</p>
          <Btn to="/results" block>{tr('결과 확인하기','View results','結果を見る','Xem kết quả')}</Btn>
        </div> : <>
          {from === 'done' && days[0].id !== (QA_ROUND ? Date.parse(query.data?.report.today||'')/86400000 : classic.data?.days[0]?.dayId) &&
            <p>{tr('오늘의 예측 결과는 아직 나오지 않았어요. 이전 결과를 공유할 수 있어요.','Today’s predictions are pending. You can share an earlier result below.','今日の予想はまだ判定前です。過去の結果をシェアできます。','Dự đoán hôm nay chưa có kết quả. Bạn có thể chia sẻ kết quả trước đó.')}</p>}
          <Maker days={days} initial={Number(params.get('day'))}/>
        </>}
    </section>
  </Shell>;
}

function Maker({ days, initial }: { days: Day[]; initial: number }) {
  const { lang } = useLang();
  const tr = inlineText(lang);
  const invite = useInvite();
  const held = useHold();
  const [chosen, setChosen] = useState(initial);
  const [format, setFormat] = useState<Format>('square');
  const [approved, setApproved] = useState('');
  const available = optInCode(true, held, invite.data?.code);
  const code = approved === available ? approved : '';
  const { id, score } = days.find(d => d.id === chosen) || days[0];
  const canvas = useRef<HTMLCanvasElement>(null);
  const version = [score.date,score.marks.join('.'),format,lang,code].join('/');
  const [prepared, setImage] = useState<ImageExport>();
  // Never export the previous PNG after a date, language, or invite preference change.
  const image = prepared?.version===version ? prepared : undefined;
  const [notice, setNotice] = useState('');
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  // Prepare the file before the tap. Mobile browsers require share() to run
  // immediately within a user gesture, without waiting for canvas encoding.
  useEffect(() => {
    let cancelled = false;
    let url = '';
    setImage(undefined);
    setNotice('');
    setFailed(false);
    async function render() {
      const node = canvas.current!;
      drawScore(node, score, format, lang, code, CONFIG.mockApi);
      await document.fonts?.load('800 42px ' + face, 'COJAM 예측 결과 予想結果 Kết quả dự đoán').catch(() => {});
      if (cancelled) return;
      drawScore(node, score, format, lang, code, CONFIG.mockApi);
      const blob = await new Promise<Blob | null>(resolve => node.toBlob(resolve, 'image/png'));
      if (cancelled) return;
      if (!blob) throw new Error('PNG unavailable');
      const file = new File([blob], 'cojam-' + score.date + '-' + format + '.png', { type: 'image/png' });
      url = URL.createObjectURL(file);
      let shareable = false;
      try { shareable = !!navigator.canShare?.({ files: [file] }) && typeof navigator.share === 'function'; } catch { /* save locally */ }
      setImage({ version, file, href: url, shareable });
    }
    void render().catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; if (url) URL.revokeObjectURL(url); };
  }, [score, format, lang, code, attempt, version]);

  async function share() {
    if (!image) return;
    setNotice('');
    try {
      if (image.shareable) {
        await navigator.share({ files: [image.file] });
      } else {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': image.file })]);
        setNotice(tr('이미지를 복사했어요. 원하는 곳에 붙여 넣어 주세요.', 'Image copied. Paste it into your post.','画像をコピーしました。投稿に貼り付けてください。','Đã sao chép ảnh. Bạn có thể dán vào bài đăng.'));
      }
    } catch (e) {
      if ((e as Error)?.name !== 'AbortError')
        setNotice(tr('PNG로 저장한 뒤 원하는 앱에서 공유해 주세요.', 'Save the PNG to share it in your preferred app.','PNGで保存して、お好きなアプリでシェアしてください。','Lưu ảnh PNG rồi chia sẻ trong ứng dụng bạn muốn.'));
    }
  }
  async function copySummary(){
    try {
      await navigator.clipboard.writeText(shareText(score,lang));
      setNotice(tr('결과 문구를 복사했어요.','Summary copied.','結果をコピーしました。','Đã sao chép kết quả.'));
    } catch {
      setNotice(tr('카드 아래의 결과 문구를 길게 눌러 복사해 주세요.','Press and hold the summary below the card to copy it.','カード下の結果を長押ししてコピーしてください。','Nhấn giữ dòng kết quả dưới thẻ để sao chép.'));
    }
  }
  const canCopy = typeof ClipboardItem !== 'undefined' && !!navigator.clipboard?.write;
  return <>
    <label className="cs15-day">
      <b>{tr('예측일', 'Prediction date','予想日','Ngày dự đoán')}</b>
      <select value={id} onChange={event => setChosen(Number(event.target.value))}>
        {days.map(day => <option key={day.id} value={day.id}>{day.score.date}</option>)}
      </select>
    </label>
    <figure className="cs15-preview" data-format={format}>
      <canvas key={id + format} ref={canvas} role="img" aria-label={score.date + ' · ' + summary(score, lang) + (code ? ' · ' + code : '')}/>
      <figcaption>{shareText(score, lang)}</figcaption>
    </figure>
    <div className="cs15-settings">
      <Seg<Format> label={tr('이미지 비율', 'Aspect ratio','画像の縦横比','Tỷ lệ ảnh')} value={format} onChange={setFormat} items={[
        { value: 'square', label: tr('피드 1:1', 'Feed 1:1','フィード 1:1','Bài đăng 1:1') },
        { value: 'story', label: tr('스토리 9:16', 'Story 9:16','ストーリー 9:16','Tin 9:16') },
      ]}/>
      {available && <label className="cs15-invite">
        <input id="share-ref" type="checkbox" checked={!!code} onChange={event => setApproved(event.target.checked ? available : '')}/>
        <span>{tr('이미지에 초대 코드 넣기','Show invite code on image','画像に招待コードを載せる','Thêm mã mời vào ảnh')}</span>
        {code&&<strong translate="no">{code}</strong>}
      </label>}
      <p>{tr('카드에는 닉네임과 지갑 주소가 나오지 않아요.', 'Your nickname and wallet address won’t appear on the card.','カードにニックネームやウォレットアドレスは表示されません。','Thẻ không hiển thị biệt danh hay địa chỉ ví.')}</p>
    </div>
    {failed ? <>
      <p role="alert">{tr('이미지를 만들지 못했어요.', 'Could not create the image.','画像を作成できませんでした。','Không thể tạo ảnh.')}</p>
      <Btn block onClick={() => setAttempt(n => n + 1)}>{tr('다시 시도', 'Retry','再試行','Thử lại')}</Btn>
    </> : <div className="cs15-export">
      <Btn kind="primary" icon="download" href={image?.href} disabled={!image} attrs={{ download: image?.file.name }}>
        {tr('PNG 저장', 'Save PNG','PNGで保存','Lưu PNG')}
      </Btn>
      {(image?.shareable || canCopy) && <Btn icon={image?.shareable ? 'share' : 'copy'} disabled={!image} onClick={() => void share()}>
        {image?.shareable ? tr('이미지 공유', 'Share image','画像をシェア','Chia sẻ ảnh') : tr('이미지 복사', 'Copy image','画像をコピー','Sao chép ảnh')}
      </Btn>}
    </div>}
    {!failed&&<p className="cs15-tip">{image?.shareable ?
      tr('‘이미지 공유’를 누르고 카카오톡이나 인스타그램을 선택해 주세요. 앱이 보이지 않으면 PNG로 저장한 뒤 올려 주세요.',
        'Tap Share image and choose KakaoTalk or Instagram. If the app isn’t listed, save and upload the PNG.',
        '「画像をシェア」からカカオトークやInstagramを選べます。表示されない場合はPNGを保存して投稿してください。',
        'Nhấn Chia sẻ ảnh rồi chọn KakaoTalk hoặc Instagram. Nếu không thấy ứng dụng, hãy lưu ảnh PNG rồi đăng lên.') :
      tr('PNG를 저장한 뒤 카카오톡으로 보내거나 인스타그램에 올리세요.',
        'Save the PNG to send it on KakaoTalk or post it on Instagram.',
        'PNGで保存して、カカオトークで送ったりInstagramに投稿したりできます。',
        'Lưu ảnh PNG để gửi qua KakaoTalk hoặc đăng lên Instagram.')}</p>}
    <div className="cs15-export cs15-caption">
      <Btn icon="copy" onClick={()=>void copySummary()}>{tr('결과 문구 복사','Copy summary','結果をコピー','Sao chép kết quả')}</Btn>
      <a className="btn" target="_blank" rel="noopener noreferrer" href={xIntent(score,lang)}>
        {tr('X에 문구 공유','Share text on X','Xで結果をシェア','Đăng lên X')}
      </a>
    </div>
    <div role="status" aria-live="polite">{notice}</div>
  </>;
}
