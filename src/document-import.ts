import { Inflate } from "fflate";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import type { PDFFont } from "pdf-lib";

export const documentLimits={textFile:512*1024,docxFile:8*1024*1024,xml:1024*1024,characters:240000,blocks:6000,pages:100,zipEntries:1024} as const;
export type Block={kind:"body"|"heading"|"code"|"gap";text:string;level?:number};
export type DocumentPaper="Letter"|"A4";
export type ImportKind="text"|"markdown"|"docx";
export function importKind(name:string):ImportKind{
  const suffix=name.toLowerCase().split(".").at(-1);
  if(suffix==="txt"||suffix==="log")return "text";
  if(suffix==="md"||suffix==="markdown")return "markdown";
  if(suffix==="docx")return "docx";
  throw Error("Choose TXT, LOG, Markdown, or DOCX. Legacy DOC and macro-enabled files are not supported.");
}

function checkXml(xml:string):string{
  if(/<!\s*(?:DOCTYPE|ENTITY)\b/i.test(xml))throw Error("DOCX XML with declarations for external entities is not supported.");
  if(/<\?(?!xml\s)/i.test(xml))throw Error("DOCX XML processing instructions are not supported.");
  if(/<\?xml[^?]*\bencoding\s*=\s*["'](?!utf-?8["'])/i.test(xml))
    throw Error("DOCX document XML must use UTF-8.");
  return xml;
}
function utf8(bytes:Uint8Array):string{
  try{return new TextDecoder("utf-8",{fatal:true}).decode(bytes);}
  catch{throw Error("Import needs valid UTF-8 text.");}
}
function crc32(bytes:Uint8Array){
  let n=0xffffffff;
  for(const byte of bytes){
    n^=byte;
    for(let i=0;i<8;i++)n=(n>>>1)^((n&1)?0xedb88320:0);
  }
  return (n^0xffffffff)>>>0;
}

export function getDocxXml(bytes:Uint8Array):string{
  if(bytes.length<22||bytes.length>documentLimits.docxFile)throw Error("DOCX must be under the 8 MiB input limit.");
  const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const u=(i:number)=>v.getUint16(i,true), d=(i:number)=>v.getUint32(i,true);
  const bad=()=>{throw Error("Invalid or unsupported DOCX package.");};
  let end=bytes.length-22;
  while(end>=Math.max(0,bytes.length-65557)&&(d(end)!==0x06054b50||end+22+u(end+20)!==bytes.length))end--;
  if(end<Math.max(0,bytes.length-65557)||u(end+4)!==0||u(end+6)!==0||u(end+8)!==u(end+10))return bad();
  const count=u(end+10), base=d(end+16);
  if(!count||count>documentLimits.zipEntries||base+d(end+12)!==end)return bad();
  let pos=base, xmlEntry:{offset:number;flags:number;method:number;compressed:number;size:number;crc:number}|undefined;
  let contentTypes=false;
  for(let i=0;i<count;i++){
    if(pos+46>end||d(pos)!==0x02014b50)return bad();
    const n=u(pos+28), next=pos+46+n+u(pos+30)+u(pos+32);
    if(!n||next>end||u(pos+34)!==0)return bad();
    const path=new TextDecoder().decode(bytes.subarray(pos+46,pos+46+n));
    if(path.toLowerCase().endsWith("/vbaproject.bin"))throw Error("Macro-enabled documents are not supported.");
    if(path==="[Content_Types].xml"){if(contentTypes)return bad();contentTypes=true;}
    if(path==="word/document.xml"){
      if(xmlEntry)return bad();
      xmlEntry={offset:d(pos+42),flags:u(pos+8),method:u(pos+10),crc:d(pos+16),compressed:d(pos+20),size:d(pos+24)};
    }
    pos=next;
  }
  if(pos!==end||!contentTypes||!xmlEntry)return bad();
  const {offset,flags,method,compressed,size,crc}=xmlEntry;
  if(!size||size>documentLimits.xml)throw Error("DOCX main text exceeds the 1 MiB expanded XML limit.");
  if((flags&~0x080e)!==0||(method!==0&&method!==8)||offset+30>base||d(offset)!==0x04034b50
    ||u(offset+6)!==flags||u(offset+8)!==method)return bad();
  const nameEnd=offset+30+u(offset+26);
  const start=nameEnd+u(offset+28);
  if(start+compressed>base||!compressed||utf8(bytes.subarray(offset+30,nameEnd))!=="word/document.xml")return bad();
  if(!(flags&8)&&(d(offset+14)!==crc||d(offset+18)!==compressed||d(offset+22)!==size))return bad();
  const data=bytes.subarray(start,start+compressed);
  const xml=new Uint8Array(size);
  if(method===0){
    if(compressed!==size)return bad();
    xml.set(data);
  }else{
    let written=0, done=false;
    const inflate=new Inflate((chunk,final)=>{
      if(written+chunk.length>size)throw Error("DOCX XML expands beyond its declared size.");
      xml.set(chunk,written);written+=chunk.length;done=final;
    });
    for(let i=0;i<data.length;i+=512)inflate.push(data.subarray(i,i+512),i+512>=data.length);
    if(!done||written!==size)return bad();
  }
  if(crc32(xml)!==crc)return bad();
  return checkXml(utf8(xml));
}

function budget(blocks:Block[]):Block[]{
  let chars=0;
  if(blocks.length>documentLimits.blocks||blocks.some(b=>(chars+=b.text.length)>documentLimits.characters))
    throw Error("The document exceeds the text or paragraph limit.");
  if(!blocks.some(b=>b.text.trim()))throw Error("No supported text was found in this document.");
  return blocks;
}
export function textBlocks(bytes:Uint8Array,kind:"text"|"markdown"):Block[]{
  if(!bytes.length||bytes.length>documentLimits.textFile)throw Error("Text and Markdown must be under 512 KiB.");
  const text=utf8(bytes);
  if(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(text))throw Error("This file contains unsupported text control characters.");
  const lines=text.replace(/\r\n?/g,"\n").split("\n");
  let fence="";
  return budget(lines.flatMap((line):Block[]=>{
    if(kind==="text")return [{kind:line.trim()?"body":"gap",text:line}];
    const marker=line.match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
    if(marker&&(!fence||(marker[1][0]===fence[0]&&marker[1].length>=fence.length&&!marker[2].trim()))){
      fence=fence?"":marker[1];return [];
    }
    if(fence)return [{kind:"code",text:line}];
    const heading=line.match(/^ {0,3}(#{1,6})\s+(.+)/);
    if(heading)return [{kind:"heading",level:heading[1].length,text:heading[2]}];
    const bullet=line.match(/^ {0,3}[-+*]\s+(.+)/);
    if(bullet)return [{kind:"body",text:"• "+bullet[1]}];
    return [{kind:line.trim()?"body":"gap",text:line}];
  }));
}

const navy=rgb(.12,.23,.31),gray=rgb(.36,.43,.46);
const sizes={Letter:[612,792],A4:[595.28,841.89]};
function* wrap(text:string,font:PDFFont,size:number,width:number){
  // At most one output line is measured/retained at a time, including unbroken strings.
  const segments=text.replace(/\t/g,"    ").split("\n");
  for(const segment of segments){
    let line="", measured=0, lastSpace=-1;
    for(const ch of segment){
      const charWidth=font.widthOfTextAtSize(ch,size);
      if(measured+charWidth>width&&line){
        if(lastSpace>0){
          yield line.slice(0,lastSpace);line=line.slice(lastSpace+1);measured=font.widthOfTextAtSize(line,size);
        }else{yield line;line="";measured=0;}
        lastSpace=line.lastIndexOf(" ");
      }
      if(ch===" ")lastSpace=line.length;
      line+=ch;measured+=charWidth;
    }
    yield line;
  }
}

export async function blocksToPdf(input:Block[],paper:DocumentPaper):Promise<Uint8Array>{
  if(paper!=="A4"&&paper!=="Letter")throw Error("Choose Letter or A4.");
  const blocks=budget(input),doc=await PDFDocument.create({updateMetadata:false});
  const regular=await doc.embedFont(StandardFonts.Helvetica),bold=await doc.embedFont(StandardFonts.HelveticaBold),mono=await doc.embedFont(StandardFonts.Courier);
  const [width,height]=sizes[paper], margin=42;let page=doc.addPage([width,height]), y=height-margin;
  const newPage=()=>{
    if(doc.getPageCount()>=documentLimits.pages)throw Error("Conversion would exceed 100 pages.");
    page=doc.addPage([width,height]);y=height-margin;
  };
  for(const b of blocks){
    if(b.kind==="gap"){y=Math.max(margin,y-9);continue;}
    const heading=b.kind==="heading", font=heading?bold:b.kind==="code"?mono:regular;
    const size=heading?(b.level===1?20:b.level===2?16:13):b.kind==="code"?10:11, step=size*1.38;
    try{
      for(const line of wrap(b.text,font,size,width-2*margin)){
        if(y-step<margin)newPage();
        if(line)page.drawText(line,{x:margin,y:y-size,font,size,color:navy});
        y-=step;
      }
    }catch(error){
      if(error instanceof Error&&/WinAnsi cannot encode/.test(error.message))
        throw Error("The built-in PDF fonts cannot represent a character in this document. Nothing was converted.");
      throw error;
    }
    if(heading)y-=3;
  }
  for(const [i,p] of doc.getPages().entries())p.drawText(String(i+1),{x:margin,y:25,font:regular,size:9,color:gray});
  return doc.save({updateFieldAppearances:false});
}
