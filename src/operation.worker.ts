import { blocksToPdf, getDocxXml, textBlocks } from "./document-import";
import type { Block, DocumentPaper } from "./document-import";
import { validateDraft } from "./draft-validation";
import { inspect, writePdf, canOrganize, limits } from "./core";
import type { Book } from "./core";
import { PDFDocument } from "pdf-lib";
import { photosToPdf } from "./photos";
import { zipSync } from "fflate";
type Task={kind:"docx";bytes:Uint8Array}|{kind:"document";paper:DocumentPaper;input:{bytes:Uint8Array;format:"text"|"markdown"}|{blocks:Block[]}}|{kind:"draft";book:unknown}|{kind:"photos";files:File[];paper:"Letter"|"A4"}|{kind:"inspect";bytes:Uint8Array}|{kind:"write";book:Book;only?:number;preview?:boolean}|{kind:"split";book:Book};
const worker=self as unknown as {onmessage:(e:MessageEvent<Task>)=>void;postMessage:(value:unknown,transfer?:Transferable[])=>void};
worker.onmessage=async ({data:q})=>{
  try{
    if(q.kind==="docx"){worker.postMessage({ok:true,result:getDocxXml(q.bytes)});return;}
    if(q.kind==="document"){
      const blocks="blocks" in q.input?q.input.blocks:textBlocks(q.input.bytes,q.input.format);
      worker.postMessage({ok:true,result:await inspect(await blocksToPdf(blocks,q.paper))});return;
    }
    if(q.kind==="draft"){worker.postMessage({ok:true,result:await validateDraft(q.book)});return;}
    if(q.kind==="inspect"){worker.postMessage({ok:true,result:await inspect(q.bytes)});return;}
    if(q.kind==="photos"){worker.postMessage({ok:true,result:await inspect(await photosToPdf(q.files,q.paper))});return;}
    let bytes:Uint8Array;
    if(q.kind==="write")bytes=await writePdf(q.book,q.only,q.preview);
    else{
      if(!canOrganize(q.book)||q.book.pages.length>20)throw Error("ZIP split is available for plain PDFs of up to 20 pages.");
      const doc=await PDFDocument.load(await writePdf(q.book),{updateMetadata:false});
      const entries:Record<string,Uint8Array>={};let total=0;
      for(let n=0;n<doc.getPageCount();n++){
        const part=await PDFDocument.create({updateMetadata:false});
        part.addPage((await part.copyPages(doc,[n]))[0]);
        const data=await part.save({updateFieldAppearances:false});
        total+=data.byteLength;if(total>limits.total)throw Error("ZIP split exceeds the 64 MiB output guard.");
        entries["page-"+String(n+1).padStart(3,"0")+".pdf"]=data;
      }
      bytes=zipSync(entries,{level:0});
    }
    const result=new Uint8Array(bytes);
    worker.postMessage({ok:true,result},[result.buffer]);
  }catch(e){worker.postMessage({ok:false,error:e instanceof Error?e.message:"PDF processing failed."});}
};
