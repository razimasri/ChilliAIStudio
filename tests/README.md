# Testing ChilliMark

Run commands from the repository root after installing dependencies from `bun.lock`. Browser tests use Playwright Chromium. Install it with `bunx playwright install chromium`, or set `CHROMIUM_PATH` to an existing executable (for example `/usr/bin/chromium`). Node.js 22 or newer matches the application tooling.

Most browser tests start and close their own Vite server. Run browser suites sequentially: simultaneous builds or native CV jobs distort timing measurements and compete for memory. Touch tests use Chromium emulation; camera tests use controlled input streams unless otherwise noted. Neither proves physical-phone compatibility.

## Focused checks

| Change | Commands |
| --- | --- |
| Types, unused declarations and production build | `npm run lint`, `npm run build` |
| Help, versions and privacy text | `npm run test:help` |
| Logos and static asset URLs | `npm run test:branding`, `npm run test:github-pages` |
| Worker session/cancellation and calibration workflow | `npm run test:calibration-session`, `npm run test:calibration-preview`, `npm run test:calibration-recovery` |
| Suggested area, teacher authority and confirmation | `npm run test:assistance-authority`, `npm run test:assisted-calibration-ui` |
| Setup and mobile/desktop layout | `npm run test:setup-flow`, `npm run test:desktop`, `npm run test:mobile-selection` |
| Score and report consistency | `npm run test:grading`, `npm run test:results`, `npm run test:pdf-compression` |
| Correction UI and context | `npm run test:blank-review`, `npm run test:review-hints`, `npm run test:review-full-page` |
| Annotation/export lifecycle | `npm run test:background-annotations`, `npm run test:annotation-finalization`, `npm run test:prepared-downloads` |
| Camera permission, embedding and input UI | `npm run test:camera-permission`, `npm run test:camera-delegation`, `npm run test:camera-interface`, `npm run test:camera-layout` |
| Automatic capture and image processing | `npm run test:auto-gate`, `npm run test:camera-capture`, `npm run test:camera-detection`, `npm run test:auto-camera` |
| Runtime loading and SIMD checks | `npm run test:cv-runtime` |

`package.json` is the complete command list. Extra regression scripts for sheet navigation and contour filtering are exposed as `test:sheet-navigation` and `test:contour-filtering`. There is intentionally no default command that runs every native-resolution suite.

## Native-resolution and parity checks

`test:geometry`, `test:columns`, `test:workers`, `test:native-pdf`, `test:assisted-calibration` and the full manual-alignment tests process real sample pages and may take substantially more time/memory. The Python calibration oracle needs separate local dependencies:

```sh
python3 -m venv .venv
.venv/bin/pip install numpy opencv-python-headless
PYTHON=.venv/bin/python npm run test:calibration
```

`test:calibration` extracts the original Python methods from `python_src/ChilliMark.py`; the desktop GUI is not an application dependency. The npm OpenCV package and `tests/helpers/cvRuntimes.ts` provide explicit scalar/SIMD comparisons only. Production loads the pinned assets under `public/opencv-simd/`.

Useful focused/built variants:

```sh
CALIBRATION_TEST_BUILD=1 npm run test:calibration-preview
WORKER_TEST_BUILD=1 npm run test:workers
CV_RUNTIME_BUILD=1 npm run test:cv-runtime
MANUAL_UI_ONLY=1 npm run test:manual-alignment
CALIBRATION_RECOVERY_CASE=manual-after-failure npm run test:calibration-recovery
```

## Benchmarks and private examples

`test:throughput`, `test:marking-speed`, `test:alignment-performance`, `test:pdf-pipeline-speed`, `test:resolution` and `test:contour-filtering` include benchmarks or alternative-path experiments. Run them only when the relevant pipeline changed; preserve previous results rather than rerunning them for documentation or asset cleanup. Some experiments intentionally compare alternate algorithms; they are not production switches. See [performance notes](../docs/marking-performance.md) and [native PDF policy](../docs/native-pdf-v25.md).

Optional private-file checks use `FAINT_MARKS_PDF` / `FAINT_MARKS_KEY` or `PDF_EXPORT_REFERENCE_JPEG`, as described in [faint-mark review](../docs/faint-mark-review.md) and [PDF compression](../docs/pdf-image-compression.md). Do not commit those private files. Test output belongs under ignored `work/` or `/tmp`.

The old root-level Node/CV prototypes were removed: they directly imported browser-only modules, duplicated sample-specific heuristics and failed against the current runtime. Maintained browser fixtures/helpers replace them. A lightweight PDF-operator inspection tool remains available:

```sh
npm run inspect:pdf
npm run inspect:pdf -- /path/to/scan.pdf
```
