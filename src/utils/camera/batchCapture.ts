import { canvasBlob } from '../imageStore';
import { readRaster } from '../rasterIO';
import type { CapturedPage } from './scanner';
export interface BatchPage { id: string; file: File; original?: Blob; thumbnail: Blob; warnings: string[]; rotation: number }
/** Keep compressed files only. Existing upload/marking code owns decoding after handoff. */
export function collectedPage(captured: CapturedPage, original?: Blob): BatchPage {
  return { id: crypto.randomUUID(), file: new File([captured.image], 'Camera-sheet.png', { type: 'image/png' }),
    ...(original ? { original } : {}), thumbnail: captured.thumbnail, warnings: captured.warnings, rotation: 0 };
}
/** A failed retake never reaches this operation, so the previous page remains intact. */
export function placeCapture(pages: BatchPage[], page: BatchPage, replaceId?: string): BatchPage[] {
  if (!replaceId) return [...pages, page];
  if (!pages.some(p => p.id === replaceId)) throw new Error('The sheet selected for retake is no longer in this batch.');
  return pages.map(previous => previous.id === replaceId ? { ...page, id: previous.id } : previous);
}
export function cameraError(error: unknown): string {
  if (error instanceof DOMException) {
    if (error.name === 'NotAllowedError' || error.name === 'SecurityError') return 'Camera access was not allowed. Enable camera access in your browser, then try again. You can also use Camera Scan or Choose files.';
    if (error.name === 'NotFoundError') return 'No camera was found. Use Camera Scan or Choose files instead.';
    if (error.name === 'NotReadableError') return 'The camera could not be opened. Close other apps using it, then try again.';
    if (error.name === 'OverconstrainedError') return 'This camera cannot provide the requested image. Try Camera Scan or Choose files.';
  }
  return error instanceof Error ? error.message : 'The scan could not be captured. Please try again.';
}
export interface CameraSetup {
  source: 'photo' | 'video';
  stillPhotos: boolean;
  captureAvailable: boolean;
  width: number;
  height: number;
  focusMode: 'continuous' | 'camera-default';
  warnings: string[];
}
interface CaptureSession {
  capture?: { takePhoto: (settings?: Record<string, unknown>) => Promise<Blob> };
  settings?: Record<string, unknown>;
  warnings: string[];
}
const sessions = new WeakMap<MediaStreamTrack, Promise<CaptureSession>>();
const MIN_SHORT_EDGE = 1600, MIN_LONG_EDGE = 2200;
export function captureResolutionError(width: number, height: number): Error | undefined {
  if (Number.isFinite(width) && Number.isFinite(height) && Math.min(width, height) >= MIN_SHORT_EDGE && Math.max(width, height) >= MIN_LONG_EDGE) return;
  return new Error(`This camera delivered only ${width} × ${height} pixels. Use Camera Scan or choose the original full-resolution photo; enlarging this frame cannot recover answer detail.`);
}
function captureSession(track: MediaStreamTrack): Promise<CaptureSession> {
  let session = sessions.get(track);
  if (!session) {
    session = (async () => {
      const ImageCapture = (globalThis as any).ImageCapture;
      if (typeof ImageCapture !== 'function') return { warnings: [] };
      let capture: any;
      try { capture = new ImageCapture(track); }
      catch {
        return { warnings: ['Full-resolution still capture is unavailable on this camera. Captures will use the actual video resolution shown below.'] };
      }
      if (typeof capture.takePhoto !== 'function') return { warnings: [] };
      const warnings: string[] = [];
      let settings: Record<string, unknown> | undefined;
      if (typeof capture.getPhotoCapabilities === 'function') {
        try {
          const capabilities = await capture.getPhotoCapabilities();
          settings = {};
          // Request sensor photo dimensions, not the preview stream dimensions.
          for (const [capability, setting] of [['imageWidth', 'imageWidth'], ['imageHeight', 'imageHeight']]) {
            const maximum = capabilities[capability]?.max;
            if (Number.isFinite(maximum) && maximum > 0) settings[setting] = maximum;
          }
          if (capabilities.fillLightMode?.includes('off')) settings.fillLightMode = 'off';
        } catch {
          warnings.push('The camera could not report its still-photo sizes. Capture will use its default photo settings and check the delivered resolution.');
        }
      }
      return { capture, settings, warnings };
    })();
    sessions.set(track, session);
  }
  return session;
}
/** Ask for camera-managed focus/exposure before capture; unsupported controls are optional. */
export async function configureCamera(track: MediaStreamTrack): Promise<CameraSetup> {
  if (track.readyState !== 'live') throw new Error('The camera stopped before it was ready. Open the camera again.');
  const warnings: string[] = [];
  let focusMode: CameraSetup['focusMode'] = 'camera-default';
  try {
    const capabilities = track.getCapabilities?.() as any;
    const controls: Record<string, string> = {};
    for (const control of ['focusMode', 'exposureMode', 'whiteBalanceMode'])
      if (capabilities?.[control]?.includes('continuous')) controls[control] = 'continuous';
    if (Object.keys(controls).length) {
      await track.applyConstraints({ advanced: [controls as MediaTrackConstraintSet] });
      if (controls.focusMode) focusMode = 'continuous';
    }
  } catch {
    warnings.push('Camera focus/exposure controls could not be adjusted. Check that the live page is sharp before capturing.');
  }
  const session = await captureSession(track);
  const settings = track.getSettings?.() || {};
  const width = settings.width || 0, height = settings.height || 0;
  if (!session.capture && width && height) {
    const inadequate = captureResolutionError(width, height);
    if (inadequate) warnings.push(inadequate.message);
  }
  return { source: session.capture ? 'photo' : 'video', stillPhotos: !!session.capture,
    captureAvailable: !!session.capture || !!(width && height && !captureResolutionError(width, height)),
    width, height, focusMode, warnings: [...warnings, ...session.warnings] };
}
/** Never silently substitute a preview frame after a failed still photograph. */
export async function photograph(video: HTMLVideoElement, track: MediaStreamTrack): Promise<Blob> {
  if (track.readyState !== 'live') throw new Error('The camera stopped before this sheet was captured. Open the camera again and retry.');
  const session = await captureSession(track);
  if (session.capture) {
    let blob: Blob;
    try { blob = await session.capture.takePhoto(session.settings); }
    catch (error) {
      const reason = error instanceof Error ? ` ${error.message}` : '';
      throw new Error(`Full-resolution photo capture failed.${reason} No preview frame was substituted. Retry, or use Camera Scan to take a photo with your phone’s camera app.`);
    }
    const url = URL.createObjectURL(blob);
    try {
      const image = await readRaster(url);
      try {
        const inadequate = captureResolutionError(image.width, image.height);
        if (inadequate) throw inadequate;
      } finally { image.release(); }
    } finally { URL.revokeObjectURL(url); }
    return blob;
  }
  if (track.readyState !== 'live') throw new Error('The camera stopped before this sheet was captured. Open the camera again and retry.');
  if (video.readyState < 2 || !video.videoWidth || !video.videoHeight) throw new Error('The camera is not ready. Wait for the preview, then capture again.');
  const inadequate = captureResolutionError(video.videoWidth, video.videoHeight);
  if (inadequate) throw inadequate;
  const canvas = document.createElement('canvas');
  try {
    // Keep the actual stream pixels; never expand a small video frame into a "600 DPI" photo.
    canvas.width = video.videoWidth; canvas.height = video.videoHeight;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Could not capture this camera image. Try Camera Scan instead.');
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    return await canvasBlob(canvas);
  } finally { canvas.width = canvas.height = 0; }
}

/** Only a tiny canvas is read back during automatic detection, never the full video. */
export function detectionFrame(video: HTMLVideoElement, canvas: HTMLCanvasElement): ImageData {
  if (video.readyState < 2 || !video.videoWidth || !video.videoHeight) throw new Error('Camera is not ready');
  const factor = Math.min(1, 480 / Math.max(video.videoWidth, video.videoHeight));
  canvas.width = Math.round(video.videoWidth * factor); canvas.height = Math.round(video.videoHeight * factor);
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('Camera preview analysis is unavailable');
  context.drawImage(video, 0, 0, canvas.width, canvas.height);
  return context.getImageData(0, 0, canvas.width, canvas.height);
}
