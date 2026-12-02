/* =====================================================
   10-security.js — 화면 보호(워터마크·가림막) 보조 기능
   보안 통제는 서버 인증·권한 검증이 담당한다(GAS: 세션·사업장 범위·OWNER 전용 쓰기).
   이 파일은 화면 노출을 줄이는 억지 수단일 뿐이며 사용자를 강제로 로그아웃시키지 않는다.
   변경(2026-12-02): 창 크기 차이로 "개발자 도구"를 추정해 5초 후 강제 로그아웃하던 기능 제거.
   PC 측면 패널·확대·모바일 에뮬레이션에서 정상 사용자를 내보내는 오탐이 확인되었고,
   클라이언트 판정은 우회가 쉬워 보안 효과가 없다.
   ===================================================== */
function initSecurity(userId) {
    function buildWatermark(uid) {
        const cvs = document.createElement('canvas');
        cvs.width = 340; cvs.height = 160;
        const ctx = cvs.getContext('2d');
        ctx.clearRect(0, 0, cvs.width, cvs.height);
        ctx.save();
        ctx.translate(cvs.width / 2, cvs.height / 2);
        ctx.rotate(-Math.PI / 7);
        ctx.globalAlpha = 0.055;
        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'center';
        ctx.font = '700 15px Inter, sans-serif'; ctx.fillText('Samsung Welstory', 0, -18);
        ctx.font = '600 13px Inter, sans-serif'; ctx.fillText(uid + '@samsung.com', 0, 4);
        ctx.font = '500 11px Inter, sans-serif'; ctx.fillText(new Date().toLocaleDateString('ko-KR'), 0, 22);
        ctx.restore();
        return cvs.toDataURL('image/png');
    }
    if (document.getElementById('wm-overlay')) return; /* 재로그인 시 중복 설치 방지 */

    const wmDiv = document.createElement('div');
    wmDiv.id = 'wm-overlay';
    wmDiv.style.cssText = `position:fixed;inset:0;z-index:99998;pointer-events:none;user-select:none;background-image:url(${buildWatermark(userId)});background-repeat:repeat;background-size:340px 160px;opacity:1;`;
    document.body.appendChild(wmDiv);

    const blurShield = document.createElement('div');
    blurShield.id = 'blur-shield';
    blurShield.style.cssText = `display:none;position:fixed;inset:0;z-index:99997;background:rgba(10,15,30,0.97);backdrop-filter:blur(20px);justify-content:center;align-items:center;flex-direction:column;gap:12px;pointer-events:all;`;
    blurShield.innerHTML = `<div style="font-size:48px;">🔒</div><div style="color:#f1f5f9;font-size:18px;font-weight:900;letter-spacing:-.5px">화면 보호 중</div><div style="color:#64748b;font-size:13px;text-align:center;line-height:1.6">화면 공유 또는 캡처 감지됨<br/>이 창을 다시 클릭하면 해제됩니다</div>`;
    document.body.appendChild(blurShield);

    let secReady = false;
    setTimeout(function () { secReady = true; }, 5000);
    function showShield() { if (secReady) blurShield.style.display = 'flex'; }
    function hideShield() { blurShield.style.display = 'none'; }
    blurShield.addEventListener('click', hideShield);

    document.addEventListener('visibilitychange', () => { if (document.hidden) showShield(); else setTimeout(hideShield, 1200); });
    if (navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia) {
        const origGDM = navigator.mediaDevices.getDisplayMedia.bind(navigator.mediaDevices);
        navigator.mediaDevices.getDisplayMedia = async function (...args) {
            showShield();
            const stream = await origGDM(...args);
            stream.getTracks().forEach(t => t.addEventListener('ended', hideShield));
            return stream;
        };
    }
    /* 기존 키 제한 유지(복사·인쇄·저장 단축키 등). 차단만 하고 로그아웃은 하지 않는다. */
    document.addEventListener('keydown', e => {
        const k = (e.key || '').toLowerCase();
        if (e.key === 'PrintScreen') { e.preventDefault(); showShield(); setTimeout(hideShield, 2000); return; }
        if (e.key === 'F12') { e.preventDefault(); return; }
        if (e.ctrlKey || e.metaKey) {
            if (['c', 'a', 'u', 's', 'p', 'x', 'f', 'g', 'e', 'h', 'r', 'l', 'd', 'n', 't', 'w', 'j'].includes(k)) { e.preventDefault(); return; }
            if (e.shiftKey && ['i', 'j', 'c', 'k', 'm', 'p', 'e'].includes(k)) { e.preventDefault(); return; }
        }
    }, true);
    document.addEventListener('contextmenu', e => e.preventDefault(), true);
    document.addEventListener('dragstart', e => e.preventDefault(), true);
    document.addEventListener('selectstart', e => { if (!['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) e.preventDefault(); }, true);
    const noSelectStyle = document.createElement('style');
    noSelectStyle.textContent = `body,.card,.tbl-wrap,.stats-row,.staff-panel,header,main{-webkit-user-select:none!important;-moz-user-select:none!important;user-select:none!important;}input,textarea,select{-webkit-user-select:text!important;user-select:text!important;}`;
    document.head.appendChild(noSelectStyle);
}
