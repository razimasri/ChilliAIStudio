import type { Corners, Point } from './geometry';
export const AUTO_INTERVAL = 250;
export const AUTO_HOLD_MS = 1200;
// Includes worker processing plus the polling interval on slower phones.
export const MAX_ANALYSIS_GAP_MS = 2500;
const COLS = 32, ROWS = 24;
export interface SceneQuality {
  /** Laplacian variance within the border-free page at a fixed 480px analysis edge. */
  sharpness: number;
  brightness: number;
  contrast: number;
  darkFraction: number;
  /** Opposite-edge length agreement; 1 is front-on, small values are foreshortened. */
  perspective: number;
}
export interface SceneFrame { width: number; height: number; corners?: Corners; pixels: Uint8Array; quality?: SceneQuality }
export type AutoState = 'READY' | 'DETECTING' | 'CAPTURING' | 'WAITING_FOR_REMOVAL';
export interface AutoDecision {
  state: AutoState;
  message: string;
  capture: boolean;
  /** Framing/lighting/stability passed; focusPending needs still-photo validation. Manual mode does not latch CAPTURING until asked. */
  ready: boolean;
  progress: number;
  /** The preview is soft; verify focus on the actual photograph. */
  focusPending?: boolean;
}
/** Small colour thumbnail. Kept only for the current stability/removal decision. */
export function scenePixels(frame: ImageData): Uint8Array {
  const output = new Uint8Array(COLS * ROWS * 3);
  for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
    const px = Math.round(x * (frame.width - 1) / (COLS - 1));
    const py = Math.round(y * (frame.height - 1) / (ROWS - 1));
    for (let c = 0; c < 3; c++) {
      let sum = 0, count = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const sx = Math.max(0, Math.min(frame.width - 1, px + dx));
        const sy = Math.max(0, Math.min(frame.height - 1, py + dy));
        sum += frame.data[(sy * frame.width + sx) * 4 + c]; count++;
      }
      output[(y * COLS + x) * 3 + c] = Math.round(sum / count);
    }
  }
  return output;
}
function median(values: number[]) { values.sort((a, b) => a - b); return values[Math.floor(values.length / 2)] || 0; }
function border(pixels: Uint8Array): number[] {
  return [0, 1, 2].map(c => {
    const values: number[] = [];
    for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++)
      if (x === 0 || x === COLS - 1 || y === 0 || y === ROWS - 1) values.push(pixels[(y * COLS + x) * 3 + c]);
    return median(values);
  });
}
function inside(p: Point, corners: Corners) {
  return corners.every((a, i) => { const b = corners[(i + 1) % 4]; return (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x) >= 0; });
}
export function uprightPage(corners: Corners, width: number, height: number): boolean {
  const distance = (a: Point, b: Point) => Math.hypot((a.x - b.x) * width, (a.y - b.y) * height);
  const w = (distance(corners[0], corners[1]) + distance(corners[3], corners[2])) / 2;
  const h = (distance(corners[0], corners[3]) + distance(corners[1], corners[2])) / 2;
  return w / h >= .53 && w / h <= .86 &&
    Math.abs((corners[1].y - corners[0].y) * height) < w * .25 &&
    Math.abs((corners[3].x - corners[0].x) * width) < h * .25;
}
/** Live preview checks only. Full-resolution capture is validated separately. */
export function qualityFeedback(frame: SceneFrame, requireFocus = true): string | undefined {
  const corners = frame.corners;
  if (!corners) return 'Show whole page';
  if (!uprightPage(corners, frame.width, frame.height)) return 'Position sheet upright';
  if (corners.some(p => p.x < .015 || p.y < .015 || p.x > .985 || p.y > .985))
    return 'Keep all four corners in view';
  const coverage = Math.abs(corners.reduce((sum, p, i) => {
    const next = corners[(i + 1) % 4]; return sum + p.x * next.y - p.y * next.x;
  }, 0)) / 2;
  const frameAspect = frame.width / frame.height, pageAspect = Math.SQRT1_2;
  const maximumFit = Math.min(frameAspect / pageAspect, pageAspect / frameAspect);
  // Compare with the space an upright page can actually occupy, including when
  // the browser supplies a landscape stream. Absolute area gates can be impossible.
  if (coverage < maximumFit * .55) return 'Move closer — fill the frame with the page';
  const quality = frame.quality;
  if (!quality || ![quality.sharpness, quality.brightness, quality.contrast, quality.darkFraction, quality.perspective].every(Number.isFinite)) return 'Checking page focus…';
  if (quality.brightness < 90 || quality.darkFraction > .35) return 'Add more light to the page';
  if (quality.perspective < .50) return 'Hold the camera directly above the page';
  if (requireFocus && quality.sharpness < 25) return 'Wait for focus — keep the camera steady';
  return undefined;
}
function displacement(a: Corners, b: Corners) { return Math.max(...a.map((p, i) => Math.hypot(p.x - b[i].x, p.y - b[i].y))); }
function changed(a: Uint8Array, b: Uint8Array, offset = [0, 0, 0], mask?: Corners, intensityThreshold = 14) {
  let differences = 0, count = 0;
  for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
    if (mask && !inside({ x: x / (COLS - 1), y: y / (ROWS - 1) }, mask)) continue;
    const i = (y * COLS + x) * 3; count++;
    if ([0, 1, 2].some(c => Math.abs(a[i + c] - b[i + c] - offset[c]) > intensityThreshold)) differences++;
  }
  return differences / Math.max(1, count);
}
/** Ignore the desk and compensate small camera-managed exposure/white-balance
 * changes when judging motion. Removal still uses its original uncompensated checks.
 */
function pageChanged(current: SceneFrame, previous: SceneFrame): boolean {
  if (!current.corners || !previous.corners) return true;
  const centre = current.corners.reduce((sum,p)=>({x:sum.x+p.x/4,y:sum.y+p.y/4}),{x:0,y:0});
  const mask = current.corners.map(p=>({x:centre.x+(p.x-centre.x)*.94,y:centre.y+(p.y-centre.y)*.94})) as Corners;
  const differences: number[][] = [[],[],[]];
  for(let y=0;y<ROWS;y++)for(let x=0;x<COLS;x++) {
    const point={x:x/(COLS-1),y:y/(ROWS-1)};
    if(!inside(point,mask)||!inside(point,previous.corners))continue;
    const offset=(y*COLS+x)*3;
    for(let c=0;c<3;c++)differences[c].push(current.pixels[offset+c]-previous.pixels[offset+c]);
  }
  if(!differences[0].length)return true;
  const offset=differences.map(median);
  if(offset.some(v=>Math.abs(v)>35))return true;
  return changed(current.pixels,previous.pixels,offset,mask)>.025;
}
function paperContrast(frame: SceneFrame): number {
  if (!frame.corners) return 100;
  const paper: number[][] = [[],[],[]], desk = border(frame.pixels);
  for(let y=1;y<ROWS-1;y++)for(let x=1;x<COLS-1;x++) {
    if(!inside({x:x/(COLS-1),y:y/(ROWS-1)},frame.corners))continue;
    for(let c=0;c<3;c++)paper[c].push(frame.pixels[(y*COLS+x)*3+c]);
  }
  return Math.max(...paper.map((values,c)=>Math.abs(median(values)-desk[c])));
}
/** Pure deterministic gate. Failed edge detection alone can never unlock a captured page. */
export class AutoCaptureGate {
  state: AutoState = 'READY';
  private anchor?: SceneFrame;
  private last?: SceneFrame;
  private candidate?: SceneFrame;
  private captured?: SceneFrame;
  private background?: Uint8Array;
  private backgroundColour?: number[];
  private stableSince = 0;
  private clearSince?: number;
  private lastTime = 0;
  private samples = 0;
  private retryAfter = 0;
  private message = 'Place sheet in view';
  private paused = false;
  private ready = false;
  private progress = 0;
  private focusPending = false;
  setPaused(paused: boolean) { this.paused = paused; this.resetTiming(); }
  private resetTiming() { this.ready = false; this.progress = 0; this.focusPending = false; this.anchor = this.last = undefined; this.clearSince = undefined; this.samples = 0; this.lastTime = 0; }
  private decision(capture = false): AutoDecision { return { state: this.state, message: this.paused ? 'Paused' : this.message, capture, ready: !this.paused && this.ready, progress: this.paused ? 0 : this.progress, focusPending: this.focusPending }; }
  private backgroundMatches(frame: SceneFrame, colour: number[], reference?: Uint8Array) {
    const current = border(frame.pixels), offset = current.map((v, c) => v - colour[c]);
    // An extreme exposure change is uncertainty, never proof that the desk is clear.
    if (offset.some(v => Math.abs(v) > 35) || current.reduce((a, b) => a + b) < 60) return false;
    if (reference) return changed(frame.pixels, reference, offset) < .005;
    let foreground = 0;
    for (let i = 0; i < frame.pixels.length; i += 3)
      if ([0, 1, 2].some(c => Math.abs(frame.pixels[i + c] - offset[c] - colour[c]) > 24)) foreground++;
    return foreground / (COLS * ROWS) < .005;
  }
  observe(frame: SceneFrame, now: number, allowCapture = true): AutoDecision {
    if (this.paused || this.state === 'CAPTURING') return this.decision();
    if (now - this.lastTime > MAX_ANALYSIS_GAP_MS) this.resetTiming();
    this.lastTime = now;
    if (this.state === 'WAITING_FOR_REMOVAL') {
      const captured = this.captured;
      const contrast = captured ? paperContrast(captured) : 100;
      const removalThreshold = Math.max(4, Math.min(14, contrast * .45));
      const before = captured ? border(captured.pixels) : [0,0,0];
      const offset = border(frame.pixels).map((v,c)=>v-before[c]);
      // Exposure changes are not removal. Low-contrast desks need smaller pixel
      // differences, but also stricter exposure confidence before unlocking.
      const exposureCertain = offset.every(v=>Math.abs(v)<=Math.min(35,Math.max(4,contrast*.45)));
      const clear = captured && !frame.corners && this.backgroundColour && exposureCertain &&
        this.backgroundMatches(frame, this.backgroundColour, this.background) &&
        changed(frame.pixels, captured.pixels, offset, captured.corners, removalThreshold) >= (captured.corners ? .75 : .12);
      if (clear) {
        this.clearSince ??= now;
        if (now - this.clearSince >= 1000) {
          this.state = 'READY'; this.message = 'Ready for next sheet';
          this.background = frame.pixels.slice(); this.backgroundColour = border(frame.pixels);
          this.captured = undefined; this.resetTiming();
        }
      } else this.clearSince = undefined;
      return this.decision();
    }
    if (!frame.corners) {
      this.state = 'READY'; this.resetTiming();
      const colour = border(frame.pixels);
      if (this.backgroundMatches(frame, colour)) {
        this.background = frame.pixels.slice(); this.backgroundColour = colour;
        if (this.message !== 'Ready for next sheet') this.message = 'Place sheet in view';
      } else this.message = 'Show whole page';
      return this.decision();
    }
    this.state = 'DETECTING'; this.message = 'Hold still';
    const feedback = qualityFeedback(frame, false);
    if (feedback) {
      this.resetTiming(); this.message = feedback; return this.decision();
    }
    this.focusPending = frame.quality!.sharpness < 25;
    const colour = border(frame.pixels);
    // A sheet briefly filling the lens must not become the stored empty-desk reference.
    // This runs only before capture; a removal latch never discards its reference.
    if (this.backgroundColour && colour.some((value, c) => Math.abs(value - this.backgroundColour![c]) > 35)) {
      this.background = undefined; this.backgroundColour = undefined;
    }
    // The detected boundary already supplies paper/desk contrast confidence.
    // An extra global 40-level veto rejected valid pages on light desks.
    if (now < this.retryAfter) { this.ready = false; this.progress = 0; return this.decision(); }
    if (!this.anchor?.corners || !this.last?.corners || displacement(frame.corners, this.anchor.corners) > .009 ||
      displacement(frame.corners, this.last.corners) > .006 || pageChanged(frame, this.last)) {
      this.anchor = frame; this.stableSince = now; this.samples = 1; this.ready = false; this.progress = 0;
    } else this.samples++;
    this.last = frame;
    this.progress = Math.min(1, (now - this.stableSince) / AUTO_HOLD_MS, Math.max(0, this.samples - 1) / 4);
    if (this.samples >= 5 && now - this.stableSince >= AUTO_HOLD_MS) {
      this.ready = true; this.progress = 1;
      if (allowCapture) {
        this.candidate = frame; this.state = 'CAPTURING'; this.message = this.focusPending ? 'Checking focus in the full-resolution photo…' : 'Capturing…'; return this.decision(true);
      }
      this.message = this.focusPending ? 'Preview looks soft — the photo will be checked before adding' : 'Ready to capture';
    }
    return this.decision();
  }
  manual(frame: SceneFrame) { this.ready = true; this.progress = 1; this.candidate = frame; this.state = 'CAPTURING'; this.message = 'Capturing…'; }
  succeeded() {
    this.captured = this.candidate;
    if (!this.backgroundColour && this.captured) this.backgroundColour = border(this.captured.pixels);
    this.candidate = undefined; this.state = 'WAITING_FOR_REMOVAL'; this.message = 'Captured — remove sheet'; this.resetTiming();
  }
  failed(now: number) {
    this.candidate = undefined; this.state = this.captured ? 'WAITING_FOR_REMOVAL' : 'DETECTING';
    this.message = this.captured ? 'Captured — remove sheet' : 'Adjust sheet and try again'; this.retryAfter = now + 1500; this.resetTiming();
  }
}
