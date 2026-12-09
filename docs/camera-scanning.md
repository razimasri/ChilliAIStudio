# Phone camera scanning

Release: v2.6 Birdseye. Camera scanning is a browser-only input path; it does not change the MCQ algorithm, calibration, scoring or PDF/scanned-image processing.

## Teacher workflow

- **Camera Scan** opens the phone's camera/photo picker for a single full-resolution photograph. Check the corrected preview, adjust corners or rotate, then confirm.
- **Batch Scan** keeps a live rear-camera view open and starts automatic capture by default. Uncheck Automatic capture to choose manual shutter control.
- **Auto Scan** opens the same hands-free mode. Show one full, upright page on a contrasting surface. The detected outline is amber while framing/focus/stability need attention and green when ready. Hold steady until capture, remove that sheet completely, then introduce the next. Pause/Resume and manual Capture remain available.
- In batch review, inspect, retake, rotate or remove sheets before confirming. **Download original photo** saves the unprocessed capture for comparison; these compressed originals are retained only during batch review, not embedded in marked-sheet exports.

The live outline uses the same aspect ratio and contain/letterbox transform as the video. It follows the actual detected quadrilateral; the dashed guide when no page is detected is only a framing hint. Status and hold progress are outside the image, leaving all four corners visible. Live inspection also runs in manual mode. The mobile scanner fills the available window, with compact header/mode rows, a flexible camera area, a fixed status strip and a stable single-row action bar. Instructions and capture-source details are available under Tips. In an iframe the available window is the iframe viewport; the containing site still controls its height. Camera access starts only from the camera buttons. Closing the scanner/reviewing stops the stream; unmount terminates the worker and releases object URLs.

## Capture quality

The browser is asked for a high-resolution rear-camera stream and continuous focus, exposure and white balance where the device advertises them. Supported ImageCapture still-photo dimensions are requested at their maxima; flash is switched off when supported. A failed still capture is reported explicitly and pauses automatic retries; it is never silently substituted with a video frame. Resume retries after the teacher has adjusted the page.

Where still-photo capture is not supported, the UI explicitly labels video-frame capture and shows its actual dimensions. The delivered frame must have at least a 1600-pixel short edge and 2200-pixel long edge. Small feeds are disabled, and the phone-camera option provides a separate route. Actual video metadata is used even when the driver omits dimensions from track settings. A captured document must itself retain at least 1600×2200 source pixels before batch/automatic acceptance; a large video frame with a small page is insufficient. High-resolution stills are decoded and checked before preprocessing. Resizing to 4800×6840 cannot invent missing detail.

A serialized worker loop analyses frames at a maximum 480-pixel edge; it never rasterizes the full video repeatedly. Outer-page detection uses edges and bright-paper masks, convex quadrilaterals, visible margins and multiple contrast samples along each side. Internal printed tables, clipped edges and far-away sheets are not considered ready pages. Relative corners are used for a fresh full-resolution perspective correction after capture, rather than enlarging the analysis frame.

Document-interior focus is measured at a fixed analysis scale, with page borders excluded and a small noise-suppression filter applied **only to analysis**. This reduces false sharpness from the paper outline or sensor grain. The gate requires finite preview metrics, usable lighting, limited perspective distortion, adequate framing and at least five stable observations spanning at least 1.2 seconds. It allows up to 2.5 seconds between observations to accommodate worker processing on slower phones; longer gaps still restart the hold. Motion is checked within the document interior, compensating modest global exposure/white-balance changes instead of mistaking the desk or camera exposure for page motion. Boundary detection supplies contrast confidence; a second, stricter global contrast veto is not applied. Coverage is relative to how much an upright A4 page can occupy the actual video aspect ratio. This avoids an impossible area requirement on landscape camera feeds. Failed detection alone cannot unlock a previously captured sheet: the background/removal latch prevents duplicates. On light desks, removal intensity uses the observed paper/desk contrast, while preserving the 75% changed-area requirement and stricter exposure confidence. Mode changes keep the toolbar present. Enabling Automatic capture also resumes it; manual mode is explicitly labelled. Pre-shutter motion/focus changes restart the hold instead of pausing automatic mode; an actual photo/camera failure still pauses with a visible retry message.

Before the shutter, a fresh inspection checks quality and automatic corner movement again. The still photograph is then independently checked for a complete page, source detail and interior focus. Clearly soft captures are rejected before white-paper lighting normalization. Marginal sharpness produces a review warning. No sharpening, binary conversion or new answer-reading threshold is used to conceal blur.

## Processing and memory

One retained photo is bounded to a 5000-pixel long edge and 16 megapixels; typical 12MP photos are preserved, larger images are reduced for phone memory safety. Preview/corner editing always starts from the original retained image. White-paper normalization corrects local illumination/colour casts without thresholding pencil strokes. Confirmed perspective-corrected pages use the existing 4800×6840 coordinate system and lossless PNG handoff to the loader. The normal alignment reference (or explicit whole-page/skip setting) and selected question area still control marking.

No new runtime dependency was added. Processing reuses the existing SIMD OpenCV worker. Browser platforms without worker-canvas support retain the existing same-engine compatibility path.

## Validation

- `test:auto-gate`: timed stability/progress, missing quality, focus/light/perspective/framing rejection, manual readiness and duplicate-removal locking across repeated pages.
- `test:camera-capture`: still maximum dimensions, optional camera controls, explicit still failure, native video pixels, resolution checks and resource cleanup.
- `test:camera-detection`: sharp/blurred/noisy-blurred/blank pages, shadows, internal tables, clipped/far pages and actual bundled IBDP/IGCSE page previews.
- `PHONE_SLOW_TEST=1 AUTO_TEST_DEV=1 npm run test:auto-camera`: delayed real-worker analysis, two automatic captures from Batch Scan without tapping Capture, mode/toolbar visibility and removal/cleanup checks.
- `test:auto-camera` and `test:batch-camera`: real worker processing with synthetic high-resolution video/still devices; live outline placement, blur rejection, pause/resume, retakes/order, permissions, original-photo downloads and stream/worker teardown.
- `CAMERA_SHADOW_ONLY=1 npm run test:camera`: full camera-to-marking response/score comparisons against bundled IBDP and IGCSE pages with simulated shadows.
- Production build and TypeScript checks.

These are controlled browser/device simulations, not measurements from a physical phone. Native camera apps may have autofocus, multi-frame denoising and sensor APIs a browser cannot access. Test on the intended Android Chrome/iOS Safari device before relying on hands-free capture. Glare, clipped detail, curved sheets, strong lens distortion and severe motion blur cannot reliably be repaired by a homography. Use the phone-camera route or import scans from an external scanning app if the browser's actual capture quality is insufficient.


## Preview focus and candidate photographs

The low-resolution preview focus score is advisory. It is not a hardware autofocus-state reading: downsampling and noise suppression can make fine print look soft even when a full-resolution still is usable. Once framing, light and stability pass, a soft preview permits a candidate still. Its outline remains amber and the message says focus is being checked on the full-resolution photo. The actual photograph must pass the existing native-detail and interior-focus checks before the sheet count increases. A failed still pauses with an explicit error. The most recent rejected original can be downloaded from that error for diagnosis; it is replaced on another rejected capture, cleared on success and released when the dialog closes.

The focused browser regression supplies a blurred live feed with a sharp full-resolution still, verifies automatic acceptance without a shutter tap, then supplies a genuinely blurred still and verifies rejection with no added sheet. Missing preview metrics, bad framing/light and movement still block the candidate shutter.
