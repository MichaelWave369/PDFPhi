import {createRoot} from "react-dom/client";
import App from "./App";
import "./style.css";
createRoot(document.getElementById("root")!).render(<App/>);
if(import.meta.env.PROD && "serviceWorker" in navigator){
  const pageBase=new URL(import.meta.env.BASE_URL,location.href);
  window.addEventListener("load",()=>void navigator.serviceWorker.register(new URL("sw.js",pageBase)).then(async ()=>{
    await navigator.serviceWorker.ready;
    const el=document.getElementById("offline");
    if(el)el.textContent="Offline app ready on this browser";
  }).catch(()=>{}));
}
