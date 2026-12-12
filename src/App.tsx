import {docxBlocks} from "./docx-text";
import {documentLimits,importKind} from "./document-import";
import {printPage} from "./print-image";
import type {PrintDpi} from "./print-image";
import FindInPdf from "./FindInPdf";
import {deleteDraft,readDraft,readDraftSlot,saveDraft} from "./drafts";
import type {DraftSlot} from "./drafts";
import {useEffect,useMemo,useRef,useState} from "react";
import type {PointerEvent as PE, FormEvent, ReactNode} from "react";
import {blank,canOrganize,changePage,commit,fieldValue,history,limits,markPage,merge,movePage,openBook,travel,uid} from "./core";
import type {Book,Field,FieldValue,History,Mark,Point,Source} from "./core";
import {documentLocal,docxXmlLocal,inspectLocal,photosLocal,splitLocal,validateDraftLocal,writeLocal} from "./operations";
import {loadPreview} from "./view";
import type {Doc,View} from "./view";

type Tool="browse"|Mark["kind"];
type ImageFile={bytes:Uint8Array;mime:"image/png"|"image/jpeg"};
const TOOLS: [Tool,string][]=[["browse","Look"],["text","Text"],["signature","Type signature"],["ink","Draw / sign"],["line","Line"],["rectangle","Rectangle"],["ellipse","Oval"],["highlight","Highlight"],["image","Image"]];
const SIZES:Record<string,Point>={Letter:[612,792],A4:[595.28,841.89],Legal:[612,1008]};
const message=(e:unknown)=>e instanceof Error?e.message:"The operation could not be completed.";
function safeStem(s:string){return s.replace(/\.pdf$/i,"").replace(/[\\/:*?"<>|\u0000-\u001f]/g,"-").trim().slice(0,120)||"PDFPhi"}
function download(blob:Blob,name:string){
  const url=URL.createObjectURL(blob), a=document.createElement("a");
  a.href=url;a.download=name;document.body.append(a);a.click();a.remove();
  window.setTimeout(()=>URL.revokeObjectURL(url),30000);
}
function Chrome({title,children}:{title:string;children:ReactNode}){return <section className="pane" aria-label={title}><h2>{title}</h2>{children}</section>}

function FieldEditor({f,v,save,draft,locked}:{f:Field;v:FieldValue;save:(v:FieldValue)=>void;draft:(pending:boolean)=>void;locked:boolean}){
  const [local,setLocal]=useState(String(v));
  useEffect(()=>setLocal(String(v)),[v]);
  const disabled=locked||f.readonly||f.kind==="unsupported";
  if(f.kind==="check")return <label className="check"><input type="checkbox" checked={v===true} disabled={disabled} onChange={e=>save(e.currentTarget.checked)}/>{f.name}</label>;
  if(f.kind==="multi-list"){
    const chosen=Array.isArray(v)?v:[];
    return <fieldset className="choice-field" disabled={disabled}><legend>{f.name}</legend>
      {f.options?.map(o=><label className="check" key={o}><input type="checkbox" checked={chosen.includes(o)}
        onChange={e=>save(e.currentTarget.checked?[...chosen,o]:chosen.filter(x=>x!==o))}/>{o}</label>)}
    </fieldset>;
  }
  if(f.kind==="radio")return <fieldset className="choice-field" disabled={disabled}><legend>{f.name}</legend>
    {f.options?.map(o=><label className="check" key={o}><input type="radio" name={`pdf-field:${f.name}`} checked={v===o}
      onChange={()=>save(o)}/>{o}</label>)}
  </fieldset>;
  if(f.kind==="dropdown"||f.kind==="list")return <label>{f.name}<select aria-label={f.name} disabled={disabled} value={String(v)} onChange={e=>save(e.currentTarget.value)}>{!v&&<option value="" disabled>Choose…</option>}{f.options?.map(o=><option key={o}>{o}</option>)}</select></label>;
  if(f.kind==="unsupported")return <p>{f.name} · preserved, not editable</p>;
  return <form onSubmit={e=>{e.preventDefault();if(local!==v){save(local);draft(false)}}} className="field"><label>{f.name}<textarea aria-label={f.name} rows={2} value={local} maxLength={f.max??1000} disabled={disabled} onChange={e=>{setLocal(e.currentTarget.value);draft(e.currentTarget.value!==v);}} /></label><button disabled={disabled||local===v}>Apply</button></form>;
}

function Thumb({doc,index}:{doc:Doc|null;index:number}){
  const el=useRef<HTMLCanvasElement>(null);
  useEffect(()=>{
    if(!doc)return;
    let dead=false, cancel:()=>void=()=>{};
    void doc.getPage(index+1).then(async page=>{
      if(dead||!el.current)return;
      const canvas=el.current, one=page.getViewport({scale:1}), v=page.getViewport({scale:Math.min(70/one.width,82/one.height)});
      canvas.width=Math.ceil(v.width);canvas.height=Math.ceil(v.height);
      const task=page.render({canvas,viewport:v});cancel=()=>task.cancel();await task.promise;
    }).catch(()=>{});
    return ()=>{dead=true;cancel()};
  },[doc,index]);
  return <canvas ref={el} aria-hidden="true"/>;
}

async function readImage(file:File):Promise<ImageFile>{
  if(file.size<24||file.size>limits.image)throw Error("Choose a PNG or JPEG under 5 MiB.");
  const bytes=new Uint8Array(await file.arrayBuffer()), d=new DataView(bytes.buffer);
  let mime:ImageFile["mime"],w=0,h=0;
  if(d.getUint32(0)===0x89504e47&&d.getUint32(4)===0x0d0a1a0a&&d.getUint32(12)===0x49484452){
    mime="image/png";w=d.getUint32(16);h=d.getUint32(20);
  }else if(d.getUint16(0)===0xffd8){
    mime="image/jpeg";
    for(let i=2;i+9<bytes.length;){
      if(bytes[i++]!==255)break;
      while(bytes[i]===255)i++;
      if(i+8>=bytes.length)break;
      const mark=bytes[i++], len=d.getUint16(i);
      if(mark===0xda||mark===0xd9||len<2||i+len>bytes.length)break;
      if([0xc0,0xc1,0xc2].includes(mark)&&len>=8){h=d.getUint16(i+3);w=d.getUint16(i+5);break;}
      i+=len;
    }
  }else throw Error("Only actual PNG and JPEG files are supported.");
  if(!w||!h||w*h>12_000_000)throw Error("Image is unsupported or exceeds the 12-megapixel device guard.");
  return {bytes,mime};
}

export default function App(){
  const [h,setH]=useState<History>(()=>history(blank()));const b=h.now;
  const [active,setActive]=useState(0);
  const pageIndex=Math.min(active,b.pages.length-1), sheet=b.pages[pageIndex];
  const [zoom,setZoom]=useState(1),[fit,setFit]=useState<"width"|"page">("width");
  const [printDpi,setPrintDpi]=useState<PrintDpi>(150);
  const [width,setWidth]=useState(330);
  const [tool,setTool]=useState<Tool>("browse"),[pan,setPan]=useState(false),[color,setColor]=useState("#174c83"),[size,setSize]=useState(14);
  const [text,setText]=useState(""),[image,setImage]=useState<ImageFile|null>(null),[selected,setSelected]=useState("");
  const [documentPaper,setDocumentPaper]=useState<"Letter"|"A4">("Letter");
  const [photoPaper,setPhotoPaper]=useState<"Letter"|"A4">("Letter");
  const [paper,setPaper]=useState("Letter"),[customW,setCustomW]=useState(612),[customH,setCustomH]=useState(792);
  const [loaded,setLoaded]=useState<{book:Book;doc:Doc}|null>(null),[drawing,setDrawing]=useState<Point[]>([]);
  // A proxy from an earlier book cannot paint or authorize the current view.
  const doc=loaded?.book===b?loaded.doc:null;
  const paint=useMemo(()=>({book:b,pageIndex,width,zoom,fit}),[b,pageIndex,width,zoom,fit]);
  const [status,setStatus]=useState("Open a PDF or start on this blank page."),[err,setErr]=useState(""),[previewError,setPreviewError]=useState("");
  const [busy,setBusy]=useState(false),[rendering,setRendering]=useState(true),[painted,setPainted]=useState<typeof paint|null>(null);
  const ready=painted===paint?b:null;
  const canvas=useRef<HTMLCanvasElement>(null),stage=useRef<HTMLDivElement>(null),viewport=useRef<View|null>(null);
  const tap=useRef<{id:number; x:number; y:number; paint:typeof paint}|null>(null);
  const renderTail=useRef<Promise<void>>(Promise.resolve());
  const dragPage=useRef<number|null>(null);
  const stroke=useRef<Point[]>([]), contact=useRef<number|null>(null);
  const opLock=useRef(false);
  const [pendingFields,setPendingFields]=useState<string[]>([]);
  const [draftSlot,setDraftSlot]=useState<DraftSlot>(null);
  const [draftReady,setDraftReady]=useState(false);
  const [draftNote,setDraftNote]=useState("");
  const savedDraft=useRef<Book|null>(null);
  const [prepared,setPrepared]=useState<{book:Book;file:File}|null>(null);
  const preparedFile=prepared?.book===b&&!pendingFields.length?prepared.file:null;
  const exportBlocked=busy||!!previewError||ready!==b||pendingFields.length>0;
  useEffect(()=>setPrepared(null),[b,pendingFields.length]);
  const saved=useRef<Book>(b),dirty=saved.current!==b||pendingFields.length>0;
  const file=useRef<HTMLInputElement>(null),mergeFile=useRef<HTMLInputElement>(null),imageFile=useRef<HTMLInputElement>(null);
  const sourceDocument=useRef<HTMLInputElement>(null);
  const photos=useRef<HTMLInputElement>(null),camera=useRef<HTMLInputElement>(null);
  const mark=sheet.marks.find(m=>m.id===selected);
  const allow=canOrganize(b);
  useEffect(()=>{
    let live=true;
    void readDraftSlot().then(slot=>{if(live){setDraftSlot(slot);setDraftReady(true);}})
      .catch(e=>{if(live)setDraftNote(message(e));});
    return ()=>{live=false;};
  },[]);
  useEffect(()=>{
    const box=stage.current!;
    const r=new ResizeObserver(entries=>setWidth(entries[0].contentRect.width));
    r.observe(box);return ()=>r.disconnect();
  },[]);
  useEffect(()=>{
    if(!dirty||(savedDraft.current===b&&!pendingFields.length))return;
    const warn=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue=true;};
    window.addEventListener("beforeunload",warn);return ()=>window.removeEventListener("beforeunload",warn);
  },[dirty,b,pendingFields.length,busy]);
  useEffect(()=>{
    const abort=new AbortController();
    let live=true,expired=false,task:ReturnType<typeof loadPreview>|undefined, timer:number;
    setLoaded(null);setPainted(null);setPreviewError("");setRendering(true);viewport.current=null;
    const source=b.sources.length===1?b.sources[0]:undefined;
    const untouched=source&&b.pages.length===source.pages&&Object.keys(b.values).length===0
      &&b.pages.every((p,i)=>p.source===source.id&&p.index===i&&!p.turn&&!p.marks.length);
    void (untouched?Promise.resolve(source.bytes):writeLocal(b,undefined,true,abort.signal)).then(async data=>{
      if(!live)return;
      task=loadPreview(data);
      timer=window.setTimeout(()=>{if(live){expired=true;setPreviewError("Preview timed out.");setRendering(false);void task?.destroy().catch(()=>{});}},18000);
      const proxy=await task.promise;
      if(live&&!expired){window.clearTimeout(timer);setLoaded({book:b,doc:proxy});}
    }).catch(e=>{if(live&&!expired){window.clearTimeout(timer);setPreviewError(message(e));setRendering(false);}});
    return ()=>{live=false;abort.abort();window.clearTimeout(timer);void task?.destroy().catch(()=>{});};
  },[b]);
  useEffect(()=>{
    if(!doc)return;
    let alive=true,cancel:()=>void=()=>{};
    let timeout:number|undefined, stopWait:()=>void=()=>{};
    const stop=new Promise<null>(resolve=>{stopWait=()=>resolve(null);});
    setRendering(true);setPainted(null);setPreviewError("");viewport.current=null;
    // PDF.js must release the previous render before this canvas can be reused.
    renderTail.current=renderTail.current.then(async ()=>{
      if(!alive)return;
      timeout=window.setTimeout(()=>{
        if(alive){setPreviewError("Rendering exceeded the device time guard.");setRendering(false);stopWait();cancel();}
      },15000);
      const p=await Promise.race([doc.getPage(pageIndex+1),stop]);
      if(!p||!alive||!canvas.current)return;
      const original=p.getViewport({scale:1});
      const base=fit==="page"?Math.min(width/original.width,Math.max(240,innerHeight*.70)/original.height):Math.min(1050,width)/original.width;
      const v=p.getViewport({scale:Math.min(2.75,base*zoom)});
      const ratio=Math.min(devicePixelRatio||1,2,Math.sqrt(5_000_000/(v.width*v.height)),4096/v.width,4096/v.height);
      const el=canvas.current;el.style.width=v.width+"px";el.style.height=v.height+"px";
      el.width=Math.ceil(v.width*ratio);el.height=Math.ceil(v.height*ratio);
      const task=p.render({canvas:el,viewport:v,transform:[ratio,0,0,ratio,0,0]});cancel=()=>task.cancel();
      await task.promise;
      if(alive){viewport.current=v;setPainted(paint);setRendering(false);}
    }).catch(()=>{if(alive){setPreviewError(x=>x||"This page could not be rendered safely.");setRendering(false);}})
      .finally(()=>window.clearTimeout(timeout));
    return ()=>{alive=false;window.clearTimeout(timeout);stopWait();cancel();};
  },[doc,paint]);
  useEffect(()=>{setSelected("");setPan(false);},[sheet.id,tool]);
  useEffect(()=>{tap.current=null;stroke.current=[];contact.current=null;setDrawing([])},[paint,tool,pan]);

  function edit(action:(current:Book)=>Book,label:string){
    if(opLock.current)return;
    setErr("");
    try{
      const next=action(b);
      if(next!==b){setH(commit(h,next));setStatus(label);}
    }catch(e){setErr(message(e));}
  }
  function undo(to:"undo"|"redo"){
    if(opLock.current||pendingFields.length)return;setH(x=>travel(x,to));setErr("");setStatus(to==="undo"?"Undid last change.":"Redid change.");
  }
  useEffect(()=>{
    const keys=(e:KeyboardEvent)=>{
      if((e.target as HTMLElement|null)?.closest("input,select,textarea,[contenteditable]")||opLock.current)return;
      if((e.ctrlKey||e.metaKey)&&!e.altKey&&e.key.toLowerCase()==="z"){e.preventDefault();undo(e.shiftKey?"redo":"undo");}
    };
    window.addEventListener("keydown",keys);return ()=>window.removeEventListener("keydown",keys);
  });
  function confirmReplace(){
    return !dirty||(savedDraft.current===b&&!pendingFields.length)||window.confirm("Replace this workspace? Unsaved changes will be lost.");
  }
  async function draftAction(action:"save"|"restore"|"delete"|"check"){
    if(opLock.current)return;
    if(action==="save"&&(!draftReady||exportBlocked))return;
    if((action==="restore"||action==="delete")&&(!draftReady||!draftSlot))return;
    if(action==="restore"&&(draftSlot==="unreadable"||!confirmReplace()))return;
    if(action==="save"&&draftSlot&&!window.confirm("Replace the saved local draft with this workspace?"))return;
    if(action==="delete"&&!window.confirm("Delete the saved browser draft? Your open workspace and downloaded files are unchanged."))return;
    opLock.current=true;setBusy(true);setDraftNote("");setErr("");
    try{
      if(action==="check"){
        const latest=await readDraftSlot();
        if(!latest||latest==="unreadable"||!draftSlot||draftSlot==="unreadable"||latest.id!==draftSlot.id)savedDraft.current=null;
        setDraftSlot(latest);setDraftReady(true);setDraftNote("Local draft slot checked.");
      }else if(action==="save"){
        const next=await saveDraft(b,pageIndex,draftSlot);
        savedDraft.current=b;setDraftSlot(next);setDraftNote("Draft saved on this browser.");
      }else if(action==="restore"&&draftSlot&&draftSlot!=="unreadable"){
        const stored=await readDraft(draftSlot);
        const next=await validateDraftLocal(stored.book);
        replace(next);setActive(Math.min(stored.header.active,next.pages.length-1));
        savedDraft.current=next;setTool("browse");setDraftNote("Draft restored. You can edit and export it.");
      }else if(action==="delete"){
        await deleteDraft(draftSlot);savedDraft.current=null;setDraftSlot(null);
        setDraftNote("Saved draft deleted. Your open workspace is unchanged.");
      }
    }catch(e){
      setDraftNote(message(e));
      try{const latest=await readDraftSlot();if(latest!==draftSlot)savedDraft.current=null;setDraftSlot(latest);setDraftReady(true);}
      catch{setDraftReady(false);}
    }finally{opLock.current=false;setBusy(false);}
  }
  function replace(next:Book,alreadySaved=true){setH(history(next));setPendingFields([]);if(alreadySaved)saved.current=next;setActive(0);setSelected("");setZoom(1);}
  async function inspectFile(f:File):Promise<Source>{
    if(!f.size||f.size>limits.file)throw Error("Choose a PDF under 32 MiB.");
    return inspectLocal(new Uint8Array(await f.arrayBuffer()));
  }
  async function importFiles(files:File[],append:boolean){
    if(!files.length||opLock.current||(!append&&!confirmReplace()))return;
    if(files.length>20||files.reduce((n,f)=>n+f.size,0)>limits.total){setErr("Choose at most 20 files and 64 MiB per import.");return;}
    opLock.current=true;setBusy(true);setErr("");
    try{
      const sources:Source[]=[];
      for(const f of files) sources.push(await inspectFile(f));
      if(append) {const clean=b.sources.length===0&&b.pages.length===1&&!dirty&&!b.pages[0].marks.length;
        const next=clean?merge(openBook(sources[0],safeStem(files[0].name)),sources.slice(1)):merge(b,sources);
        setH(commit(h,next));
      }else replace(mergeIfNeeded(openBook(sources[0],safeStem(files[0].name)),sources.slice(1)));
      setStatus(append||files.length>1?"PDF pages combined.":"PDF opened locally.");setTool("browse");
    }catch(e){setErr(message(e));}
    finally{opLock.current=false;setBusy(false);}
  }
  async function openSourceDocument(input:File){
    if(opLock.current||!confirmReplace())return;
    opLock.current=true;setBusy(true);setErr("");
    try{
      const format=importKind(input.name);
      const cap=format==="docx"?documentLimits.docxFile:documentLimits.textFile;
      if(!input.size||input.size>cap)throw Error(format==="docx"?"Choose a DOCX under 8 MiB.":"Choose a text file under 512 KiB.");
      const bytes=new Uint8Array(await input.arrayBuffer());
      const source=await documentLocal(format==="docx"?{blocks:docxBlocks(await docxXmlLocal(bytes))}:{bytes,format},documentPaper);
      replace(openBook(source,safeStem(input.name.replace(/\.[^.]+$/,""))),false);setTool("browse");
      setStatus("Document converted locally. Review the PDF and save a copy.");
    }catch(e){setErr(message(e));}
    finally{opLock.current=false;setBusy(false);}
  }
  async function addPhotos(files:File[]){
    if(!files.length||opLock.current||!allow)return;
    opLock.current=true;setBusy(true);setErr("");
    try{
      const source=await photosLocal(files,photoPaper);
      const blankStart=b.sources.length===0&&b.name==="Untitled"&&b.pages.length===1&&!dirty&&!sheet.marks.length;
      const next=blankStart?openBook(source,"Job photos"):merge(b,[source]);
      setH(commit(h,next));setActive(blankStart?0:b.pages.length);setTool("browse");
      setStatus(`${source.pages} photo ${source.pages===1?"page":"pages"} added locally.`);
    }catch(e){setErr(message(e));}
    finally{opLock.current=false;setBusy(false);}
  }
  function mergeIfNeeded(book:Book,rest:Source[]){return rest.length?merge(book,rest):book;}
  function create(e:FormEvent){
    e.preventDefault();if(opLock.current||!confirmReplace())return;
    try{replace(blank(paper==="Custom"?[customW,customH]:SIZES[paper]));setStatus("Blank PDF created.");setErr("");}
    catch(x){setErr(message(x));}
  }
  function anchor(point:Point,kind:Tool){
    if(kind==="browse"||["ink","line","rectangle","ellipse","highlight"].includes(kind))return;
    const angle=viewport.current?.rotation??0;
    try{
      let next:Mark;
      if(kind==="image"){
        if(!image)throw Error("Choose a local PNG or JPEG first.");
        next={id:uid(),kind,...image,color,at:point,width:Math.min(280,Math.max(60,size*8)),angle};
      }else if(kind==="text"||kind==="signature"){
        if(!text.trim())throw Error("Enter text to place first.");
        next={id:uid(),kind,text:text.trim(),color,at:point,size,angle};
      }else return;
      edit(book=>markPage(book,sheet.id,[...sheet.marks,next]),"Overlay added.");setSelected(next.id);
    }catch(e){setErr(message(e));}
  }
  function coords(e:PE):Point|null{
    const el=canvas.current,v=viewport.current;
    if(!el||!v||ready!==b||rendering)return null;
    const r=el.getBoundingClientRect();
    const ux=Math.min(1,Math.max(0,(e.clientX-r.left)/r.width)),uy=Math.min(1,Math.max(0,(e.clientY-r.top)/r.height));
    return v.convertToPdfPoint(ux*v.width,uy*v.height) as Point;
  }
  function down(e:PE<HTMLDivElement>){
    if(tool==="browse"||pan||busy||e.button!==0||!e.isPrimary||contact.current!==null)return;
    const p=coords(e);if(!p)return;
    if(["ink","line","rectangle","ellipse","highlight"].includes(tool)){
      e.preventDefault();contact.current=e.pointerId;e.currentTarget.setPointerCapture(e.pointerId);stroke.current=[p];setDrawing([p]);
    }else tap.current={id:e.pointerId,x:e.clientX,y:e.clientY,paint};
  }
  function move(e:PE){
    if(tap.current?.id===e.pointerId&&Math.hypot(e.clientX-tap.current.x,e.clientY-tap.current.y)>8)tap.current=null;
    if(contact.current!==e.pointerId)return;
    const p=coords(e);if(!p)return;
    const s=stroke.current;
    if(tool==="ink"&&s.length<limits.points-1)s.push(p);
    else if(tool!=="ink")s[1]=p;
    setDrawing([...s]);
  }
  function end(e:PE,save:boolean){
    const start=tap.current;
    if(start?.id===e.pointerId){
      tap.current=null;
      if(save&&!pan&&!busy&&start.paint===paint&&Math.hypot(e.clientX-start.x,e.clientY-start.y)<=8){
        const point=coords(e);if(point)anchor(point,tool);
      }
      return;
    }
    if(contact.current!==e.pointerId)return;contact.current=null;
    const p=save?coords(e):null, s=stroke.current;stroke.current=[];setDrawing([]);
    if(!p||!s.length||!(tool==="ink"||tool==="line"||tool==="rectangle"||tool==="ellipse"||tool==="highlight"))return;
    const points=tool==="ink"?[...s,p]:[s[0],p];
    if(points.every(x=>x[0]===points[0][0]&&x[1]===points[0][1]))return;
    const next:Mark={id:uid(),kind:tool,points,color:tool==="highlight"&&color==="#174c83"?"#efbe24":color};
    edit(book=>markPage(book,sheet.id,[...sheet.marks,next]),"Annotation added.");setSelected(next.id);
  }
  const mapped=drawing.map(([x,y])=>viewport.current?.convertToViewportPoint(x,y)??[0,0]);
  async function exportFile(only?:number,split=false){
    if(opLock.current||previewError||ready!==b||pendingFields.length)return;
    opLock.current=true;setBusy(true);setErr("");
    try{
      const data=await (split?splitLocal(b):writeLocal(b,only));
      download(new Blob([new Uint8Array(data)],{type:split?"application/zip":"application/pdf"}),
        safeStem(b.name)+(split?"-split.zip":(only===undefined?"-edited":`-page-${only+1}`)+".pdf"));
      if(only===undefined&&!split)saved.current=b;
      setStatus("Download requested. Check your browser's Downloads or Files.");
    }catch(e){setErr(message(e));}
    finally{opLock.current=false;setBusy(false);}
  }
  async function prepareShare(){
    if(opLock.current||exportBlocked||preparedFile)return;
    setErr("");
    if(typeof navigator.share!=="function"||typeof navigator.canShare!=="function"){
      setStatus("This browser cannot share PDF files directly. Use Save PDF instead.");return;
    }
    opLock.current=true;setBusy(true);
    try{
      const data=await writeLocal(b);
      const file=new File([new Uint8Array(data)],safeStem(b.name)+"-edited.pdf",{type:"application/pdf"});
      if(!navigator.canShare({files:[file]})){
        setStatus("This browser cannot share this PDF directly. Use Save PDF instead.");return;
      }
      setPrepared({book:b,file});
      setStatus("PDF ready. Tap Open share menu and choose where it goes.");
    }catch(e){setErr(message(e));}
    finally{opLock.current=false;setBusy(false);}
  }
  async function openShare(){
    if(opLock.current||exportBlocked||!preparedFile)return;
    setErr("");
    opLock.current=true;setBusy(true);
    try{
      const payload={files:[preparedFile]};
      if(typeof navigator.share!=="function"||typeof navigator.canShare!=="function"||!navigator.canShare(payload)){
        setPrepared(null);
        setStatus("This browser cannot share this PDF directly. Use Save PDF instead.");return;
      }
      // Called synchronously by the dedicated second click before any await.
      await navigator.share(payload);
      setPrepared(null);
      setStatus("PDF handed to your device. Check the chosen app to confirm it was sent or saved.");
    }catch(e){
      if(e instanceof DOMException&&e.name==="AbortError"){
        setStatus("Sharing canceled or no apps available. Nothing was saved by PDFPhi.");
      }else setErr("The share menu could not complete. Try again or use Save PDF.");
    }finally{opLock.current=false;setBusy(false);}
  }
  function exportImage(){
    if(opLock.current||!canvas.current||ready!==b||previewError)return;
    canvas.current.toBlob(blob=>{
      if(blob){download(blob,safeStem(b.name)+`-page-${pageIndex+1}.png`);setStatus("Page PNG download requested.");}
      else setErr("Could not encode the page image.");
    },"image/png");
  }
  async function exportPrint(){
    if(opLock.current||exportBlocked||!doc)return;
    opLock.current=true;setBusy(true);setErr("");
    try{
      const png=await printPage(doc,pageIndex,printDpi);
      download(png,safeStem(b.name)+`-page-${pageIndex+1}-${printDpi}dpi.png`);
      setStatus(`${printDpi} DPI page PNG download requested.`);
    }catch(e){setErr(message(e));}
    finally{opLock.current=false;setBusy(false);}
  }
  const shown=Array.from({length:Math.min(5,b.pages.length)},(_,i)=>i+Math.max(0,Math.min(b.pages.length-5,pageIndex-2)));
  return <main>
    <header className="mast"><div className="brand"><span className="logo" aria-hidden="true">Φ</span><div><h1>PDFPhi</h1><p>Field document studio · R0.7</p></div></div><span className="privacy"><i/> On-device editing</span></header>
    <section className="workbar" aria-label="Document actions">
      <button className="primary" disabled={busy} onClick={()=>file.current?.click()}>Open PDF</button>
      <button disabled={busy||!allow} onClick={()=>mergeFile.current?.click()}>Combine PDFs</button>
      <button disabled={busy||!h.past.length||pendingFields.length>0} onClick={()=>undo("undo")}>Undo</button><button disabled={busy||!h.future.length||pendingFields.length>0} onClick={()=>undo("redo")}>Redo</button>
      <button disabled={exportBlocked||!!preparedFile} onClick={()=>void prepareShare()}>Share PDF</button>
      <button className="download" disabled={exportBlocked} onClick={()=>void exportFile()}>Save PDF</button>
      <input hidden type="file" accept=".pdf,application/pdf" multiple ref={file} onChange={e=>{void importFiles(Array.from(e.currentTarget.files??[]),false);e.currentTarget.value="";}}/>
      <input hidden type="file" accept=".pdf,application/pdf" multiple ref={mergeFile} onChange={e=>{void importFiles(Array.from(e.currentTarget.files??[]),true);e.currentTarget.value="";}}/>
    </section>
    {preparedFile&&<div className="share-ready" aria-label="Prepared PDF">
      <span><strong>{preparedFile.name}</strong> · Ready for your device’s share menu.</span>
      <div className="tinybar"><button className="primary" disabled={exportBlocked} onClick={()=>void openShare()}>Open share menu</button>
      <button disabled={busy} onClick={()=>{setPrepared(null);setStatus("Prepared copy discarded. Your document is unchanged.");}}>Discard share copy</button></div>
    </div>}
    <details className="photo-tools">
      <summary>Local draft{draftSlot?" · saved":""}</summary>
      <p>Save one editable draft in this browser, including the PDF, applied fields and overlays. Nothing is saved here automatically.</p>
      <p>Drafts aren’t encrypted by PDFPhi. Avoid saving sensitive documents on a shared device. Browser storage can be cleared; use Save PDF for a separate copy.</p>
      {draftSlot==="unreadable"?<p>Saved draft is unreadable. You can delete it.</p>:draftSlot&&<p className="draft-label"><strong>{draftSlot.name}</strong> · {new Date(draftSlot.time).toLocaleString()}</p>}
      <div className="tinybar">
        <button disabled={!draftReady||exportBlocked} onClick={()=>void draftAction("save")}>Save local draft</button>
        <button disabled={busy||!draftReady||!draftSlot||draftSlot==="unreadable"} onClick={()=>void draftAction("restore")}>Resume draft</button>
        <button disabled={busy||!draftReady||!draftSlot} onClick={()=>void draftAction("delete")}>Delete draft</button>
        <button disabled={busy} onClick={()=>void draftAction("check")}>Check drafts</button>
      </div>
      {draftNote&&<p role="status">{draftNote}</p>}
    </details>
    <details className="photo-tools"><summary>Text &amp; Word to PDF</summary>
      <p>Convert TXT, LOG, Markdown or DOCX text into a new PDF. Your source file is not changed.</p>
      <p>DOCX is a text-first conversion, not a Word layout replica. Images, headers, fonts and page design aren’t carried over.</p>
      <div className="tinybar"><label>Document paper <select aria-label="Document paper" disabled={busy} value={documentPaper} onChange={e=>setDocumentPaper(e.currentTarget.value==="A4"?"A4":"Letter")}><option>Letter</option><option>A4</option></select></label>
        <button disabled={busy} onClick={()=>sourceDocument.current?.click()}>Choose document</button></div>
      <input ref={sourceDocument} aria-label="Text or Word document" hidden type="file" accept=".txt,.log,.md,.markdown,.docx,text/plain,text/markdown,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        onChange={e=>{const input=e.currentTarget.files?.[0];e.currentTarget.value="";if(input)void openSourceDocument(input);}}/>
    </details>
    <details className="photo-tools"><summary>Photos to PDF</summary>
      <p>One photo per page. Start from a blank workspace or append to a plain PDF, then use Save PDF. To keep an interactive form intact, save photos as a separate PDF.</p>
      <div className="tinybar"><label>Photo paper<select value={photoPaper} disabled={busy} onChange={e=>setPhotoPaper(e.currentTarget.value==="A4"?"A4":"Letter")}><option>Letter</option><option>A4</option></select></label>
        <button disabled={busy||!allow} onClick={()=>photos.current?.click()}>Choose photos</button>
        <button disabled={busy||!allow} onClick={()=>camera.current?.click()}>Take photo</button></div>
      <p>JPEG or PNG · Up to 12 at a time. Camera option depends on your device.</p>
      <input ref={photos} aria-label="Photo files" hidden type="file" accept="image/jpeg,image/png,.jpg,.jpeg,.png" multiple onChange={e=>{void addPhotos(Array.from(e.currentTarget.files??[]));e.currentTarget.value="";}}/>
      <input ref={camera} aria-label="Camera photo" hidden type="file" accept="image/jpeg,image/png" capture="environment" onChange={e=>{void addPhotos(Array.from(e.currentTarget.files??[]));e.currentTarget.value="";}}/>
    </details>
    <div className="docline"><strong>{b.name}</strong>{pendingFields.length>0&&<span role="status">Apply pending form edits before saving.</span>}<a className="mobile-jump" href="#fill-mark">Fill & mark ↓</a><span>{dirty?"Unexported changes":"Local workspace"} · {b.pages.length} {b.pages.length===1?"page":"pages"}</span></div>
    <div className="layout">
      <Chrome title="Pages">
        <FindInPdf doc={doc} jump={i=>{setActive(i);const box=stage.current;if(box){box.scrollTop=0;box.scrollLeft=0;} document.getElementById("pdf-preview")?.scrollIntoView({block:"nearest"});}}/>
        <div className="paging"><button disabled={pageIndex===0} onClick={()=>setActive(pageIndex-1)} aria-label="Previous page">‹</button><label><span>Go to page</span><select value={pageIndex} onChange={e=>setActive(+e.currentTarget.value)}>{b.pages.map((p,i)=><option key={p.id} value={i}>{i+1} / {b.pages.length}</option>)}</select></label><button disabled={pageIndex===b.pages.length-1} onClick={()=>setActive(pageIndex+1)} aria-label="Next page">›</button></div>
        <div className="thumbs">{shown.map(i=><button key={b.pages[i].id} type="button" draggable={allow&&!busy}
          onDragStart={e=>{dragPage.current=i;e.dataTransfer.setData("text/plain","PDFPhi page");e.dataTransfer.effectAllowed="move";}}
          onDragOver={e=>{if(dragPage.current!==null)e.preventDefault();}}
          onDragEnd={()=>{dragPage.current=null;}}
          onDrop={e=>{const from=dragPage.current;dragPage.current=null;if(from===null)return;e.preventDefault();edit(book=>movePage(book,from,i),"Page reordered.");setActive(i);}}
          aria-label={`Page ${i+1}`} aria-current={i===pageIndex?"page":undefined} onClick={()=>setActive(i)}><Thumb doc={doc} index={i}/><span>{i+1}</span></button>)}</div>
        <details><summary>Organize pages</summary>
          {!allow&&<p>Page changes are disabled for forms and structured PDFs to preserve their original content.</p>}
          <div className="tinybar">{([["up","Move earlier"],["down","Move later"],["rotate","Rotate"],["duplicate","Duplicate"],["delete","Delete page"],["append","Add blank"]] as const).map(([k,label])=><button key={k}
            disabled={busy||!allow||(k==="up"&&pageIndex===0)||(k==="down"&&pageIndex===b.pages.length-1)||(k==="delete"&&b.pages.length===1)}
            onClick={()=>{edit(book=>changePage(book,pageIndex,k),label+".");if(k==="up"||k==="down")setActive(pageIndex+(k==="up"?-1:1));}}>{label}</button>)}
            <button disabled={busy||!allow||ready!==b} onClick={()=>void exportFile(pageIndex)}>Extract page</button>
            <button disabled={busy||!allow||ready!==b||b.pages.length<2||b.pages.length>20} onClick={()=>void exportFile(undefined,true)}>Split to ZIP</button>
          </div>
        </details>
        <details><summary>New blank PDF</summary><form onSubmit={create}><label>Paper size<select value={paper} onChange={e=>setPaper(e.currentTarget.value)}>{[...Object.keys(SIZES),"Custom"].map(x=><option key={x}>{x}</option>)}</select></label>
          {paper==="Custom"&&<div className="tinybar"><label>Width (pt)<input type="number" min="72" max="2880" value={customW} onChange={e=>setCustomW(+e.currentTarget.value)}/></label><label>Height (pt)<input type="number" min="72" max="2880" value={customH} onChange={e=>setCustomH(+e.currentTarget.value)}/></label></div>}
          <button disabled={busy}>Create PDF</button></form></details>
      </Chrome>
      <section id="pdf-preview" className="work" aria-label="Document preview">
        <div className="viewbar"><button onClick={()=>setZoom(z=>Math.max(.5,z-.25))} aria-label="Zoom out">−</button><span>{Math.round(zoom*100)}% of fit</span><button onClick={()=>setZoom(z=>Math.min(3,z+.25))} aria-label="Zoom in">+</button><button aria-pressed={fit==="width"} onClick={()=>{setFit("width");setZoom(1)}}>Fit width</button><button aria-pressed={fit==="page"} onClick={()=>{setFit("page");setZoom(1)}}>Fit page</button><button disabled={busy||ready!==b||!!previewError} onClick={exportImage}>Page PNG</button>{tool!=="browse"&&<button aria-pressed={pan} onClick={()=>setPan(x=>!x)}>Pan page</button>}</div>
        <details className="print-tools"><summary>Print-quality PNG</summary>
          <p>Export the current page at a fixed resolution, independent of preview zoom.</p>
          <div className="tinybar"><label>Print resolution <select aria-label="Print resolution" disabled={busy} value={printDpi} onChange={e=>setPrintDpi(e.currentTarget.value==="300"?300:150)}>
            <option value="150">150 DPI</option><option value="300">300 DPI</option></select></label>
            <button disabled={exportBlocked||!doc} onClick={()=>void exportPrint()}>Save print PNG</button>
          </div>
        </details>
        <div className="stage" ref={stage} onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();void importFiles(Array.from(e.dataTransfer.files),false);}}>
          {(busy||rendering)&&<div className="progress" role="status">{busy?"Working locally…":"Rendering page…"}</div>}
          {previewError&&<p className="error" role="alert">{previewError} Undo an edit or open a supported PDF.</p>}
          <div className={`sheet ${tool==="browse"||pan?"":`tool-${tool}`}`} onPointerDown={down} onPointerMove={move} onPointerUp={e=>end(e,true)} onPointerCancel={e=>end(e,false)} onLostPointerCapture={e=>end(e,false)}>
            <canvas ref={canvas} aria-label={`PDF preview, page ${pageIndex+1}`} className={ready===b?"":"dim"}/>
            {mapped.length>1&&<svg aria-hidden="true" width={viewport.current?.width} height={viewport.current?.height}>{tool==="ellipse"?<ellipse cx={(mapped[0][0]+mapped[1][0])/2} cy={(mapped[0][1]+mapped[1][1])/2} rx={Math.abs(mapped[0][0]-mapped[1][0])/2} ry={Math.abs(mapped[0][1]-mapped[1][1])/2} fill="none" stroke={color}/>:tool==="rectangle"||tool==="highlight"?
              <rect x={Math.min(mapped[0][0],mapped[1][0])} y={Math.min(mapped[0][1],mapped[1][1])} width={Math.abs(mapped[0][0]-mapped[1][0])} height={Math.abs(mapped[0][1]-mapped[1][1])} fill={tool==="highlight"?"#efbe2455":"none"} stroke={color}/>:
              <polyline points={mapped.map(p=>p.join(",")).join(" ")} stroke={color} strokeWidth="2" fill="none"/>}</svg>}
          </div>
        </div>
      </section>
      <Chrome title="Fill & mark">
        <span id="fill-mark"/>
        <div className="toolgrid" aria-label="Overlay tools">{TOOLS.map(([key,label])=><button key={key} aria-pressed={tool===key} onClick={()=>setTool(key)}>{label}</button>)}</div>
        {tool!=="browse"&&<div className="properties">
          {tool==="text"||tool==="signature"?<label>{tool==="signature"?"Type your signature":"Overlay text"}<textarea rows={3} maxLength={300} value={text} onChange={e=>setText(e.currentTarget.value)}/></label>:null}
          {tool==="image"&&<><input type="file" ref={imageFile} accept="image/png,image/jpeg" hidden onChange={e=>{const f=e.currentTarget.files?.[0];e.currentTarget.value="";if(f)void readImage(f).then(x=>{setImage(x);setStatus("Image ready. Tap the page to place it.");}).catch(e=>setErr(message(e)));}}/><button onClick={()=>imageFile.current?.click()}>Choose PNG or JPEG</button></>}
          <div className="tinybar"><label>Color<input type="color" value={color} onChange={e=>setColor(e.currentTarget.value)}/></label>
          {["text","signature","image"].includes(tool)&&<label>{tool==="image"?"Image size":"Text size"}<input type="number" min="8" max="72" value={size} onChange={e=>setSize(Math.min(72,Math.max(8,+e.currentTarget.value)))}/></label>}</div>
          <p><a className="mobile-jump" href="#pdf-preview">Go to page ↑</a></p>
          <p>{["text","signature","image"].includes(tool)?"Tap the page to place it. Use Pan page to scroll without placing a mark.":"Press and drag on the page. Turn on Pan page by the zoom controls to scroll without marking."}</p>
          {["text","signature","image"].includes(tool)&&<button disabled={ready!==b||busy} onClick={()=>{const v=viewport.current;if(v)anchor(v.convertToPdfPoint(v.width*.25,v.height*.61) as Point,tool);}}>Place without pointer</button>}
          {["ink","signature"].includes(tool)&&<small>Visual mark only, not a cryptographic signature.</small>}
        </div>}
        {b.sources[0]?.fields.length>0&&<details open><summary>Form fields ({b.sources[0].fields.length})</summary><p>Apply text changes before saving.</p>{b.sources[0].fields.map(f=><FieldEditor key={b.sources[0].id+f.name} f={f} locked={busy} v={Object.hasOwn(b.values,f.name)?b.values[f.name]:f.value} save={v=>edit(book=>fieldValue(book,f.name,v),"Form field updated.")}
          draft={pending=>setPendingFields(names=>pending?[...new Set([...names,f.name])]:names.filter(n=>n!==f.name))}/>)}</details>}
        {sheet.marks.length>0&&<details open><summary>Page overlays ({sheet.marks.length})</summary><label>Select overlay<select value={selected} onChange={e=>setSelected(e.currentTarget.value)}><option value="">Select…</option>{sheet.marks.map((m,i)=><option key={m.id} value={m.id}>{i+1}. {m.kind}</option>)}</select></label>
          {mark&&<div className="tinybar">{mark.kind==="text"||mark.kind==="signature"?<button onClick={()=>edit(book=>markPage(book,sheet.id,sheet.marks.map(m=>m.id===selected?{...mark,text:text.trim()||mark.text}:m)),"Overlay text updated.")}>Use editor text</button>:null}
            {(["text","signature","image"].includes(mark.kind))&&<button onClick={()=>edit(book=>markPage(book,sheet.id,sheet.marks.map(m=>m.id===selected&&"at" in m?{...m,at:[m.at[0]+8,m.at[1]]}:m)),"Moved overlay right.")}>Nudge +X</button>}
            <button onClick={()=>edit(book=>markPage(book,sheet.id,sheet.marks.filter(m=>m.id!==selected)),"Overlay removed.")}>Remove overlay</button></div>}
        </details>}
      </Chrome>
    </div>
    <footer><span role="status">{status}</span>{err&&<span className="error" role="alert">{err}</span>}<small>Edits stay in this tab unless you save a local draft or export a PDF. Annotations are burned into page content; highlights are not redaction.</small></footer>
  </main>;
}
