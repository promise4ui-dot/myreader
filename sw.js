// MyReader 오프라인 지원: 앱 화면과 라이브러리 파일만 저장 (AI 요청은 저장하지 않음)
const C='myreader-v21';
const SHELL=['./','./index.html','./manifest.webmanifest','./icon-192.png','./icon-512.png'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(C).then(c=>c.addAll(SHELL)));self.skipWaiting()});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==C&&/^myreader-/.test(k)).map(k=>caches.delete(k)))));self.clients.claim()});
self.addEventListener('fetch',e=>{
  const u=new URL(e.request.url);
  if(e.request.method!=='GET')return;
  const same=u.origin===location.origin, lib=/cdn\.jsdelivr\.net|fonts\.(googleapis|gstatic)\.com/.test(u.host);
  if(!same&&!lib)return;
  if(same&&/^\/mrhtml\//.test(u.pathname)){
    e.respondWith((async()=>{
      for(const cn of ['mr-blobs','mr-tools']){
        const c=await caches.open(cn);
        const r=await c.match(u.pathname);
        if(r)return r;
      }
      return new Response('HTML 파일을 다시 불러와 주세요.',{status:404,headers:{'content-type':'text/plain; charset=utf-8'}});
    })());
    return;
  }
  if(same){ // 최신 우선, 안 되면 저장본
    e.respondWith(fetch(e.request.url,{cache:'no-store',credentials:'same-origin'}).then(r=>{const cp=r.clone();caches.open(C).then(c=>c.put(e.request,cp));return r}).catch(()=>caches.match(e.request).then(r=>r||caches.match('./index.html'))));
  }else{ // 라이브러리: 저장본 우선
    e.respondWith(caches.match(e.request).then(r=>r||fetch(e.request).then(n=>{if(n.ok){const cp=n.clone();caches.open(C).then(c=>c.put(e.request,cp))}return n})));
  }
});
