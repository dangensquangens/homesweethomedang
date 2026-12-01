const VERSION = /*VERSION*/ "dev";
const ASSETS = /*ASSETS*/ [];
const namespace=`my-little-home:${self.registration.scope}:`;
const cacheName=namespace+VERSION;

self.addEventListener('install',event=>event.waitUntil(caches.open(cacheName).then(cache=>cache.addAll(ASSETS))));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  await Promise.all((await caches.keys()).filter(key=>key.startsWith(namespace)&&key!==cacheName).map(key=>caches.delete(key)));
  await self.clients.claim();
})()));
self.addEventListener('fetch',event=>{
  const target=new URL(event.request.url);
  if(event.request.method!=='GET'||!target.href.startsWith(self.registration.scope)) return;
  event.respondWith((async()=>{
    const cache=await caches.open(cacheName);
    if(event.request.mode==='navigate') {
      return (await cache.match('./index.html')) ?? fetch(event.request);
    }
    return (await cache.match(event.request,{ignoreSearch:true})) ?? fetch(event.request);
  })());
});
