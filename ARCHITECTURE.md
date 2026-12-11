# Architecture · R0.1
- **Core** (`src/core.ts`): immutable workspace snapshots with stable page/overlay IDs; exact page coordinates; bounded undo/redo; original sources retained as byte arrays. A form edit reloads and preserves the original PDF as a whole; plain page operations explicitly copy individual pages.
- **Engine**: PDF.js worker renders canvas from local bytes. The app maps positions from the real viewport to PDF points; the preview of edits is rendered from output PDF bytes rather than an HTML approximation. pdf-lib parsing and serialization run in terminating module workers. No embedded PDF actions execute in the app. fflate packages split outputs locally.
- **Studio**: React and strict TypeScript; phone-sized layout with touch placement, tool navigation, accessible labels and page controls. The session has no private storage, analytics or account. Initial app assets can be fetched by the host and cached by the service worker using an exact build asset list; selected PDFs are never stored in that cache.
- **Future boundaries**: viewer text layer, deeper form/field fidelity, native save, OCR, and isolated opt-in intelligence. None is required for core PDF work.

## Reuse audit
All four inspected repositories had MIT license files; none was modified and no code was copied.
| Repository | Examined code | Result |
|---|---|---|
| PhiOffice369 | `apps/web/src/components/PhiWriteLite.jsx`, package/workspace layouts | Print-based office document output, not PDF input editing. Future explicit export handoff. |
| PhiScribe | `src/app.js`, package manifest, service worker | Builds printable transcript view then calls browser print; not an AcroForm or PDF page engine. |
| RastaPhi | `src/lib/pdf.ts`, `src/lib/exhibit-pdf.ts`, package manifest | jsPDF poster geometry and exhibit exports. Relevant for print handoffs; no general editing code copied. |
| PhiMadaPrime | `package.json`, `src-tauri/tauri.conf.json` and native source listing | React/Vite/Tauri precedent; no reuse of privileged bridges or local inference. |
