import {test,expect} from '@playwright/test';
import type {Page} from '@playwright/test';
import {PDFDocument} from 'pdf-lib';
import {readFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {fixture} from './fixtures';

async function photo(page:Page,width:number,height:number,mime:string){
  return Buffer.from(await page.evaluate(({width,height,mime})=>{
    const c=document.createElement('canvas');c.width=width;c.height=height;
    const ctx=c.getContext('2d')!;ctx.fillStyle='#2da6b9';ctx.fillRect(0,0,width,height);
    ctx.fillStyle='#102928';ctx.fillRect(0,0,width,.3*height);
    return c.toDataURL(mime).split(',')[1];
  },{width,height,mime}),'base64');
}
test('cold offline photo conversion, correct rotation and browsing, with a camera-path append',async({page,context},info)=>{
  const external:string[]=[];
  context.on('request',r=>{if(!r.url().startsWith('http://127.0.0.1:4188/PDFPhi/')&&!r.url().startsWith('blob:'))external.push(r.url());});
  await page.goto('/PDFPhi/');
  await expect(page.locator('#offline')).toHaveText('Offline app ready on this browser',{timeout:30000});
  await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
  const raw=await photo(page,160,100,'image/jpeg');
  // EXIF orientation 6: rotate a landscape image to portrait. Extra bytes stand in for private camera metadata.
  const exif=Buffer.concat([Buffer.from('45786966000049492a0008000000010012010300010000000600000000000000','hex'),Buffer.from('PRIVATE CAMERA METADATA')]);
  const len=Buffer.alloc(2);len.writeUInt16BE(exif.length+2);
  const rotated=Buffer.concat([raw.subarray(0,2),Buffer.from([0xff,0xe1]),len,exif,raw.subarray(2)]);
  const landscape=await photo(page,2400,1440,'image/png');
  await context.setOffline(true);
  await page.reload();
  await page.getByText('Photos to PDF',{exact:true}).click();
  await page.getByLabel('Photo paper').selectOption('A4');
  await page.getByLabel('Photo files').setInputFiles([
    {name:'rack.jpg',mimeType:'image/jpeg',buffer:rotated},
    {name:'panel.png',mimeType:'image/png',buffer:landscape},
  ]);
  await expect(page.getByText('2 photo pages added locally.')).toBeVisible();
  await page.getByRole('button',{name:'Next page',exact:true}).click();
  await expect(page.getByLabel('PDF preview, page 2')).toBeVisible();
  const camera=page.getByLabel('Camera photo');
  await expect(camera).toHaveAttribute('capture','environment');
  await camera.setInputFiles({name:'closeup.jpg',mimeType:'image/jpeg',buffer:raw});
  await expect(page.getByText('1 photo page added locally.')).toBeVisible();
  await page.getByRole('button',{name:'Undo',exact:true}).click();
  await expect(page.getByText(/Unexported changes · 2 pages/)).toBeVisible();
  await page.getByRole('button',{name:'Redo',exact:true}).click();
  const save=page.getByRole('button',{name:'Save PDF',exact:true});
  await expect(save).toBeEnabled({timeout:25000});
  const dl=page.waitForEvent('download');await save.click();
  const output=await dl;const path=info.outputPath('job-photos.pdf');await output.saveAs(path);
  const bytes=await readFile(path),out=await PDFDocument.load(bytes);
  expect(out.getPageCount()).toBe(3);
  expect(out.getPage(0).getWidth()).toBeCloseTo(595.28);
  expect(out.getPage(1).getWidth()).toBeCloseTo(841.89);
  expect(out.getPage(2).getWidth()).toBeCloseTo(841.89);
  const listing=execFileSync('pdfimages',['-list',path],{encoding:'utf8'});
  expect(listing).toMatch(/1\s+0\s+image\s+100\s+160/);
  expect(listing).toMatch(/2\s+1\s+image\s+2304\s+1382/);
  expect(listing).toMatch(/3\s+2\s+image\s+160\s+100/);
  expect(bytes.includes(Buffer.from('PRIVATE CAMERA METADATA'))).toBe(false);
  execFileSync('pdftoppm',['-f','1','-l','1','-r','55','-png',path,info.outputPath('poppler')]);
  await page.screenshot({path:info.outputPath('photos.png'),fullPage:true});
  expect(external).toEqual([]);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});
test('reject invalid photo batches atomically and protect an interactive form',async({page})=>{
  await page.goto('/PDFPhi/');
  await page.getByText('Photos to PDF',{exact:true}).click();
  const valid=await photo(page,30,20,'image/png');
  const big=Buffer.from(valid);big.writeUInt32BE(9000,16);
  const input=page.getByLabel('Photo files');
  await input.setInputFiles([
    {name:'good.png',mimeType:'image/png',buffer:valid},
    {name:'too-wide.png',mimeType:'image/png',buffer:big},
  ]);
  await expect(page.getByRole('alert')).toContainText('Photo 2: Photo dimensions exceed');
  await expect(page.getByText('Untitled',{exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'Undo',exact:true})).toBeDisabled();
  await input.setInputFiles({name:'fake.jpg',mimeType:'image/jpeg',buffer:Buffer.alloc(40,1)});
  await expect(page.getByRole('alert')).toContainText('Choose JPEG or PNG photos');
  await input.setInputFiles({name:'corrupt.png',mimeType:'image/png',buffer:valid.subarray(0,24)});
  await expect(page.getByRole('alert')).toContainText('browser could not decode');
  await input.setInputFiles(Array.from({length:13},(_,i)=>({name:i+'.png',mimeType:'image/png',buffer:valid})));
  await expect(page.getByRole('alert')).toContainText('Choose up to 12 photos');
  await page.locator('input[type=file]').first().setInputFiles({name:'form.pdf',mimeType:'application/pdf',buffer:Buffer.from(await fixture('structured'))});
  await expect(page.getByText('PDF opened locally.')).toBeVisible();
  await expect(page.getByRole('button',{name:'Choose photos'})).toBeDisabled();
  await expect(page.getByRole('button',{name:'Take photo'})).toBeDisabled();
});
