import { useEffect, useRef, useState } from 'react';
import { Camera, LoaderCircle, X } from 'lucide-react';
import { Dialog } from './Dialog';
import { CameraClient } from '../utils/camera/client';
import { cameraError, captureResolutionError, collectedPage, configureCamera, detectionFrame, photograph, placeCapture } from '../utils/camera/batchCapture';
import type { BatchPage } from '../utils/camera/batchCapture';
import { AUTO_INTERVAL, AutoCaptureGate, qualityFeedback } from '../utils/camera/autoCapture';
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
export default function BatchCameraScanner({ onClose, onConfirm, onUsePhoneCamera, initialAuto = false }: {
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
          throw new Error('Live batch capture needs camera support and a secure HTTPS connection. Use Camera Scan or Choose files instead.');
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
            setStatus(cameraInfo?.captureAvailable === false ? 'Camera resolution is too low. Use phone camera instead.' : automatic && paused ? 'Paused' : outcome.message);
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
    try {
      if (analysis.current) await analysis.current;
      if (!alive.current) return;
      const previous = latestScene.current;
      const current = await readScene();
      if (!alive.current) return;
      latestScene.current = current; setScene(current);
      const issue = qualityFeedback(current);
      if (issue) throw new Error(issue);
      if (fromAutomatic && previous?.corners && current.corners &&
          current.corners.some((p,i) => Math.hypot(p.x-previous.corners![i].x,p.y-previous.corners![i].y) > .015))
        throw new Error('The page moved before capture. Hold it steady and try again.');
      gate.current.manual(current);
      if (!alive.current) return;
      const input = await photograph(video.current, stream.current.getVideoTracks()[0]);
      if (!alive.current) return;
      const captured = await scanner.request<CapturedPage>({ type: 'capture', input, upright: fromAutomatic }, message => { if (alive.current) setStatus(message); });
      if (!alive.current) return;
      const page = collectedPage(captured, input);
      setPages(current => placeCapture(current, page, replacement));
      setReplaceId(undefined); setRecentId(replacement || page.id);
      gate.current.succeeded(); setDecision(undefined);
      setStatus(automatic ? 'Captured — remove sheet' : replacement ? 'Sheet replaced. Ready for the next sheet.' : 'Sheet added. Ready for the next sheet.');
    } catch (err) { if (alive.current) { gate.current.failed(performance.now()); setDecision(undefined); setError(cameraError(err)); if (fromAutomatic) { setPaused(true); gate.current.setPaused(true); } setStatus('No sheet added. Adjust the page and try again.'); } }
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
  const captureReady = ready && decision?.ready && cameraInfo?.captureAvailable === true;
  const recent = pages.find(page => page.id === recentId) || pages[pages.length - 1];
  const selectedIndex = pages.findIndex(page => page.id === selected);
  const replacementIndex = pages.findIndex(page => page.id === replaceId);
  return <Dialog titleId="batch-title" onClose={onClose} className="max-w-4xl">
    <div className="p-3 sm:p-5 space-y-2">
      <div className="flex items-center justify-between gap-3">
        <h2 id="batch-title" className="text-xl font-bold">{mode === 'camera' ? automatic ? 'Auto Scan' : 'Batch Scan' : 'Review scanned sheets'}</h2>
        <button onClick={onClose} aria-label="Cancel batch scanning" className="min-h-11 min-w-11 flex items-center justify-center"><X /></button>
      </div>
      <p className="text-sm font-semibold text-[#f3b0ba]" aria-live="polite">{pages.length} sheet{pages.length === 1 ? '' : 's'} captured</p>
      {error && <p role="alert" className="rounded-xl border border-red-800 bg-red-950/60 p-3 text-red-200">{error}</p>}
      {mode === 'camera' ? <>
        <label className="flex items-center gap-3 min-h-11 font-semibold"><input type="checkbox" checked={automatic} disabled={busy} onChange={event => { gate.current.setPaused(event.target.checked && paused); setAutomatic(event.target.checked); }} className="w-5 h-5 accent-[#8c1529]" />Automatic capture</label>
        <p className="text-sm text-[#d8c7ca]">{automatic ? 'Frame one page. Hold still until capture, then remove the sheet completely.' : 'Frame the whole page on a contrasting surface. Tap Capture when it is sharp.'}</p>
        {replaceId && <p className="rounded-xl border border-amber-700 bg-amber-950/30 p-3 text-amber-200">Next capture replaces sheet {replacementIndex + 1}. The previous scan stays until the replacement succeeds.
          <button disabled={busy} onClick={() => setReplaceId(undefined)} className="min-h-11 px-3 underline">Keep previous scan</button></p>}
        <div className="relative rounded-xl overflow-hidden bg-black h-[49dvh] min-h-56" aria-label="Document camera view">
          <video ref={video} autoPlay muted playsInline aria-label="Live rear camera" className="w-full h-full object-contain block" />
          {scene?.corners && <svg aria-label="Detected document" data-state={decision?.state === 'WAITING_FOR_REMOVAL' ? 'captured' : captureReady ? 'ready' : 'detecting'}
            className="absolute inset-0 w-full h-full pointer-events-none" viewBox={`0 0 ${scene.width} ${scene.height}`} preserveAspectRatio="xMidYMid meet">
            <path d={`M0 0H${scene.width}V${scene.height}H0Z M${scene.corners.map(p=>`${p.x*scene.width},${p.y*scene.height}`).join('L')}Z`} fill="black" fillOpacity=".35" fillRule="evenodd" />
            <polygon points={scene.corners.map(p=>`${p.x*scene.width},${p.y*scene.height}`).join(' ')} fill={captureReady ? '#10b981' : '#fbbf24'} fillOpacity=".08"
              stroke={decision?.state === 'WAITING_FOR_REMOVAL' ? '#38bdf8' : captureReady ? '#34d399' : '#fbbf24'} strokeWidth="3" vectorEffect="non-scaling-stroke" />
            {scene.corners.map((p,i)=><circle key={i} cx={p.x*scene.width} cy={p.y*scene.height} r="4" fill="white" />)}
          </svg>}
          {!scene?.corners && ready && !busy && <div className="absolute inset-6 border-2 border-white/25 border-dashed rounded-xl pointer-events-none" aria-hidden="true" />}
          {busy && <div className="absolute inset-0 bg-black/60 flex items-center justify-center"><LoaderCircle size={42} className="animate-spin" /></div>}
        </div>
          <div className="rounded-lg bg-[#18090b] px-3 py-1">
            <p role="status" className={`text-sm font-semibold ${captureReady ? 'text-emerald-300' : 'text-white'}`}>{status}</p>
            {automatic && !paused && decision?.state === 'DETECTING' && <div role="progressbar" aria-label="Hold steady for capture" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((decision.progress || 0)*100)} className="mt-2 h-1 bg-white/20 rounded overflow-hidden"><div className="h-full bg-emerald-400 transition-[width] duration-200 motion-reduce:transition-none" style={{width:`${(decision.progress || 0)*100}%`}} /></div>}
          </div>
        <div className="flex items-center gap-3 text-xs text-[#b1a1a4]">
          {recent && <Thumbnail page={recent} className="w-9 h-12 object-contain rounded bg-black" />}
          {cameraInfo && <p>{cameraInfo.stillPhotos ? 'Full-resolution photo capture' : `Video-frame capture · ${cameraInfo.width} × ${cameraInfo.height}`}{cameraInfo.warnings.length > 0 && <span className="block text-amber-200">{cameraInfo.warnings.join(' ')}</span>}</p>}
          {!pages.length && onUsePhoneCamera && <button onClick={onUsePhoneCamera} disabled={busy} className="min-h-11 ml-auto shrink-0 underline text-white">Use phone camera instead</button>}
        </div>
        {!ready && !busy && <button onClick={() => setCameraAttempt(value => value + 1)} className="btn btn-secondary">Try opening camera again</button>}
        <div className="sticky bottom-0 bg-[#240c10] py-2 flex flex-wrap gap-2">
          <button onClick={() => void capture()} disabled={busy || !ready || cameraInfo?.captureAvailable !== true} className="btn btn-primary min-h-14 flex-1 text-lg"><Camera />{replaceId ? 'Capture replacement' : 'Capture'}</button>
          <button onClick={() => recent && retake(recent.id)} disabled={busy || !pages.length} className="btn btn-secondary">Retake Last Scan</button>
          {automatic && <button disabled={busy} onClick={() => { gate.current.setPaused(!paused); if (paused) setError(''); setPaused(!paused); }} className="btn btn-secondary">{paused ? 'Resume' : 'Pause'}</button>}
          <button onClick={review} disabled={busy || !pages.length} className="btn btn-primary">Finish Scanning</button>
          <button onClick={onClose} className="btn btn-secondary">Cancel</button>
        </div>
      </> : <>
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
