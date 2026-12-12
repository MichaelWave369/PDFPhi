# PDFPhi roadmap

Keep the standalone editor free and local-first. Ship supported slices as they pass independent reopen and preservation tests. Real Android Chrome and iOS Safari field checks remain separate from emulation.

| Function | Available / current candidate | Remaining work before a full claim |
| --- | --- | --- |
| Φ01 Create | Blank presets/custom size, text and image overlays, basic shapes, PDF export | Richer fonts, alignment and positioning |
| Φ02 Edit | Existing pages, editable app overlays, undo/redo, explicit draft; R0.5 pan/placement | Richer overlay movement and editing. Editing arbitrary original PDF text is a separate research track |
| Φ03 Organize | Plain-PDF merge, reorder, rotate, duplicate, remove, extract and split | Expand structured-document handling only when forms, links and outlines demonstrably survive |
| Φ04 Annotate | Ink, shapes, highlighting and text flattened on export | Native PDF annotations and review interoperability |
| Φ05 Forms & sign | Text, checkboxes, dropdowns, radio groups, option lists and visible signatures | More complex choice encodings, creating forms and digital signing/validation as separate gates |
| Φ06 Recognize | R0.5 offline search of an existing text layer | Offline OCR, searchable-layer export, multilingual and scanned-input qualification |
| Φ07 Protect | Refusal of unsupported encrypted/certified/active inputs | Metadata inspection/removal, encryption and verified redaction; never equate black overlays with removal |
| Φ08 Convert & optimize | Photos and text/Markdown/DOCX body to PDF, preview and 150/300 DPI PNG, local sharing | Measurable optimization, separately validated PDF/A |
| Φ09 Intelligence | Base editor requires no model | Optional local assistance with explicit permission and human review; never required for editing |

## Sequence
1. R0.1 First Page → R0.2 Field Photos → R0.3 Field Handoff → R0.4 Local Draft / R0.4.1 reliability.
2. R0.5 Find & Place: local text search, zoomed placement, and repeatable phone acceptance.
3. R0.6 Field Tools adds radio and list filling and bounded print PNGs. R0.7 Document Import adds text-first local conversion. Richer formatting, form creation and annotation remain separate.
4. Offline OCR and document protection as separately qualified, dependency-reviewed capabilities. Redaction must withstand independent extraction and rendering tests.
5. After the standalone workflow is accepted, evaluate optional PhiOffice integration and Tauri packaging. Keep the web app standalone. No PhiOffice source changes in this milestone. Optional local intelligence remains separate from committed edits.
