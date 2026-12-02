/* 설치형 앱(PWA) 등록 — 휴대폰 홈 화면에 앱으로 설치. 서비스 워커는 업무 데이터를 캐시하지 않는다(sw.js). */
(function () {
  if (!('serviceWorker' in navigator) || location.protocol !== 'https:') return;
  window.addEventListener('load', function () { navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(function () { }); });
  var deferred = null;
  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault(); deferred = e;
    if (document.getElementById('pwaInstallBtn')) return;
    var b = document.createElement('button');
    b.id = 'pwaInstallBtn'; b.type = 'button'; b.textContent = '📲 앱으로 설치';
    b.style.cssText = 'position:fixed;right:12px;bottom:calc(12px + env(safe-area-inset-bottom));z-index:9999;padding:10px 14px;border-radius:20px;border:0;background:#2f6fed;color:#fff;font-size:14px;box-shadow:0 4px 14px rgba(0,0,0,.35)';
    b.onclick = function () { if (!deferred) return; deferred.prompt(); deferred.userChoice.finally(function () { deferred = null; b.remove(); }); };
    document.body.appendChild(b);
  });
  window.addEventListener('appinstalled', function () { var b = document.getElementById('pwaInstallBtn'); if (b) b.remove(); });
})();
