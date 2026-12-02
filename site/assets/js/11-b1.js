/* 통합 월력(행사 태그) 모듈.
   - B1 스테이징(data-b1-staging): 같은 출처 쿠키 세션 + /api/dashboard
   - 운영(GitHub Pages + GAS): 로그인 토큰(TK)으로 GAS API 호출. 쓰기 권한은 서버가 최종 판정 */
(() => {
    const STAGING = document.documentElement.hasAttribute('data-b1-staging');

    const labels = { FAMILY_DAY: '패밀리데이', SPECIAL_MENU: '특식' };
    const shortLabels = { FAMILY_DAY: '가족', SPECIAL_MENU: '특식' };
    const $ = id => document.getElementById(id);
    const daySelection = new Set();
    let role = '', currentSite = '', feature = false, dateKey = '', nowKst = '', verifiedYears = [];
    let eventsByDay = new Map(), holidays = {}, pending = false;
    let panel, eventType, moreSites, editing, feedback, stats;

    function lookupKey(site, date) { return JSON.stringify([site, date]); }
    const fail = status => { const error = new Error('요청을 완료하지 못했습니다.'); error.status = status; return error; };
    async function api(path, options) {
        if (!STAGING) return gasApi(path, options);
        const response = await fetch(path, { cache:'no-store', ...options });
        if (!response.ok) throw fail(response.status);
        return response.json();
    }
    /* 운영: GET은 JSONP(기존 데이터 경로와 동일), POST는 text/plain 본문 + 토큰 */
    async function gasApi(path, options) {
        if (typeof TK === 'undefined' || !TK) throw fail(401);
        if (!options || options.method !== 'POST') {
            const q = path.split('?')[1] || '';
            const data = await fetchJSONP(`${API}?${q}&tk=${encodeURIComponent(TK)}`);
            if (data && data.error === 'auth_expired') throw fail(401);
            if (!data || data.error) throw fail(400);
            return data;
        }
        const body = JSON.parse(options.body || '{}');
        const r = await fetch(API, { method: 'POST', body: JSON.stringify({ ...body, tk: TK }), redirect: 'follow' });
        const t = (await r.text()).trim();
        if (t === 'AuthExpired') throw fail(401);
        if (t === 'Forbidden') throw fail(403);
        let j; try { j = JSON.parse(t); } catch (e) { throw fail(500); }
        if (j.error) throw fail(j.error === 'invalid_request' ? 400 : 500);
        return j;
    }
    const onAuthLost = () => { if (STAGING) window.location.replace('/'); else window.location.reload(); };
    const post = body => ({method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    async function syncEvents() {
        const state = await api('/api/dashboard?type=events');
        feature = state.enabled === true;
        holidays = state.holidays;
        verifiedYears = state.verifiedHolidayYears;
        nowKst = state.today;
        const next = new Map();
        for (const row of state.events) {
            const k = lookupKey(row.site,row.date);
            if (!next.has(k)) next.set(k,new Set());
            next.get(k).add(row.type);
        }
        eventsByDay = next;
    }
    function node(tag, text, suffix) {
        const el = document.createElement(tag);
        if (text) el.textContent = text;
        if (suffix) el.className = suffix;
        return el;
    }
    function action(text, fn) {
        const el = node('button',text,'hdr-btn');
        el.type = 'button';
        el.addEventListener('click',fn);
        return el;
    }
    function makeTools() {
        if (panel) return;
        panel = node('section',null,'b1-calendar-tools');
        editing = document.createElement('input'); editing.type = 'checkbox'; editing.id = 'b1-event-edit';
        const mode = node('label','행사 날짜 선택'); mode.prepend(editing);
        editing.addEventListener('change',()=>{ daySelection.clear(); window.renderCal(); });
        eventType = document.createElement('select'); eventType.id = 'b1-event-type';
        const typeLabel = node('label','행사 유형'); typeLabel.htmlFor = eventType.id;
        for (const [type,label] of Object.entries(labels)) {
            const option = node('option',label); option.value = type; eventType.append(option);
        }
        eventType.addEventListener('change',()=>window.renderCal());
        moreSites = node('div',null,'b1-additional-sites');
        moreSites.setAttribute('role','group'); moreSites.setAttribute('aria-label','추가 사업장');
        const controls = node('div',null,'b1-event-controls');
        controls.append(mode,typeLabel,eventType,
            action('선택 날짜 등록',()=>batch('add')),action('선택 날짜 해제',()=>batch('remove')));
        feedback = node('p',null,'b1-calendar-status'); feedback.setAttribute('role','status');
        stats = node('p',null,'b1-calendar-stats'); stats.setAttribute('aria-label','행사별 비교');
        if (role === 'OWNER') panel.append(controls,moreSites);
        panel.append(feedback,stats);
        $('cal-days').before(panel);
    }
    function batchSites() {
        const site = $('cal-site-sel').value;
        return site === 'ALL' ? [] : [site,...Array.from(moreSites.querySelectorAll('input:checked')).map(el=>el.value)];
    }
    function confirmBatch(message, verb) {
        return new Promise(resolve => {
            const dialog = node('dialog',null,'b1-confirm-dialog');
            dialog.setAttribute('aria-labelledby','b1-confirm-title');
            const title = node('h3','행사 일괄 '+verb); title.id = 'b1-confirm-title';
            const choices = node('div',null,'b1-confirm-actions');
            const cancel = action('취소',()=>dialog.close('cancel'));
            const accept = action(verb+' 확인',()=>dialog.close('accept'));
            choices.append(cancel,accept);
            dialog.append(title,node('p',message),choices);
            dialog.addEventListener('close',()=>{
                const accepted=dialog.returnValue==='accept';
                dialog.remove();
                resolve(accepted);
            },{once:true});
            document.body.append(dialog);
            dialog.showModal();
            cancel.focus();
        });
    }
    async function batch(operation) {
        if (pending || role !== 'OWNER' || !feature) return;
        const sites = batchSites(), dates = [...daySelection].sort();
        if (!sites.length || !dates.length) { feedback.textContent = '사업장과 행사 날짜를 먼저 선택하세요.'; return; }
        const type = eventType.value, verb = operation === 'add' ? '등록' : '해제';
        pending = true;
        try {
            if (!await confirmBatch(sites.join(', ')+'의 '+dates.length+'개 날짜를 '+labels[type]+'로 일괄 '+verb+'할까요?',verb)) return;
            const result = await api('/api/dashboard',post({action:'eventBatch',sites,dates,type,operation}));
            await syncEvents();
            daySelection.clear();
            window.renderCal();
            feedback.textContent = result.changed+'건 '+verb+' 완료';
        } catch (error) {
            if (error.status === 401) { onAuthLost(); return; }
            feedback.textContent = error.status === 403 ? '조회 전용 계정은 행사를 등록할 수 없습니다.' : '처리를 확인하지 못했습니다. 화면을 새로고침하여 상태를 확인하세요.';
        } finally { pending = false; }
    }
    function summary(site, month) {
        const sets = Object.fromEntries([...Object.keys(labels),'ALL'].map(x=>[x,{day:new Set(),total:0}]));
        const rows = new Map();
        for (const r of getRec()) if (r.date?.startsWith(month+'-') && (site === 'ALL' || site === r.siteName)) rows.set(lookupKey(r.siteName,r.date),r);
        for (const [key,r] of rows) {
            const found = eventsByDay.get(key);
            if (!found?.size) continue;
            const totals = mealsForRow(r);
            for (const type of ['ALL',...found]) {
                sets[type].day.add(r.date);
                sets[type].total += totals;
            }
        }
        return Object.entries(sets).map(([type,v])=>(labels[type]||'행사 전체(중복 제외)')+' '+v.day.size+'일 · '+v.total.toLocaleString('ko-KR')+'식').join(' / ');
    }
    const mealsForRow = row => ['조식','중식','석식','야식'].reduce((t,m)=>t+Number(row['DI_'+m]||0)+Number(row['TO_'+m]||0),0);
    function paintCalendar(year, m, site) {
        if (!feature) return;
        makeTools();
        const month = year+'-'+String(m+1).padStart(2,'0'), nextKey = month+'|'+site;
        const siteChanged = nextKey !== dateKey;
        if (siteChanged) { daySelection.clear(); dateKey = nextKey; }
        if (role === 'OWNER' && (siteChanged || !moreSites.childElementCount)) {
            moreSites.replaceChildren();
            if (site !== 'ALL') {
                const other = [...new Set(D.map(s=>s['사업장명']))].filter(s=>s!==site);
                for (const id of other) {
                    const label = node('label','추가: '+id);
                    const input = document.createElement('input');
                    input.type = 'checkbox'; input.value = id;
                    label.prepend(input); moreSites.append(label);
                }
            }
        }
        if (site !== 'ALL') currentSite = site;
        const sites = site === 'ALL' ? D.map(s=>s['사업장명']) : [site];
        document.querySelectorAll('[data-b1-date]').forEach(cell=>{
            const date = cell.dataset.b1Date;
            const weekday = new Date(date+'T00:00:00Z').getUTCDay();
            const holiday = holidays[date];
            const tags = new Set(sites.flatMap(s=>[...(eventsByDay.get(lookupKey(s,date))||[])]));
            cell.dataset.weekday = String(weekday);
            cell.classList.toggle('b1-batch-selected',daySelection.has(date));
            if (role === 'OWNER' && editing.checked) cell.setAttribute('aria-pressed',String(daySelection.has(date)));
            cell.setAttribute('aria-label',date+' '+['일','월','화','수','목','금','토'][weekday]+'요일'+(holiday?' '+holiday:'')+[...tags].map(t=>' '+labels[t]).join(''));
            if (holiday) cell.append(node('span','휴일','b1-holiday'));
            for (const type of tags) cell.append(node('span',shortLabels[type],'b1-event-tag b1-'+type));
        });
        stats.textContent = '행사 비교 · '+summary(site,month);
        if (!verifiedYears.includes(year)) stats.append(node('span',' · 해당 연도 공휴일 자료 미확인'));
    }
    /* 운영: 로그인 후 월력·분석을 처음 열 때 한 번 동기화(서버 권한 기준) */
    let prodReady = null;
    function ensureProd() {
        if (STAGING || typeof TK === 'undefined' || !TK) return Promise.resolve();
        if (!prodReady) prodReady = (async () => {
            role = USER_ROLE === 'M' ? 'OWNER' : 'VIEWER';
            document.documentElement.dataset.b1Role = role;
            try { await syncEvents(); } catch (e) { feature = false; prodReady = null; }
        })();
        return prodReady;
    }
    if (!STAGING) {
        const wrap = name => { const orig = window[name]; if (typeof orig !== 'function') return;
            window[name] = async function (...args) { await ensureProd(); return orig.apply(this, args); }; };
        ['openCal', 'openCalForSite', 'openTrendReport'].forEach(wrap);
    }
    const stale = async () => {
        if (!role) return;
        try { await api('/api/session'); }
        catch (error) { if (error.status === 401 || error.status === 403) window.location.replace('/'); }
    };
    window.WellB1 = {eventsEnabled:()=>feature,today:()=>nowKst,paintCalendar,
        preferredSite:sites=>sites.includes(currentSite)?currentSite:sites[0]||'ALL',
        toggleDate(date) {
            if (!feature || role !== 'OWNER' || !editing?.checked || pending) return;
            if (daySelection.has(date)) daySelection.delete(date); else daySelection.add(date);
        },
        holidays:()=>holidays,
        eventTypesFor(sites,date) {
            const out=new Set();
            for (const site of sites||[]) for (const t of (eventsByDay.get(lookupKey(site,date))||[])) out.add(t);
            return [...out];
        },
        excludesNormalDay(sites,date) {
            if (holidays[date]) return true;
            for (const site of sites) if (eventsByDay.has(lookupKey(site,date))) return true;
            return false;
        }
    };
    const chooseSession = async () => {
        const msg = $('login-error');
        msg.style.display = 'none';
        try {
            // Production at the approved host will supply this callback; no identity is invented in the browser.
            const assertion = typeof window.requestB1Assertion === 'function' ? await window.requestB1Assertion() : null;
            const who = await api('/api/session',post({assertion}));
            await showDashboard(who);
        } catch {
            msg.textContent = '이 계정으로는 접근할 수 없습니다.';
            msg.style.display = 'block';
        }
    };
    async function showDashboard(who) {
        await syncEvents();
        role = who.role;
        currentSite = who.sites[0]||'';
        document.documentElement.dataset.b1Role = role;
        if (feature && nowKst) { calYear = +nowKst.slice(0,4); calMonth = +nowKst.slice(5,7)-1; }
        TK = 'b1-cookie-session'; // existing UI uses this for its logged-in flag; it is not a credential
        USER = 'B-1';
        USER_ROLE = role === 'OWNER' ? 'M' : 'C';
        USER_SITE = role === 'OWNER' ? 'ALL' : currentSite;
        applyRoleUI();
        $('login-overlay').style.display = 'none';
        await init();
        await loadPerfFromGAS(true);
        $('role-badge').textContent = role === 'OWNER' ? '● 운영 관리자' : '● 조회 전용';
    }
    if (!STAGING) return; /* 아래는 B1 스테이징 전용(로그인·로그아웃·세션 확인) */
    window.onload = async () => {
        document.querySelector('.login-card p').textContent = 'B-1 비공개 스테이징 · 합성 데이터';
        const button = document.querySelector('.login-btn');
        button.textContent='스테이징 연결';
        window.doLogin = chooseSession;
        const logout=action('로그아웃',async()=>{
            try { await api('/api/logout',post({})); window.location.replace('/'); }
            catch { window.alert('서버 로그아웃을 확인하지 못했습니다. 다시 시도해 주세요.'); }
        });
        logout.id='b1-logout';
        $('role-badge').after(logout);
        window.addEventListener('pageshow',e=>{ if(e.persisted) window.location.reload(); });
        setInterval(stale,10000);
        try { await showDashboard(await api('/api/session')); }
        catch { $('login-overlay').style.display = 'flex'; }
    };
})();
