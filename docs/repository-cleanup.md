# Repository cleanup — v2.7 Birdseye

Audit base: `13e0d78` (merged question-area confirmation fix). This is repository/documentation maintenance, not a new marking algorithm or a point release.

## Corrected documentation

The old 489-line `ReadMe.md` mixed current browser instructions, historical desktop screenshots, old benchmarks and contradictory intermediate implementations. It still named v2.6, separate Camera/Batch Scan entry buttons, manual worker-count controls, a required View results confirmation, the npm production OpenCV runtime and PNG student sheets inside Download All.

`README.md` now describes v2.7, the single Auto Scan icon, automatic concurrency, explicit question-area confirmation, automatic results, local SIMD runtime, JPEG PDF/ZIP output and separate lossless PNG downloads. It states the supported-format limits, browser-local processing and the still-unconfirmed physical-phone worker failure. A known issue was not relabelled as resolved by cleanup.

`docs/README.md` indexes the focused notes; `tests/README.md` separates focused checks, native-resolution regressions and expensive benchmarks. Desktop screenshots/instructions moved to `docs/original-desktop.md`. Earlier benchmark values remain in their focused notes with historical context. Export, mobile-calibration, deployment and earlier Studio-review notes no longer read as contradictory descriptions of the current app.

## Removed remnants

| Removed | Reason / retained source |
| --- | --- |
| Two PDFs under `public/assets/aistudio/` | SHA-256 identical to `public/samples/IGSample.pdf` and `IBSample.pdf`; no active references |
| `public/opencv.js` | Unused legacy bundle; production loads the pinned local SIMD files, scalar comparisons use the npm dev dependency |
| Public copies of desktop screenshots and inactive artwork/animation assets | Runtime references use `public/icons/printmark.png` and `Icon16.png`; original artwork/screenshots remain under `icons/` and `RDimages/`, and a standard `Icon128.png` remains available |
| `public/printmark.jpg` | Unreferenced copy of the retained original artwork |
| Fourteen root Node/CV diagnostic prototypes and `app/applet/test_omr.mjs` | No callers in the application, commands or maintained tests; direct browser-module imports and obsolete runtime/sample assumptions. A representative root diagnostic fails module resolution, and the applet reports `cv.Mat is not a constructor`. Maintained browser fixtures and native parity tests replace these prototypes |
| `.env.example` | Only set `NODE_ENV=production`, which is not required application configuration and is inappropriate as general development setup |
| Three inactive laser/bubble animation rules | No references outside their CSS definitions |
| Four unused imports/locals | Removed declarations from App, PagePreview, the calibration worker and the engine's unused CV-loader import; marking function bodies remain unchanged |

Removed public files total **72,845,371 bytes (69.47 MiB)**. That reduces the static deployment/build artifact, not the initial page's measured download time: the unused files were not requested by normal startup. The original artwork is retained once outside the deployed asset set; it was not discarded.

The PDF-only inspection utility remains as `scripts/inspect-pdf.mjs` (`npm run inspect:pdf`), now accepting an optional file path and returning a failing exit status on errors. Eight existing browser regression files now have named package scripts, making them discoverable. The branding test's immediate-annotation fixture now uses unkeyed blanks: keyed blanks correctly require review and no longer produce an immediate annotated image. Its exact watermark-pixel checks remain intact. TypeScript's `noUnusedLocals` and `noUnusedParameters` are enabled to catch reintroduced declarations.

## Deliberately retained

- `python_src/`: original implementation and the actual calibration-parity oracle source.
- `metadata.json`: the Google AI Studio camera embedding declaration; this is not an unused server/API configuration.
- Scalar OpenCV dev dependency, single-channel experiment and test-only legacy helpers: explicit regression/benchmark references, not production fallbacks.
- Active camera/photo-picker components, all worker entry points, sample PDFs, calibration references, SIMD runtime licenses and checksums.
- Original branding assets and desktop screenshots used by the historical documentation.

References were checked across source, workers, test fixtures, scripts and docs. An exported helper or an asset was not removed merely because the main React component did not import it.

## Validation

Passed: local Markdown/image links, package-script targets, manifest/lockfile dependency parity, active asset references and unchanged SIMD SHA-256 sums. TypeScript unused-declaration checking, the production build, help, branding, SIMD runtime, calibration-session/authority and built GitHub Pages regressions passed. The retained PDF inspector also ran against the bundled IB sample. The Pages test covers real sample loading, confirmed native calibration, PDF and marking assets, watermark and report logos under a project subpath.

No per-page timing benchmarks or full-cohort OMR benchmarks are required for this cleanup. Existing benchmark data is preserved rather than regenerated. Physical-phone calibration failure remains a separate unresolved investigation.


The subsequent banner/Guide update deliberately restores `public/icons/Banner.png` from the retained original artwork because it now has active setup/About references. Samples now load through Guide. The removal totals above describe this cleanup's original base; they do not prohibit deploying artwork when the interface uses it.
