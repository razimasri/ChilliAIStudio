# ChilliMark documentation

The [main README](../README.md) describes the current v2.7 Birdseye workflow. These focused notes retain implementation details and measured evidence. Timings are results from their recorded test environments, not promises for the current pipeline or another device.

## Current workflows

| Topic | Notes |
| --- | --- |
| Hosting, GitHub Pages and embedding | [Deployment](github-pages.md) |
| Camera capture, quality and cooldown | [Camera scanning](camera-scanning.md), [lighting correction](camera-lighting.md) |
| Setup, buttons and marked-sheet navigation | [Setup](setup-flow-and-buttons.md), [marked sheets](marked-sheet-navigation.md) |
| Question-area selection and confirmation | [Assisted calibration](assisted-calibration.md), [mobile selection](mobile-selection.md) |
| Contour checks, Whole page and Skip alignment | [Alignment and manual recovery](alignment-reference.md) |
| Light pencil, blanks and review hints | [Faint-mark review](faint-mark-review.md), [stable review hints](review-hints.md) |
| Background annotations and exports | [Annotations](background-annotations.md), [PDF preparation/report](pdf-preparation-and-reports.md), [JPEG compression](pdf-image-compression.md) |
| Test commands and environments | [Testing](../tests/README.md) |

## Implementation and historical measurements

- [SIMD and alignment comparisons](marking-performance.md): production runtime decisions and timings from that stage of development.
- [Native scanned-PDF preparation (v2.5)](native-pdf-v25.md): current eligibility policy and release-time validation.
- [Contour filtering](contour-filtering.md): retained detection-equivalence measurements.
- [Earlier Studio review](studio-review.md): historical audit, not a complete description of the current file tree.
- [Repository cleanup](repository-cleanup.md): current audit, removed remnants and deliberately retained reference material.
- [Original desktop workflow](original-desktop.md): original Python screenshots and context.

## Future work

- [Version 3: Cayenne](cayenne-roadmap.md): Swiss visual identity, stable page/student management, post-marking and key corrections, optional local name OCR and recoverable sessions. Planned scope, not implemented Birdseye features.
- [Performance follow-ups](performance-follow-ups.md): unresolved experiments, not active runtime options.
- [Grid-based alignment research](future-alignment.md): separate from the current calibration-area suggestions; these do not replace registration.
