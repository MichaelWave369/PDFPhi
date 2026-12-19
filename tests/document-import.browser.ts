import { test,expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { PDFDocument } from 'pdf-lib';
import { readFile } from 'node:fs/promises';
import { wordPackage } from './document-fixtures';

const choose=(p:Page)=>p.getByLabel('Text or Word document',{exact:true});
async function load(p:Page,name:string,src:string|Uint8Array){
  await choose(p).setInputFiles({name,mimeType:'application/octet-stream',buffer:Buffer.from(src)});
  await expect(p.getByText('Document converted locally. Review the PDF and save a copy.',{exact:true})).toBeVisible();
}
const save=(p:Page)=>p.getByRole('button',{name:'Save PDF',exact:true});
async function exportPath(p:Page,path:string){const d=p.waitForEvent('download');await save(p).click();await (await d).saveAs(path);}
const extracted=(path:string)=>execFileSync('pdftotext',[path,'-'],{encoding:'utf8'});

test('offline TXT and Markdown become searchable PDFs with pagination and no network work',async({page,context},info)=>{
  const leaks:string[]=[];
  context.on('request',r=>{if(r.method()!=='GET'||!(r.url().startsWith('http://127.0.0.1:4188/PDFPhi/')||r.url().startsWith('blob:')))leaks.push(r.url());});
  await page.goto('/PDFPhi/');
  await expect(page.locator('#offline')).toHaveText('Offline app ready on this browser',{timeout:30000});
  await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
  await context.setOffline(true);await page.reload();
  await page.getByText('Text & Word to PDF',{exact:true}).click();
  await page.getByLabel('Document paper',{exact:true}).selectOption('A4');
  await load(page,'worklog.txt','Start of field notes\r\n'+('Tested port and verified handoff.\r\n'.repeat(113))+'LAST ROW PRESENT');
  const txt=info.outputPath('text.pdf');await exportPath(page,txt);
  const text=extracted(txt);expect(text).toContain('Start of field notes');expect(text).toContain('LAST ROW PRESENT');
  const loaded=await PDFDocument.load(await readFile(txt));
  expect(loaded.getPageCount()).toBeGreaterThan(2);
  expect(loaded.getPage(0).getSize()).toEqual({width:595.28,height:841.89});
  await choose(page).setInputFiles({name:'shift.md',mimeType:'text/markdown',buffer:Buffer.from('# Shift report\n\n- Return switch\n\n```\nshow interfaces\n```\n<img src="https://example.invalid/not-loaded">')});
  await expect(page.locator('.docline strong')).toHaveText('shift');
  const md=info.outputPath('markdown.pdf');await exportPath(page,md);
  expect(extracted(md)).toContain('Shift report');
  expect(extracted(md)).toContain('Return switch');
  expect(extracted(md)).toContain('show interfaces');
  expect(extracted(md)).toContain('https://example.invalid/not-loaded');
  expect(leaks).toEqual([]);
});

test('DOCX body imports as editable PDF workspace; invalid files do not replace it',async({page,context},info)=>{
  const foreign:string[]=[];
  context.on('request',r=>{if(!r.url().startsWith('http://127.0.0.1:4188/PDFPhi/')&&!r.url().startsWith('blob:'))foreign.push(r.url());});
  await page.goto('/PDFPhi/');
  await page.getByText('Text & Word to PDF',{exact:true}).click();
  await load(page,'job-sheet.docx',wordPackage());
  await expect(page.getByText(/Unexported changes/)).toBeVisible();
  page.once('dialog',d=>d.accept());
  await choose(page).setInputFiles({name:'broken.docx',mimeType:'application/octet-stream',buffer:Buffer.from('not a DOCX archive')});
  await expect(page.getByText(/DOCX must be under|Invalid or unsupported DOCX/)).toBeVisible();
  await expect(page.locator('.docline strong')).toHaveText('job-sheet');
  page.once('dialog',d=>d.accept());
  await choose(page).setInputFiles({name:'xml-broken.docx',mimeType:'application/octet-stream',buffer:Buffer.from(wordPackage('<not-valid'))});
  await expect(page.getByText('Could not read the DOCX document XML.',{exact:true})).toBeVisible();
  await expect(page.locator('.docline strong')).toHaveText('job-sheet');
  await page.getByRole('button',{name:'Text',exact:true}).click();
  await page.getByLabel('Overlay text').fill('Technician annotation');
  await page.getByRole('button',{name:'Place without pointer',exact:true}).click();
  const path=info.outputPath('job-sheet.pdf');await exportPath(page,path);
  const text=extracted(path);
  for(const marker of ['Field visit notes','Device & uplink verified.','Second line.','Verify fiber.','Port 1 | Active','Manual link text','Technician annotation'])expect(text).toContain(marker);
  expect(text).not.toContain('NOT_A_VISIBLE_FIELD');
  expect(text).not.toContain('private-reference');
  expect(foreign).toEqual([]);
});

test('cold offline reopening supports DOCX import, annotation and searchable export', async ({ page, context }, info) => {
  const unexpected: string[] = [];
  context.on('request', request => {
    const url = new URL(request.url());
    const appRead = request.method() === 'GET' && url.origin === 'http://127.0.0.1:4188'
      && url.pathname.startsWith('/PDFPhi/');
    if (!appRead && url.protocol !== 'blob:') unexpected.push(request.url());
  });
  await page.goto('/PDFPhi/');
  await expect(page.locator('#offline')).toHaveText('Offline app ready on this browser', { timeout: 30000 });
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));

  // An uncached loopback control is reachable before the offline boundary.
  const probe = '/PDFPhi/p02-network-control';
  const checkNetwork = (p: Page) => p.evaluate(url =>
    fetch(url, { cache: 'no-store' }).then(response => response.status, () => 'unreachable'), probe);
  expect(await checkNetwork(page)).toBe(404);
  await page.close();
  // A fresh page in the same context, not a browser or OS restart.
  const reopened = await context.newPage();
  await context.setOffline(true);
  await reopened.goto('/PDFPhi/');
  expect(await checkNetwork(reopened)).toBe('unreachable');
  await reopened.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
  await reopened.getByText('Text & Word to PDF', { exact: true }).click();
  await load(reopened, 'offline-field-notes.docx', wordPackage());
  await reopened.getByRole('button', { name: 'Text', exact: true }).click();
  const annotation = 'Offline handoff verified';
  await reopened.getByLabel('Overlay text').fill(annotation);
  await reopened.getByRole('button', { name: 'Place without pointer', exact: true }).click();
  const pdf = info.outputPath('offline-field-notes.pdf');
  await exportPath(reopened, pdf);
  const text = extracted(pdf);
  for (const expected of ['Field visit notes', 'Device & uplink verified.', 'Port 1 | Active', annotation]) {
    expect(text).toContain(expected);
  }
  expect(unexpected).toEqual([]);
});
