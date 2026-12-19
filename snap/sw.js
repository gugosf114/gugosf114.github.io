const scope = self.registration.scope;
const prefix = 'snap-letter:' + scope + ':';
const version = prefix + '11';
const shell = [
  './','index.html','style.css','languages.js','letters.js','reader.js','app.js','manifest.webmanifest',
  'assets/coast.svg','assets/mark.svg','assets/atkinson.ttf','assets/bricolage.ttf',
  'assets/icon-192.png','assets/icon-512.png','assets/icon-maskable.png',
  ...['ph','mx','cn','tw','ru','am','vn','kr','us'].map(flag=>'assets/flags/'+flag+'.svg')
].map(path=>new URL(path,scope).href);
self.addEventListener('install',event=>event.waitUntil((async()=>{
  const cache=await caches.open(version);
  await cache.addAll(shell); await self.skipWaiting();
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  for(const name of await caches.keys()) if(name.startsWith(prefix)&&name!==version) await caches.delete(name);
  await self.clients.claim();
})()));
self.addEventListener('fetch',event=>{
  const req=event.request;
  if(req.method!=='GET'||!req.url.startsWith(scope))return;
  const ocr=req.url.startsWith(new URL('ocr/',scope).href);
  if(!ocr&&!shell.includes(req.url)&&req.mode!=='navigate')return;
  event.respondWith((async()=>{
    const cache=await caches.open(version);
    const key=req.mode==='navigate'?shell[0]:req;
    const cached=await cache.match(key);
    if(cached)return cached;
    const res=await fetch(req);
    if(res.ok && ocr)await cache.put(req,res.clone());
    return res;
  })());
});
