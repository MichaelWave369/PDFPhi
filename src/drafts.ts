import type {Book} from "./core";

export const draftLimit=32*1024*1024;
type Header={version:1;id:string;name:string;time:number;active:number};
export type Draft={header:Header;book:Book};
export type DraftSlot=Header|"unreadable"|null;

export function assertDraftSize(b:Book){
  const buffers=new Set([...b.sources.map(s=>s.bytes),...b.pages.flatMap(p=>p.marks.flatMap(m=>m.kind==="image"?[m.bytes]:[]))]);
  if([...buffers].reduce((n,x)=>n+x.byteLength,0)>draftLimit)throw Error("This draft exceeds the 32 MiB local draft limit. Use Save PDF instead.");
}

function header(v:unknown):DraftSlot{
  if(v===undefined)return null;
  if(!v||typeof v!=="object")return "unreadable";
  const h=v as Header;
  return h.version===1&&typeof h.id==="string"&&typeof h.name==="string"&&h.name.length<=120
    &&Number.isSafeInteger(h.time)&&h.time>0&&h.time<=8.64e15&&Number.isInteger(h.active)&&h.active>=0?h:"unreadable";
}

function access<T>(mode:IDBTransactionMode,body:(s:IDBObjectStore,done:(v:T)=>void,fail:(e:Error)=>void)=>void):Promise<T>{
  return new Promise((resolve,reject)=>{
    let db:IDBDatabase|undefined, tx:IDBTransaction|undefined, ended=false,value:T;
    const finish=(e?:Error)=>{
      if(ended)return;
      ended=true;window.clearTimeout(timer);db?.close();
      if(e)reject(e);else resolve(value);
    };
    const refuse=(e:Error)=>{try{tx?.abort()}catch{/* already closed */}finish(e);};
    const timer=window.setTimeout(()=>refuse(Error("Local draft storage did not respond. Check Drafts again; keep a PDF download as backup.")),7000);
    try{
      const open=indexedDB.open("pdfphi-drafts",1);
      open.onupgradeneeded=()=>{
        if(ended){open.transaction?.abort();return;}
        open.result.createObjectStore("draft");
      };
      open.onblocked=()=>refuse(Error("Close other PDFPhi tabs and try local draft storage again."));
      open.onerror=()=>finish(Error("Local draft storage is unavailable in this browser."));
      open.onsuccess=()=>{
        if(ended){open.result.close();return;}
        db=open.result;
        db.onversionchange=()=>db?.close();
        try{
          tx=db.transaction("draft",mode);
          tx.oncomplete=()=>finish();
          tx.onabort=()=>finish(Error("Local draft storage did not commit. Check browser storage, or use Save PDF."));
          body(tx.objectStore("draft"),v=>{value=v;},refuse);
        }catch{refuse(Error("Local draft storage is unavailable in this browser."));}
      };
    }catch{finish(Error("Local draft storage is unavailable in this browser."));}
  });
}
export const readDraftSlot=()=>access<DraftSlot>("readonly",(s,done)=>{
  const r=s.get("header");r.onsuccess=()=>done(header(r.result));
});
function matches(expected:DraftSlot,actual:DraftSlot){
  return typeof actual==="object"&&actual!==null&&typeof expected==="object"&&expected!==null?actual.id===expected.id:actual===expected;
}
export const readDraft=(expected:Header)=>access<Draft>("readonly",(s,done,fail)=>{
  const r=s.get("header");
  r.onsuccess=()=>{
    const h=header(r.result);
    if(!h||h==="unreadable"||!matches(expected,h)){fail(Error("The saved draft changed in another tab. Check the updated slot and try again."));return;}
    const payload=s.get("book");
    payload.onsuccess=()=>{if(!payload.result){fail(Error("The saved draft is incomplete."));return;}done({header:h,book:payload.result});};
  };
});
export function saveDraft(book:Book,active:number,expected:DraftSlot){
  if(book.sources.length>150)throw Error("This workspace has too many source PDFs for a local draft. Use Save PDF instead.");
  assertDraftSize(book);
  const next:Header={version:1,id:crypto.randomUUID(),name:book.name,time:Date.now(),active};
  return access<Header>("readwrite",(s,done,fail)=>{
    const r=s.get("header");
    r.onsuccess=()=>{
      if(!matches(expected,header(r.result))){fail(Error("The saved draft changed in another tab. Review it before overwriting."));return;}
      try{s.put(book,"book");s.put(next,"header");done(next);}
      catch{fail(Error("The draft could not be written to browser storage."));}
    };
  });
}
export function deleteDraft(expected:DraftSlot){
  return access<void>("readwrite",(s,done,fail)=>{
    const r=s.get("header");
    r.onsuccess=()=>{
      if(!matches(expected,header(r.result))){fail(Error("The saved draft changed in another tab. Review it before deleting."));return;}
      s.delete("book");s.delete("header");done(undefined);
    };
  });
}
