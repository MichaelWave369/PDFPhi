import {useEffect,useRef,useState} from "react";
import type {FormEvent} from "react";
import {findText,normalizeSearch,searchLimits} from "./search";
import type {SearchResult} from "./search";
import type {Doc} from "./view";

export default function FindInPdf({doc,jump}:{doc:Doc|null;jump:(page:number)=>void}){
  const [query,setQuery]=useState(""),[result,setResult]=useState<SearchResult|null>(null);
  const [status,setStatus]=useState("");
  const [running,setRunning]=useState(false);
  const current=useRef<AbortController|null>(null);
  function stop(){
    const active=current.current;
    current.current=null;
    active?.abort();
  }
  useEffect(()=>{stop();setResult(null);setRunning(false);setStatus("");return stop;},[doc]);
  async function search(event:FormEvent){
    event.preventDefault();
    if(!doc||!normalizeSearch(query)||current.current)return;
    const run=new AbortController();current.current=run;
    let timeout=false;
    const timer=window.setTimeout(()=>{timeout=true;run.abort();},searchLimits.timeoutMs);
    setResult(null);setRunning(true);setStatus("Searching locally…");
    try{
      const found=await findText(doc,query,run.signal,i=>{
        if(current.current===run)setStatus(`Searching locally: ${i} of ${doc.numPages} pages…`);
      });
      if(current.current!==run)return;
      setResult(found);
      const count=found.hits.length;
      setStatus(!found.hasText&&!found.partial?"No PDF text found. Scanned images need OCR, which is not included."
        :`${count?count===1?"1 matching page":count+" matching pages":"No matching pages"}.${found.partial?" Search reached a device limit; results may be incomplete.":""}`);
    }catch{
      if(current.current===run)setStatus(timeout?"Search stopped at the device time limit. No complete result is available.":"This PDF’s text could not be read safely.");
    }finally{
      window.clearTimeout(timer);
      if(current.current===run){current.current=null;setRunning(false);}
    }
  }
  return <details className="pdf-search">
    <summary>Find in PDF</summary>
    <form onSubmit={e=>void search(e)}>
      <label>Search PDF text<input type="search" value={query} maxLength={searchLimits.query}
        onChange={e=>{stop();setQuery(e.currentTarget.value);setResult(null);setStatus("");setRunning(false);}}/></label>
      <div className="tinybar"><button disabled={!doc||!normalizeSearch(query)||running}>Find</button>
        {running&&<button type="button" onClick={()=>{stop();setRunning(false);setStatus("Search cancelled.");}}>Cancel search</button>}</div>
    </form>
    <p>Searches the current PDF text on this device. It doesn’t read text in photos.</p>
    <p role="status">{status}</p>
    {doc&&!!result?.hits.length&&<ol aria-label="Matching PDF pages">{result.hits.map(hit=><li key={hit.page}>
      <button type="button" onClick={()=>jump(hit.page-1)}><strong>Go to page {hit.page}</strong><small>{hit.snippet}</small></button>
    </li>)}</ol>}
  </details>;
}
