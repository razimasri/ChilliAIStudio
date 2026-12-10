import { useEffect, useRef, useState } from 'react';
import { Camera, LoaderCircle, Pause, Play, RotateCcw, X } from 'lucide-react';
import { Dialog } from './Dialog';
import { CameraClient } from '../utils/camera/client';
import { cameraError, captureResolutionError, collectedPage, configureCamera, detectionFrame, photograph, placeCapture } from '../utils/camera/batchCapture';
import type { BatchPage } from '../utils/camera/batchCapture';
import { AUTO_INTERVAL, AutoCaptureGate, pageMoved, qualityFeedback } from '../utils/camera/autoCapture';
import type { AutoDecision, SceneFrame } from '../utils/camera/autoCapture';
import type { CapturedPage } from '../utils/camera/scanner';
function useUrl(blob?: Blob) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    if (!blob) { setUrl(''); return; }
    const url = URL.createObjectURL(blob); setUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [blob]);
  return url;
}
function Thumbnail({ page, className = '' }: { page: BatchPage; className?: string }) {
  const url = useUrl(page.thumbnail);
  return <img src={url || undefined} alt="Corrected sheet thumbnail" loading="lazy" className={className} style={{ transform: `rotate(${page.rotation}deg)` }} />;
}
function OriginalDownload({ page, number }: { page: BatchPage; number: number }) {
  const url = useUrl(page.original);
  if (!url || !page.original) return null;
  const extension = page.original.type === 'image/jpeg' ? 'jpg' : page.original.type === 'image/webp' ? 'webp' : 'png';
  return <a href={url} download={`Original_sheet_${number}.${extension}`} className="min-h-11 flex items-center px-2 text-sm underline">Download original photo</a>;
}
function LargePreview({ page, number, onClose }: { page: BatchPage; number: number; onClose: () => void }) {
  const url = useUrl(page.file);
  return <div className="space-y-2 rounded-xl border border-[#571622] p-3">
    <div className="flex items-center justify-between"><h3>Sheet {number}</h3><button onClick={onClose} className="btn btn-secondary">Close preview</button></div>
    <img src={url || undefined} alt={`Corrected sheet ${number}`} className="w-full max-h-[55dvh] object-contain" style={{ transform: `rotate(${page.rotation}deg)` }} />
  </div>;
}
export default function BatchCameraScanner({ onClose, onConfirm, onUsePhoneCamera, initialAuto = true }: {
  initialAuto?: boolean;
  onUsePhoneCamera?: () => void;
  onClose: () => void;
  onConfirm: (pages: BatchPage[], signal: AbortSignal, progress: (message: string) => void) => Promise<void>;
}) {
  const [automatic, setAutomatic] = useState(initialAuto);
  const [scene, setScene] = useState<SceneFrame>();
  const latestScene = useRef<SceneFrame>();
  const [decision, setDecision] = useState<AutoDecision>();
  const [cameraInfo, setCameraInfo] = useState<Awaited<ReturnType<typeof configureCamera>>>();
  const [paused, setPaused] = useState(false);
  const gate = useRef(new AutoCaptureGate());
  const analysis = useRef<Promise<SceneFrame>>();
  const frameCanvas = useRef<HTMLCanvasElement>();
  const captureAction = useRef<(automatic?: boolean) => Promise<void>>();
  const [mode, setMode] = useState<'camera' | 'review'>('camera');
  const [pages, setPages] = useState<BatchPage[]>([]);
  const [recentId, setRecentId] = useState<string>();
  const [replaceId, setReplaceId] = useState<string>();
  const [selected, setSelected] = useState<string>();
  const [busy, setBusy] = useState(false), [ready, setReady] = useState(false);
  const [status, setStatus] = useState('Opening rear camera…'), [error, setError] = useState('');
  const [rejectedPhoto, setRejectedPhoto] = useState<Blob>();
  const rejectedUrl = useUrl(rejectedPhoto);
  const [capturePreview, setCapturePreview] = useState<BatchPage>();
  const capturePreviewUrl = useUrl(capturePreview?.file);
  const [loadedPreviewUrl, setLoadedPreviewUrl] = useState('');
  useEffect(() => {
    if (!capturePreviewUrl || loadedPreviewUrl !== capturePreviewUrl) return;
    const timer = setTimeout(() => setCapturePreview(undefined), 1200);
    return () => clearTimeout(timer);
  }, [capturePreviewUrl, loadedPreviewUrl]);
  const [cameraAttempt, setCameraAttempt] = useState(0);
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream>();
  const client = useRef<CameraClient>();
  const pending = useRef(false);
  const alive = useRef(false);
  const lifetime = useRef<AbortController>();
  useEffect(() => {
    alive.current = true; const controller = new AbortController(); lifetime.current = controller;
    return () => { alive.current = false; controller.abort();
      if (frameCanvas.current) frameCanvas.current.width = frameCanvas.current.height = 0;
    };
  }, []);
  useEffect(() => {
    if (mode !== 'camera') return;
    const element = video.current;
    let cancelled = false;
    let current: MediaStream | undefined;
    const scanner = new CameraClient(); client.current = scanner;
    setReady(false); setError(''); setScene(undefined); latestScene.current = undefined; setDecision(undefined); setCameraInfo(undefined); setStatus('Opening rear camera…');
    const stop = () => { current?.getTracks().forEach(track => track.stop()); };
    void (async () => {
      try {
        if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia)
          throw new Error('Live batch capture needs camera support and a secure HTTPS connection. Use the phone-camera option under Tips & camera or Choose files instead.');
        current = await navigator.mediaDevices.getUserMedia({ audio: false, video: {
          facingMode: { ideal: 'environment' }, width: { ideal: 4096 }, height: { ideal: 3072 },
        } });
        if (cancelled) { stop(); return; }
        stream.current = current;
        const track = current.getVideoTracks()[0];
        if (!track) throw new Error('No video camera is available. Try another camera or Choose files.');
        const info = await configureCamera(track);
        if (cancelled) { stop(); return; }
        setCameraInfo(info);
        track.addEventListener('ended', () => {
          if (!cancelled) { gate.current.setPaused(true); setReady(false); setScene(undefined); setDecision(undefined); latestScene.current = undefined; setError('The camera stopped. Previously captured sheets are safe. Try opening the camera again.'); }
        });
        if (!element) { stop(); return; }
        element.srcObject = current;
        await element.play();
        if (!cancelled) {
          if (!info.stillPhotos) {
            const width = element.videoWidth, height = element.videoHeight;
            const issue = captureResolutionError(width, height);
            setCameraInfo({ ...info, width, height, captureAvailable: !issue, warnings: [...info.warnings.filter(warning => warning !== captureResolutionError(info.width, info.height)?.message), ...(issue ? [issue.message] : [])] });
          }
          setReady(true); setStatus('Looking for a document…');
        }
      } catch (err) {
        stop();
        if (!cancelled) { setReady(false); setError(cameraError(err)); }
      }
    })();
    return () => {
      cancelled = true; stop(); scanner.dispose();
      if (stream.current === current) stream.current = undefined;
      if (client.current === scanner) client.current = undefined;
      if (element && element.srcObject === current) { element.pause(); element.srcObject = null; }
    };
  }, [mode, cameraAttempt]);
  async function readScene(): Promise<SceneFrame> {
    if (!video.current || !client.current) throw new Error('Camera is not ready');
    frameCanvas.current ||= document.createElement('canvas');
    const promise = client.current.request<SceneFrame>({ type: 'inspect', frame: detectionFrame(video.current, frameCanvas.current) }, () => {});
    analysis.current = promise;
    try { return await promise; } finally { if (analysis.current === promise) analysis.current = undefined; }
  }
  useEffect(() => {
    if (mode !== 'camera' || !ready) return;
    let cancelled = false, timer: ReturnType<typeof setTimeout>;
    const visibility = () => {
      gate.current.setPaused(document.hidden || (automatic && paused));
      if (document.hidden) { setScene(undefined); latestScene.current = undefined; setDecision(undefined); }
    };
    visibility(); document.addEventListener('visibilitychange', visibility);
    const poll = async () => {
      try {
        if (!cancelled && !document.hidden && !pending.current && !analysis.current) {
          const current = await readScene();
          if (!cancelled && !pending.current) {
            latestScene.current = current; setScene(current);
            const outcome = gate.current.observe(current, performance.now(), automatic && !paused && cameraInfo?.captureAvailable === true);
            setDecision(outcome);
            setStatus(cameraInfo?.captureAvailable === false ? 'Camera resolution is too low. Use phone camera instead.' : automatic && paused ? 'Paused — tap Resume to restart automatic capture' : !automatic ? `Manual mode — ${outcome.ready ? 'tap Capture' : outcome.message}` : outcome.message);
            if (outcome.capture) await captureAction.current?.(true);
          }
        }
      } catch (err) {
        if (!cancelled) { setScene(undefined); setDecision(undefined); setStatus('Detection unavailable'); setReady(false); setError(cameraError(err)); }
      } finally { if (!cancelled) timer = setTimeout(poll, AUTO_INTERVAL); }
    };
    void poll();
    return () => { cancelled = true; clearTimeout(timer); gate.current.setPaused(true); document.removeEventListener('visibilitychange', visibility); };
  }, [mode, ready, automatic, paused, cameraAttempt, cameraInfo]);
  async function capture(fromAutomatic = false) {
    if (!alive.current || pending.current || !ready || !video.current || !client.current || !stream.current) {
      if (fromAutomatic) gate.current.failed(performance.now());
      return;
    }
    pending.current = true; setBusy(true); setError(''); setStatus('Capturing sheet. Keep it steady…');
    const replacement = replaceId;
    const scanner = client.current;
    let shutterStarted = false;
    let original: Blob | undefined;
    try {
      if (analysis.current) await analysis.current;
      if (!alive.current) return;
      const previous = latestScene.current;
      const current = await readScene();
      if (!alive.current) return;
      latestScene.current = current; setScene(current);
      const issue = qualityFeedback(current, false);
      if (issue) throw new Error(issue);
      if (fromAutomatic && previous && pageMoved(current,previous))
        throw new Error('The camera moved before capture. Let it settle briefly and try again.');
      gate.current.manual();
      if (!alive.current) return;
      shutterStarted = true;
      const input = await photograph(video.current, stream.current.getVideoTracks()[0]);
      original = input;
      if (!alive.current) return;
      const captured = await scanner.request<CapturedPage>({ type: 'capture', input, upright: fromAutomatic }, message => { if (alive.current) setStatus(message); });
      if (!alive.current) return;
      setRejectedPhoto(undefined);
      const page = collectedPage(captured, input);
      setPages(current => placeCapture(current, page, replacement));
      setReplaceId(undefined); setRecentId(replacement || page.id);
      const outcome = gate.current.succeeded(performance.now()); setDecision(outcome);
      setCapturePreview(page);
      setStatus(automatic ? outcome.message : replacement ? 'Sheet replaced. Ready for the next sheet.' : 'Sheet added. Ready for the next sheet.');
    } catch (err) { if (alive.current) { gate.current.failed(performance.now()); if (original) setRejectedPhoto(original); setDecision(undefined); setError(cameraError(err)); if (fromAutomatic && shutterStarted) { setPaused(true); gate.current.setPaused(true); } setStatus('No sheet added. Adjust the page and try again.'); } }
    finally { pending.current = false; if (alive.current) setBusy(false); }
  }
  captureAction.current = capture;
  function review() {
    if (pending.current || !pages.length) return;
    gate.current.setPaused(true);
    setReplaceId(undefined); setError(''); setReady(false); setMode('review');
  }
  function retake(id: string) {
    if (pending.current) return;
    if (mode === 'review') setReady(false);
    setSelected(undefined); setReplaceId(id); setError(''); setMode('camera');
  }
  async function confirm() {
    if (pending.current || !pages.length) return;
    pending.current = true; setBusy(true); setError('');
    try {
      await onConfirm(pages, lifetime.current!.signal, message => { if (alive.current) setStatus(message); });
    } catch (err) { if (alive.current) setError(cameraError(err)); }
    finally { pending.current = false; if (alive.current) setBusy(false); }
  }
  const captureReady = ready && decision?.ready && !decision.focusPending && cameraInfo?.captureAvailable === true;
  const captureActive = busy || decision?.state === 'CAPTURING';
  const recent = pages.find(page => page.id === recentId) || pages[pages.length - 1];
  const selectedIndex = pages.findIndex(page => page.id === selected);
  const replacementIndex = pages.findIndex(page => page.id === replaceId);
  return <Dialog titleId="batch-title" onClose={onClose} fullScreen={mode === 'camera'} className="max-w-4xl">
    <div className={mode === 'camera' ? 'relative h-full min-h-0 flex flex-col gap-1 p-2 sm:p-3' : 'p-3 sm:p-5 space-y-2'}>
      <div className="flex shrink-0 min-h-10 items-center gap-2">
        <h2 id="batch-title" className={`font-bold ${mode === 'camera' ? 'text-base sm:text-xl' : 'text-xl'}`}>{mode === 'camera' ? automatic ? 'Auto Scan' : 'Batch Scan' : 'Review scanned sheets'}</h2>
        <div className="ml-auto flex items-center gap-1.5">
          {mode === 'camera' && recent && <Thumbnail page={recent} className="w-5 h-7 object-contain rounded bg-black" />}
          <p className="text-[11px] sm:text-sm font-semibold text-[#f3b0ba] whitespace-nowrap" aria-live="polite">{pages.length} sheet{pages.length === 1 ? '' : 's'} captured</p>
        </div>
        <button onClick={onClose} aria-label="Cancel batch scanning" className="min-h-10 min-w-10 flex items-center justify-center"><X size={22} /></button>
      </div>
      {mode === 'camera' ? <>
        <div className="flex shrink-0 min-h-8 items-center justify-between gap-2">
          <label className="flex items-center gap-2 min-h-8 text-xs sm:text-sm font-semibold"><input type="checkbox" checked={automatic} disabled={busy} onChange={event => { gate.current.setPaused(document.hidden); setPaused(false); if (event.target.checked) setError(''); setAutomatic(event.target.checked); setStatus(event.target.checked ? gate.current.state === 'COOLDOWN' ? 'Change sheet — automatic capture resumes shortly' : 'Hold still — automatic capture is on' : 'Manual mode — tap Capture'); }} className="w-4 h-4 accent-[#8c1529]" />Automatic capture</label>
          {cameraInfo?.captureAvailable === false && !pages.length && onUsePhoneCamera ? <button onClick={onUsePhoneCamera} disabled={busy} className="min-h-8 text-xs underline">Use phone camera instead</button> :
            <details className="relative text-xs">
              <summary className="min-h-8 px-2 flex items-center cursor-pointer text-[#d8c7ca]">Tips &amp; camera</summary>
              <div className="absolute right-0 top-full z-30 w-64 max-w-[calc(100vw-1rem)] rounded-xl border border-[#571622] bg-[#240c10] p-3 shadow-xl space-y-2">
                <p>{automatic ? 'Frame one complete page and hold it briefly. Small hand movements are fine. After the preview, change sheets during the five-second countdown. There is no need to show the empty desk.' : 'Manual mode: frame the whole page, then tap Capture.'}</p>
                {cameraInfo && <p className="text-[#b1a1a4]">{cameraInfo.stillPhotos ? 'Full-resolution photo capture' : `Video-frame capture · ${cameraInfo.width} × ${cameraInfo.height}`}{cameraInfo.warnings.length > 0 && <span className="block text-amber-200">{cameraInfo.warnings.join(' ')}</span>}</p>}
                {!pages.length && onUsePhoneCamera && <button onClick={onUsePhoneCamera} disabled={busy} className="min-h-11 underline">Use phone camera instead</button>}
              </div>
            </details>}
        </div>
        {error && <div role="alert" className="shrink-0 max-h-24 overflow-auto rounded-lg border border-red-800 bg-red-950/60 px-2 py-1 text-xs text-red-200">
          <p>{error}</p>
          {rejectedUrl && <a href={rejectedUrl} download={`Rejected_original.${rejectedPhoto?.type === 'image/jpeg' ? 'jpg' : rejectedPhoto?.type === 'image/webp' ? 'webp' : 'png'}`} className="min-h-11 flex items-center underline">Download rejected original</a>}
          {!ready && !busy && <button onClick={() => setCameraAttempt(value => value + 1)} className="min-h-9 underline">Try opening camera again</button>}
        </div>}
        {replaceId && <div className="shrink-0 flex items-center justify-between gap-2 text-[11px] text-amber-200">
          <p>Next capture replaces sheet {replacementIndex + 1}.</p>
          <button disabled={busy} onClick={() => setReplaceId(undefined)} aria-label="Keep previous scan" className="min-h-8 px-1 underline">Keep previous</button>
        </div>}
        <div className="relative flex-1 min-h-0 rounded-xl overflow-hidden bg-black" aria-label="Document camera view">
          <video ref={video} autoPlay muted playsInline aria-label="Live rear camera" className="w-full h-full object-contain block" />
          {scene?.corners && <svg aria-label="Detected document" data-state={captureActive ? 'capturing' : captureReady ? 'ready' : 'detecting'}
            className="absolute inset-0 w-full h-full pointer-events-none" viewBox={`0 0 ${scene.width} ${scene.height}`} preserveAspectRatio="xMidYMid meet">
            <path d={`M0 0H${scene.width}V${scene.height}H0Z M${scene.corners.map(p=>`${p.x*scene.width},${p.y*scene.height}`).join('L')}Z`} fill="black" fillOpacity=".35" fillRule="evenodd" />
            <polygon points={scene.corners.map(p=>`${p.x*scene.width},${p.y*scene.height}`).join(' ')} fill={captureActive ? '#10b981' : '#f43f5e'} fillOpacity=".08"
              stroke={captureActive ? '#34d399' : '#f43f5e'} strokeWidth="3" vectorEffect="non-scaling-stroke" />
            {scene.corners.map((p,i)=><circle key={i} cx={p.x*scene.width} cy={p.y*scene.height} r="4" fill="white" />)}
          </svg>}
          {!scene?.corners && ready && !busy && <div className="absolute inset-6 border-2 border-rose-500/50 border-dashed rounded-xl pointer-events-none" aria-hidden="true" />}
          {busy && <div className="absolute inset-0 bg-black/60 flex items-center justify-center"><LoaderCircle size={42} className="animate-spin" /></div>}
        </div>
        <div className="relative h-8 shrink-0 px-1">
          <p role="status" className={`text-xs leading-[14px] line-clamp-2 font-semibold ${captureReady ? 'text-emerald-300' : 'text-white'}`} title={status}>{status}</p>
          {automatic && !paused && decision?.state === 'DETECTING' && <div role="progressbar" aria-label="Hold steady for capture" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((decision.progress || 0)*100)} className="absolute bottom-0 inset-x-1 h-1 bg-white/20 rounded overflow-hidden"><div className="h-full bg-emerald-400 transition-[width] duration-200 motion-reduce:transition-none" style={{width:`${(decision.progress || 0)*100}%`}} /></div>}
        </div>
        <div className="shrink-0 min-h-14 flex items-center justify-between gap-1 pb-[env(safe-area-inset-bottom)]">
          <button onClick={() => void capture()} aria-label={replaceId ? 'Capture replacement' : 'Capture'} title={replaceId ? 'Capture replacement' : 'Capture'} disabled={busy || !ready || cameraInfo?.captureAvailable !== true} className="w-14 h-14 shrink-0 rounded-full bg-emerald-700 hover:bg-emerald-600 disabled:opacity-40 flex items-center justify-center"><Camera size={26} /><span className="sr-only">{replaceId ? 'Capture replacement' : 'Capture'}</span></button>
          <button aria-label={paused ? 'Resume' : 'Pause'} title={paused ? 'Resume automatic capture' : 'Pause automatic capture'} disabled={busy || !automatic} onClick={() => { gate.current.setPaused(!paused); if (paused) setError(''); setPaused(!paused); setStatus(paused ? gate.current.state === 'COOLDOWN' ? 'Change sheet — automatic capture resumes shortly' : 'Hold still — automatic capture is on' : 'Paused — tap Resume to restart automatic capture'); }} className="min-w-11 min-h-11 flex items-center justify-center rounded-xl border border-[#571622] disabled:opacity-40">{paused ? <Play size={20} /> : <Pause size={20} />}</button>
          <button aria-label="Retake Last Scan" title="Retake last scan" onClick={() => recent && retake(recent.id)} disabled={busy || !pages.length} className="min-w-11 min-h-11 flex items-center justify-center rounded-xl border border-[#571622] disabled:opacity-40"><RotateCcw size={20} /></button>
          <button aria-label="Finish Scanning" onClick={review} disabled={busy || !pages.length} className="btn btn-primary px-3 text-sm min-h-11">Finish</button>
          <button onClick={onClose} className="min-w-12 min-h-11 text-xs px-1 rounded-xl hover:bg-[#571622]">Cancel</button>
        </div>
        {capturePreviewUrl && <button type="button" aria-label="Return to camera" onClick={() => setCapturePreview(undefined)} className="absolute inset-0 z-40 bg-black flex items-center justify-center rounded-[inherit] overflow-hidden">
          <img src={capturePreviewUrl} alt="Captured scan" onLoad={event => setLoadedPreviewUrl(event.currentTarget.src)} className="w-full h-full object-contain" />
          <span className="absolute top-3 inset-x-3 rounded-lg bg-emerald-950/90 px-3 py-2 text-sm font-semibold text-emerald-100">Scan captured · Returning to camera</span>
        </button>}
      </> : <>
        {error && <p role="alert" className="rounded-xl border border-red-800 bg-red-950/60 p-3 text-red-200">{error}</p>}
        <p className="text-sm text-[#d8c7ca]">Check sheet order and orientation. Remove or retake any unwanted scan. Confirming adds these pages to your exam; calibration and marking come afterwards.</p>
        {selectedIndex >= 0 && <LargePreview page={pages[selectedIndex]} number={selectedIndex + 1} onClose={() => setSelected(undefined)} />}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
          {pages.map((page, index) => <article key={page.id} aria-label={`Scanned sheet ${index + 1}`} className="rounded-xl border border-[#571622] bg-[#18090b] p-2 space-y-1">
            <button disabled={busy} onClick={() => setSelected(page.id)} aria-label={`Preview scanned sheet ${index + 1}`} className="w-full aspect-[2/3] block rounded bg-black overflow-hidden">
              <Thumbnail page={page} className="w-full h-full object-contain" />
            </button>
            <p className="font-semibold">Sheet {index + 1}</p>
            <OriginalDownload page={page} number={index + 1} />
            {page.warnings.map(warning => <p key={warning} className="text-xs text-amber-200">{warning}</p>)}
            <div className="flex flex-wrap">
              <button disabled={busy} onClick={() => retake(page.id)} className="min-h-11 px-2 text-sm">Retake</button>
              <button disabled={busy} onClick={() => setPages(current => current.map(p => p.id === page.id ? { ...p, rotation: (p.rotation + 180) % 360 } : p))} className="min-h-11 px-2 text-sm">Rotate 180°</button>
              <button disabled={busy} onClick={() => { setPages(current => current.filter(p => p.id !== page.id)); if (selected === page.id) setSelected(undefined); }} className="min-h-11 px-2 text-sm text-red-300">Remove</button>
            </div>
          </article>)}
        </div>
        <div className="sticky bottom-0 bg-[#240c10] py-2 flex flex-wrap items-center gap-2">
          <button disabled={busy} onClick={() => { setSelected(undefined); setReady(false); setMode('camera'); }} className="btn btn-secondary">Add more sheets</button>
          <button onClick={() => void confirm()} disabled={busy || !pages.length} className="btn btn-primary ml-auto">Confirm batch</button>
          <button onClick={onClose} className="btn btn-secondary">Cancel</button>
        </div>
        {busy && <p role="status" className="flex gap-2 items-center"><LoaderCircle className="animate-spin" />{status}</p>}
      </>}
    </div>
  </Dialog>;
}
