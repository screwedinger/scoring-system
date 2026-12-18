import type { Plugin } from "vite";
import { createHash } from "node:crypto";
// Cache the versioned UI shell. Room API responses and credentials stay outside the cache.
export function offlineShell(): Plugin {
  return {
    name: "offline-shell",
    apply: "build",
    generateBundle(_, bundle) {
      const assets = Object.keys(bundle)
        .filter((k) => k.startsWith("assets/"))
        .map((k) => "/" + k);
      const cache =
        "headrush-shell-" +
        createHash("sha256").update(assets.join()).digest("hex").slice(0, 12);
      this.emitFile({
        type: "asset",
        fileName: "sw.js",
        source: `
const name=${JSON.stringify(cache)}, files=${JSON.stringify(["/index.html", "/favicon.svg", ...assets])}
self.addEventListener('install',event=>event.waitUntil(caches.open(name).then(cache=>cache.addAll(files)).then(()=>self.skipWaiting())))
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('headrush-shell-')&&k!==name).map(k=>caches.delete(k)))).then(()=>self.clients.claim())))
self.addEventListener('fetch',event=>{
 const url=new URL(event.request.url)
 if(event.request.method!=='GET'||url.origin!==self.location.origin||url.pathname.startsWith('/api/'))return
 if(event.request.mode==='navigate')event.respondWith(fetch(event.request).catch(()=>caches.match('/index.html')))
 else if(files.includes(url.pathname))event.respondWith(caches.match(event.request).then(hit=>hit||fetch(event.request)))
})
`,
      });
    },
  };
}
