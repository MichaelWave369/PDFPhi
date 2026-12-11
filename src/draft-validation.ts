import {canOrganize,fieldValue,inspect,limits,writePdf} from "./core";
import type {Book,Point,Source} from "./core";
import {assertDraftSize} from "./drafts";

const obj=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const id=(v:unknown):v is string=>typeof v==="string"&&/^[0-9a-f-]{36}$/i.test(v);
const num=(v:unknown,min:number,max:number):v is number=>typeof v==="number"&&Number.isFinite(v)&&v>=min&&v<=max;
const point=(v:unknown,min=-1e6,max=1e6):v is Point=>
  Array.isArray(v)&&v.length===2&&num(v[0],min,max)&&num(v[1],min,max);
const binary=(v:unknown,max:number):v is Uint8Array=>v instanceof Uint8Array&&v.byteLength>0&&v.byteLength<=max;
const bad=():never=>{throw Error("This local draft is damaged or unsupported. The current workspace was not replaced.");};

export async function validateDraft(raw:unknown):Promise<Book>{
  if(!obj(raw)||typeof raw.name!=="string"||!raw.name.length||raw.name.length>120||!Array.isArray(raw.pages)
    ||!raw.pages.length||raw.pages.length>limits.pages||!Array.isArray(raw.sources)||raw.sources.length>limits.pages||!obj(raw.values))return bad();
  const ids=new Set<string>();
  const srcs=new Map<string,number>();
  let marks=0;
  for(const s of raw.sources){
    if(!obj(s)||!id(s.id)||srcs.has(s.id)||!binary(s.bytes,limits.file)||!num(s.pages,1,limits.pages)||!Number.isInteger(s.pages))return bad();
    srcs.set(s.id,s.pages);
  }
  for(const p of raw.pages){
    if(!obj(p)||!id(p.id)||ids.has(p.id)||!num(p.turn,0,270)||p.turn%90!==0||!Array.isArray(p.marks))return bad();
    ids.add(p.id);
    if(p.source===undefined){if(!point(p.size,72,2880)||p.index!==undefined)return bad();}
    else if(!id(p.source)||!srcs.has(p.source)||!num(p.index,0,srcs.get(p.source)!-1)||!Number.isInteger(p.index)||p.size!==undefined)return bad();
    for(const m of p.marks){
      if(!obj(m)||++marks>limits.marks||!id(m.id)||ids.has(m.id)||typeof m.color!=="string"||!/^#[0-9a-f]{6}$/i.test(m.color)||typeof m.kind!=="string")return bad();
      ids.add(m.id);
      if(m.kind==="text"||m.kind==="signature"){
        if(typeof m.text!=="string"||!m.text.length||m.text.length>300||!point(m.at)||!num(m.angle,-360,360)||!num(m.size,8,72))return bad();
      }else if(m.kind==="image"){
        if(!binary(m.bytes,limits.image)||(m.mime!=="image/png"&&m.mime!=="image/jpeg")||!point(m.at)||!num(m.angle,-360,360)||!num(m.width,60,280))return bad();
      }else if(["ink","line","rectangle","ellipse","highlight"].includes(m.kind)){
        if(!Array.isArray(m.points)||m.points.length<2||m.points.length>(m.kind==="ink"?limits.points:2)||!m.points.every(v=>point(v)))return bad();
      }else return bad();
    }
  }
  const book=raw as Book;
  assertDraftSize(book);
  const sources:Source[]=[];
  for(const s of book.sources){
    const checked=await inspect(s.bytes);
    if(checked.pages!==s.pages)return bad();
    sources.push({...checked,id:s.id});
  }
  let next:Book={name:book.name,sources,pages:book.pages,values:{}};
  const first=sources[0];
  if(!canOrganize(next)&&(sources.length!==1||book.pages.length!==first.pages||!book.pages.every((p,i)=>p.source===first.id&&p.index===i&&p.turn===0)))return bad();
  const entries=Object.entries(book.values);
  if(entries.length>250)return bad();
  for(const [key,value] of entries)next=fieldValue(next,key,value);
  await writePdf(next,undefined,true);
  return next;
}
