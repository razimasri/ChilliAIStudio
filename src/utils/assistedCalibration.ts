import { publicAsset } from './publicAsset';
import { TEMPLATE_WIDTH, TEMPLATE_HEIGHT } from './pageGeometry';
import { alignQuestionArea } from './calibrationPreview';
import { measureSelectedBox } from './calibrationSelection';
export type Area = { x1: number; y1: number; x2: number; y2: number };
export type TemplateKind = 'igcse' | 'ibdp';
export interface CalibrationSuggestion {
  kind: TemplateKind;
  /** Heuristic structural agreement, not a probability. */
  score: number;
  area: Area;
  candidates: Area[];
  diagnostics: {
    boxes: number;
    coverage: number;
    reference: number;
    milliseconds: number;
  };
}
interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
  angle: number;
  ink?: number;
}
interface Stripe {
  x: number;
  boxes: Box[];
}
interface Group {
  stripes: Stripe[];
  x: number;
  y: number;
  slope: number;
  pitch: number;
  coverage: number;
  rows: number;
  optionPitch: number;
}
interface Reference {
  points: { x: number; y: number; column: number }[];
  grid: {
    firstBox: number[];
    optionPitch: number;
    columnPitch: number;
    rowPitch: number;
  };
}
const median = (v: number[]) =>
  v.length ? [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)] : 0;
let manifest: Promise<any> | undefined;
export function preloadCalibrationReferences(): Promise<any> {
  if (!manifest) {
    const controller = new AbortController(),
      timer = setTimeout(() => controller.abort(), 300);
    manifest = fetch(publicAsset('calibration-templates/template-seeds.json'), {
      signal: controller.signal,
    })
      .then((response) => {
        if (!response.ok) throw Error('No references');
        return response.json();
      })
      .finally(() => clearTimeout(timer));
    void manifest.catch(() => {});
  }
  return manifest;
}
async function reference(kind: TemplateKind): Promise<Reference> {
  const spec = (await preloadCalibrationReferences()).templates[kind];
  if (spec.referenceInk.length < 30)
    throw Error('Insufficient structural reference');
  return { points: spec.referenceInk, grid: spec.grid };
}
function boxesIn(cv: any, gray: any): { boxes: Box[]; binary: any } {
  const binary = new cv.Mat(),
    contours = new cv.MatVector(),
    hierarchy = new cv.Mat();
  const boxes: Box[] = [];
  try {
    cv.adaptiveThreshold(
      gray,
      binary,
      255,
      cv.ADAPTIVE_THRESH_GAUSSIAN_C,
      cv.THRESH_BINARY_INV,
      31,
      10,
    );
    cv.findContours(
      binary,
      contours,
      hierarchy,
      cv.RETR_LIST,
      cv.CHAIN_APPROX_SIMPLE,
    );
    for (let i = 0; i < contours.size(); i++) {
      const c = contours.get(i);
      try {
        const b = cv.boundingRect(c),
          ratio = b.height / b.width;
        if (
          b.width < gray.cols * 0.009 ||
          b.width > gray.cols * 0.065 ||
          b.height < 2 ||
          b.height > gray.rows * 0.05 ||
          ratio < 0.12 ||
          ratio > 1.35 ||
          cv.contourArea(c) < b.width * b.height * 0.6
        )
          continue;
        const rotated = cv.minAreaRect(c);
        const angle = ((((rotated.angle + 45) % 90) + 90) % 90) - 45;
        if (Math.abs(angle) > 8) continue;
        boxes.push({ ...b, angle });
      } finally {
        c.delete();
      }
    }
    return { boxes, binary };
  } catch (error) {
    binary.delete();
    throw error;
  } finally {
    contours.delete();
    hierarchy.delete();
  }
}
function groupsFor(boxes: Box[], kind: TemplateKind): Group[] {
  const pool = boxes.filter((b) =>
    kind === 'igcse' ? b.height / b.width < 0.55 : b.height / b.width > 0.63,
  );
  if (pool.length < 65) return [];
  // Dominant repeated dimensions exclude text, administrative boxes and examples.
  const modes = new Map<string, Box[]>();
  for (const b of pool) {
    const key =
      Math.round(Math.log(b.width) * 5) +
      ',' +
      Math.round(Math.log(b.height) * 4);
    const v = modes.get(key) || [];
    v.push(b);
    modes.set(key, v);
  }
  const mode = [...modes.values()].sort((a, b) => b.length - a.length)[0];
  const w = median(mode.map((b) => b.width)),
    h = median(mode.map((b) => b.height));
  const candidates = pool
    .filter(
      (b) =>
        b.width > w * 0.75 &&
        b.width < w * 1.3 &&
        b.height > h * 0.6 &&
        b.height < h * 1.6,
    )
    .sort((a, b) => a.x + a.width / 2 - (b.x + b.width / 2));
  const stripes: Stripe[] = [];
  for (const b of candidates) {
    const x = b.x + b.width / 2;
    let stripe = stripes.find((s) => Math.abs(s.x - x) < w * 0.35);
    if (!stripe) {
      stripe = { x, boxes: [] };
      stripes.push(stripe);
    }
    stripe.boxes.push(b);
    stripe.x = median(stripe.boxes.map((b) => b.x + b.width / 2));
  }
  for (const stripe of stripes) {
    const unique: Box[] = [];
    for (const b of stripe.boxes.sort(
      (a, b) => a.y - b.y || b.width - a.width,
    )) {
      const y = b.y + b.height / 2;
      if (
        !unique.some(
          (a) => Math.abs(a.y + a.height / 2 - y) < Math.max(2, h * 0.35),
        )
      )
        unique.push(b);
    }
    stripe.boxes = unique;
  }
  const dense = stripes.filter(
    (s) => s.boxes.length >= (kind === 'igcse' ? 12 : 7),
  );
  const groups: Group[] = [];
  for (let i = 0; i + 3 < dense.length; i++) {
    const four = dense.slice(i, i + 4),
      gaps = four.slice(1).map((s, j) => s.x - four[j].x),
      optionPitch = median(gaps);
    if (
      gaps.some((g) => Math.abs(g - optionPitch) > optionPitch * 0.16) ||
      optionPitch / w < (kind === 'igcse' ? 1.8 : 1) ||
      optionPitch / w > (kind === 'igcse' ? 3.7 : 1.65)
    )
      continue;
    const diffs = four
      .flatMap((s) =>
        s.boxes
          .slice(1)
          .map(
            (b, j) =>
              b.y + b.height / 2 - (s.boxes[j].y + s.boxes[j].height / 2),
          ),
      )
      .filter((d) => d > h * 0.8);
    const pitch = median(diffs);
    if (
      pitch / h < (kind === 'igcse' ? 3 : 1) ||
      pitch / h > (kind === 'igcse' ? 11 : 1.7)
    )
      continue;
    for (const rows of kind === 'igcse' ? [20] : [14, 12]) {
      let best: { y: number; hits: number } | undefined;
      for (const b of four.flatMap((s) => s.boxes)) {
        const y = b.y + b.height / 2;
        const hits = four.reduce(
          (n, s) =>
            n +
            s.boxes.filter((b) => {
              const r = Math.round((b.y + b.height / 2 - y) / pitch);
              return (
                r >= 0 &&
                r < rows &&
                Math.abs(b.y + b.height / 2 - y - r * pitch) < pitch * 0.22
              );
            }).length,
          0,
        );
        if (!best || hits > best.hits) best = { y, hits };
      }
      if (!best || best.hits / (rows * 4) < 0.76) continue;
      let origin = best.y,
        refinedPitch = pitch;
      const samples = four
        .flatMap((s) =>
          s.boxes.map((b) => ({
            r: Math.round((b.y + b.height / 2 - origin) / pitch),
            y: b.y + b.height / 2,
          })),
        )
        .filter(
          (p) =>
            p.r >= 0 &&
            p.r < rows &&
            Math.abs(p.y - origin - p.r * pitch) < pitch * 0.38,
        );
      const mr = samples.reduce((n, p) => n + p.r, 0) / samples.length,
        my = samples.reduce((n, p) => n + p.y, 0) / samples.length;
      const variance = samples.reduce((n, p) => n + (p.r - mr) ** 2, 0);
      if (variance) {
        refinedPitch =
          samples.reduce((n, p) => n + (p.r - mr) * (p.y - my), 0) / variance;
        origin = my - mr * refinedPitch;
      }
      if (
        [-1, rows].some(
          (r) =>
            four.filter((s) =>
              s.boxes.some(
                (b) =>
                  Math.abs(b.y + b.height / 2 - origin - r * refinedPitch) <
                  refinedPitch * 0.25,
              ),
            ).length >= 2,
        )
      )
        continue;
      const selected = four.map((s) => ({
        ...s,
        boxes: s.boxes.filter((b) => {
          const r = Math.round((b.y + b.height / 2 - origin) / refinedPitch);
          return (
            r >= 0 &&
            r < rows &&
            Math.abs(b.y + b.height / 2 - origin - r * refinedPitch) <
              refinedPitch * 0.22
          );
        }),
      }));
      const coverage =
        selected.reduce((n, s) => n + s.boxes.length, 0) / (rows * 4);
      if (coverage < 0.76 || selected.some((s) => s.boxes.length < rows * 0.6))
        continue;
      if (
        ![0, rows - 1].every((r) =>
          selected.some((s) =>
            s.boxes.some(
              (b) =>
                Math.abs(b.y + b.height / 2 - origin - r * refinedPitch) <
                refinedPitch * 0.22,
            ),
          ),
        )
      )
        continue;
      const first = selected[0].boxes,
        mx = first.reduce((n, b) => n + b.x + b.width / 2, 0) / first.length,
        cy = first.reduce((n, b) => n + b.y + b.height / 2, 0) / first.length;
      const yy = first.reduce((n, b) => n + (b.y + b.height / 2 - cy) ** 2, 0);
      const slope = yy
        ? first.reduce(
            (n, b) => n + (b.y + b.height / 2 - cy) * (b.x + b.width / 2 - mx),
            0,
          ) / yy
        : 0;
      groups.push({
        stripes: selected,
        x: mx + slope * (origin - cy),
        y: origin,
        slope,
        pitch: refinedPitch,
        coverage,
        rows,
        optionPitch,
      });
    }
  }
  return groups;
}
function layouts(groups: Group[], kind: TemplateKind): Group[][] {
  const ordered = [...groups].sort((a, b) => a.x - b.x),
    n = kind === 'igcse' ? 2 : 3,
    result: Group[][] = [];
  for (let i = 0; i < ordered.length; i++) {
    const first = ordered[i];
    if (first.rows !== (kind === 'igcse' ? 20 : 14)) continue;
    for (let j = i + 1; j < ordered.length; j++) {
      const second = ordered[j],
        stride = (second.x - first.x) / first.optionPitch;
      if (stride < 4.9 || stride > 6.8 || second.rows !== first.rows) continue;
      const match = (g: Group) =>
        Math.abs(g.pitch - first.pitch) < first.pitch * 0.08 &&
        Math.abs(g.optionPitch - first.optionPitch) <
          first.optionPitch * 0.08 &&
        Math.abs(g.y - first.y) < first.pitch * 0.3;
      if (!match(second)) continue;
      if (n === 2) result.push([first, second]);
      else
        for (const third of ordered.slice(j + 1))
          if (
            third.rows === 12 &&
            match(third) &&
            Math.abs(third.x - second.x - (second.x - first.x)) <
              first.optionPitch * 0.45
          )
            result.push([first, second, third]);
    }
  }
  return result;
}
function referenceScore(binary: any, groups: Group[], ref: Reference): number {
  const pixels = binary.data,
    cols = binary.cols,
    rows = binary.rows;
  return Math.min(
    ...groups.map((g, column) => {
      const points = ref.points
        .filter((p) => p.column === column)
        .map((point) => {
          const y =
            g.y +
            ((point.y - ref.grid.firstBox[1]) * g.pitch) / ref.grid.rowPitch;
          return {
            x:
              g.x +
              g.slope * (y - g.y) +
              ((point.x -
                ref.grid.firstBox[0] -
                column * ref.grid.columnPitch) *
                g.optionPitch) /
                ref.grid.optionPitch,
            y,
          };
        });
      let best = 0;
      // Printed label position can vary slightly within the measured grid. Search
      // only the masked ink; blank pixels never contribute a matching score.
      const dxMax = Math.ceil(g.optionPitch * 0.18),
        dyMax = Math.ceil(g.pitch * 0.13);
      for (let oy = -dyMax; oy <= dyMax; oy += 2)
        for (let ox = -dxMax; ox <= dxMax; ox += 2) {
          let hits = 0;
          const halfBox = median(g.stripes[0].boxes.map((b) => b.width)) / 2;
          for (const point of points) {
            const x = Math.round(point.x + ox),
              y = Math.round(point.y + oy);
            let hit = false;
            const leftLimit = g.x + g.slope * (y - g.y) - halfBox - 3;
            for (let dy = -2; dy <= 2 && !hit; dy++)
              for (let dx = -2; dx <= 2; dx++)
                if (
                  x + dx >= 0 &&
                  x + dx < leftLimit &&
                  y + dy >= 0 &&
                  x + dx < cols &&
                  y + dy < rows &&
                  pixels[(y + dy) * cols + x + dx]
                ) {
                  hit = true;
                  break;
                }
            if (hit) hits++;
          }
          best = Math.max(best, hits / Math.max(1, points.length));
        }
      return best;
    }),
  );
}
/** Admit only an unambiguous structural match; these scores are not probabilities. */
export function chooseCalibrationMatch<
  T extends { kind: TemplateKind; score: number },
>(matches: T[]): T | undefined {
  const ranked = matches
    .filter((m) => m.score >= 0.6)
    .sort((a, b) => b.score - a.score);
  if (
    !ranked.length ||
    ranked.some((m) => m.kind !== ranked[0].kind) ||
    (ranked[1] && ranked[0].score - ranked[1].score < 0.12)
  )
    return;
  return ranked[0];
}
/** Calibration assistance only. No marking, registration or column-calibration parameters are changed here. */
export async function suggestCalibration(
  cv: any,
  image: any,
): Promise<CalibrationSuggestion | undefined> {
  const started = performance.now(),
    gray = new cv.Mat();
  let binary: any, normalized: any, affine: any;
  try {
    if (image.channels() === 1) image.copyTo(gray);
    else cv.cvtColor(image, gray, cv.COLOR_RGBA2GRAY);
    const first = boxesIn(cv, gray);
    binary = first.binary;
    let boxes = first.boxes;
    const angles = boxes
      .filter((b) => b.width > b.height * 1.5 || b.width > gray.cols * 0.025)
      .map((b) => b.angle);
    const estimatedAngle = median(angles),
      angle = Math.abs(estimatedAngle) > 0.3 ? estimatedAngle : 0;
    normalized = gray;
    if (Math.abs(angle) > 0.3) {
      affine = cv.getRotationMatrix2D(
        new cv.Point(gray.cols / 2, gray.rows / 2),
        angle,
        1,
      );
      normalized = new cv.Mat();
      cv.warpAffine(
        gray,
        normalized,
        affine,
        new cv.Size(gray.cols, gray.rows),
        cv.INTER_LINEAR,
        cv.BORDER_CONSTANT,
        new cv.Scalar(255),
      );
      binary.delete();
      const detected = boxesIn(cv, normalized);
      binary = detected.binary;
      boxes = detected.boxes;
    }
    const hypotheses: { kind: TemplateKind; groups: Group[]; score: number }[] =
      [];
    for (const kind of ['igcse', 'ibdp'] as const)
      for (const groups of layouts(groupsFor(boxes, kind), kind)) {
        const ref = await reference(kind),
          score = referenceScore(binary, groups, ref);
        if (score >= 0.6) hypotheses.push({ kind, groups, score });
      }
    const winner = chooseCalibrationMatch(hypotheses);
    if (!winner) return;
    const groups = winner.groups,
      all = groups.flatMap((g) => g.stripes.flatMap((s) => s.boxes));
    const w = median(all.map((b) => b.width)),
      h = median(all.map((b) => b.height)),
      pitch = median(groups.map((g) => g.pitch));
    const radians = (angle * Math.PI) / 180,
      c = Math.cos(radians),
      s = Math.sin(radians);
    const map = (x: number, y: number) => ({
      x:
        ((c * (x - gray.cols / 2) - s * (y - gray.rows / 2) + gray.cols / 2) *
          TEMPLATE_WIDTH) /
        gray.cols,
      y:
        ((s * (x - gray.cols / 2) + c * (y - gray.rows / 2) + gray.rows / 2) *
          TEMPLATE_HEIGHT) /
        gray.rows,
    });
    const area = (x1: number, y1: number, x2: number, y2: number): Area => {
      const points = [
        [x1, y1],
        [x2, y1],
        [x2, y2],
        [x1, y2],
      ].map(([x, y]) => map(x, y));
      return {
        x1: Math.max(0, Math.floor(Math.min(...points.map((p) => p.x)))),
        y1: Math.max(0, Math.floor(Math.min(...points.map((p) => p.y)))),
        x2: Math.min(
          TEMPLATE_WIDTH,
          Math.ceil(Math.max(...points.map((p) => p.x))),
        ),
        y2: Math.min(
          TEMPLATE_HEIGHT,
          Math.ceil(Math.max(...points.map((p) => p.y))),
        ),
      };
    };
    for (const b of all) {
      const ring: number[] = [];
      for (
        let y = Math.max(0, b.y - 2);
        y < Math.min(normalized.rows, b.y + b.height + 2);
        y++
      )
        for (
          let x = Math.max(0, b.x - 2);
          x < Math.min(normalized.cols, b.x + b.width + 2);
          x++
        )
          if (x < b.x || y < b.y || x >= b.x + b.width || y >= b.y + b.height)
            ring.push(normalized.data[y * normalized.cols + x]);
      const paper = median(ring);
      let ink = 0,
        dark = 0,
        count = 0;
      for (
        let y = Math.ceil(b.y + b.height * 0.25);
        y < b.y + b.height * 0.75;
        y++
      )
        for (
          let x = Math.ceil(b.x + b.width * 0.25);
          x < b.x + b.width * 0.75;
          x++
        ) {
          count++;
          if (binary.data[y * binary.cols + x]) ink++;
          if (normalized.data[y * normalized.cols + x] < paper * 0.7) dark++;
        }
      // Adaptive thresholding alone can turn the centre of a solid black fill
      // into local background. Raw contrast against the surrounding paper vetoes it.
      b.ink = paper < 80 ? 1 : Math.max(ink, dark) / Math.max(1, count);
    }
    const candidates = all
      .filter((b) => b.ink! < (winner.kind === 'ibdp' ? 0.4 : 0.18))
      .sort((a, b) => a.ink! - b.ink! || a.y - b.y || a.x - b.x)
      .slice(0, 12)
      .map((b) =>
        area(b.x - 1, b.y - 1, b.x + b.width + 1, b.y + b.height + 1),
      );
    return {
      kind: winner.kind,
      score: winner.score,
      area: area(
        Math.min(
          ...all.map((b) => b.x),
          ...groups.map(
            (g) =>
              Math.min(g.x, g.x + g.slope * (g.rows - 1) * g.pitch) - w / 2,
          ),
        ) - 3,
        Math.min(...groups.map((g) => g.y)) -
          h / 2 -
          (winner.kind === 'igcse' ? pitch * 0.65 : 3),
        Math.max(
          ...all.map((b) => b.x + b.width),
          ...groups.map(
            (g) =>
              Math.max(g.x, g.x + g.slope * (g.rows - 1) * g.pitch) +
              3 * g.optionPitch +
              w / 2,
          ),
        ) + 3,
        Math.max(...groups.map((g) => g.y + (g.rows - 1) * g.pitch)) +
          h / 2 +
          3,
      ),
      candidates,
      diagnostics: {
        boxes: all.length,
        coverage: median(groups.map((g) => g.coverage)),
        reference: winner.score,
        milliseconds: performance.now() - started,
      },
    };
  } catch {
    return;
  } finally {
    binary?.delete();
    affine?.delete();
    if (normalized && normalized !== gray) normalized.delete();
    gray.delete();
  }
}
/** Independently validate a suggested empty box using the unchanged native measurement routine. */
export function suggestEmptyBox(
  cv: any,
  image: any,
  suggestion: CalibrationSuggestion,
  angle: number,
): Area | undefined {
  for (const candidate of suggestion.candidates) {
    const area = alignQuestionArea(candidate, angle);
    try {
      const box = measureSelectedBox(
        cv,
        image,
        area.x1,
        area.y1,
        area.x2,
        area.y2,
      );
      const width = area.x2 - area.x1,
        height = area.y2 - area.y1;
      let cavity = 0;
      for (let i = 0; i < box.inner.length; i++) {
        const a = box.inner[i],
          b = box.inner[(i + 1) % box.inner.length];
        cavity += a.x * b.y - a.y * b.x;
      }
      if (
        box.w < width * 0.65 ||
        box.w > width * 1.3 ||
        box.h < height * 0.5 ||
        box.h > height * 1.3 ||
        Math.abs(cavity) <= 0
      )
        continue;
      const x = box.x ?? area.x1,
        y = box.y ?? area.y1;
      return { x1: x - 3, y1: y - 3, x2: x + box.w + 3, y2: y + box.h + 3 };
    } catch {
      /* A measured failure simply leaves manual selection available. */
    }
  }
}
