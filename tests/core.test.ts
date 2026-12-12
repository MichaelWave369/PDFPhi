import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PDFDocument} from 'pdf-lib';
import {blank,canOrganize,changePage,commit,fieldValue,history,inspect,markPage,merge,openBook,travel,uid,writePdf} from '../src/core.ts';
import type {Mark} from '../src/core.ts';
import {choiceFixture,fixture} from './fixtures.ts';

test('create and reopen chosen geometry',async()=>{
  const d=await PDFDocument.load(await writePdf(blank([320,640])));
  assert.deepEqual(d.getPage(0).getSize(),{width:320,height:640});
  assert.throws(()=>blank([0,612]),/dimensions/);
});
test('multipage mixed-size merge, reorder, rotate, duplicate, delete and extract',async()=>{
  const a=await inspect(await fixture()), x=merge(openBook(a,'job'),[await inspect(await fixture())]);
  let b=changePage(x,1,'up');b=changePage(b,0,'rotate');b=changePage(b,0,'duplicate');b=changePage(b,3,'delete');
  const doc=await PDFDocument.load(await writePdf(b));
  assert.deepEqual(doc.getPages().map(p=>[p.getWidth(),p.getHeight(),p.getRotation().angle]),[[400,600,90],[400,600,90],[612,792,0],[400,600,0]]);
  const out=await PDFDocument.load(await writePdf(b,0));
  assert.equal(out.getPageCount(),1);
  assert.equal(out.getPage(0).getRotation().angle,90);
});
test('AcroForm remains interactive with saved text, check, select and original pages',async()=>{
  const bytes=await fixture('structured'), original=bytes.slice();
  let b=openBook(await inspect(bytes),'field work');
  assert.equal(canOrganize(b),false);
  assert.throws(()=>changePage(b,0,'rotate'),/disabled/);
  await assert.rejects(writePdf(b,0),/extraction/);
  b=fieldValue(b,'Technician','M. Hughes');
  b=fieldValue(b,'Verified link',true);
  b=fieldValue(b,'Site','North');
  assert.throws(()=>fieldValue(b,'Site','No entry'),/invalid/);
  const p:Mark={id:uid(),kind:'signature',at:[60,400],size:24,color:'#142822',angle:0,text:'M. Hughes'};
  b=markPage(b,b.pages[0].id,[p]);
  const doc=await PDFDocument.load(await writePdf(b));const form=doc.getForm();
  assert.equal(doc.getPageCount(),2);
  assert.equal(form.getTextField('Technician').getText(),'M. Hughes');
  assert.ok(form.getCheckBox('Verified link').isChecked());
  assert.deepEqual(form.getDropdown('Site').getSelected(),['North']);
  assert.deepEqual(bytes,original);
});
test('undo and redo preserve mark IDs and discard the redo branch on edit',()=>{
  const initial=blank(), mark:Mark={id:uid(),kind:'ink',color:'#20563d',points:[[50,70],[70,80]]};
  const after=markPage(initial,initial.pages[0].id,[mark]);
  let h=commit(history(initial),after);
  h=travel(h,'undo');assert.equal(h.now,initial);
  h=travel(h,'redo');assert.equal(h.now.pages[0].marks[0].id,mark.id);
  h=commit(travel(h,'undo'),changePage(initial,0,'duplicate'));assert.equal(h.future.length,0);
});
test('malformed and active document refused without changing the open workspace',async()=>{
  await assert.rejects(inspect(new Uint8Array([1,2,3])),/Cannot open/);
  await assert.rejects(inspect(await fixture('active')),/active actions/);
});
test('preserve existing rotation and crop, export raster image and shapes',async()=>{
  let b=openBook(await inspect(await fixture('rotated')),'rotated');
  const pixel=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aBRkAAAAASUVORK5CYII=','base64');
  b=markPage(b,b.pages[0].id,[{id:uid(),kind:'image',bytes:pixel,mime:'image/png',at:[60,180],angle:90,width:100,color:'#214c34'},
    {id:uid(),kind:'rectangle',points:[[25,60],[85,120]], color:'#ab3f22'}]);
  const o=await PDFDocument.load(await writePdf(b));
  assert.equal(o.getPage(0).getRotation().angle,90);
  assert.deepEqual(o.getPage(0).getCropBox(),{x:24,y:36,width:560,height:700});
});

test('encrypted fixture refused',async()=>{
  const {readFile}=await import('node:fs/promises');
  await assert.rejects(inspect(await readFile(new URL('./fixtures/encrypted.pdf',import.meta.url))),/password-protected/);
});

test('PDF text search normalizes phrases, bounds a long page and reports partial coverage',async()=>{
  const {findText,searchLimits}=await import('../src/search.ts');
  const make=(str:string,hasEOL=false)=>({str,hasEOL});
  const pages=[[make('Field',true),make('   WORK order')],[make('x'.repeat(searchLimits.pageChars)+'work order')],[make('work order')]];
  let cancelled=0;
  const doc={numPages:pages.length,getPage:async(i:number)=>({
    streamTextContent:()=>new ReadableStream({start(c){c.enqueue({items:pages[i-1]});},pull(c){if(i!==2)c.close();},cancel(){cancelled++;}}),
  })} as unknown as import('../src/view.ts').Doc;
  const result=await findText(doc,'  Work  Order ',new AbortController().signal,()=>{});
  assert.deepEqual(result.hits.map(hit=>hit.page),[1,3]);
  assert.equal(result.partial,true);
  assert.equal(result.scanned,3);
  assert.equal(cancelled,1);
});

test('cancelling PDF text search releases the stream and does not start the next page',async()=>{
  const {findText}=await import('../src/search.ts');
  const abort=new AbortController();
  let visited=0,cancelled=0,started!:()=>void;
  const start=new Promise<void>(r=>{started=r;});
  const doc={numPages:2,getPage:async()=>{visited++;return {
    streamTextContent:()=>new ReadableStream({start(){started();},cancel(){cancelled++;}}),
  };}} as unknown as import('../src/view.ts').Doc;
  const job=findText(doc,'something',abort.signal,()=>{});
  await start;
  abort.abort();
  await assert.rejects(job,{name:'AbortError'});
  assert.equal(visited,1);
  assert.equal(cancelled,1);
});

test('radio and list values round-trip without flattening; unknown, read-only and paired values are refused',async()=>{
  const original=await choiceFixture(), src=await inspect(original);
  let b=openBook(src,'Field choice test');
  assert.equal(src.fields.find(f=>f.name==='Paired export values')?.kind,'unsupported');
  assert.throws(()=>fieldValue(b,'Supervisor result','Approved'),/not editable/);
  assert.throws(()=>fieldValue(b,'Paired export values','Label A'),/not editable/);
  assert.throws(()=>fieldValue(b,'Link result','Unknown'),/invalid/);
  assert.throws(()=>fieldValue(b,'Closure',['Complete']),/invalid/);
  assert.throws(()=>fieldValue(b,'Checks performed',['Power','Power']),/invalid/);
  assert.throws(()=>fieldValue(b,'Checks performed',['missing']),/invalid/);
  b=fieldValue(fieldValue(fieldValue(b,'Link result','Pass'),'Closure','Complete'),'Checks performed',['Power','Fiber']);
  const pdf=await PDFDocument.load(await writePdf(b));
  const form=pdf.getForm();
  assert.equal(form.getRadioGroup('Link result').getSelected(),'Pass');
  assert.deepEqual(form.getOptionList('Closure').getSelected(),['Complete']);
  assert.equal(form.getOptionList('Closure').isMultiselect(),false);
  assert.deepEqual(form.getOptionList('Checks performed').getSelected(),['Fiber','Power']);
  assert.equal(form.getOptionList('Checks performed').isMultiselect(),true);
  assert.equal(form.getRadioGroup('Supervisor result').getSelected(),'Deferred');
  assert.equal(form.getRadioGroup('Supervisor result').isReadOnly(),true);
  assert.equal(pdf.getPageCount(),2);
  assert.deepEqual((await PDFDocument.load(await writePdf(fieldValue(b,'Checks performed',[])))).getForm().getOptionList('Checks performed').getSelected(),[]);
  assert.equal((await PDFDocument.load(original)).getForm().getRadioGroup('Link result').getSelected(),'Fail');
});

test('text and Markdown paginate with headings, bullets and inert source text',async()=>{
  const {blocksToPdf,importKind,textBlocks}=await import('../src/document-import.ts');
  assert.equal(importKind('router.LOG'),'text');
  assert.equal(importKind('Readme.markdown'),'markdown');
  assert.throws(()=>importKind('legacy.doc'),/not supported/);
  const encode=new TextEncoder();
  const md=textBlocks(encode.encode('# Notes\r\n- Verify link\r\n```sh\r\n# literal\r\n```\r\n<img src="https://example.invalid/">'),'markdown');
  assert.deepEqual(md.map(x=>[x.kind,x.text]),[['heading','Notes'],['body','• Verify link'],['code','# literal'],['body','<img src="https://example.invalid/">']]);
  const doc=await PDFDocument.load(await blocksToPdf(textBlocks(encode.encode('Shift notes\n'+Array.from({length:127},(_,i)=>'Recorded visit '+(i+1)).join('\n')),'text'),'A4'));
  assert.ok(doc.getPageCount()>=3);
  assert.deepEqual(doc.getPage(0).getSize(),{width:595.28,height:841.89});
  assert.throws(()=>textBlocks(new Uint8Array([0xff,0xfe]),'text'),/UTF-8/);
  await assert.rejects(blocksToPdf([{kind:'body',text:'Unsupported glyph 🛠'}],'Letter'),/cannot represent/);
  await assert.rejects(blocksToPdf([{kind:'body',text:'x'.repeat(241000)}],'Letter'),/limit/);
});
test('DOCX archive checks compression, exact entry bytes, text budget, corruption and unsupported declarations',async()=>{
  const {getDocxXml,documentLimits}=await import('../src/document-import.ts');
  const {docxXml,wordPackage}=await import('./document-fixtures.ts');
  assert.equal(getDocxXml(wordPackage()),docxXml);
  assert.equal(getDocxXml(wordPackage(docxXml,{stored:true})),docxXml);
  assert.throws(()=>getDocxXml(wordPackage(docxXml,{macro:true})),/Macro-enabled/);
  assert.throws(()=>getDocxXml(wordPackage('<!DOCTYPE w:document>'+docxXml)),/declarations/);
  assert.throws(()=>getDocxXml(wordPackage('<?xml-stylesheet href="remote"?>'+docxXml)),/instructions/);
  assert.throws(()=>getDocxXml(wordPackage('x'.repeat(documentLimits.xml+1))),/expanded XML limit/);
  const b=wordPackage(docxXml,{stored:true}),text=new TextDecoder().decode(b),i=text.indexOf('Field visit notes');
  assert.ok(i>=0);b[i]^=1;assert.throws(()=>getDocxXml(b),/Invalid or unsupported/);
  assert.throws(()=>getDocxXml(wordPackage().subarray(0,-17)),/Invalid or unsupported/);
});
