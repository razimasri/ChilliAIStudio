# Original desktop application — historical reference

The Python application was built around auto-feed scanner output at 600 DPI and science multiple-choice sheets from IBDP and Cambridge IGCSE. Its heuristic box detection and calibration remain important reference material for the web port. The original code is retained in [`python_src/`](../python_src/); the browser parity oracle imports selected methods without launching its GUI.

The original description expanded the name as “ChilliMark Heuristical Identification of Landmark-Less Input Multiple-choice Answer Recognition Kernel.”

These screenshots describe the earlier desktop flow. They are not current browser instructions. The browser now supports touch, camera inputs, roomier box selection, background marking/exports and explicit whole-page/skip alignment choices.

1. Load a PDF and enter names in scan order plus the answer key.

   ![Original desktop upload](../RDimages/image-3.png)

2. Select the answer region and one clean empty response box.

   ![Original desktop area selection](../RDimages/image-4.png)

3. Resolve ambiguous responses, then review the output.

   ![Original desktop correction](../RDimages/image-5.png)

Example annotated response regions:

![Cambridge response region](../RDimages/image-7.png)

![IBDP response region](../RDimages/image-2.png)

The old desktop wish list included a web app, touch support, image input and report statistics; those are already present in Birdseye and are not outstanding roadmap items. Round bubbles and arbitrary form support are not promises of the current port. Current teacher-workflow plans are in [Cayenne](cayenne-roadmap.md).
