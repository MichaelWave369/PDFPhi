# PDFPhi · Field document studio
A free, MIT-licensed PDF workspace for the browser. No sign-in, ads, watermark, analytics, or document upload. Designed for filling out field documents on a phone as well as editing at a desk.

## Fill out a field document
1. Open a local PDF. Use **Fill & mark** to find supported form fields. Apply text-field changes before saving.
2. For a scan or a flat form, use **Text** and tap the page. You can also place a typed signature or draw directly on the page. These are visible marks, not digital signatures.
3. Tap **Save PDF**. The browser downloads a new `-edited.pdf`; the input stays unchanged. Find it in Downloads or Files and reopen it to confirm before sending.
4. If the hosted app says **Offline app ready**, its app files have been cached on that browser. Open it once online before a field visit, then test it in airplane mode with a sample. Mobile browsers can clear caches; the offline cache never contains document edits. Use **Local draft** or export a PDF before closing.

**Plain PDF pages:** Combine local files, reorder by buttons or desktop thumbnail drag, rotate, duplicate, delete, extract, split to ZIP (up to 20 pages), or add blanks. On forms and structured PDFs the editor disables page restructuring so document-level content is not silently dropped. Rotate imported scans without forms or other detected document-level structures. Start a blank Letter/A4/Legal/custom document or place PNG/JPEG images on a page. Overlays stay editable in the current session; the exported PDF flattens them into page content. Use Ctrl/⌘+Z and Ctrl/⌘+Shift+Z outside text-entry controls, or the Undo/Redo buttons.

**Not supported / qualified:** Editing original PDF text streams, digital signatures, encryption, XFA, OCR, PDF/A, secure redaction, lossless compatibility with all PDFs, automatic restoration of an unsaved session, and rendering at print-production accuracy. **Page PNG** downloads the current rendered page at preview resolution. Supported AcroForm fields include text, checkboxes, radio groups, single-choice dropdowns and single- or multi-select lists. Read-only fields and choice lists that use separate display and export values are preserved without editing. Unsupported field types are not editable; some PDF font encodings cannot export new characters. Existing text can be preserved without being editable. No guarantee that third-party viewers preserve all PDF behavior.

## Find a page or position a mark
- Open **Pages → Find in PDF**, enter a word or phrase, and tap a matching page to jump to it. The scan runs locally on the current PDF text and returns one snippet per matching page. A photo-only scan needs OCR. Search does not create or export a new text layer, and complex reading order can affect phrase matches. A device limit can result in incomplete coverage.
- With a text, signature, image or drawing tool selected, use **Pan page** by the zoom controls to reposition the page without marking it. Tap **Pan page** again to return to the same tool. Text, image and typed signatures are placed on a tap or click rather than when you first touch the page.

## Fill more form types and export for print
- Under **Fill & mark**, select one radio option, choose an item from a single-select list, or tick the applicable options in a multi-select list. This edits existing form fields, not their definitions. The PDF remains interactive. PDFPhi does not create forms or edit dynamic XFA.
- Under the preview controls, open **Print-quality PNG**, choose **150 DPI** or **300 DPI**, then tap **Save print PNG**. The PNG includes nominal pixel density and uses the current page’s crop and rotation, not the preview zoom. It is a raster copy, not a print-production or color proof. Large pages may require the lower setting (4,500 pixels per edge and 12 megapixels). **Page PNG** still saves the lightweight preview.

## Turn text or Word files into PDFs
Open **Text & Word to PDF**, choose Letter or A4, and select one local file. The generated PDF opens in the workspace; mark it up or choose **Save PDF**. It does not overwrite the original.

- **TXT / LOG**: UTF-8 text, wrapping and pagination.
- **MD / MARKDOWN**: headings, simple bullets, fenced code, wrapping and pagination. Other markup is treated as text. No external images or links are fetched.
- **DOCX**: text-first conversion of body paragraphs, common headings, list items and simple table rows from [WordprocessingML](https://learn.microsoft.com/en-us/office/open-xml/word/structure-of-a-wordprocessingml-document). Word pagination, layout, embedded media, headers/footers, comments and exact list numbering are not reproduced. Link labels are text only. No legacy DOC, DOCM, encrypted packages, or custom main-document paths.

Processing is on-device. Limits: 512 KiB text input, 8 MiB DOCX input, 1 MiB expanded DOCX body XML, 240,000 characters, 6,000 text blocks and up to 100 generated pages. The built-in PDF fonts support a limited character set. Unsupported characters stop conversion rather than being silently replaced. Use a local Word editor or print-to-PDF when exact Word formatting or unsupported scripts are essential.

## Turn field photos into a PDF
1. Open **Photos to PDF**. Pick Letter or A4, then tap **Choose photos** (multiple) or **Take photo** (camera when the device offers it).
2. PDFPhi adds one page per image in the order supplied by your picker. It honors supported camera orientation metadata, fits each photo on a portrait or landscape sheet without cropping, and re-encodes the pixels without copying original camera metadata. Add another batch or reorder under **Organize pages**.
3. Tap **Save PDF**. Thumbnail and zoom controls still work, and each photo batch is one undo step. To append photos, open a plain PDF first. With an interactive form, save the photos separately rather than risking its fields.

Photos are processed on-device, offline once the app is cached. JPEG and PNG only; HEIC, RAW, and direct PDF scanner adjustments (crop, perspective, OCR) are not supported. Limits: 12 photos per batch, 16 MiB each, 40 MiB total input, and 25 megapixels with an 8,192-pixel maximum input edge. Output is compressed JPEG, longest edge 2,304 pixels. It is a copy, not an archival substitute for original photos. On phones that output HEIC, select a JPEG export or use a JPEG capture setting.

## Share the finished PDF
Tap **Share PDF** to prepare a copy, then **Open share menu** to pick an app or a local destination such as Files. The second tap lets browsers open the device picker after local PDF generation. Editing or replacing the document discards the prepared copy, so you cannot accidentally share an older revision. **Save PDF** still downloads a copy if file sharing is unavailable. PDFPhi itself does not upload the file; the app you choose may send it, and the browser cannot confirm delivery. This uses the [Web Share API](https://www.w3.org/TR/web-share/). Supported devices and targets vary.

## Resume a field document
Open **Local draft → Save local draft** to keep one editable checkpoint in this browser. Apply any form changes first. The draft retains the source PDF, page order, applied fields, overlays and current page. It does not retain undo history, an in-progress stroke or a prepared share copy. To get back to it, open PDFPhi and choose **Local draft → Resume draft**. **Delete draft** removes the saved copy without touching any downloaded file or the open workspace.

There is no automatic saving. The draft works offline after the app shell is cached. This is browser storage, not a backup: a browser can clear or deny it, drafts do not sync, and PDFPhi does not encrypt them. Avoid saving sensitive files on shared devices. The limit is one draft, 150 source PDFs, and 32 MiB of retained PDF and image bytes. Export important work with **Save PDF**.

## Run and qualify
```sh
npm ci --ignore-scripts
npm test
npm run build
npm run preview
```
Use Node 24. The production build is in `dist/`; use an HTTP server on localhost or HTTPS hosting, not a `file://` URL. For browser acceptance, install Poppler (`pdftotext`, `pdfinfo`, `pdfimages`, `pdftoppm`) and the browser with `npx playwright install chromium`, then run `npm run test:browser`. Tests mount built files at `/PDFPhi/` to match Pages. For an existing compatible Chromium binary set `CHROMIUM`.

## Deployment
Enable GitHub Actions as the Pages source, then run **Publish PDFPhi to Pages** from `main` after review and approval. The workflow is manual and cannot deploy from a feature branch. Expected project URL: `https://michaelwave369.github.io/PDFPhi/`. A successful local build is not a live deployment.
