/// <reference lib="webworker" />
import {
  suggestCalibration,
  suggestEmptyBox,
  preloadCalibrationReferences,
  type CalibrationSuggestion,
} from './assistedCalibration';
import type { CalibrationParams } from '../types';
import { measureSelectedBox } from './calibrationSelection';
import { getCV } from './cvLoader';
import {
  renderToCanonicalMat,
  renderScanMat,
  rotation,
  decodeCVError,
} from './omrEngine';
import { imageUrl, canvasBlob, releaseAllImages } from './imageStore';
import { createRasterCanvas, drawMat, rasterContext } from './rasterIO';
import {
  CALIBRATION_PREVIEW_EDGE,
  CALIBRATION_PREVIEW_WIDTH,
} from './calibrationPreview';
let alignedImage: any;
self.onmessage = async (
  event: MessageEvent<{
    mode?: 'contour' | 'page' | 'skip';
    action?: 'warm' | 'assist';
    suggestion?: CalibrationSuggestion;
    input?: Blob;
    preview?: Blob;
    params?: CalibrationParams;
    area?: { x1: number; y1: number; x2: number; y2: number };
  }>,
) => {
  let cv: any, rotated: any;
  const full = createRasterCanvas(),
    preview = createRasterCanvas();
  try {
    self.postMessage({
      type: 'progress',
      message: 'Loading the calibration engine…',
    });
    if (event.data.action === 'warm')
      void preloadCalibrationReferences().catch(() => {});
    cv = await getCV();
    if (event.data.action === 'warm') {
      self.postMessage({ type: 'ready' });
      return;
    }
    if (event.data.action === 'assist') {
      let small: any;
      try {
        if (event.data.preview) {
          small = await renderScanMat(cv, imageUrl(event.data.preview));
          self.postMessage({
            type: 'ready',
            suggestion: await suggestCalibration(cv, small),
          });
        } else self.postMessage({ type: 'ready' });
      } finally {
        small?.delete();
      }
      return;
    }
    if (event.data.params && event.data.area) {
      const params = event.data.params,
        area = event.data.area;
      if (event.data.input) {
        const decoded = await renderScanMat(cv, imageUrl(event.data.input));
        alignedImage?.delete();
        alignedImage = decoded;
      }
      if (!alignedImage) throw new Error('The calibration image is not ready.');
      const box = measureSelectedBox(
        cv,
        alignedImage,
        area.x1,
        area.y1,
        area.x2,
        area.y2,
      );
      self.postMessage({ type: 'ready', box });
      return;
    }
    const suggestion = event.data.suggestion;
    self.postMessage({
      type: 'progress',
      message: 'Aligning the full-resolution page…',
    });
    alignedImage?.delete();
    alignedImage = undefined;
    if (!event.data.input) throw new Error('No calibration page supplied.');
    const raw = await renderToCanonicalMat(cv, imageUrl(event.data.input));
    let result: ReturnType<typeof rotation>;
    try {
      result = rotation(cv, raw, {
        pageBoundary: event.data.mode === 'page',
        skip: event.data.mode === 'skip',
      });
      rotated = result.rotated;
    } finally {
      raw.delete();
    }
    alignedImage = rotated;
    rotated = undefined;
    const emptyBox = suggestion
      ? suggestEmptyBox(cv, alignedImage, suggestion, result.angle)
      : undefined;
    drawMat(cv, full, alignedImage);
    preview.width = CALIBRATION_PREVIEW_WIDTH;
    preview.height = CALIBRATION_PREVIEW_EDGE;
    rasterContext(preview).drawImage(full, 0, 0, preview.width, preview.height);
    const [image, thumbnail] = await Promise.all([
      canvasBlob(full),
      canvasBlob(preview),
    ]);
    self.postMessage({
      type: 'ready',
      image,
      thumbnail,
      rect: result.rect,
      angle: result.angle,
      suggestion,
      emptyBox,
    });
  } catch (error) {
    self.postMessage({ type: 'error', message: decodeCVError(cv, error) });
  } finally {
    rotated?.delete();
    full.width = full.height = preview.width = preview.height = 0;
    releaseAllImages();
  }
};
