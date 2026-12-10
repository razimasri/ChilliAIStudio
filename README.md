<img src="public/icons/Banner.png" alt="ChilliMark banner" width="900">

# ChilliMark — v2.7 Birdseye

ChilliMark marks compatible IBDP and Cambridge IGCSE multiple-choice answer sheets in your browser. It uses the printed answer-box geometry, without QR codes, special registration marks or a fixed marking template. Familiar layouts can suggest a calibration area, but the teacher's selection and actual box measurements remain authoritative.

[Open ChilliMark](https://razimasri.github.io/ChilliAIStudio/) · [Documentation](docs/README.md) · [Testing](tests/README.md) · [Cayenne plans](docs/cayenne-roadmap.md)

## Mark an exam

1. **Add scans.** Choose PDF, PNG or JPEG files, use the camera icon for Auto Scan, or open **Guide → Load sample**. Loaded page thumbnails come first; **Add or replace scans** collapses below them. A personal upload replaces a sample and clears its names and answer key.
2. **Enter the key and names.** The key defines the assessed questions, even if the sheet has more printed rows. Names are optional; otherwise use one per page in scan order. Samples supply 27 IGCSE or 30 IBDP answers.
3. **Confirm the question area.** Review the suggested outline or draw around the complete answer grid. Draw, Pan, zoom and Fit work with mouse, finger and pen. Nothing submits native calibration until you choose **Next: Select Box** or open the Empty box stage. Changing an alignment setting also waits for confirmation.
4. **Check an empty box.** Review the suggested box, or draw around one unmarked response box with a little surrounding space. The full-resolution image and native measurement validate it. Choose **Mark Exams** when the box is ready.
5. **Review uncertain answers.** Tap the answer directly in the snippet, or choose **Blank** or **Unclear**. Each choice saves and advances; **Previous** revisits it. Apparent blanks with a key entry require review, so check for light pencil. A full-page view provides context. Marking continues while completed pages are reviewed.
6. **Save results.** Results open automatically after processing and required review finish, starting with **Overall statistics**. **Student scores** and **Marked sheets** provide individual detail. Download the reports before closing the page.

Automatic camera capture shows a red detected-page outline and turns green during capture. A corrected scan briefly fills the scanner; change sheets during the five-second countdown. You do not need to show an empty desk. The scanner includes manual Capture, Pause/Resume, review, retake, rotation and removal. The phone-camera/photo-picker alternative is inside **Tips & camera**. See [camera scanning](docs/camera-scanning.md) for device limits and quality checks.

## Results and downloads

- **Annotated PDF:** marked sheets followed by the class statistics report. Sheet images use native-resolution JPEG compression; report tables and text remain vector content.
- **Download All (ZIP):** the same PDF, JPEG student sheets and both CSV reports. It reuses the JPEGs already prepared for the PDF.
- **Download Sheet (PNG):** an individual lossless annotated sheet; printing is also available.
- **Class Report CSV and Item Stats CSV:** finalized scores, answer key, individual responses and per-question option/blank/unclear counts and percentages.

Scores come from finalized responses and the supplied key, independently of annotation drawing. No fixed pass percentage or pass/fail verdict is inferred. Corrected annotations and download files prepare in the background while results are available.

## Privacy and requirements

Marking, camera processing, corrections and report creation happen locally in the browser. Scans, names and results are not uploaded to a marking server or stored there. Work is held in the current page's memory, not restored between visits. The browser still downloads the app, fonts, runtime assets and any sample you choose.

Use a current browser with WebAssembly SIMD, module Workers, OffscreenCanvas and createImageBitmap support. Each marking worker uses substantial memory; concurrency is chosen automatically from device hints and a bounded throughput trial. There is no teacher-facing worker-count control. Camera access requires HTTPS or localhost and permission granted after opening the camera. Embedded deployments also need the containing page to allow camera access.

This is not a universal OMR engine. Compatible rectangular-box examination layouts are the focus; arbitrary worksheets and round bubbles are not guaranteed. Prefer clear, upright scans. Verified image-only PDFs at 300–600 DPI prepare near native resolution, capped at 600 DPI; mixed/vector or unverified PDFs retain 600-DPI preparation. Marking coordinates stay at 4800 × 6840. See [resolution policy](docs/native-pdf-v25.md).

Automatic alignment normally uses a large printed contour. **Whole page** supports consistently framed sheets without that contour; **Skip alignment** retains current placement. These are explicit choices, not silent substitutes. If preparation fails, returning to **Question area** restores manual drawing; changing settings does not immediately resubmit it. A phone-specific background-worker crash has been reported and its underlying cause remains unconfirmed. Browser simulations do not replace validation on the intended phone.

## Run locally

Use Node.js 22 or later and Bun 1.4.5, matching the deployment workflow. `bun.lock` is the tracked dependency lockfile.

```sh
bun install --frozen-lockfile
bun run dev
```

Open the local URL shown by Vite. No API key, backend or environment file is required. The app runs on port 3000 by default.

```sh
bun run lint
bun run build
bun run preview
```

Scripts also run with `npm run` once dependencies are installed. Build output is `dist/`; do not publish the source checkout as the website. [GitHub Pages instructions](docs/github-pages.md) explain automatic deployment, project paths, custom-domain builds and embedding. `metadata.json` retains the Google AI Studio camera embedding declaration; it is not a backend configuration file.

## Development and tests

The React/TypeScript UI uses Vite, PDF.js for PDF loading, a pinned local SIMD OpenCV build for image processing, and workers for marking and exports. Production has one OpenCV engine; the scalar npm package is retained only for explicit regression comparisons. See [runtime provenance and licenses](public/opencv-simd/README.md) before changing it.

Install a Playwright browser once, or set `CHROMIUM_PATH` to an existing Chromium executable:

```sh
bunx playwright install chromium
npm run lint
npm run test:help
npm run test:calibration-session
```

[Testing notes](tests/README.md) list focused checks, optional Python parity dependencies and slower native-resolution benchmarks. Choose tests relevant to the change rather than rerunning the timing suites for documentation edits.

Repository layout:

- `src/`: active browser application, workers and marking kernel.
- `public/`: deployed samples, required icons, calibration references and pinned SIMD runtime.
- `tests/`: maintained browser/pure regressions and test-only comparison helpers.
- `scripts/`: PDF inspection, calibration-fingerprint generation and OpenCV build tooling.
- `docs/`: workflow, implementation, validation notes and future work.
- `python_src/`: original Python implementation, also used by the calibration parity oracle.
- `icons/` and `RDimages/`: original artwork and historical desktop screenshots; not copied wholesale into the website.

The [original desktop workflow](docs/original-desktop.md) is historical reference. It is not the current browser setup guide or release roadmap.
