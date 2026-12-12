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

export async function choiceFixture(){
  const d=await PDFDocument.load(await fixture('structured'));
  const p=d.getPage(0), form=d.getForm(),font=await d.embedFont(StandardFonts.Helvetica);
  const radio=form.createRadioGroup('Link result');
  radio.addOptionToPage('Pass',p,{x:56,y:450,width:20,height:20});
  radio.addOptionToPage('Fail',p,{x:124,y:450,width:20,height:20});
  radio.select('Fail');
  const one=form.createOptionList('Closure');
  one.addOptions(['Pending','Complete']);one.select('Pending');
  one.addToPage(p,{x:56,y:365,width:135,height:64});
  const many=form.createOptionList('Checks performed');
  many.addOptions(['Fiber','Copper','Power']);many.enableMultiselect();many.select(['Copper']);
  many.addToPage(p,{x:56,y:285,width:135,height:64});
  const locked=form.createRadioGroup('Supervisor result');
  locked.addOptionToPage('Approved',p,{x:56,y:230,width:20,height:20});
  locked.addOptionToPage('Deferred',p,{x:124,y:230,width:20,height:20});
  locked.select('Deferred');locked.enableReadOnly();
  const paired=form.createOptionList('Paired export values');
  paired.addOptions(['A']);
  paired.addToPage(p,{x:56,y:150,width:135,height:64});
  paired.acroField.setOptions([{value:PDFString.of('code_a'),display:PDFString.of('Label A')}]);
  p.drawText('Network commissioning record',{x:56,y:85,size:12,font});
  await form.updateFieldAppearances();
  return d.save();
}
