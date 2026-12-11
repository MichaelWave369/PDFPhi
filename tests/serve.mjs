import {createServer} from "node:http";
import {readFile} from "node:fs/promises";
import {resolve,extname,sep} from "node:path";
const root=resolve("dist");
const mime={".html":"text/html; charset=utf-8",".js":"text/javascript",".mjs":"text/javascript",".css":"text/css",".svg":"image/svg+xml",".wasm":"application/wasm",".webmanifest":"application/manifest+json"};
createServer(async (req,res)=>{
  try{
    const u=new URL(req.url,"http://127.0.0.1");
    if(!u.pathname.startsWith("/PDFPhi/"))throw Error("Unknown");
    const p=resolve(root,decodeURIComponent(u.pathname.slice(8))||"index.html");
    if(!p.startsWith(root+sep))throw Error("Invalid path");
    const bytes=await readFile(p);
    res.writeHead(200,{"Content-Type":mime[extname(p)]||"application/octet-stream"}).end(bytes);
  }catch{res.writeHead(404).end("Not found");}
}).listen(4188,"127.0.0.1");
