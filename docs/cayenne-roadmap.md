# ChilliMark — Version 3: Cayenne

Status: planned future work. The current application remains **v2.7 Birdseye**. The numbered sections group requirements; delivery dates and implementation order remain open.

## 1. Development philosophy

Cayenne is about improving the teacher's control over the marking process, reducing administrative workload and making mistakes recoverable.

The recognition kernel should remain conservative. Teacher flexibility should be introduced through the interface, data management and correction layers rather than through increasingly complicated recognition heuristics.

**Birdseye improves the machine's interpretation of examination materials. Cayenne improves the teacher's control over that interpretation.**

## 2. Visual identity — Swiss Design

Introduce a new visual identity based on the International Typographic Style.

- Helvetica-style typography.
- Strong typographic hierarchy.
- Modular grids and precise alignment.
- Off-white, black and chilli red.
- Functional green for positive actions and correct responses.
- Square corners and thin dividing lines.
- Numbered workflow stages.
- Restrained iconography.
- Whitespace rather than excessive containers.

Remove the generic AI-generated interface aesthetic:

- Excessive rounded cards.
- Pill-shaped badges.
- Gradients.
- Decorative shadows.
- Unnecessary nested containers.
- Repeated headings and branding.

The interface should remain a sequential examination marking workspace, not a SaaS dashboard.

No persistent navigation sidebar, account management or project dashboard is required.

The redesign must extend consistently across desktop, mobile, camera scanning, calibration, correction and results.

## 3. Page management

Improve management of acquired answer sheets.

- Reorder individual pages.
- Insert additional pages.
- Remove unwanted or duplicate pages.
- Replace individual scans.
- Rotate individual pages.
- Preview pages before marking.
- Maintain correct student-to-page associations.

Page identity must be independent of its position in an array or its displayed page number.

Reordering pages must never inadvertently transfer one student's results to another.

Where possible, permit page replacement and insertion after marking without requiring the entire class to be processed again.

## 4. Post-marking correction

Allow teachers to correct any student's responses after marking has been completed.

Currently, the ambiguity review process primarily addresses problems identified by the recognition engine. Cayenne should also accommodate errors identified independently by the teacher.

Teachers should be able to:

- Open any student's marked answer sheet.
- Select any question.
- Inspect the original unannotated response.
- Change the interpreted answer.
- Mark a response as blank or unclear.
- Reverse a previous correction.
- Restore the machine's original interpretation.
- Recalculate the student's score immediately.

Corrections should automatically propagate to:

- Individual student scores.
- Overall class statistics.
- Question-level statistics.
- Annotated answer sheets.
- CSV exports.
- PDF reports.
- ZIP exports.

Only affected outputs should be regenerated where possible.

There should be no requirement to rerun the complete recognition process.

This constitutes the practical implementation of the original full manual mode objective.

## 5. Answer-key correction

Allow the teacher to correct an erroneous answer key after marking.

- Edit individual answers.
- Review the complete answer key.
- Recalculate all affected scores.
- Regenerate relevant annotations and reports.
- Preserve previously entered teacher overrides.

An incorrect answer key should not require the examination to be scanned, calibrated or recognized again.

Changes to the answer key must not alter the recorded student responses.

Any structural change to the number of assessed questions must be validated separately.

## 6. Student and candidate management

Improve the existing name-entry and page-association workflow.

- Paste a list of student names.
- Enter names individually.
- Associate names with specific answer sheets.
- Rename students after marking.
- Reassign incorrectly associated names.
- Identify unnamed students.
- Support duplicate names without overwriting records.
- Preserve Unicode characters and Vietnamese diacritics.
- Retain numbered students as the default when no names are supplied.

Names must remain optional.

Student identity, page order and recognition results must be managed independently.

Renaming a student must not trigger recognition or recalibration.

## 7. Optional handwritten-name OCR

Introduce optional recognition of handwritten candidate names.

During calibration, teachers may enable name recognition and select the candidate-name region.

Where Birdseye confidently recognizes a supported examination layout, its template information may be used to suggest an initial name region. The teacher must be able to adjust it.

Requirements:

- OCR must be opt-in.
- Recognition must remain client-side.
- OCR must never run on censored sample or calibration sheets.
- Run OCR on actual student answer sheets only.
- Keep camera acquisition independent of OCR.
- Recognized names must remain editable.
- Uncertain results must not prevent marking.
- Do not automatically associate names with an external student database.
- Do not require a class register.

OCR results are suggestions, not authoritative student identities.

The marking process must continue to function normally if OCR is disabled or unavailable.

## 8. Recoverable marking sessions

Extend the existing ZIP export into an optionally recoverable marking session.

A recoverable archive should contain sufficient information to restore a completed examination locally, including:

- Original or clean registered answer sheets.
- Calibration parameters.
- Stable page identifiers.
- Detected responses.
- Teacher corrections.
- Student names and associations.
- Answer key.
- Necessary session metadata.
- Archive format version.

Teachers should be able to reopen a compatible ZIP file to correct names, answers, scores or other supported session information.

Treat the archive as ChilliMark's equivalent of a native document format.

Maintain the existing export of annotated sheets, reports and CSV data.

Investigate whether older Birdseye ZIP archives can be partially recovered. Do not fabricate missing recognition or calibration information.

The teacher must explicitly choose to save a recoverable session containing original student work.

No server-side storage is required.

## 9. Internal architecture

Ensure that annotated images are outputs rather than the authoritative record of student performance.

Maintain a clear separation between:

- Source images.
- Registration and calibration data.
- Machine-detected responses.
- Teacher overrides.
- Student identity.
- Answer key.
- Derived scores and statistics.
- Rendered annotations.

This separation should enable corrections without repeating computationally expensive recognition.

Investigate deferred annotation rendering and separate display overlays where they provide measurable performance or usability benefits.

Preserve the existing marking kernel wherever possible.

## 10. Additional quality-of-life improvements

Evaluate improvements to:

- Undo and redo for consequential edits.
- Keyboard navigation through student sheets.
- Navigation directly to a particular question.
- Filtering students with unresolved issues.
- Searching by student name.
- Clear identification of manually corrected responses.
- Export readiness following corrections.
- Mobile usability.
- Recovery from interrupted workflows.
- Accessible controls and predictable interface behaviour.

Avoid introducing unnecessary settings or additional workflow stages.

Scores and distributions should remain descriptive. Do not infer a passing grade from an arbitrary fixed percentage.

## 11. Permanent architectural constraints

ChilliMark remains a standalone, client-side examination marking utility.

There must be:

- No user accounts.
- No authentication.
- No central student database.
- No server-side project storage.
- No external OCR or AI services processing student information.
- No hosted assessment management platform.
- No requirement for the developer to maintain backend infrastructure.

Static GitHub Pages deployment remains sufficient.

Teachers retain ownership of their files and can voluntarily save or reopen marking sessions.

## 12. Recognition kernel boundaries

Changes to the recognition kernel must be justified by authentic external examination formats or demonstrable recognition failures.

Do not destabilize the kernel to accommodate arbitrary teacher-designed answer sheets.

Non-A4 formats, unsupported bespoke layouts and unnecessary response geometries remain outside the current scope.

Accommodate teacher preferences through correction tools and interface flexibility rather than through recognition exceptions.

Supporting genuine examination formats remains a legitimate reason to extend the kernel when necessary.

## 13. Quality assurance

The supplied brief ends mid-sentence at the beginning of this section (“Every Cayenne release must preserve established Birdse…”). Its remaining QA requirements were not provided. The checks below are proposed validation derived from the preceding requirements and the existing Birdseye regression suite, rather than a reconstruction of the missing text.

- Preserve established recognition, registration, response interpretation and grading behavior using the existing Birdseye parity/regression checks. Any justified kernel change needs its own authentic-format or demonstrated-failure evidence.
- Check stable page/student associations through reorder, insertion, replacement, removal and rotation. Results must stay with their intended students, including duplicate or Unicode names.
- Verify that response corrections, undo/restore and answer-key edits update scores, class/question statistics, annotations and CSV/PDF/ZIP outputs consistently. Preserve teacher overrides and the distinction between machine responses and edited responses. Regenerate affected outputs without rerunning recognition unnecessarily.
- Confirm that renaming or reassignment does not trigger recognition or calibration, and that key edits do not alter recorded student responses. Validate assessed-question-count changes separately.
- Check opt-in OCR behavior, exclusion of censored sample/calibration sheets, editable uncertain suggestions and normal marking when OCR is off or unavailable. Camera acquisition must remain independent.
- Validate recoverable-session format versions and local save/reopen round trips, including stable identifiers, source/registered images, calibration, machine responses, overrides, names and key. Older exports may only restore information they actually contain. Saving original student work remains an explicit choice.
- Check desktop/mobile/camera/calibration/review/results consistency, accessible controls, keyboard/touch input, export readiness and interrupted-workflow recovery. Keep static hosting and browser-local processing sufficient.

## Release planning

Prioritize teacher control and recoverable mistakes while keeping recognition conservative. Optional name OCR remains a planned opt-in capability. Older-archive recovery and separate display overlays remain investigations, as described above. This roadmap does not add arbitrary pass grades, a backend or unrestricted answer-sheet support.

For future Birdseye releases, flag substantial feature or workflow improvements that merit a new 2.x point release and advise the owner alongside the change summary. Cayenne remains Version 3; updating this document alone does not change the running app's version.
