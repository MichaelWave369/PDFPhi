import type { Block, DocumentPaper } from "./document-import";
import type { Book, Source } from "./core";
function task<T>(payload:unknown,signal?:AbortSignal):Promise<T>{
  return new Promise((resolve,reject)=>{
    if(signal?.aborted){reject(new DOMException("Canceled","AbortError"));return;}
    const worker=new Worker(new URL("./operation.worker.ts",import.meta.url),{type:"module"});
    const finish=(error?:unknown,result?:T)=>{
      window.clearTimeout(timer);signal?.removeEventListener("abort",abort);
      worker.terminate();
      if(error)reject(error);else resolve(result!);
    };
    const abort=()=>finish(new DOMException("Canceled","AbortError"));
    const timer=window.setTimeout(()=>finish(Error("PDF processing exceeded the 28-second device guard.")),28000);
    signal?.addEventListener("abort",abort,{once:true});
    worker.onmessage=({data})=>data.ok?finish(undefined,data.result as T):finish(Error(String(data.error)));
    worker.onerror=()=>finish(Error("The local PDF worker could not complete this operation."));
    worker.onmessageerror=()=>finish(Error("The local PDF worker returned an unsupported result."));
    try{worker.postMessage(payload);}catch(e){finish(e);}
  });
}
export const inspectLocal=(bytes:Uint8Array)=>task<Source>({kind:"inspect",bytes});
export const writeLocal=(book:Book,only?:number,preview=false,signal?:AbortSignal)=>task<Uint8Array>({kind:"write",book,only,preview},signal);
export const splitLocal=(book:Book)=>task<Uint8Array>({kind:"split",book});
export const photosLocal=(files:File[],paper:"Letter"|"A4")=>task<Source>({kind:"photos",files,paper});
export const validateDraftLocal=(book:unknown)=>task<Book>({kind:"draft",book});
export const docxXmlLocal=(bytes:Uint8Array)=>task<string>({kind:"docx",bytes});
export const documentLocal=(input:{bytes:Uint8Array;format:"text"|"markdown"}|{blocks:Block[]},paper:DocumentPaper)=>
  task<Source>({kind:"document",input,paper});
