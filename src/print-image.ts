import type {Doc} from "./view";

const pngSignature=[137,80,78,71,13,10,26,10];
const printLimits={edge:4500,pixels:12000000,bytes:52*1024*1024,ms:18000};
export type PrintDpi=150|300;

function densityChunk(dpi:PrintDpi){
  const bytes=new Uint8Array(21),v=new DataView(bytes.buffer);
  v.setUint32(0,9);bytes.set([112,72,89,115],4); // pHYs
  const ppm=Math.round(dpi/.0254);v.setUint32(8,ppm);v.setUint32(12,ppm);bytes[16]=1;
  let crc=0xffffffff;
  for(const x of bytes.subarray(4,17)){
    crc^=x;
    for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);
  }
  v.setUint32(17,(crc^0xffffffff)>>>0);
  return bytes;
}

// Canvas PNGs may already specify 96 dpi. Replace (not duplicate) their
// physical-size chunk without copying pixel payloads into JS memory.
async function withDensity(png:Blob,dpi:PrintDpi):Promise<Blob>{
  if(png.size<45||png.size>printLimits.bytes)throw Error("PNG output exceeds the encoded image guard.");
  const lead=new Uint8Array(await png.slice(0,33).arrayBuffer()), v=new DataView(lead.buffer);
  if(!pngSignature.every((x,i)=>lead[i]===x)||v.getUint32(8)!==13||v.getUint32(12)!==0x49484452)
    throw Error("Could not validate the local PNG.");
  const parts:BlobPart[]=[png.slice(0,33),densityChunk(dpi)];
  for(let pos=33,i=0;i<256&&pos+12<=png.size;i++){
    const header=new DataView(await png.slice(pos,pos+8).arrayBuffer());
    const end=pos+12+header.getUint32(0),type=header.getUint32(4);
    if(end>png.size)break;
    if(type===0x49444154){parts.push(png.slice(pos));return new Blob(parts,{type:"image/png"});}
    if(type!==0x70485973)parts.push(png.slice(pos,end));
    pos=end;
  }
  throw Error("Could not locate the PNG pixel data.");
}

export async function printPage(doc:Doc,index:number,dpi:PrintDpi):Promise<Blob>{
  let canvas:HTMLCanvasElement|undefined, stop:undefined|(()=>void), expired=false, timer:number|undefined;
  const work=async()=>{
    const page=await doc.getPage(index+1);
    if(expired)throw Error("Print image timed out.");
    const view=page.getViewport({scale:dpi/72});
    const width=Math.round(view.width),height=Math.round(view.height);
    if(!(width>0&&height>0&&width<=printLimits.edge&&height<=printLimits.edge&&width*height<=printLimits.pixels))
      throw Error(dpi===300?"Page is too large for 300 DPI. Try 150 DPI.":"Page exceeds the print image device limit.");
    canvas=document.createElement("canvas"); canvas.width=width; canvas.height=height;
    const task=page.render({canvas,viewport:view,background:"#ffffff"});stop=()=>task.cancel();
    await task.promise;stop=undefined;
    if(expired)throw Error("Print image timed out.");
    const png=await new Promise<Blob>((resolve,reject)=>canvas!.toBlob(b=>b?resolve(b):reject(Error("Could not encode the print image.")),"image/png"));
    return withDensity(png,dpi);
  };
  const deadline=new Promise<never>((_,reject)=>{
    timer=window.setTimeout(()=>{expired=true;reject(Error("Print image exceeded the device time guard."));stop?.();},printLimits.ms);
  });
  try{return await Promise.race([work(),deadline]);}
  finally{window.clearTimeout(timer);if(canvas){canvas.width=0;canvas.height=0;}}
}
