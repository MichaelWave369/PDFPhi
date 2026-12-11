import * as pdfjs from "pdfjs-dist";
import worker from "pdfjs-dist/build/pdf.worker.min.mjs?url";
pdfjs.GlobalWorkerOptions.workerSrc=worker;
export const root=new URL(import.meta.env.BASE_URL,location.href);
export function loadPreview(bytes:Uint8Array){
  return pdfjs.getDocument({
    data:bytes.slice(), enableXfa:false, stopAtErrors:true,
    useSystemFonts:true, useWorkerFetch:false, isImageDecoderSupported:false, maxImageSize:16_000_000,
    canvasMaxAreaInBytes:32_000_000, cMapUrl:new URL("pdf-assets/cmaps/",root).href,
    standardFontDataUrl:new URL("pdf-assets/standard_fonts/",root).href,
    wasmUrl:new URL("pdf-assets/wasm/",root).href, iccUrl:new URL("pdf-assets/iccs/",root).href,
  });
}
export type Doc=pdfjs.PDFDocumentProxy;
export type View=ReturnType<pdfjs.PDFPageProxy["getViewport"]>;
