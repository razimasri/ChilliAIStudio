import { whitenPaper } from './lighting';
import { scenePixels, uprightPage } from './autoCapture';
import type { SceneFrame } from './autoCapture';
import { getCV } from '../cvLoader';
import { canvasBlob } from '../imageStore';
import { createRasterCanvas, drawMat, rasterContext, readRaster } from '../rasterIO';
import { TEMPLATE_WIDTH, TEMPLATE_HEIGHT } from '../pageGeometry';
import { Corners, orderedCorners, pageSize, quadArea, validateCorners } from './geometry';
export interface ScanPreview {
  preview: Blob;
  corners: Corners;
  rotation: number;
  warnings: string[];
  error?: string;
}
export interface CapturedPage { image: Blob; thumbnail: Blob; warnings: string[] }
export interface PreparedPhoto extends ScanPreview { original: Blob; width: number; height: number; needsCorners: boolean }
export type ScanRequest = { type: 'prepare'; input: Blob } | { type: 'capture'; input: Blob; upright?: boolean } | { type: 'inspect'; frame: ImageData } | { type: 'preview' | 'export'; corners: Corners; rotation: number };
const DEFAULT_CORNERS: Corners = [{ x: .06, y: .06 }, { x: .94, y: .06 }, { x: .94, y: .94 }, { x: .06, y: .94 }];

/** Separate camera-only preprocessing; no changes to answer interpretation. */
export class CameraProcessor {
  private cv: any;
  private image: any;
  private width = 0;
  private height = 0;
  dispose() { this.image?.delete(); this.image = undefined; }
  private async encode(mat: any): Promise<Blob> {
    const canvas = createRasterCanvas();
    try { drawMat(this.cv, canvas, mat); return await canvasBlob(canvas); }
    finally { canvas.width = canvas.height = 0; }
  }
  private detect(small: any): Corners | undefined {
    const cv = this.cv, gray = new cv.Mat(), smooth = new cv.Mat(), edges = new cv.Mat(), light = new cv.Mat();
    const kernel = cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(3, 3));
    let best: Corners | undefined, bestArea = .10;
    try {
      cv.cvtColor(small, gray, cv.COLOR_RGBA2GRAY);
      cv.GaussianBlur(gray, smooth, new cv.Size(5, 5), 0);
      cv.Canny(smooth, edges, 30, 110);
      cv.morphologyEx(edges, edges, cv.MORPH_CLOSE, kernel);
      cv.threshold(smooth, light, 0, 255, cv.THRESH_BINARY | cv.THRESH_OTSU);
      const sample = (x: number, y: number) => {
        let sum = 0;
        for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
          const px = Math.max(0, Math.min(small.cols - 1, Math.round(x) + dx));
          const py = Math.max(0, Math.min(small.rows - 1, Math.round(y) + dy));
          sum += gray.data[py * small.cols + px];
        }
        return sum / 25;
      };
      for (const mask of [edges, light]) {
        const contours = new cv.MatVector(), hierarchy = new cv.Mat();
        try {
          cv.findContours(mask, contours, hierarchy, cv.RETR_LIST, cv.CHAIN_APPROX_SIMPLE);
          for (let i = 0; i < contours.size(); i++) {
            const contour = contours.get(i), approx = new cv.Mat();
            try {
              if (cv.contourArea(contour) < bestArea * small.cols * small.rows) continue;
              for (const epsilon of [.012, .02, .035]) {
                cv.approxPolyDP(contour, approx, epsilon * cv.arcLength(contour, true), true);
                if (approx.rows !== 4 || !cv.isContourConvex(approx)) continue;
                const points = Array.from({ length: 4 }, (_, j) => ({ x: approx.data32S[j * 2] / (small.cols - 1), y: approx.data32S[j * 2 + 1] / (small.rows - 1) }));
                const corners = orderedCorners(points);
                // Never label a crop through the sheet as a complete detected page.
                if (corners.some(p => p.x < .008 || p.y < .008 || p.x > .992 || p.y > .992)) continue;
                const size = pageSize(corners, small.cols, small.rows);
                if (Math.min(size.width, size.height) / Math.max(size.width, size.height) < .40) continue;
                const center = corners.reduce((sum, p) => ({ x: sum.x + p.x / 4, y: sum.y + p.y / 4 }), { x: 0, y: 0 });
                // Sample along each side, not only its midpoint. Printed lines,
                // fingers and page shadows must not decide the whole boundary.
                let contrasted = 0;
                for (let side = 0; side < 4; side++) {
                  const a = corners[side], b = corners[(side + 1) % 4];
                  let supported = 0;
                  for (const t of [.18, .34, .5, .66, .82]) {
                    const mx = (a.x + (b.x - a.x) * t) * (small.cols - 1);
                    const my = (a.y + (b.y - a.y) * t) * (small.rows - 1);
                    const dx = center.x * (small.cols - 1) - mx, dy = center.y * (small.rows - 1) - my;
                    const length = Math.hypot(dx, dy), offset = Math.max(4, Math.max(small.cols, small.rows) * .012);
                    const ox = dx / length * offset, oy = dy / length * offset;
                    if (sample(mx + ox, my + oy) - sample(mx - ox, my - oy) > 8) supported++;
                  }
                  if (supported >= 3) contrasted++;
                }
                // A table printed on white paper has white on both sides of its
                // boundary. Requiring paper/desk contrast rejects these false pages.
                if (contrasted < 3) continue;
                const area = quadArea(corners);
                if (area > bestArea) { bestArea = area; best = corners; }
              }
            } finally { contour.delete(); approx.delete(); }
          }
        } finally { contours.delete(); hierarchy.delete(); }
      }
      return best;
    } finally { gray.delete(); smooth.delete(); edges.delete(); light.delete(); kernel.delete(); }
  }
  /** Document-interior metrics at a fixed scale. Page edges cannot make an
   * empty or out-of-focus sheet appear sharp. Only small preview Mats are used. */
  private quality(image: any, corners: Corners): NonNullable<SceneFrame['quality']> {
    const cv = this.cv, gray = new cv.Mat(), document = new cv.Mat(), denoised = new cv.Mat(), lap = new cv.Mat(), mean = new cv.Mat(), std = new cv.Mat();
    const distance = (a: number, b: number) => Math.hypot((corners[a].x-corners[b].x)*image.cols, (corners[a].y-corners[b].y)*image.rows);
    const top=distance(0,1), bottom=distance(3,2), left=distance(0,3), right=distance(1,2);
    const w=(top+bottom)/2, h=(left+right)/2, factor=480/Math.max(w,h);
    const width=Math.max(48,Math.round(w*factor)), height=Math.max(48,Math.round(h*factor));
    const source=cv.matFromArray(4,1,cv.CV_32FC2,corners.flatMap(p=>[p.x*(image.cols-1),p.y*(image.rows-1)]));
    const destination=cv.matFromArray(4,1,cv.CV_32FC2,[0,0,width-1,0,width-1,height-1,0,height-1]);
    let matrix: any, interior: any;
    try {
      cv.cvtColor(image,gray,cv.COLOR_RGBA2GRAY);
      matrix=cv.getPerspectiveTransform(source,destination);
      cv.warpPerspective(gray,document,matrix,new cv.Size(width,height),cv.INTER_LINEAR,cv.BORDER_REPLICATE);
      const insetX=Math.max(3,Math.round(width*.04)), insetY=Math.max(3,Math.round(height*.04));
      interior=document.roi(new cv.Rect(insetX,insetY,width-insetX*2,height-insetY*2));
      // A noisy video frame must not pass simply because sensor grain has
      // strong pixel-to-pixel edges. This smooths analysis only, not the scan.
      cv.GaussianBlur(interior,denoised,new cv.Size(3,3),0);
      cv.Laplacian(denoised,lap,cv.CV_64F);
      cv.meanStdDev(lap,mean,std);
      const bins=new Uint32Array(256);let count=0,dark=0;
      for(let y=0;y<interior.rows;y++) {
        for(let x=0;x<interior.cols;x++){
          const value=document.data[(y+insetY)*width+x+insetX];bins[value]++;count++;if(value<45)dark++;
        }
      }
      const percentile=(p:number)=>{let cumulative=0;for(let value=0;value<256;value++){cumulative+=bins[value];if(cumulative>=count*p)return value;}return 255;};
      return {sharpness:std.data64F[0]**2,brightness:percentile(.75),contrast:percentile(.9)-percentile(.1),darkFraction:dark/Math.max(1,count),
        perspective:Math.min(top/bottom,bottom/top,left/right,right/left)};
    } finally { interior?.delete();matrix?.delete();source.delete();destination.delete();gray.delete();document.delete();denoised.delete();lap.delete();mean.delete();std.delete(); }
  }
  async prepare(input: Blob): Promise<PreparedPhoto> {
    this.dispose();
    this.cv = await getCV();
    const cv = this.cv;
    const url = URL.createObjectURL(input);
    const canvas = createRasterCanvas();
    const small = new cv.Mat();
    try {
      let decoded;
      try { decoded = await readRaster(url); }
      catch { throw new Error('This photograph could not be opened. Try the camera again or choose a JPEG/PNG image instead.'); }
      try {
        // Bound retained pixels on high-megapixel phones; never enlarge the source.
        const scale = Math.min(1, 5000 / Math.max(decoded.width, decoded.height), Math.sqrt(16_000_000 / (decoded.width * decoded.height)));
        this.width = canvas.width = Math.round(decoded.width * scale);
        this.height = canvas.height = Math.round(decoded.height * scale);
        rasterContext(canvas).drawImage(decoded.image, 0, 0, this.width, this.height);
        this.image = cv.matFromImageData(rasterContext(canvas).getImageData(0, 0, this.width, this.height));
      } finally { decoded.release(); }
      const factor = Math.min(1, 1200 / Math.max(this.width, this.height));
      cv.resize(this.image, small, new cv.Size(Math.round(this.width * factor), Math.round(this.height * factor)), 0, 0, cv.INTER_AREA);
      const original = await this.encode(small);
      const candidate = this.detect(small);
      // Live guidance can outline distant sheets before they are large enough
      // to accept. Manual preparation retains its existing editable-corner path.
      const detected = candidate && quadArea(candidate) >= .12 ? candidate : undefined;
      const corners = detected || DEFAULT_CORNERS.map(p => ({ ...p })) as Corners;
      const size = pageSize(corners, this.width, this.height);
      const rotation = size.width > size.height ? 1 : 0;
      const result = await this.preview(corners, rotation);
      return { ...result, original, needsCorners: !detected, width: small.cols, height: small.rows,
        error: detected ? result.error : 'No complete page boundary detected. Keep the entire sheet visible on a contrasting surface, or adjust all four corners.' };
    } finally { URL.revokeObjectURL(url); canvas.width = canvas.height = 0; small.delete(); }
  }
  private warp(corners: Corners, rotation: number, edge?: number): any {
    if (!this.image) throw new Error('Choose a photograph first.');
    validateCorners(corners);
    if (!Number.isInteger(rotation) || rotation < 0 || rotation > 3) throw new Error('Choose a quarter-turn page rotation.');
    const cv = this.cv;
    // The sheet is portrait even when perspective foreshortens its projected height.
    // Corner order determines orientation; projected aspect must not constrain it.
    const nativeWidth = TEMPLATE_WIDTH;
    const nativeHeight = TEMPLATE_HEIGHT;
    const scale = edge ? edge / Math.max(nativeWidth, nativeHeight) : 1;
    const width = Math.round(nativeWidth * scale), height = Math.round(nativeHeight * scale);
    const points = corners.map((_, i) => corners[(i + rotation) % 4]);
    const source = cv.matFromArray(4, 1, cv.CV_32FC2, points.flatMap(p => [p.x * (this.width - 1), p.y * (this.height - 1)]));
    const destination = cv.matFromArray(4, 1, cv.CV_32FC2, [0, 0, width - 1, 0, width - 1, height - 1, 0, height - 1]);
    let matrix: any;
    const output = new cv.Mat();
    try {
      matrix = cv.getPerspectiveTransform(source, destination);
      cv.warpPerspective(this.image, output, matrix, new cv.Size(width, height), cv.INTER_LINEAR, cv.BORDER_CONSTANT, new cv.Scalar(255, 255, 255, 255));
      return output;
    } catch { output.delete(); throw new Error('Perspective correction failed. Adjust the corners or retake the photograph.'); }
    finally { source.delete(); destination.delete(); matrix?.delete(); }
  }
  async preview(corners: Corners, rotation: number): Promise<ScanPreview> {
    const corrected = this.warp(corners, rotation, 1200);
    const cv = this.cv;
    try {
      const size = pageSize(corners, this.width, this.height);
      const short = Math.min(size.width, size.height), long = Math.max(size.width, size.height);
      const quality = this.quality(corrected, [{x:0,y:0},{x:1,y:0},{x:1,y:1},{x:0,y:1}]);
      const sharpness = quality.sharpness;
      const warnings: string[] = [];
      let error: string | undefined;
      if (short < 1100 || long < 1550) error = 'The page has too little detail for reliable marking. Move closer and use the original full-resolution photograph.';
      else if (short < 1700) warnings.push('Page resolution is limited. A closer, sharper photograph may improve recognition.');
      if (sharpness < 25) error = 'The page appears blurry or has too little detail. Retake it with the camera steady and the answer boxes in focus.';
      else if (sharpness < 60) warnings.push('The page may be soft. Check the answer boxes carefully before continuing.');
      if (corners.some(p => p.x < .008 || p.y < .008 || p.x > .992 || p.y > .992))
        warnings.push('The page is close to the photograph edge. Confirm no part of the sheet is missing.');
      whitenPaper(cv, corrected);
      return { preview: await this.encode(corrected), corners, rotation, warnings, error };
    } finally { corrected.delete(); }
  }
  /** Preview-sized frame only; shares the existing detector and retains no Mat. */
  async inspect(frame: ImageData): Promise<SceneFrame> {
    this.cv = await getCV();
    const small = this.cv.matFromImageData(frame);
    try {
      const corners=this.detect(small);
      return { width:frame.width,height:frame.height,corners,pixels:scenePixels(frame),quality:corners?this.quality(small,corners):undefined };
    }
    finally { small.delete(); }
  }
  /** Batch capture reuses detection and quality checks, without accepting default corners. */
  async capture(input: Blob, upright = false): Promise<CapturedPage> {
    try {
      const prepared = await this.prepare(input);
      if (upright && !uprightPage(prepared.corners, this.width, this.height)) throw new Error('Position sheet upright');
      if (prepared.needsCorners)
        throw new Error('No complete page boundary detected. Keep all four corners visible on a contrasting surface and capture again. Earlier sheets are unchanged.');
      if (prepared.error) throw new Error(prepared.error);
      const detail=pageSize(prepared.corners,this.width,this.height);
      if(Math.min(detail.width,detail.height)<1600 || Math.max(detail.width,detail.height)<2200)
        throw new Error('The detected page has too little native detail. Move closer or choose a full-resolution photograph. Enlarging the capture cannot recover the answer marks.');
      const full = this.warp(prepared.corners, prepared.rotation);
      let image: Blob;
      try { whitenPaper(this.cv, full); image = await this.encode(full); } finally { full.delete(); }
      const small = this.warp(prepared.corners, prepared.rotation, 240);
      try { whitenPaper(this.cv, small); return { image, thumbnail: await this.encode(small), warnings: prepared.warnings }; }
      finally { small.delete(); }
    } finally { this.dispose(); }
  }
  async export(corners: Corners, rotation: number): Promise<Blob> {
    // Validate the same geometry/quality at confirmation; never silently export stale corners.
    const preview = await this.preview(corners, rotation);
    if (preview.error) throw new Error(preview.error);
    const corrected = this.warp(corners, rotation);
    try { whitenPaper(this.cv, corrected); return await this.encode(corrected); } finally { corrected.delete(); }
  }
}
