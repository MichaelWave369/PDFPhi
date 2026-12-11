# Security and data handling
Treat PDFs as untrusted. The UI never embeds an imported PDF as active HTML and never executes its actions. Known active forms/actions, certified/signed documents and encrypted inputs can be refused. The refusal checks are not a general PDF sanitizer or malware detector; the download may preserve embedded structures that other viewers interpret. Do not use untrusted output as if it were sanitized. Highlights are translucent graphics, not redaction.

App views use no third-party fetches and have a same-origin CSP. The HTTPS host serves code and can see ordinary HTTP access metadata. The browser processes PDF files in workers; there is no upload endpoint, telemetry, persisted private draft, or cloud OCR. The app-shell cache contains build assets only. Saving a document writes a separate download through the browser; its location is controlled by the browser.

Current engineering guards: 32 MiB per input, 64 MiB combined input or output, 150 pages, 250 form fields, 20 incoming files, 200 overlays, 512 points per stroke, 5 MiB and 12 megapixels per image, 20-page ZIP split, deadline-terminated parsing/export worker, capped canvas size, and up to 30 undo steps with a 128 MiB retained binary guard. These are resource-safety defaults for this version, not paywalls, and do not constitute a hostile-input memory guarantee. Some malformed files can still exhaust browser memory. Keep the original and validate important outputs independently.

Report security issues privately to the repository owner without attaching real customer documents. Prefer a minimal, non-sensitive description of the failed behavior.

## Photo imports
Photo batches use the time-bounded local worker and browser raster decoders. Type, input size and header dimensions are checked before decoding, and pixel dimensions are checked again before rendering. JPEG export draws only pixels, so original EXIF/IPTC payloads are not copied. Visible sensitive content remains visible. Failed batches leave the workspace unchanged; the app is not an image sanitizer or an archival-quality scanner.
