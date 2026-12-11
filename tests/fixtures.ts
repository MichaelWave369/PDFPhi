import { PDFDocument, PDFName, PDFString, StandardFonts, degrees } from 'pdf-lib';
export async function fixture(kind:"plain"|"structured"|"active"|"rotated"="plain"){
  const d=await PDFDocument.create({updateMetadata:false});
  const p=d.addPage([612,792]), p2=d.addPage([400,600]), f=await d.embedFont(StandardFonts.Helvetica);
  p.drawText('Existing work order',{x:55,y:710,size:20,font:f});
  p2.drawText('Second page record',{x:40,y:510,size:18,font:f});
  if(kind==="structured"){
    const form=d.getForm();
    form.createTextField('Technician').addToPage(p,{x:55,y:650,width:230,height:32});
    form.createCheckBox('Verified link').addToPage(p,{x:55,y:590,width:24,height:24});
    const drop=form.createDropdown('Site');drop.addOptions(['North','South']);drop.addToPage(p,{x:55,y:520,width:200,height:32});
    await form.updateFieldAppearances();
  }
  if(kind==="active")d.catalog.set(PDFName.of('JS'),PDFString.of('inert test marker'));
  if(kind==="rotated"){p.setRotation(degrees(90));p.setCropBox(24,36,560,700);}
  return d.save();
}
