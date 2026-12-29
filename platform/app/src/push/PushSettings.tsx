import {useEffect,useState} from 'react';
import {Bell,Moon} from 'lucide-react';
import {useLang} from '../i18n';
import {inlineText} from '../i18n/inline';
import {account,post} from '../api/mock/extraClient';
import {useWalletStore} from '../wallet/wallet';
import {defaults,disablePush,enablePush,kinds,loadPush,savePush,supported,zone,type Device,type Prefs} from './client';
import './push.css';

// Never ask for permission or create a subscription on launch.
export function PushSync(){
  const key=useWalletStore(()=>account()),auth=useWalletStore(w=>w.authenticated);
  const {lang}=useLang();
  useEffect(()=>{
    if(!auth||key==='pending'||!supported())return;
    let active=true;
    async function refresh(){
      const sub=await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription();
      if(!sub||!active)return;
      const {prefs,otherOwner}=await post<{prefs:Prefs|null;otherOwner:boolean}>(key,{action:'pushState',subscription:sub});
      if(!active)return;
      if(otherOwner||Notification.permission!=='granted')await disablePush(key,sub);
      else if(!prefs)return;
      else if(prefs.lang!==lang||prefs.zone!==zone())
        await post(key,{action:'pushLocale',subscription:sub,lang,zone:zone()});
    }
    const sync=()=>{if(!document.hidden)void refresh().catch(()=>{})};
    sync();
    document.addEventListener('visibilitychange',sync);
    return ()=>{active=false;document.removeEventListener('visibilitychange',sync)};
  },[key,auth,lang]);
  return null;
}

export function PushSettings(){
  const {lang}=useLang(),tr=inlineText(lang);
  const key=useWalletStore(()=>account());
  const [device,setDevice]=useState<Device>();
  const [busy,setBusy]=useState(false),[failed,setFailed]=useState(false);
  const [reload,setReload]=useState(0);
  const [times,setTimes]=useState({start:defaults.start,end:defaults.end});
  const ios=/iPhone|iPad|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
  const install=ios&&!matchMedia('(display-mode: standalone)').matches;
  const available=supported()&&!install;
  const denied=available&&Notification.permission==='denied';
  useEffect(()=>{
    if(!available||key==='pending')return;
    let active=true;
    setDevice(undefined);setFailed(false);
    loadPush(key).then(d=>{
      if(!active)return;
      setDevice(d);
      const {start,end}=d.prefs??defaults;
      setTimes({start,end});
    }).catch(()=>{if(active)setFailed(true)});
    return ()=>{active=false};
  },[key,available,reload]);
  const prefs=device?.prefs;
  const labels={
    daily:tr('오늘의 예측이 열릴 때','When today’s questions are ready','今日の予想が始まったとき','Có câu hỏi mới trong ngày'),
    reminder:tr('남은 문제가 있으면 마감 전에 알림 받기','Deadline reminders for unanswered questions','未回答の問題があるときに締切前に通知','Nhắc trước giờ đóng nếu còn câu chưa trả lời'),
    results:tr('예측 결과와 포인트 지급','Results and points','予想結果とポイント付与','Kết quả và điểm thưởng'),
    extra:tr('추가 예측이 열릴 때','When new extra questions are available','新しい追加予想','Có câu dự đoán thêm'),
    flash:tr('플래시 적중','Flash wins','フラッシュ的中','Thắng Flash'),
    friends:tr('친구 가입과 초대 보너스','Friend sign-ups and invite bonuses','友だちの登録と招待ボーナス','Bạn bè đăng ký và điểm mời bạn'),
    quiet:tr('방해 금지 시간','Quiet hours','通知を休止する時間帯','Khung giờ tạm dừng thông báo')
  };
  const invalid=!times.start||!times.end||times.start===times.end;
  async function change(patch?:Partial<Prefs>){
    if(!device||busy)return;
    setBusy(true);setFailed(false);
    try{
      if(patch&&prefs&&device.subscription){
        const next={...prefs,...patch,lang,zone:zone()};
        await savePush(key,device.subscription,next);
        setDevice({...device,prefs:next});
        setTimes({start:next.start,end:next.end});
      }else if(prefs&&device.subscription){
        await disablePush(key,device.subscription);
        setDevice({...device,prefs:null,subscription:null});
      }else{
        setDevice(await enablePush(key,device,{...defaults,lang,zone:zone()}));
        setTimes({start:defaults.start,end:defaults.end});
      }
    }catch{
      setFailed(true);
      if(prefs)setTimes({start:prefs.start,end:prefs.end});
    }finally{setBusy(false)}
  }
  const hint=install?tr('iOS 16.4 이상에서는 Safari 공유 메뉴에서 ‘홈 화면에 추가’를 선택한 뒤 홈 화면에서 앱을 열어 주세요.','On iOS 16.4 or later, choose Add to Home Screen from Safari’s Share menu. Then open the app from your home screen.','iOS 16.4以降では、Safariの共有メニューで「ホーム画面に追加」を選び、ホーム画面からアプリを開いてください。','Trên iOS 16.4 trở lên, mở Safari, chạm vào “Chia sẻ” rồi chọn “Thêm vào Màn hình chính”. Sau đó, mở ứng dụng từ Màn hình chính.'):
    !available?tr('이 브라우저는 푸시 알림을 지원하지 않아요.','This browser doesn’t support push notifications.','このブラウザはプッシュ通知に対応していません。','Trình duyệt này không hỗ trợ thông báo đẩy.'):
    denied?tr('기기 또는 브라우저 설정에서 알림을 허용한 후 새로고침하세요.','Allow notifications in device or browser settings, then refresh.','端末またはブラウザ設定で通知を許可し、再読み込みしてください。','Cho phép thông báo trong cài đặt thiết bị hoặc trình duyệt rồi tải lại.'):
    tr('앱을 닫아도 이 기기에서 알림을 받아요.','Receive alerts on this device even with the app closed.','アプリを閉じてもこの端末で通知を受け取れます。','Nhận thông báo trên thiết bị này kể cả khi đã đóng ứng dụng.');
  return <section className="sec fm-settings push-settings" aria-busy={busy}>
    <div className="fm-settings-title"><h2>{tr('푸시 알림','Push notifications','プッシュ通知','Thông báo đẩy')}</h2></div>
    <button className="fm-effect" type="button" role="switch" data-push="master" aria-checked={!!prefs&&!denied}
      disabled={!device||busy||denied} onClick={()=>change()}>
      <Bell size={19}/><span>{tr('이 기기에서 알림 받기','Allow notifications on this device','この端末で受け取る','Nhận trên thiết bị này')}<small>{hint}</small></span><i/>
    </button>
    {prefs&&!denied&&<>
      {([...kinds,'quiet'] as const).map(k=><button key={k} className="fm-effect" type="button" role="switch"
        data-push={k} aria-checked={prefs[k]} disabled={busy} onClick={()=>change({[k]:!prefs[k]})}>
        {k==='quiet'&&<Moon size={19}/>}<span>{labels[k]}</span><i/>
      </button>)}
      {prefs.quiet&&<div className="push-hours">
        <div>{(['start','end'] as const).map(k=><label key={k}>{k==='start'?tr('시작','From','開始','Từ'):tr('종료','Until','終了','Đến')}
          <input type="time" required disabled={busy} value={times[k]} onChange={e=>setTimes({...times,[k]:e.target.value})}/>
        </label>)}</div>
        <small>{zone()} · {tr('이 시간에는 알림을 보내지 않아요. 방해 금지 시간이 끝나면 아직 유효한 알림만 모아서 보내요.','We’ll pause notifications during quiet hours, then send a summary of updates that still apply.','この時間帯は通知を停止し、終了時にまだ有効な通知だけをまとめて送ります。','Thông báo sẽ tạm dừng trong khoảng này. Khi chế độ không làm phiền kết thúc, bạn sẽ nhận cùng lúc những thông báo còn hiệu lực.')}</small>
        {invalid?<small role="alert">{tr('시작과 종료 시각을 다르게 설정해 주세요.','Choose different start and end times.','開始時刻と終了時刻は別の時刻を指定してください。','Chọn giờ bắt đầu khác giờ kết thúc.')}</small>:
          (times.start!==prefs.start||times.end!==prefs.end)&&<button type="button" className="btn btn-primary btn-block" disabled={busy} onClick={()=>change(times)}>{tr('시간 저장','Save quiet hours','時間を保存','Lưu giờ')}</button>}
      </div>}
      {prefs.reminder&&prefs.quiet&&<small>{tr('마감 1시간 전 알림이 방해 금지 시간과 겹치면, 방해 금지 시작 5분 전에 알려 드려요.','If the 1-hour deadline reminder falls during quiet hours, we’ll send it 5 minutes before they start.','締切1時間前の通知が休止時間に重なる場合は、休止開始の5分前にお知らせします。','Nếu lời nhắc trước hạn 1 giờ rơi vào khung giờ này, bạn sẽ được nhắc 5 phút trước khi tạm dừng thông báo.')}</small>}
    </>}
    {failed&&!denied&&<div role="alert">{tr('알림 설정을 확인할 수 없어요.','We couldn’t load your notification settings.','通知設定を確認できませんでした。','Không thể xác nhận cài đặt thông báo.')} <button type="button" onClick={()=>setReload(n=>n+1)}>{tr('다시 확인','Retry','再試行','Thử lại')}</button></div>}
  </section>;
}
