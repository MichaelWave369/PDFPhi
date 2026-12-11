import {test,expect} from '@playwright/test';
import {PDFDocument} from 'pdf-lib';
import {readFile} from 'node:fs/promises';
import {fixture} from './fixtures';

test('prepare and hand the current offline PDF to the share API only on the second tap',async({page,context})=>{
  const external:string[]=[];
  context.on('request',r=>{if(!r.url().startsWith('http://127.0.0.1:4188/PDFPhi/')&&!r.url().startsWith('blob:'))external.push(r.url());});
  await page.addInitScript(()=>{
    const log:{active:boolean;name:string;mime:string;pdf:number[]}[]=[];
    Object.assign(window,{shareLog:log});
    Object.defineProperty(navigator,'canShare',{value:(d:ShareData)=>d.files?.length===1&&d.files[0].type==='application/pdf'&&d.files[0].size>0});
    Object.defineProperty(navigator,'share',{value:async(d:ShareData)=>{
      const active=navigator.userActivation.isActive;
      const f=d.files![0];log.push({active,name:f.name,mime:f.type,pdf:Array.from(new Uint8Array(await f.arrayBuffer()))});
    }});
  });
  await page.goto('/PDFPhi/');
  await expect(page.locator('#offline')).toHaveText('Offline app ready on this browser',{timeout:30000});
  await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
  await context.setOffline(true);
  await page.reload();
  await page.locator('input[type=file]').first().setInputFiles({name:'job.pdf',mimeType:'application/pdf',buffer:Buffer.from(await fixture('structured'))});
  await expect(page.getByText('PDF opened locally.')).toBeVisible();
  const prep=page.getByRole('button',{name:'Share PDF',exact:true}), open=page.getByRole('button',{name:'Open share menu',exact:true});
  const field=page.getByLabel('Technician',{exact:true});
  const apply=page.getByRole('button',{name:'Apply',exact:true});
  const log=()=>page.evaluate(()=>(window as unknown as {shareLog:{active:boolean;name:string;mime:string;pdf:number[]}[]}).shareLog);
  await field.fill('Original draft');await expect(prep).toBeDisabled();
  await apply.click();await prep.click();await expect(open).toBeEnabled();
  expect(await log()).toHaveLength(0);
  await field.fill('Revised field report');await expect(open).toHaveCount(0);
  await expect(prep).toBeDisabled();
  await apply.click(); await prep.click();
  await expect(open).toBeEnabled();
  await open.click();
  await expect(page.getByText(/PDF handed to your device/)).toBeVisible();
  const calls=await log();expect(calls).toHaveLength(1);
  expect(calls[0]).toMatchObject({active:true,name:'job-edited.pdf',mime:'application/pdf'});
  const pdf=await PDFDocument.load(Uint8Array.from(calls[0].pdf));
  expect(pdf.getPageCount()).toBe(2);
  expect(pdf.getForm().getTextField('Technician').getText()).toBe('Revised field report');
  await expect(page.getByText(/Unexported changes · 2 pages/)).toBeVisible();
  expect(external).toEqual([]);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

test('cancel, discard and unsupported sharing leave the regular download available',async({page},info)=>{
  await page.addInitScript(()=>{
    Object.assign(window,{allowFileShare:true});
    Object.defineProperty(navigator,'canShare',{value:()=> (window as unknown as {allowFileShare:boolean}).allowFileShare});
    Object.defineProperty(navigator,'share',{value:()=>Promise.reject(new DOMException('Synthetic dismissed picker','AbortError'))});
  });
  await page.goto('/PDFPhi/');
  const prep=page.getByRole('button',{name:'Share PDF',exact:true}),open=page.getByRole('button',{name:'Open share menu',exact:true});
  await prep.click();await open.click();
  await expect(page.getByText(/Sharing canceled or no apps available/)).toBeVisible();
  await expect(open).toBeEnabled();
  await page.getByRole('button',{name:'Discard share copy'}).click();
  await expect(open).toHaveCount(0);
  await page.evaluate(()=>Object.assign(window,{allowFileShare:false}));
  await prep.click();
  await expect(page.getByText(/Use Save PDF instead/)).toBeVisible();
  await expect(open).toHaveCount(0);
  const dl=page.waitForEvent('download');
  await page.getByRole('button',{name:'Save PDF',exact:true}).click();
  const output=await dl;const path=info.outputPath('fallback.pdf');await output.saveAs(path);
  expect((await PDFDocument.load(await readFile(path))).getPageCount()).toBe(1);
});

test('desktop share confirmation stays under the pointer when document scroll changes',async({page},info)=>{
  test.skip(info.project.name!=='desktop','On phones the confirmation is an inline control.');
  await page.addInitScript(()=>{
    Object.defineProperty(navigator,'canShare',{value:()=>true});
    Object.defineProperty(navigator,'share',{value:()=>navigator.userActivation.isActive?Promise.resolve():Promise.reject(Error('No fresh activation'))});
  });
  await page.goto('/PDFPhi/');
  await page.getByRole('button',{name:'Share PDF',exact:true}).click();
  const button=page.getByRole('button',{name:'Open share menu',exact:true});
  await expect(button).toBeEnabled();
  const box=(await button.boundingBox())!;
  await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
  await expect.poll(()=>page.evaluate(()=>scrollY)).toBeGreaterThan(0);
  expect(await button.boundingBox()).toEqual(box);
  await page.mouse.click(box.x+box.width/2,box.y+box.height/2);
  await expect(page.getByText(/PDF handed to your device/)).toBeVisible();
});
