import { PDFDocument, PDFTextField, PDFCheckBox, PDFDropdown, PDFRadioGroup, PDFOptionList, PDFSignature, PDFArray, PDFDict, PDFName, degrees, rgb, StandardFonts } from "pdf-lib";
export const limits = { file: 32 * 1024 * 1024, total: 64 * 1024 * 1024, pages: 150, marks: 200, points: 512, image: 5 * 1024 * 1024, history: 30 } as const;
export type Point = [number, number];
export type Mark = {id: string; color: string} & (
  {kind:"text"|"signature"; text:string; at:Point; size:number; angle:number} |
  {kind:"ink"|"line"|"rectangle"|"ellipse"|"highlight"; points:Point[]} |
  {kind:"image"; bytes:Uint8Array; mime:"image/png"|"image/jpeg"; at:Point; width:number; angle:number}
);
export type FieldValue=string|boolean|string[];
export type Field = {name:string; kind:"text"|"check"|"dropdown"|"radio"|"list"|"multi-list"|"unsupported"; value:FieldValue; options?:string[]; readonly:boolean; max?:number};
export type Sheet = {id:string; source?:string; index?:number; size?:Point; turn:number; marks:Mark[]};
export type Source = {id:string; bytes:Uint8Array; fields:Field[]; complex:boolean; pages:number};
export type Book = {name:string; pages:Sheet[]; sources:Source[]; values:Record<string,FieldValue>};
export type History = {past:Book[]; now:Book; future:Book[]};
export const history = (book:Book):History => ({past:[], now:book, future:[]});
export function commit(h:History, next:Book):History {
  if(next===h.now)return h;
  const past=[...h.past.slice(-(limits.history-1)),h.now];
  const retained=(books:Book[])=>[...new Set(books.flatMap(b=>[
    ...b.sources.map(s=>s.bytes), ...b.pages.flatMap(p=>p.marks.flatMap(m=>m.kind==="image"?[m.bytes]:[])),
  ]))].reduce((n,x)=>n+x.byteLength,0);
  while(past.length&&retained([...past,next])>2*limits.total)past.shift();
  return {past,now:next,future:[]};
}
export function travel(h:History,to:"undo"|"redo"):History {
  if(to==="undo"&&h.past.length)return {past:h.past.slice(0,-1),now:h.past.at(-1)!,future:[h.now,...h.future]};
  if(to==="redo"&&h.future.length)return {past:[...h.past,h.now],now:h.future[0],future:h.future.slice(1)};
  return h;
}
export const uid=()=>crypto.randomUUID();
export const blank=(size:Point=[612,792]):Book=>({name:"Untitled",pages:[newSheet(size)],sources:[],values:{}});
export function newSheet(size:Point):Sheet{
  if(size.some(x=>!Number.isFinite(x)||x<72||x>2880))throw Error("Use dimensions from 72 to 2,880 PDF points.");
  return {id:uid(),size,turn:0,marks:[]};
}

function safeOptions(options:string[]){
  return options.length>0&&options.length<=100&&options.every(x=>x.length>0&&x.length<=120)
    &&new Set(options).size===options.length;
}
function supportedChoice(f:PDFDropdown|PDFOptionList, options:string[]){
  // pdf-lib's high-level selection writes display strings. Do not edit paired
  // display/export values that would be silently substituted by that path.
  return safeOptions(options)&&f.acroField.getOptions().every(({value,display})=>!display||display.decodeText()===value.decodeText());
}

export async function inspect(data:Uint8Array):Promise<Source> {
  if(!data.length||data.length>limits.file)throw Error("This PDF is empty or exceeds the 32 MiB per-file device guard.");
  let doc:PDFDocument;
  try { doc=await PDFDocument.load(data,{updateMetadata:false,throwOnInvalidObject:true}); }
  catch { throw Error("Cannot open this PDF. It may be corrupted, password-protected, or unsupported."); }
  if(!doc.getPageCount()||doc.getPageCount()>limits.pages)throw Error("This edition accepts 1–150 pages.");
  if(doc.catalog.has(PDFName.of("Perms")))throw Error("Certified PDFs are not editable in this edition.");
  const af=doc.catalog.lookupMaybe(PDFName.of("AcroForm"),PDFDict);
  if(af?.has(PDFName.of("XFA")))throw Error("Dynamic XFA forms are not supported.");
  if(af?.has(PDFName.of("SigFlags")))throw Error("PDFs with signature flags are not editable in this edition.");
  for(const [,entry] of doc.context.enumerateIndirectObjects()) {
    const dict=entry instanceof PDFDict?entry:("dict" in entry && entry.dict instanceof PDFDict?entry.dict:null);
    if(!dict)continue;
    const kind=dict.get(PDFName.of("S"))?.toString();
    if(dict.has(PDFName.of("JS"))||dict.has(PDFName.of("JavaScript"))||["/Launch","/JavaScript","/SubmitForm","/ImportData","/RichMediaExecute","/GoToR","/GoToE"].includes(kind??""))
      throw Error("This PDF contains active actions not supported in this edition.");
  }
  const fields=af?doc.getForm().getFields().map((f):Field=>{
    if(f instanceof PDFSignature)throw Error("PDFs with digital signature fields are not editable in this edition.");
    const base={name:f.getName(),readonly:f.isReadOnly()};
    if(f instanceof PDFTextField)return {...base,kind:"text",value:f.getText()??"",max:f.getMaxLength()};
    if(f instanceof PDFCheckBox)return {...base,kind:"check",value:f.isChecked()};
    if(f instanceof PDFRadioGroup){
      const options=f.getOptions(),value=f.getSelected()??"";
      if(safeOptions(options)&&(!value||options.includes(value)))return {...base,kind:"radio",options,value};
    }
    if(f instanceof PDFDropdown||f instanceof PDFOptionList){
      const options=f.getOptions(),selected=f.getSelected(),multi=f.isMultiselect();
      if(supportedChoice(f,options)&&selected.every(x=>options.includes(x))&&(multi||selected.length<2)){
        if(f instanceof PDFDropdown&&!multi)return {...base,kind:"dropdown",value:selected[0]??"",options};
        if(f instanceof PDFOptionList)return {...base,kind:multi?"multi-list":"list",value:multi?selected:(selected[0]??""),options};
      }
    }
    return {...base,kind:"unsupported",value:""};
  }):[];
  if(fields.length>250)throw Error("This form exceeds the 250-field device guard.");
  if(doc.getPages().some(p=>{const r=p.getCropBox();return !Number.isFinite(r.width)||!Number.isFinite(r.height)||r.width<1||r.height<1||r.width>14400||r.height>14400}))
    throw Error("Unsupported PDF page dimensions.");
  const complex=!!af||["Outlines","Names","Dests","StructTreeRoot","OCProperties","PageLabels"].some(k=>doc.catalog.has(PDFName.of(k)))||doc.getPages().some(p=>(p.node.lookupMaybe(PDFName.of("Annots"),PDFArray)?.size()??0)>0);
  return {id:uid(),bytes:data,fields,complex,pages:doc.getPageCount()};
}
const sheets=(s:Source):Sheet[]=>Array.from({length:s.pages},(_,index)=>({id:uid(),source:s.id,index,turn:0,marks:[]}));
export function openBook(source:Source,name:string):Book{return {name,pages:sheets(source),sources:[source],values:{}}}
export function canOrganize(b:Book){return !b.sources.some(s=>s.complex)}
export function merge(b:Book,sources:Source[]):Book{
  const all=[...b.sources,...sources];
  if(!canOrganize(b)||sources.some(s=>s.complex))throw Error("Merge is limited to plain PDFs without forms, links, outlines, or other document-level structures.");
  if(all.reduce((n,s)=>n+s.bytes.length,0)>limits.total||b.pages.length+sources.reduce((n,s)=>n+s.pages,0)>limits.pages)throw Error("Merge exceeds the workspace file or page guard.");
  return {...b,sources:all,pages:[...b.pages,...sources.flatMap(sheets)]};
}
export function changePage(b:Book,index:number,action:"up"|"down"|"rotate"|"duplicate"|"delete"|"append"):Book{
  if(!canOrganize(b))throw Error("Page organization is disabled for structured PDFs to protect their existing content.");
  const pages=[...b.pages], p=pages[index];
  if(!p)return b;
  const offset=index+(action==="up"?-1:1);
  if(action==="up"||action==="down"){if(!pages[offset])return b;[pages[index],pages[offset]]=[pages[offset],p];}
  if(action==="rotate")pages[index]={...p,turn:(p.turn+90)%360};
  if(action==="duplicate"||action==="append"){
    if(pages.length>=limits.pages)throw Error("Page limit reached.");
    pages.splice(action==="append"?pages.length:index+1,0,action==="append"?newSheet(p.size??[612,792]):{...p,id:uid(),marks:p.marks.map(m=>({...m,id:uid()}))});
  }
  if(action==="delete"&&pages.length>1)pages.splice(index,1);
  return {...b,pages};
}
export function movePage(b:Book,from:number,to:number):Book{
  if(!canOrganize(b))throw Error("Cannot reorder a structured PDF.");
  if(!b.pages[from]||!b.pages[to]||from===to)return b;
  const pages=[...b.pages];pages.splice(to,0,pages.splice(from,1)[0]);return {...b,pages};
}
export function markPage(b:Book,id:string,marks:Mark[]):Book{
  const total=b.pages.reduce((n,p)=>n+(p.id===id?marks:p.marks).length,0);
  const images=new Set(b.pages.flatMap(p=>(p.id===id?marks:p.marks).flatMap(m=>m.kind==="image"?[m.bytes]:[])));
  if(total>limits.marks||[...images].reduce((n,x)=>n+x.byteLength,0)>limits.total)throw Error("The overlay or image memory guard was reached.");
  return {...b,pages:b.pages.map(p=>p.id===id?{...p,marks}:p)};
}
export function fieldValue(b:Book,name:string,value:unknown):Book{
  const f=b.sources[0]?.fields.find(x=>x.name===name);
  if(!f||f.readonly||f.kind==="unsupported")throw Error("This field is not editable.");
  let next:FieldValue;
  if(f.kind==="check"&&typeof value==="boolean")next=value;
  else if(f.kind==="text"&&typeof value==="string"&&value.length<=(f.max??1000))next=value;
  else if((f.kind==="dropdown"||f.kind==="list"||f.kind==="radio")&&typeof value==="string"&&f.options?.includes(value))next=value;
  else if(f.kind==="multi-list"&&Array.isArray(value)&&f.options&&value.length<=f.options.length
    &&new Set(value).size===value.length&&value.every(x=>typeof x==="string"&&f.options!.includes(x))){
    next=f.options.filter(x=>value.includes(x));
  }else throw Error("Field value is invalid.");
  return {...b,values:{...b.values,[name]:next}};
}
const ink=(hex:string)=>rgb(...[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255) as [number,number,number]);
export async function writePdf(b:Book,only?:number,preview=false):Promise<Uint8Array>{
  if(only!==undefined&&(!canOrganize(b)||!b.pages[only]))throw Error("Page extraction is limited to plain PDFs.");
  const sources=new Map(await Promise.all(b.sources.map(async s=>[s.id,await PDFDocument.load(s.bytes,{updateMetadata:false})] as const)));
  const original=b.sources.length===1?b.sources[0]:undefined;
  const retain=only===undefined&&original&&b.pages.length===original.pages&&b.pages.every((p,i)=>p.source===original.id&&p.index===i);
  if(!retain&&!canOrganize(b))throw Error("Structured pages must retain their original order and document.");
  const doc=retain?sources.get(original.id)!:await PDFDocument.create({updateMetadata:false});
  const selected=only===undefined?b.pages:[b.pages[only]];
  const font=selected.some(p=>p.marks.some(m=>m.kind==="text"))?await doc.embedFont(StandardFonts.Helvetica):undefined;
  const script=selected.some(p=>p.marks.some(m=>m.kind==="signature"))?await doc.embedFont(StandardFonts.TimesRomanItalic):undefined;
  const embeds=new Map<Uint8Array,Awaited<ReturnType<PDFDocument["embedPng"]>>>();
  for(const [i,p] of selected.entries()){
    const page=retain?doc.getPage(i):p.source?doc.addPage((await doc.copyPages(sources.get(p.source)!,[p.index!]))[0]):doc.addPage(p.size!);
    if(p.turn)page.setRotation(degrees((page.getRotation().angle+p.turn)%360));
    for(const m of p.marks){
      const color=ink(m.color);
      if(m.kind==="text"||m.kind==="signature"){
        const chosen=m.kind==="text"?font!:script!;
        // Standard fonts support WinAnsi; refuse unsupported characters, never silently replace them.
        try { for(const line of m.text.split("\n"))chosen.encodeText(line); } catch {throw Error("This font cannot export one or more characters in an overlay.");}
        page.drawText(m.text,{x:m.at[0],y:m.at[1],font:chosen,size:m.size,color,rotate:degrees(m.angle),lineHeight:m.size*1.25});
      } else if(m.kind==="image"){
        let image=embeds.get(m.bytes);
        if(!image){image=await (m.mime==="image/png"?doc.embedPng(m.bytes):doc.embedJpg(m.bytes));embeds.set(m.bytes,image);}
        page.drawImage(image,{x:m.at[0],y:m.at[1],width:m.width,height:m.width*image.height/image.width,rotate:degrees(m.angle)});
      } else if(m.kind==="ellipse"){
        const [a,z]=m.points;if(!a||!z)continue;
        if(a[0]!==z[0]&&a[1]!==z[1])page.drawEllipse({x:(a[0]+z[0])/2,y:(a[1]+z[1])/2,xScale:Math.abs(a[0]-z[0])/2,yScale:Math.abs(a[1]-z[1])/2,borderColor:color,borderWidth:1.8});
      } else if(m.kind==="rectangle"||m.kind==="highlight"){
        const [a,z]=m.points;
        if(!a||!z)continue;
        page.drawRectangle({x:Math.min(a[0],z[0]),y:Math.min(a[1],z[1]),width:Math.abs(a[0]-z[0]),height:Math.abs(a[1]-z[1]),
          ...(m.kind==="highlight"?{color,opacity:0.25}:{borderColor:color,borderWidth:1.8})});
      } else if("points" in m){
        for(let j=1;j<m.points.length;j++)page.drawLine({start:{x:m.points[j-1][0],y:m.points[j-1][1]},end:{x:m.points[j][0],y:m.points[j][1]},color,thickness:1.8});
      }
    }
  }
  if(Object.keys(b.values).length){
    if(!retain)throw Error("Cannot move form fields to another PDF.");
    const form=doc.getForm();
    try{
      for(const [name,raw] of Object.entries(b.values)){
        const value=fieldValue(b,name,raw).values[name], f=form.getField(name);
        if(f instanceof PDFTextField&&typeof value==="string"){f.setText(value);f.defaultUpdateAppearances(form.getDefaultFont());}
        else if(f instanceof PDFCheckBox&&typeof value==="boolean"){value?f.check():f.uncheck();f.defaultUpdateAppearances();}
        else if(f instanceof PDFRadioGroup&&typeof value==="string"){f.select(value);}
        else if((f instanceof PDFDropdown||f instanceof PDFOptionList)&&
          (typeof value==="string"||(f instanceof PDFOptionList&&f.isMultiselect()&&Array.isArray(value)))){
          if(Array.isArray(value)&&!value.length)f.clear();else f.select(value);
          f.defaultUpdateAppearances(form.getDefaultFont());
        }else throw Error("Unsupported field.");
      }
    }catch{throw Error("A field could not be exported with its current value or font. Check special characters.");}
  }
  const output=await doc.save({updateFieldAppearances:false,addDefaultPage:false,objectsPerTick:preview?100:30});
  if(output.byteLength>limits.total)throw Error("Output exceeds the 64 MiB device guard.");
  return output;
}
