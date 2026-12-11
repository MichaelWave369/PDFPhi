import {defineConfig} from 'vite';
import {cpSync, mkdirSync, readFileSync, readdirSync, writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
const localAssets=['cmaps','standard_fonts','wasm','iccs'];
export default defineConfig({
  base:'./',
  plugins:[{
    name:'pdfphi-static-offline',
    closeBundle(){
      const out='dist', target=join(out,'pdf-assets');
      mkdirSync(target,{recursive:true});
      for(const name of localAssets)cpSync(join('node_modules/pdfjs-dist',name),join(target,name),{recursive:true});
      mkdirSync(join(out,'licenses'),{recursive:true});
      for(const pkg of ['pdfjs-dist','pdf-lib','react','react-dom','scheduler','@pdf-lib/standard-fonts','@pdf-lib/upng','pako','tslib','fflate']){
        const from=join('node_modules',pkg);
        const files=readdirSync(from).filter(x=>/^(licen[sc]e|notice|copying|copyright)(\..*)?$/i.test(x));
        if(!files.length)throw Error('Missing distributed notice: '+pkg);
        for(const file of files)cpSync(join(from,file),join(out,'licenses',pkg.replaceAll('/','-')+'-'+file));
      }
      cpSync('LICENSE',join(out,'licenses','PDFPhi-LICENSE'));
      const walk=(dir,prefix='')=>readdirSync(dir,{withFileTypes:true}).flatMap(x=>x.isDirectory()?walk(join(dir,x.name),prefix+x.name+'/'):[prefix+x.name]);
      const paths=walk(out).filter(x=>x!=='sw.js').sort();
      const hash=createHash('sha256');
      for(const p of paths){hash.update(p+'\0');hash.update(createHash('sha256').update(readFileSync(join(out,p))).digest());}
      const version=hash.digest('hex').slice(0,20);
      writeFileSync(join(out,'sw.js'),`
const scope=self.registration.scope, prefix='pdfphi:'+scope+':', name=prefix+${JSON.stringify(version)};
const assets=${JSON.stringify(paths)}.map(x=>new URL(x,scope).href), allowed=new Set(assets);
const entry=new URL('index.html',scope).href;
self.addEventListener('install',event=>event.waitUntil((async()=>{const cache=await caches.open(name);await cache.addAll(assets.map(url=>new Request(url,{cache:'reload',credentials:'same-origin'})));await self.skipWaiting();})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{await Promise.all((await caches.keys()).filter(k=>k.startsWith(prefix)&&k!==name).map(k=>caches.delete(k)));await self.clients.claim();})()));
self.addEventListener('fetch',event=>{
 const req=event.request;if(req.method!=='GET')return;
 const url=new URL(req.url); let key=url.href;
 if(req.mode==='navigate'&&(url.origin+url.pathname===scope||url.origin+url.pathname===entry))key=entry;
 if(!allowed.has(key))return;
 event.respondWith((async()=>await (await caches.open(name)).match(key)??fetch(req))());
});
`);
    }
  }]
});
