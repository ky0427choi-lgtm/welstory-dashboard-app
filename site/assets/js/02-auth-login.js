/* =====================================================
   02-auth-login.js — 권한별 UI 제어 및 로그인 로직
===================================================== */
var ROLE_LABEL = { M: "마스터", A: "지역장", B: "PM", C: "담당자", S: "스탭" };
var ROLE_COLOR = { M: "#f87171", A: "#fbbf24", B: "#38bdf8", C: "#34d399", S: "#818cf8" };

function applyRoleUI() {
    const titleEl = document.getElementById("main-title");
    if (USER_ROLE === "M") titleEl.textContent = "전체 사업장 현황";
    else if (USER_ROLE === "A" || USER_ROLE === "B") titleEl.textContent = `${USER_REGION} 사업장 현황`;
    else titleEl.textContent = USER_SITE || "내 사업장 현황";

    const badge = document.getElementById("role-badge");
    const col = ROLE_COLOR[USER_ROLE] || "#64748b";
    const lbl = ROLE_LABEL[USER_ROLE] || USER_ROLE;
    badge.style.cssText = `display:inline-flex;align-items:center;gap:4px;padding:2px 8px;border-radius:6px;font-size:10px;font-weight:800;margin-top:4px;border:1px solid ${col}40;color:${col};background:${col}12`;
    badge.textContent = `● ${lbl}`;

    /* SEC-04: 쓰기는 운영 관리자(M)만. 서버가 최종 차단하며 화면은 혼란 방지용으로 입력 버튼을 숨긴다. */
    document.documentElement.dataset.canWrite = USER_ROLE === "M" ? "1" : "0";
    const canReport = ["M", "A", "B"].includes(USER_ROLE);
    const canExport = ["M", "A"].includes(USER_ROLE);

    document.getElementById("trend-btn").style.display = canReport ? "flex" : "none";
    document.getElementById("export-btn").style.display = canExport ? "flex" : "none";
    document.getElementById("copy-btn").style.display = canExport ? "flex" : "none";
}

var KOR_HOLIDAYS_BY_YEAR = {
    2025: [
        "2025-01-01", "2025-01-27", "2025-01-28", "2025-01-29", "2025-01-30",
        "2025-03-01", "2025-03-03", "2025-05-05", "2025-05-06", "2025-06-03", "2025-06-06",
        "2025-08-15", "2025-10-03", "2025-10-05", "2025-10-06", "2025-10-07", "2025-10-08", "2025-10-09", "2025-12-25"
    ],
    2026: [
        "2026-01-01", "2026-02-16", "2026-02-17", "2026-02-18",
        "2026-03-01", "2026-03-02", "2026-05-05", "2026-05-24", "2026-05-25",
        "2026-06-03", "2026-06-06", "2026-08-15", "2026-08-17",
        "2026-09-24", "2026-09-25", "2026-09-26", "2026-10-03", "2026-10-05",
        "2026-10-09", "2026-12-25"
    ]
};

function _toYMD(d) {
    const x = (d instanceof Date) ? d : new Date(d);
    if (isNaN(x.getTime())) return "";
    const kst = new Date(x.getTime() + 9 * 60 * 60 * 1000);
    const y = kst.getUTCFullYear();
    const m = String(kst.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(kst.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${dd}`;
}
function _isWeekend(ymd) {
    const d = new Date(ymd + "T00:00:00");
    const day = d.getDay();
    return (day === 0 || day === 6);
}
function _isHoliday(ymd) {
    const y = Number(String(ymd).slice(0, 4));
    const list = KOR_HOLIDAYS_BY_YEAR[y] || [];
    return list.includes(ymd);
}
function getHolidayType(ymd) {
    if (!ymd) return { type: "workday", label: "평일" };
    if (_isWeekend(ymd)) return { type: "weekend", label: "주말" };
    if (_isHoliday(ymd)) return { type: "holiday", label: "공휴일" };
    const d = new Date(ymd + "T00:00:00");
    const prev = new Date(d); prev.setDate(d.getDate() - 1);
    const next = new Date(d); next.setDate(d.getDate() + 1);
    const p = _toYMD(prev), n = _toYMD(next);
    const isOff = (s) => _isWeekend(s) || _isHoliday(s);
    if (isOff(p) && isOff(n)) return { type: "sandwich", label: "징검다리" };
    return { type: "workday", label: "평일" };
}

function getAlertStatus(sn) {
    const recs = getRec().filter(r => r.siteName === sn).sort((a, b) => a.date > b.date ? -1 : 1);
    let trigger = false, level = "warn", msg = "";
    if (recs.length >= 3) {
        const todayStr = recs[0].date;
        const dayInfo = getHolidayType(todayStr);
        const vals = recs.slice(1, 6).map(r => (r.DI_중식 || 0) + (r.TO_중식 || 0));
        const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
        const today = (recs[0].DI_중식 || 0) + (recs[0].TO_중식 || 0);
        if (avg > 0) {
            const chg = (today - avg) / avg * 100;
            if (Math.abs(chg) >= 15) {
                trigger = true;
                level = chg > 0 ? "warn" : "danger";
                msg = chg > 0 ? `📈 중식 급증 감지 (+${chg.toFixed(0)}%)` : `📉 중식 급감 감지 (${chg.toFixed(0)}%)`;
                if (chg < 0 && (dayInfo.type === "sandwich" || dayInfo.type === "holiday" || dayInfo.type === "weekend")) {
                    level = "warn";
                    msg = `📉 중식 감소 감지 (${chg.toFixed(0)}%) — ${dayInfo.label} 영향 추정`;
                }
            }
        }
    }
    return { trigger, level, msg };
}

async function sendSessionLog(token, userId) {
    try {
        const url = API + "?type=sessionLog&tk=" + encodeURIComponent(token) + "&hint=" + encodeURIComponent(userId || "");
        const r = await fetch(url, { redirect: "follow" });
        const t = await r.text();
        if (t === "token_expired") {
            try { sessionStorage.removeItem("WTK"); localStorage.removeItem("WTK"); } catch (e) { }
            return "expired";
        }
        return "ok";
    } catch (e) { return "ok"; }
}

/* PHASE 6: 로그아웃·새 세션 시작 시 기기에 남은 업무 데이터(실적·사업장·태그·별첨·성능 캐시)를 제거한다.
   저장된 아이디(WS_ID)만 남긴다. */
window.purgeLocalData = function () {
    try { Object.keys(localStorage).forEach(k => { if ((k.indexOf('WS_') === 0 && k !== 'WS_ID') || k === 'global_perf_version') localStorage.removeItem(k); }); } catch (e) { }
    try { if (window.indexedDB && typeof PERF_DB_NAME !== 'undefined') indexedDB.deleteDatabase(PERF_DB_NAME); } catch (e) { }
    try { window._gasPerfCache = null; window._mergedTrendCache = null; window._prcSnapshots = {}; window._prcLast = null; } catch (e) { }
};
let logoutInProgress = false;

window.doLogout = async function () {
    if (logoutInProgress) return;
    logoutInProgress = true;
    try {
        const token = TK || sessionStorage.getItem("WTK") || localStorage.getItem("WTK");
        if (token) {
            const response = await fetch(API, {
                method: "POST",
                body: JSON.stringify({ action: "logout", tk: token }),
                redirect: "follow"
            });
            if (!response.ok || (await response.text()).trim() !== "Success:LoggedOut") {
                throw new Error("Server logout was not confirmed");
            }
        }
        TK = null;
        window.purgeLocalData();
        try { if (window.google && google.accounts && google.accounts.id) google.accounts.id.disableAutoSelect(); } catch (e) { }
        sessionStorage.clear();
        localStorage.removeItem("WTK");
        localStorage.removeItem("WS");
        location.reload();
    } catch (error) {
        window.alert("서버 로그아웃을 확인하지 못했습니다. 연결을 확인한 뒤 다시 시도해 주세요.");
    } finally {
        logoutInProgress = false;
    }
};

window.doLogin = async function (googleCredential) {
    const err = document.getElementById("login-error");
    if (err) err.style.display = "none";
    const useGoogle = typeof googleCredential === "string" && googleCredential.length > 0;
    const id = useGoogle ? "" : document.getElementById("loginId").value.trim(),
          pw = useGoogle ? "" : document.getElementById("loginPw").value,
          btn = document.querySelector(".login-btn");
    if (!useGoogle && (!id || !pw)) {
        if (err) { err.innerText = "아이디와 비밀번호를 입력하세요."; err.style.display = "block"; }
        return;
    }
    btn.innerText = "데이터 동기화 중..."; btn.disabled = true;
    try {
        /* SEC-04: 자격증명은 URL이 아닌 POST 본문으로만 전송한다(text/plain → CORS 사전요청 없음). */
        const r = await fetch(API, {
            method: "POST",
            body: JSON.stringify(useGoogle ? { action: "googleLogin", credential: googleCredential } : { action: "login", userId: id, pw: pw }),
            redirect: "follow"
        });
        const t = await r.text();
        if (t.startsWith("Valid")) {
            const parts = t.split("|");
            USER = id || parts[5] || "user"; TK = parts[1] || null;
            USER_ROLE = parts[2] || "C";
            USER_REGION = parts[3] || "";
            USER_SITE = parts[4] || "";
            
            // ★ 백엔드에서 넘겨준 필터링된 데이터를 즉시 적용
            // 단, 현재 GAS가 구버전일 수도 있으므로 데이터가 없으면 기존처럼 동작
            try {
                // GAS에서 JSONP 형식의 perf 데이터를 반환하는지 체크
                const resObj = JSON.parse(t.substring(t.indexOf("{")));
                if (resObj.status === "success" && resObj.perf) {
                    _applyPerfData(resObj);
                    await _dbPut('perf_json', resObj);
                    localStorage.setItem('global_perf_version', String(resObj.version || "0"));
                    window._gasPerfLoaded = true;
                }
            } catch(e) {}

            document.getElementById("login-overlay").style.display = "none";
            applyRoleUI();
            init();
            setTimeout(() => initSecurity(USER), 500);
        } else if (t.startsWith("Locked")) {
            // 계정 잠금 안내
            const msg = t.split("|")[1] || "계정이 잠금 처리되었습니다. 관리자에게 문의하세요.";
            if (err) { err.innerText = "🔒 " + msg; err.style.display = "block"; }
        } else if (t.startsWith("Inactive")) {
            // 비활성 계정 안내
            const msg = t.split("|")[1] || "비활성 계정입니다.";
            if (err) { err.innerText = msg; err.style.display = "block"; }
        } else {
            // 일반 로그인 실패 (비밀번호 오류 등) — R-3 사용자 안내 강화
            const parts = t.split("|");
            const msg = parts[1] || "로그인 정보가 올바르지 않습니다.";
            // 실패 횟수가 포함된 경우 잔여 횟수 경고 표시
            const countMatch = msg.match(/(\d+)\/(\d+)/);
            let displayMsg = msg;
            if (countMatch) {
                const current = parseInt(countMatch[1]);
                const max = parseInt(countMatch[2]);
                const remaining = max - current;
                if (remaining <= 2) {
                    displayMsg = "⚠️ " + msg + "\n" + remaining + "회 추가 실패 시 계정이 잠금됩니다.";
                }
            }
            if (err) { err.innerText = displayMsg; err.style.display = "block"; }
        }
    } catch (e) {
        if (err) { err.innerText = "통신 오류: " + e.message; err.style.display = "block"; }
    }
    btn.innerText = "로그인"; btn.disabled = false;
};

/* PHASE 3/4: Google 계정 로그인(비밀번호 미저장). AUTH_MODE="google"일 때만 동작. */
window.initGoogleSignIn = function () {
    if (typeof AUTH_MODE === "undefined" || AUTH_MODE !== "google") return;
    document.documentElement.dataset.authMode = "google";
    const card = document.querySelector(".login-card");
    if (!card || document.getElementById("gsi-button")) return;
    const holder = document.createElement("div");
    holder.id = "gsi-button";
    holder.style.cssText = "display:flex;justify-content:center;margin:14px 0 6px;min-height:44px";
    const btn = card.querySelector(".login-btn");
    (btn ? btn.parentNode : card).insertBefore(holder, btn || null);
    const start = () => {
        google.accounts.id.initialize({ client_id: GOOGLE_CLIENT_ID, callback: resp => window.doLogin(resp.credential), auto_select: false, cancel_on_tap_outside: true });
        google.accounts.id.renderButton(holder, { theme: "filled_black", size: "large", text: "signin_with", shape: "pill", width: 260 });
    };
    if (window.google && google.accounts && google.accounts.id) return start();
    const s = document.createElement("script");
    s.src = "https://accounts.google.com/gsi/client"; s.async = true; s.defer = true; s.onload = start;
    s.onerror = () => { const e = document.getElementById("login-error"); if (e) { e.innerText = "Google 로그인 모듈을 불러오지 못했습니다. 네트워크를 확인하세요."; e.style.display = "block"; } };
    document.head.appendChild(s);
};
if (typeof document !== "undefined" && typeof document.addEventListener === "function") document.addEventListener("DOMContentLoaded", () => { try { window.initGoogleSignIn(); } catch (e) {} });

/* 운영 정책(2026-12-02): 아이디·비밀번호 유지. 관리자가 발급한 1회용 초기화 코드로 새 비밀번호를 설정한다. */
window.PW_REASON_TEXT = { too_short: "12자 이상이어야 합니다.", too_long: "128자 이하로 입력하세요.", contains_id: "아이디를 포함할 수 없습니다.", too_common: "너무 흔한 비밀번호입니다.", repeated: "같은 문자 반복은 사용할 수 없습니다.", sequence: "연속된 문자·숫자는 사용할 수 없습니다.", same_as_current: "현재 비밀번호와 달라야 합니다." };
window.openResetPassword = function () {
    if (document.getElementById("pw-reset-modal")) { document.getElementById("pw-reset-modal").style.display = "flex"; return; }
    const m = document.createElement("div");
    m.id = "pw-reset-modal";
    m.style.cssText = "position:fixed;inset:0;z-index:100000;background:rgba(0,0,0,.7);display:flex;align-items:center;justify-content:center;padding:16px";
    m.innerHTML = '<div style="width:min(380px,100%);background:var(--surface,#111827);border:1px solid var(--border,#334155);border-radius:14px;padding:18px;color:var(--text,#f1f5f9)">'
        + '<div style="font-weight:900;font-size:15px;margin-bottom:6px">비밀번호 설정</div>'
        + '<div style="font-size:11px;color:var(--dim,#94a3b8);margin-bottom:10px;line-height:1.5">관리자에게 받은 초기화 코드(30분, 1회용)로 새 비밀번호를 설정합니다. 새 비밀번호는 12자 이상, 아이디·흔한 비밀번호 사용 불가.</div>'
        + '<input id="rp-id" autocomplete="username" placeholder="아이디" style="width:100%;margin-bottom:6px;box-sizing:border-box;padding:9px;border-radius:8px">'
        + '<input id="rp-code" autocomplete="one-time-code" placeholder="초기화 코드 (예: ABCD-EFGH-JKMN)" style="width:100%;margin-bottom:6px;box-sizing:border-box;padding:9px;border-radius:8px;text-transform:uppercase">'
        + '<input id="rp-new" type="password" autocomplete="new-password" placeholder="새 비밀번호" style="width:100%;margin-bottom:6px;box-sizing:border-box;padding:9px;border-radius:8px">'
        + '<input id="rp-new2" type="password" autocomplete="new-password" placeholder="새 비밀번호 확인" style="width:100%;margin-bottom:8px;box-sizing:border-box;padding:9px;border-radius:8px">'
        + '<div id="rp-msg" role="status" style="font-size:12px;min-height:18px;margin-bottom:8px"></div>'
        + '<div style="display:flex;gap:8px;justify-content:flex-end"><button type="button" class="hdr-btn" id="rp-cancel">닫기</button><button type="button" class="hdr-btn" id="rp-submit">설정</button></div></div>';
    document.body.appendChild(m);
    const idInput = document.getElementById("loginId");
    if (idInput && idInput.value) document.getElementById("rp-id").value = idInput.value;
    const msg = t => { document.getElementById("rp-msg").textContent = t; };
    document.getElementById("rp-cancel").onclick = () => { m.style.display = "none"; ["rp-code", "rp-new", "rp-new2"].forEach(i => { document.getElementById(i).value = ""; }); };
    document.getElementById("rp-submit").onclick = async () => {
        const userId = document.getElementById("rp-id").value.trim();
        const code = document.getElementById("rp-code").value.replace(/[\s-]/g, "").toUpperCase();
        const a = document.getElementById("rp-new").value, b = document.getElementById("rp-new2").value;
        if (!userId || !code || !a) return msg("모든 항목을 입력하세요.");
        if (a !== b) return msg("새 비밀번호가 일치하지 않습니다.");
        if (a.length < 12) return msg(window.PW_REASON_TEXT.too_short);
        const btn = document.getElementById("rp-submit"); btn.disabled = true; msg("확인 중...");
        try {
            const r = await fetch(API, { method: "POST", body: JSON.stringify({ action: "resetPassword", userId, code, newPw: a }), redirect: "follow" });
            const res = JSON.parse(await r.text());
            if (res.ok) {
                msg("설정 완료. 새 비밀번호로 로그인하세요.");
                ["rp-code", "rp-new", "rp-new2"].forEach(i => { document.getElementById(i).value = ""; });
                if (idInput) idInput.value = userId;
                setTimeout(() => { m.style.display = "none"; }, 1500);
            } else if (res.error === "weak_pw") msg(window.PW_REASON_TEXT[res.reason] || "비밀번호 규칙을 확인하세요.");
            else if (res.error === "invalid_code") msg("코드가 올바르지 않거나 만료되었습니다. 관리자에게 새 코드를 요청하세요.");
            else msg("처리하지 못했습니다. 잠시 후 다시 시도하세요.");
        } catch (e) { msg("서버에 연결하지 못했습니다."); }
        finally { btn.disabled = false; }
    };
};
window.initPasswordResetLink = function () {
    if (typeof AUTH_MODE !== "undefined" && AUTH_MODE === "google") return;
    const card = document.querySelector(".login-card");
    if (!card || document.getElementById("pw-reset-link")) return;
    const a = document.createElement("button");
    a.type = "button"; a.id = "pw-reset-link";
    a.textContent = "초기화 코드로 비밀번호 설정";
    a.style.cssText = "display:block;margin:10px auto 0;background:none;border:none;color:var(--accent,#38bdf8);font-size:12px;font-weight:700;cursor:pointer;text-decoration:underline";
    a.onclick = window.openResetPassword;
    card.appendChild(a);
};
if (typeof document !== "undefined" && typeof document.addEventListener === "function") document.addEventListener("DOMContentLoaded", () => { try { window.initPasswordResetLink(); } catch (e) {} });
