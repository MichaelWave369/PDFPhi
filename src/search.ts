import type {Doc} from "./view";

export const searchLimits={query:120,pageChars:64000,totalChars:1000000,timeoutMs:18000} as const;
export type TextHit={page:number;snippet:string};
export type SearchResult={hits:TextHit[];scanned:number;total:number;partial:boolean;hasText:boolean};
export const normalizeSearch=(text:string)=>text.normalize("NFKC").replace(/[\s\u00ad]+/gu," ").trim().toLowerCase();

function untilAbort<T>(work:Promise<T>, signal:AbortSignal):Promise<T>{
  return new Promise((resolve,reject)=>{
    const abort=()=>reject(signal.reason);
    if(signal.aborted){void work.catch(()=>{});abort();return;}
    signal.addEventListener("abort",abort,{once:true});
    void work.then(resolve,reject).finally(()=>signal.removeEventListener("abort",abort));
  });
}

export async function findText(doc:Doc,input:string,signal:AbortSignal,
  progress:(pages:number)=>void):Promise<SearchResult>{
  const query=normalizeSearch(input);
  if(!query||input.length>searchLimits.query)throw Error("Enter a search phrase of 1–120 characters.");
  const result:SearchResult={hits:[],scanned:0,total:doc.numPages,partial:false,hasText:false};
  let remaining:number=searchLimits.totalChars;
  for(let i=1;i<=doc.numPages;i++){
    signal.throwIfAborted();
    if(remaining<=0){result.partial=true;break;}
    const page=await untilAbort(doc.getPage(i),signal);
    const reader=page.streamTextContent().getReader();
    const cap=Math.min(remaining,searchLimits.pageChars);
    let text="",done=false;
    try{
      while(text.length<cap){
        signal.throwIfAborted();
        const chunk=await untilAbort(reader.read(),signal);
        if(chunk.done){done=true;break;}
        for(const item of chunk.value.items){
          if(!("str" in item))continue;
          const space=cap-text.length;
          if(space<=0)break;
          text+=item.str.slice(0,space);
          if(item.hasEOL&&text.length<cap)text+=" ";
        }
      }
    }finally{
      if(!done)void reader.cancel().catch(()=>{});
      reader.releaseLock();
    }
    if(!done)result.partial=true;
    remaining-=text.length;
    const normalized=normalizeSearch(text);
    const at=normalized.indexOf(query);
    result.hasText ||= normalized.length>0;
    if(at!==-1){
      const start=Math.max(0,at-36),end=Math.min(normalized.length,at+query.length+46);
      result.hits.push({page:i,snippet:(start?"…":"")+normalized.slice(start,end)+(end<normalized.length?"…":"")});
    }
    result.scanned=i;progress(i);
  }
  return result;
}
