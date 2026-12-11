import {PDFDocument} from "pdf-lib";

export const photoLimits={count:12,file:16*1024*1024,total:40*1024*1024,pixels:25_000_000,edge:2304,jpegTotal:24*1024*1024} as const;
const accepted="Choose JPEG or PNG photos. HEIC and other formats are not supported.";
export function photoSize(bytes:Uint8Array):{width:number;height:number;mime:"image/jpeg"|"image/png"}{
  if(bytes.length<24||bytes.length>photoLimits.file)throw Error("Choose a readable photo no larger than 16 MiB.");
  const d=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  function result(width:number,height:number,mime:"image/jpeg"|"image/png"){
    if(!width||!height||width*height>photoLimits.pixels||Math.max(width,height)>8192)throw Error("Photo dimensions exceed the 25-megapixel or 8,192-pixel edge limit.");
    return {width,height,mime};
  }
  if(d.getUint32(0)===0x89504e47&&d.getUint32(4)===0x0d0a1a0a&&d.getUint32(8)===13&&d.getUint32(12)===0x49484452)
    return result(d.getUint32(16),d.getUint32(20),"image/png");
  if(d.getUint16(0)===0xffd8){
    for(let i=2;i+3<bytes.length;){
      if(bytes[i++]!==255)break;
      while(bytes[i]===255)i++;
      const mark=bytes[i++];
      if(mark===0xda||mark===0xd9||i+2>bytes.length)break;
      const length=d.getUint16(i);
      if(length<2||i+length>bytes.length)break;
      if([0xc0,0xc1,0xc2].includes(mark)&&length>=8)return result(d.getUint16(i+5),d.getUint16(i+3),"image/jpeg");
      i+=length;
    }
    throw Error("Could not read the JPEG dimensions.");
  }
  throw Error(accepted);
}

export async function photosToPdf(files:File[],paper:"Letter"|"A4"){
  if(paper!=="Letter"&&paper!=="A4")throw Error("Choose Letter or A4 paper.");
  if(!files.length||files.length>photoLimits.count||files.some(f=>f.size>photoLimits.file)||files.reduce((n,f)=>n+f.size,0)>photoLimits.total)
    throw Error("Choose up to 12 photos, 16 MiB each and 40 MiB total.");
  if(typeof createImageBitmap!=="function"||typeof OffscreenCanvas!=="function"||typeof OffscreenCanvas.prototype.convertToBlob!=="function")
    throw Error("This browser cannot convert photos locally. Try a current browser.");
  const doc=await PDFDocument.create({updateMetadata:false});
  let total=0;
  for(let i=0;i<files.length;i++){
    try{
      const bytes=new Uint8Array(await files[i].arrayBuffer());
      const {mime}=photoSize(bytes);
      let bitmap:ImageBitmap;
      try{bitmap=await createImageBitmap(new Blob([bytes],{type:mime}),{imageOrientation:"from-image"});}
      catch{throw Error("The browser could not decode this photo.");}
      let jpeg:Blob,landscape:boolean;
      try{
        if(!bitmap.width||!bitmap.height||bitmap.width*bitmap.height>photoLimits.pixels||Math.max(bitmap.width,bitmap.height)>8192)
          throw Error("Decoded photo exceeds the pixel limit.");
        landscape=bitmap.width>bitmap.height;
        const scale=Math.min(1,photoLimits.edge/Math.max(bitmap.width,bitmap.height));
        const canvas=new OffscreenCanvas(Math.max(1,Math.round(bitmap.width*scale)),Math.max(1,Math.round(bitmap.height*scale)));
        const ctx=canvas.getContext("2d",{alpha:false});
        if(!ctx)throw Error("Local photo conversion is unavailable.");
        ctx.fillStyle="#fff";ctx.fillRect(0,0,canvas.width,canvas.height);
        ctx.imageSmoothingQuality="high";
        ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
        jpeg=await canvas.convertToBlob({type:"image/jpeg",quality:.88});
      }finally{bitmap.close();}
      total+=jpeg.size;
      if(jpeg.type!=="image/jpeg"||total>photoLimits.jpegTotal)throw Error("Photo batch cannot be encoded within the 24 MiB output limit.");
      const image=await doc.embedJpg(await jpeg.arrayBuffer());
      const [w,h]=paper==="A4"?[595.28,841.89]:[612,792];
      const page=doc.addPage(landscape?[h,w]:[w,h]);
      const size=image.scaleToFit(page.getWidth()-48,page.getHeight()-48);
      page.drawImage(image,{...size,x:(page.getWidth()-size.width)/2,y:(page.getHeight()-size.height)/2});
    }catch(e){throw Error("Photo "+(i+1)+": "+(e instanceof Error?e.message:"Could not convert photo."));}
  }
  return doc.save({useObjectStreams:true,updateFieldAppearances:false});
}
