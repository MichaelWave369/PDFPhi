import {test,expect} from '@playwright/test';
import type {Page} from '@playwright/test';
import {PDFDocument} from 'pdf-lib';
import {execFileSync} from 'node:child_process';
import {fixture} from './fixtures';

const button=(page:Page,name:string)=>page.getByRole('button',{name,exact:true});
const load=async(page:Page,bytes:Uint8Array)=>{
  await page.locator('input[type=file]').first().setInputFiles({name:'fixture.pdf',mimeType:'application/pdf',buffer:Buffer.from(bytes)});
  await expect(page.getByText('PDF opened locally.')).toBeVisible();
};
test('find current text and jump to the match in a cold offline workspace',async({page,context})=>{
  const writes:string[]=[];
  context.on('request',r=>{if(r.method()!=='GET'||!(r.url().startsWith('http://127.0.0.1:4188/PDFPhi/')||r.url().startsWith('blob:')))writes.push(r.url());});
  await page.goto('/PDFPhi/');
  await expect(page.locator('#offline')).toHaveText('Offline app ready on this browser',{timeout:30000});
  await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
  await context.setOffline(true);
  await page.reload();
  await load(page,await fixture());
  await page.getByText('Find in PDF',{exact:true}).click();
  const search=page.getByLabel('Search PDF text');
  await search.fill('  SECOND    page  ');
  await button(page,'Find').click();
  await expect(page.getByText('1 matching page.',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:/Go to page 2/}).click();
  await expect(page.getByRole('combobox',{name:'Go to page',exact:true})).toHaveValue('1');
  await expect(page.getByLabel('PDF preview, page 2',{exact:true})).not.toHaveClass('dim');
  await search.fill('missing test string');
  await button(page,'Find').click();
  await expect(page.getByText('No matching pages.',{exact:true})).toBeVisible();
  expect(writes).toEqual([]);
});
test('replacing a PDF clears prior results and textless pages do not imply OCR',async({page})=>{
  await page.goto('/PDFPhi/');
  await load(page,await fixture());
  await page.getByText('Find in PDF',{exact:true}).click();
  await page.getByLabel('Search PDF text').fill('work order');
  await button(page,'Find').click();
  await expect(page.getByRole('list',{name:'Matching PDF pages'})).toBeVisible();
  const blank=await PDFDocument.create(); blank.addPage();
  await load(page,await blank.save());
  await expect(page.getByRole('list',{name:'Matching PDF pages'})).toHaveCount(0);
  await button(page,'Find').click();
  await expect(page.getByText(/No PDF text found.*OCR/)).toBeVisible();
});
test('pan mode preserves the text tool without marking; next tap marks the zoomed rotated page',async({page},info)=>{
  await page.goto('/PDFPhi/');
  await load(page,await fixture('rotated'));
  await button(page,'Text').click();
  await page.getByLabel('Overlay text').fill('Placed after panning');
  for(let i=0;i<3;i++)await button(page,'Zoom in').click();
  const pan=button(page,'Pan page');
  await pan.click();
  await expect(pan).toHaveAttribute('aria-pressed','true');
  const stage=page.locator('.stage'),canvas=page.getByLabel('PDF preview, page 1',{exact:true});
  await expect(canvas).not.toHaveClass('dim');
  const delta=await stage.evaluate(e=>{const max=e.scrollWidth-e.clientWidth;e.scrollLeft=Math.min(45,max);return e.scrollLeft;});
  expect(delta).toBeGreaterThan(0);
  const hit=async()=>{
    // Toggling pan can scroll the toolbar into view. Take a new viewport
    // position for each tap and confirm the point really hits the visible PDF.
    await stage.scrollIntoViewIfNeeded();
    const target=await stage.boundingBox();if(!target)throw Error('Missing preview');
    const x=target.x+85,y=Math.max(0,target.y)+90;
    const overCanvas=await canvas.evaluate((el,pt)=>document.elementFromPoint(pt.x,pt.y)===el,{x,y});
    expect(overCanvas).toBe(true);
    if(info.project.name==='phone')await page.touchscreen.tap(x,y);
    else await page.mouse.click(x,y);
  };
  await hit();
  await expect(page.getByText('Page overlays (1)')).toHaveCount(0);
  await pan.click();
  await expect(pan).toHaveAttribute('aria-pressed','false');
  await hit();
  await expect(page.getByText('Page overlays (1)')).toBeVisible();
  const dl=page.waitForEvent('download');
  await button(page,'Save PDF').click();
  const path=info.outputPath('placement.pdf');await (await dl).saveAs(path);
  expect(execFileSync('pdftotext',[path,'-'],{encoding:'utf8'})).toContain('Placed after panning');
});
