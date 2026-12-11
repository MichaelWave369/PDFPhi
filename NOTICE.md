# Third-party notices
PDFPhi source is MIT under the repository LICENSE. Runtime dependencies:
- PDF.js `pdfjs-dist` (Apache-2.0), for rendering and bundled assets. See [project license](https://github.com/mozilla/pdf.js/blob/master/LICENSE).
- `pdf-lib`, `@pdf-lib/standard-fonts`, `@pdf-lib/upng`, React, React DOM, Scheduler, and fflate (MIT). Included notices are taken from their pinned npm packages.
- `pako` (see dual license in its distribution) and `tslib` (0BSD, accompanying notices retained).
Exact versions and integrity values are in package-lock.json. Production builds copy licenses into `dist/licenses/`; PDF.js asset subdirectories retain their published notices. PHI369 repositories were inspected, not copied.
