# Assisted calibration — v2.7 Birdseye

Familiar Cambridge IGCSE and IBDP structures can prefill the existing answer-grid selection. An independently validated empty-box suggestion is applied only when the teacher opens that stage. Neither stage advances automatically. Drawing or clearing a selection takes precedence permanently for that calibration generation. Page, rotation and alignment-mode changes invalidate old work.

## Fast preview path

The existing calibration worker starts warming while the quick page preview renders. It also prefetches one small static fingerprint JSON, with a bounded fetch and quiet manual fallback if unavailable. Structural analysis uses the existing 1200-pixel preview; there is no second PDF render, main-thread CV analysis, second calibration runtime or full-resolution image comparison. Native page preparation overlaps the early recognition work.

A separate upstream module checks repeated box dimensions, four options, row pitch, column pitch and the printed 20/20 or 14/14/12 column lengths. It fits observed geometry, permitting modest displacement and rotation, rather than applying fixed page coordinates. Multiple competing matches are rejected. The reference corroboration is deliberately coarse: 40 masked ink landmarks per format, checked with small positional tolerance. It does not match digit shapes, compare the whole page, or count white pixels as evidence. Its score is heuristic agreement, not a probability.

Question-area coordinates are proposed in the raw preview's canonical frame and go through the existing `alignQuestionArea()` conversion. Empty-box candidates are ranked by local occupancy, including raw contrast against surrounding paper so an adaptive threshold cannot mistake a solid black fill for background. Candidate dimensions are never used as calibration parameters: the unchanged native `measureSelectedBox()`/`set_box()` routines must accept the incoming page's real contour. A failed box suggestion leaves that stage manual.

The answer key, assessed question count, registration mode, marking thresholds, fill/ambiguity/scoring rules, contour measurement and column-calibration kernel are unchanged. No template data enters per-student marking. The app remains entirely client-side.

## Reference assets

The supplied 960×1368 structural PNGs are retained under `public/calibration-templates/`. Their masks are narrowed to the answer-grid row-label bands; header rectangles, school branding, candidate data, response interiors and white background cannot contribute. The supplied normalized question-area/column seeds remain reference metadata, not restrictive search boundaries.

`scripts/build-calibration-fingerprints.py` derives the compact landmark list from those reviewed masks (requires Pillow for regeneration, not for building/running the app). Runtime loads only `template-seeds.json` through `publicAsset()`, including on GitHub Pages. It does not decode the reference PNGs or masks during calibration. Annotated student photos are not bundled.

## Validation and limits

Measured in Chromium on the development machine; these are not physical-phone timings. The interface remains interactive throughout. Worker warming starts before the preview; recognition is skipped altogether if a manual question selection has already begun, and an in-flight result cannot replace a teacher decision.

| Check | Result |
| --- | --- |
| All 14 IGCSE pages | 12 correct classifications; pages 6 and 13 Unknown |
| All 11 IBDP pages | 11 correct classifications |
| Wrong board classifications | 0 of 25 |
| Native empty-box validation | 23 of 23 recognized pages |
| Grid placement, first page vs independent manual-region helper | Intersection over union: IGCSE 96.1%, IBDP 97.2% |
| Equivalent native manual/assisted regions, first page of each format | Identical measured boxes, responses and scores; assessed totals remain 27 and 30 |
| 22 transformed first-page variants | 18 correct; 4 Unknown; no wrong board |
| Four negative documents | All Unknown; no false positives in this finite set |
| Low-resolution detector, 25-page run | Median 36.2 ms; maximum 78.5 ms |
| Additional native empty-box validation | Median 4.0 ms; maximum 31.5 ms |
| Suggestion arrival after preview paint, UI runs | Approximately 100–132 ms |

Variants cover headers, displacement, scale, skew, dim lighting, reduced resolution, annotations, crossed columns, blank/heavily marked grids and simulated perspective correction. IGCSE at 88% scale, 3° skew and 65% resolution, plus the synthetic blank IBDP grid, stayed manual. This intentionally favors precision; it does not demonstrate robust recognition of every camera photograph.

The mobile UI checks pass for automatic suggestion and visible native empty-box selection, teacher clear, teacher drawing before warming completes (no recognition request), drawing while recognition is in flight, stale replies after an alignment-mode change and missing reference assets. Stages do not automatically advance. Pure authority tests also cover replacement/rotation generation invalidation and existing selections.

Commands passed:

```sh
npm run lint
npm run build
npm run test:assistance-authority
npm run test:assisted-calibration
npm run test:assisted-calibration-ui
npm run test:calibration-preview
npm run test:calibration-session
npm run test:geometry-consensus
npm run test:worker-policy
npm run test:camera-capture
npm run test:grading
npm run test:geometry
npm run test:calibration
npm run test:columns
npm run test:camera-detection
npm run test:camera-lighting
npm run test:camera-interface
npm run test:camera-layout
npm run test:github-pages
```

Browser checks used `CHROMIUM_PATH=/usr/bin/chromium`; the Python comparison in `test:calibration` used a temporary OpenCV/numpy installation through `PYTHONPATH`. No new production dependency was added. The GitHub Pages check builds under a project subpath and exercises real sample calibration, static references and workers. No existing regression failures were observed. Recognition, grading, geometry, registration, fill and column-kernel source files have no changes.

These samples are related to the supplied references, not independent external validation. Unknown is an expected, reversible manual path. This is not a universal form recognizer.

The current attachment contained the ZIP and specification. `Bill.webp` and `Charlie.webp` were mentioned but not attached; their exact annotated images could not be tested. Synthetic changed headers/annotations supplement the bundled 14-page IGCSE and 11-page IBDP PDFs, but are not a substitute for those photos or physical-camera validation.
