import {test,expect} from '@playwright/test';
import type {Page} from '@playwright/test';
import {PDFDocument} from 'pdf-lib';
import {readFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {fixture} from './fixtures';

const save=(p:Page)=>p.getByRole('button',{name:'Save local draft',exact:true});
const resume=(p:Page)=>p.getByRole('button',{name:'Resume draft',exact:true});
const forget=(p:Page)=>p.getByRole('button',{name:'Delete draft',exact:true});
const section=(p:Page)=>p.locator('summary').filter({hasText:/^Local draft/}).click();
const open=async(p:Page,name='job.pdf')=>{
  await p.locator('input[type=file]').first().setInputFiles({name,mimeType:'application/pdf',buffer:Buffer.from(await fixture('structured'))});
  await expect(p.getByText('PDF opened locally.')).toBeVisible();
};
const text=(p:Page)=>p.getByLabel('Technician',{exact:true});
const apply=(p:Page)=>p.getByRole('button',{name:'Apply',exact:true});

test('explicit draft survives tab close and offline reopening with editable form and overlay',async({page,context},info)=>{
  const writes:string[]=[];
  context.on('request',r=>{if(r.method()!=='GET'||(!r.url().startsWith('http://127.0.0.1:4188/PDFPhi/')&&!r.url().startsWith('blob:')))writes.push(r.url());});
  await page.goto('/PDFPhi/');
  await expect(page.locator('#offline')).toHaveText('Offline app ready on this browser',{timeout:30000});
  await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
  await open(page);await section(page);
  await text(page).fill('Field tech saved');
  await expect(save(page)).toBeDisabled();
  await apply(page).click();
  await page.getByRole('button',{name:'Next page'}).click();
  await page.getByRole('button',{name:'Text',exact:true}).click();
  await page.getByLabel('Overlay text').fill('Editable checkpoint label');
  await page.getByRole('button',{name:'Place without pointer'}).click();
  await expect(page.getByText('Overlay added.')).toBeVisible();
  await save(page).click();
  await expect(page.getByText('Draft saved on this browser.')).toBeVisible();
  await page.close();
  await context.setOffline(true);
  const next=await context.newPage();await next.goto('/PDFPhi/');await section(next);
  await expect(text(next)).toHaveCount(0);
  await resume(next).click();
  await expect(next.getByText(/Draft restored/)).toBeVisible();
  await expect(text(next)).toHaveValue('Field tech saved');
  await expect(next.getByLabel('Go to page')).toHaveValue('1');
  await next.getByLabel('Select overlay').selectOption({label:'1. text'});
  await next.getByRole('button',{name:'Nudge +X'}).click();
  await expect(next.getByText('Moved overlay right.')).toBeVisible();
  const dl=next.waitForEvent('download');await next.getByRole('button',{name:'Save PDF',exact:true}).click();
  const path=info.outputPath('resume.pdf');await (await dl).saveAs(path);
  const pdf=await PDFDocument.load(await readFile(path));
  expect(pdf.getPageCount()).toBe(2);
  expect(pdf.getForm().getTextField('Technician').getText()).toBe('Field tech saved');
  expect(execFileSync('pdftotext',[path,'-'],{encoding:'utf8'})).toContain('Editable checkpoint label');
  expect(writes).toEqual([]);
  expect(await next.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

test('ordinary editing does not save a draft, and deletion persists without clearing the workspace',async({page})=>{
  await page.goto('/PDFPhi/');await open(page);
  await text(page).fill('Not autosaved');await apply(page).click();await section(page);
  await expect(resume(page)).toBeDisabled();
  await page.reload();await section(page);await expect(resume(page)).toBeDisabled();
  await open(page);await text(page).fill('Keep open');await apply(page).click();await save(page).click();
  await expect(resume(page)).toBeEnabled();
  page.once('dialog',d=>d.dismiss());await forget(page).click();await expect(resume(page)).toBeEnabled();
  page.once('dialog',d=>d.accept());await forget(page).click();
  await expect(page.getByText(/Saved draft deleted/)).toBeVisible();
  await expect(text(page)).toHaveValue('Keep open');
  await page.reload();await section(page);await expect(resume(page)).toBeDisabled();
});

test('stale tabs cannot overwrite or delete the other tab draft',async({page,context})=>{
  await page.goto('/PDFPhi/');await open(page,'first.pdf');await section(page);await expect(save(page)).toBeEnabled();
  const other=await context.newPage();await other.goto('/PDFPhi/');await open(other,'second.pdf');await section(other);
  await save(other).click();await expect(other.getByText('Draft saved on this browser.')).toBeVisible();
  await save(page).click();await expect(page.getByText(/Review it before overwriting/)).toBeVisible();
  await expect(page.locator('.draft-label strong')).toHaveText('second');
  other.once('dialog',d=>d.accept());await save(other).click();await expect(other.getByText('Draft saved on this browser.')).toBeVisible();
  page.once('dialog',d=>d.accept());await forget(page).click();await expect(page.getByText(/Review it before deleting/)).toBeVisible();
  await expect(resume(page)).toBeEnabled();
});

test('damaged draft does not replace open work and can still be deleted',async({page})=>{
  await page.goto('/PDFPhi/');await open(page);await section(page);await save(page).click();
  await expect(resume(page)).toBeEnabled();
  await page.evaluate(()=>new Promise<void>((resolve,reject)=>{
    const req=indexedDB.open('pdfphi-drafts',1);
    req.onerror=reject;req.onsuccess=()=>{
      const db=req.result,tx=db.transaction('draft','readwrite');
      tx.oncomplete=()=>{db.close();resolve();};tx.onabort=reject;
      tx.objectStore('draft').put({name:'broken',pages:[]},'book');
    };
  }));
  await resume(page).click();await expect(page.getByText(/This local draft is damaged/)).toBeVisible();
  await expect(text(page)).toBeVisible();await expect(page.getByRole('button',{name:'Save PDF',exact:true})).toBeEnabled();
  page.once('dialog',d=>d.accept());await forget(page).click();
  await expect(resume(page)).toBeDisabled();
});

test('a failed storage transaction keeps the previous checkpoint intact',async({page})=>{
  await page.goto('/PDFPhi/');await open(page);await section(page);
  await text(page).fill('Previous checkpoint');await apply(page).click();await save(page).click();
  await expect(resume(page)).toBeEnabled();
  await text(page).fill('Unsaved revision');await apply(page).click();
  await page.evaluate(()=>{
    const native=IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put=function(value,key){
      if(key==='header')throw new DOMException('Synthetic quota refusal','QuotaExceededError');
      return native.call(this,value,key);
    };
  });
  page.once('dialog',d=>d.accept());await save(page).click();
  await expect(page.getByText(/draft could not be written/)).toBeVisible();
  await expect(text(page)).toHaveValue('Unsaved revision');
  page.once('dialog',d=>d.accept());await resume(page).click();
  await expect(text(page)).toHaveValue('Previous checkpoint');
});

test('successive form revisions never paint from an obsolete PDF or block local save',async({page},info)=>{
  await page.goto('/PDFPhi/');await open(page);await section(page);
  const exportButton=page.getByRole('button',{name:'Save PDF',exact:true});
  const renderAlert=page.getByRole('region',{name:'Document preview'}).getByRole('alert');
  for(let n=0;n<9;n++){
    await text(page).fill('Recovered edit '+n);await apply(page).click();
    await page.getByRole('button',{name:n%2?'Zoom out':'Zoom in'}).click();
    await expect(exportButton).toBeEnabled();
    await expect(renderAlert).toHaveCount(0);
  }
  await save(page).click();
  await expect(page.getByText('Draft saved on this browser.')).toBeVisible();
  const dl=page.waitForEvent('download');await exportButton.click();
  const path=info.outputPath('latest.pdf');await (await dl).saveAs(path);
  expect((await PDFDocument.load(await readFile(path))).getForm().getTextField('Technician').getText()).toBe('Recovered edit 8');
});
