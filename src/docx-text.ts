import {documentLimits} from "./document-import";
import type {Block} from "./document-import";

const namespaces=new Set(["http://schemas.openxmlformats.org/wordprocessingml/2006/main","http://purl.oclc.org/ooxml/wordprocessingml/main"]);
function isWord(e:Element,name:string){return e.localName===name&&namespaces.has(e.namespaceURI??"");}
function kids(e:Element,name:string){return Array.from(e.children).filter(child=>isWord(child,name));}
function first(e:Element,name:string){return kids(e,name)[0];}
const inline=new Set(["r","hyperlink","smartTag","sdt","sdtContent","ins","moveTo","customXml","dir","bdo"]);
function plain(element:Element){
  let text="";
  function scan(e:Element,depth:number){
    if(depth>48)throw Error("DOCX text nesting exceeds the device limit.");
    for(const x of e.children){
      if(!namespaces.has(x.namespaceURI??""))continue;
      if(x.localName==="t")text+=x.textContent??"";
      else if(x.localName==="tab")text+="    ";
      else if(x.localName==="br"||x.localName==="cr")text+="\n";
      else if(x.localName==="del"||x.localName==="moveFrom")continue;
      else if(inline.has(x.localName))scan(x,depth+1);
    }
  }
  scan(element,0);
  return text;
}
export function docxBlocks(xml:string):Block[]{
  const doc=new DOMParser().parseFromString(xml,"application/xml"),root=doc.documentElement;
  if(doc.getElementsByTagName("parsererror").length||!isWord(root,"document"))throw Error("Could not read the DOCX document XML.");
  const body=first(root,"body");
  if(!body)throw Error("DOCX body is missing.");
  const blocks:Block[]=[];let count=0;
  function add(block:Block){
    if(blocks.length>=documentLimits.blocks||(count+=block.text.length)>documentLimits.characters)
      throw Error("DOCX exceeds the text or paragraph limit.");
    blocks.push(block);
  }
  function visit(node:Element,depth:number){
    if(depth>24)throw Error("DOCX body nesting exceeds the device limit.");
    for(const e of node.children){
      if(isWord(e,"p")){
        const pPr=first(e,"pPr"),style=pPr&&first(pPr,"pStyle"),name=style?.getAttributeNS(style.namespaceURI,"val")??"";
        const heading=name.match(/^heading\s*([1-6])$/i),t=plain(e);
        add({kind:heading?"heading":t.trim()?"body":"gap",text:pPr&&first(pPr,"numPr")&&t?"• "+t:t,level:heading?Number(heading[1]):undefined});
      }else if(isWord(e,"tbl")){
        for(const row of kids(e,"tr")){
          const cells=kids(row,"tc").map(cell=>kids(cell,"p").map(plain).join(" ").replace(/[\t\n]+/g," "));
          if(cells.length)add({kind:"body",text:cells.join(" | ")});
        }
      }else if(["sdt","sdtContent","ins","moveTo","customXml"].some(name=>isWord(e,name)))visit(e,depth+1);
    }
  }
  visit(body,0);return blocks;
}
