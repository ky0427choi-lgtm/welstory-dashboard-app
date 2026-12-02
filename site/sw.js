/* WELDASH 설치형 앱(PWA) 서비스 워커 — 업무 데이터를 저장하지 않는다.
   - 캐시를 만들지 않는다(Cache Storage 미사용). 모든 요청은 네트워크로 그대로 보낸다.
   - 화면 이동(navigate) 요청이 오프라인으로 실패하면 고정 안내 문구만 보여 준다.
   - GAS(script.google.com) 요청에는 관여하지 않는다. */
self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (ks) { return Promise.all(ks.map(function (k) { return caches.delete(k); })); }).then(function () { return self.clients.claim(); }));
});
var OFFLINE_HTML = '<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
  '<title>오프라인</title><body style="margin:0;font-family:sans-serif;background:#07111f;color:#e6edf7;display:flex;min-height:100vh;align-items:center;justify-content:center;text-align:center;padding:24px">' +
  '<div><h1 style="font-size:20px">인터넷 연결 없음</h1><p style="opacity:.8">연결을 확인한 뒤 다시 열어 주세요.<br>업무 데이터는 기기에 저장되지 않습니다.</p>' +
  '<button onclick="location.reload()" style="margin-top:12px;padding:10px 18px;border-radius:8px;border:0;background:#2f6fed;color:#fff;font-size:15px">다시 시도</button></div></body></html>';
self.addEventListener('fetch', function (e) {
  if (e.request.mode !== 'navigate') return;
  e.respondWith(fetch(e.request).catch(function () { return new Response(OFFLINE_HTML, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } }); }));
});
