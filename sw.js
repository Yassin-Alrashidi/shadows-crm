var C='shadows-crm-v154';
/* only what the app needs on open. Icons, join.html, results.html and the eye art are cached on first use instead. */
var A=['./','index.html','css/bundle.min.css?v=154','js/bundle.min.js?v=154','assets/pin.webp?v=154','assets/owl-head.webp','assets/owl-wings.webp','assets/owl-plate.webp','assets/wordmark.webp','assets/favicon.png?v=154','manifest.webmanifest','assets/apple-touch-icon.png'];
/* one missing file must not abort the whole install: every URL is fetched on its own and failures are ignored */
self.addEventListener('install',function(e){e.waitUntil(caches.open(C).then(function(c){return Promise.all(A.map(function(u){return fetch(u,{cache:'reload'}).then(function(r){if(r&&r.ok)return c.put(u,r)}).catch(function(){})}))}).then(function(){return self.skipWaiting()}))});
self.addEventListener('activate',function(e){e.waitUntil(caches.keys().then(function(k){return Promise.all(k.filter(function(x){return x!==C&&x!=='shadows-fonts'}).map(function(x){return caches.delete(x)}))}).then(function(){return self.clients.claim()}).then(function(){return self.clients.matchAll({type:'window'})}).then(function(cl){cl.forEach(function(c){try{c.postMessage({v:C})}catch(x){}})}))});
self.addEventListener('fetch',function(e){var r=e.request;if(r.method!=='GET')return;var u=new URL(r.url);if(/fonts\.(googleapis|gstatic)\.com$/.test(u.hostname)){e.respondWith(caches.open('shadows-fonts').then(function(c){return c.match(r).then(function(m){return m||fetch(r).then(function(res){c.put(r,res.clone());return res})})}));return}if(u.origin!==location.origin)return;
/* the page itself: network first, bypassing the HTTP cache, so a deploy lands on the next open */
var doc=r.mode==='navigate'||(r.headers.get('accept')||'').indexOf('text/html')>-1;
/* v151: the fallback reads THIS version's cache only. caches.match(r) searched every cache, so a
   document or a bundle left behind by the previous version could be handed to a new page. */
if(doc){e.respondWith(fetch(r,{cache:'reload'}).then(function(res){if(res&&res.ok){var cp=res.clone();caches.open(C).then(function(c){c.put(r,cp)})}return res}).catch(function(){return caches.match(r,{cacheName:C}).then(function(m){return m||caches.match('index.html',{cacheName:C})})}));return}
/* every other file carries ?v=, so the normal HTTP cache is enough; no forced revalidation */
e.respondWith(fetch(r).then(function(res){if(res&&res.ok){var cp=res.clone();caches.open(C).then(function(c){c.put(r,cp)})}return res}).catch(function(){return caches.match(r,{cacheName:C})}))});
