import {useEffect, useRef, useState} from 'react';
import {ImagePlus, ScanQrCode, X} from 'lucide-react';
import {t} from '../i18n';
import {sheet, useUi} from '../state/ui';

// Keep all frames on-device. Load the decoder only when the user opens the scanner.
export function RecipientScanner({accept}:{accept:(text:string)=>string}) {
  const video=useRef<HTMLVideoElement>(null);
  const picker=useRef<HTMLInputElement>(null);
  const active=useUi(s=>!!s.sheet);
  const [error,setError]=useState('');
  const [reading,setReading]=useState(false);
  const [ready,setReady]=useState(false);
  const open=useRef(true);

  useEffect(()=>{
    open.current=active;
    return ()=>{open.current=false};
  },[active]);

  function finish(text:string){
    if(!open.current)return;
    const problem=accept(text);
    if(problem)setError(problem);
    else sheet.close();
  }

  useEffect(()=>{
    const preview=video.current;
    if(!active || !preview || error || reading)return;
    let cancelled=false, timer=0;
    let stream:MediaStream|undefined;
    const stop=()=>{
      cancelled=true;
      window.clearTimeout(timer);
      stream?.getTracks().forEach(track=>track.stop());
      preview.srcObject=null;
    };
    const pause=()=>{if(document.hidden){stop();setError('x.qr.paused')}};
    async function scan(){
      if(!navigator.mediaDevices?.getUserMedia){setError('x.qr.unavailable');return}
      try {
        const camera=await navigator.mediaDevices.getUserMedia({
          audio:false,video:{facingMode:{ideal:'environment'},width:{ideal:1280},height:{ideal:720}},
        });
        if(cancelled){camera.getTracks().forEach(track=>track.stop());return}
        stream=camera;
        camera.getVideoTracks()[0]?.addEventListener('ended',()=>{if(!cancelled)setError('x.qr.paused')},{once:true});
        preview!.srcObject=camera;
        await preview!.play();
        const {default:decode}=await import('jsqr');
        if(cancelled)return;
        const canvas=document.createElement('canvas');
        const ctx=canvas.getContext('2d',{willReadFrequently:true});
        if(!ctx)throw new Error();
        setReady(true);
        const tick=()=>{
          if(cancelled)return;
          try {
            const {videoWidth:w,videoHeight:h}=preview!;
            const side=Math.min(w,h);
            if(side && preview!.readyState>=2){
              const size=Math.min(640,side);
              if(canvas.width!==size)canvas.width=canvas.height=size;
              ctx.drawImage(preview!,(w-side)/2,(h-side)/2,side,side,0,0,size,size);
              const qr=decode(ctx.getImageData(0,0,size,size).data,size,size);
              if(qr){stop();finish(qr.data);return}
            }
            timer=window.setTimeout(tick,160);
          }catch{stop();setError('x.qr.unavailable')}
        };
        tick();
      }catch(e){
        if(cancelled)return;
        stop();
        setError(e instanceof DOMException && e.name==='NotAllowedError'?'x.qr.denied':'x.qr.unavailable');
      }
    }
    setReady(false);
    document.addEventListener('visibilitychange',pause);
    window.addEventListener('pagehide',stop);
    void scan();
    return ()=>{
      stop();
      document.removeEventListener('visibilitychange',pause);
      window.removeEventListener('pagehide',stop);
    };
  },[active,error,reading]);

  async function readPhoto(file:File) {
    setReading(true);
    setError('');
    try {
      const {default:decode}=await import('jsqr');
      const bitmap=await createImageBitmap(file);
      try {
        const scale=Math.min(1,1600/Math.max(bitmap.width,bitmap.height));
        const canvas=document.createElement('canvas');
        const w=canvas.width=Math.round(bitmap.width*scale);
        const h=canvas.height=Math.round(bitmap.height*scale);
        const ctx=canvas.getContext('2d')!;
        ctx.drawImage(bitmap,0,0,w,h);
        const qr=decode(ctx.getImageData(0,0,w,h).data,w,h);
        if(qr)finish(qr.data);
        else setError('x.qr.invalid');
      }finally{bitmap.close()}
    }catch{setError('x.qr.invalid')}
    finally{setReading(false)}
  }

  return <div className="recipient-scanner">
    <div className="scan-title">
      <h2>{t('x.qr.title')}</h2>
      <button type="button" aria-label={t('common.close')} onClick={()=>sheet.close()}><X size={20}/></button>
    </div>
    {error ? <p role="alert">{t(error)}</p> : <>
      <div className="scan-preview">
        <video ref={video} autoPlay playsInline muted aria-hidden="true"/>
        <span aria-hidden="true"/>
        {(!ready||reading)&&<i className="spin"/>}
      </div>
      <p>{t('x.qr.hint')}</p>
    </>}
    {error && <button type="button" className="btn btn-primary" onClick={()=>setError('')}>
      <ScanQrCode size={18}/>{t('common.retry')}
    </button>}
    <input type="file" accept="image/*" ref={picker} hidden onChange={e=>{
      const file=e.currentTarget.files?.[0];
      e.currentTarget.value='';
      if(file)void readPhoto(file);
    }}/>
    <button type="button" className="btn" disabled={reading} onClick={()=>picker.current?.click()}>
      <ImagePlus size={18}/>{t('x.qr.photo')}
    </button>
  </div>;
}
