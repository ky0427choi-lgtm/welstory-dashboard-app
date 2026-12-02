/* =====================================================
   13-precision-view.js — 정밀분석 탭 (추이 리포트 모달의 5번째 탭)
   - 계산은 12-precision-engine.js(WellPrecision)만 사용한다. 화면은 결과 표시만 담당.
   - 흐름: 무엇이 달라졌나 → 어떤 조건에서 → 추가 확인 사항 → 다음 운영 반영
   - 모바일: 핵심지표·요약만 펼치고 상세는 접힘(<details>).
   ===================================================== */
(function () {
    'use strict';
    var MEAL_COLOR = { 조식: '#f97316', 중식: '#38bdf8', 석식: '#a78bfa', 야식: '#f472b6', 합계: '#34d399' };
    var PERIODS = [['28', '최근 4주'], ['month', '당월'], ['91', '최근 3개월'], ['all', '전체']];
    var CHANNELS = [['ALL', '전체(D/I+T/O)'], ['DI', 'D/I'], ['TO', 'T/O']];
    var charts = [];

    function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
    function fmt(v, d) { if (v === null || v === undefined || !isFinite(v)) return '—'; return Number(v).toLocaleString('ko-KR', { maximumFractionDigits: d == null ? 0 : d, minimumFractionDigits: 0 }); }
    function fmtPct(v) { if (v === null || v === undefined || !isFinite(v)) return '<span class="prc-na">비교 불가</span>'; var c = v > 0 ? 'prc-up' : v < 0 ? 'prc-down' : 'prc-flat'; return '<span class="' + c + '">' + (v > 0 ? '+' : '') + v.toFixed(1) + '%</span>'; }
    function mobile() { return typeof isMobileTrendView === 'function' ? isMobileTrendView() : window.innerWidth <= 640; }
    function section(id, title, body, open) {
        return '<details class="prc-sec" id="prc-' + id + '"' + (open ? ' open' : '') + '><summary>' + title + '</summary><div class="prc-body">' + body + '</div></details>';
    }
    function table(head, rows) {
        return '<div class="prc-scroll"><table class="prc-tbl"><thead><tr>' + head.map(function (h) { return '<th>' + h + '</th>'; }).join('') +
            '</tr></thead><tbody>' + rows.map(function (r) { return '<tr>' + r.map(function (c) { return '<td>' + c + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table></div>';
    }

    function holidayMap() {
        /* 운영 화면 목록(KOR_HOLIDAYS_BY_YEAR)과 B1 법정 공휴일 목록의 합집합(B09 사내 달력 확정 전) */
        var out = {};
        if (typeof KOR_HOLIDAYS_BY_YEAR !== 'undefined') Object.keys(KOR_HOLIDAYS_BY_YEAR).forEach(function (y) { KOR_HOLIDAYS_BY_YEAR[y].forEach(function (d) { out[d] = '공휴일'; }); });
        var h = (window.WellB1 && window.WellB1.holidays && window.WellB1.holidays()) || {};
        Object.keys(h).forEach(function (d) { out[d] = h[d]; });
        return out;
    }
    function periodRange(dates, key, today) {
        var last = dates[dates.length - 1] || today;
        if (key === 'all') return { from: null, to: null };
        if (key === 'month') return { from: last.slice(0, 8) + '01', to: null };
        return { from: WellPrecision.addDays(last, -(+key - 1)), to: null };
    }
    function todayKst() {
        if (window.WellB1 && window.WellB1.today && window.WellB1.today()) return window.WellB1.today();
        return new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
    }

    function summaryLines(r) {
        var out = [];
        var c = r.comparisons, items = c.items || [];
        var find = function (p) { return items.filter(function (i) { return i.label.indexOf(p) === 0; })[0]; };
        if (c.anchor) {
            var dow = find('동일 요일'), mom = find('전월 대비(정상평일, 동일');
            out.push('<b>무엇이 달라졌나</b> · 기준일 ' + c.anchor + '(' + WellPrecision.CLASS_LABEL[c.anchorClass] + ') 실적은 1주 전 같은 요일 대비 ' + fmtPct(dow && dow.pct) +
                (mom ? ', 당월 정상평일 평균은 전월 같은 기간 대비 ' + fmtPct(mom.pct) + ' (n=' + mom.current.n + ' vs ' + mom.base.n + ')' : '') + '.');
        } else out.push('<b>무엇이 달라졌나</b> · ' + esc(c.reason || '비교 가능한 기준일 없음'));
        var cond = r.conditions.rows.filter(function (x) { return x.cls !== 'NORMAL_WEEKDAY' && x.stats.n > 0 && x.vsNormalPct !== null; });
        if (cond.length) out.push('<b>어떤 조건에서</b> · ' + cond.map(function (x) { return x.label + ' ' + x.stats.n + '일 평균이 정상평일 대비 ' + fmtPct(x.vsNormalPct); }).join(', ') + '.');
        else out.push('<b>어떤 조건에서</b> · 기간 내 휴일·행사 조건 표본이 없어 조건별 차이를 판단하지 않음.');
        var confirmed = r.risks.filter(function (x) { return x.level === 'confirmed'; }).length, cand = r.risks.length - confirmed;
        out.push('<b>추가 확인할 사항</b> · 확인된 데이터 문제 ' + confirmed + '건, 점검 후보 ' + cand + '건' + (r.trust.snapshotNote ? ' · ' + esc(r.trust.snapshotNote) : '') + '.');
        var fc = r.forecast;
        out.push('<b>다음 운영 반영</b> · ' + (fc.available ? '예측 ' + fc.n + '일 기준 WAPE ' + fmt(fc.wape, 1) + '%, ' + fc.tendency + ' (' + fc.reliability + '). 예측값은 참고로만 사용하고 확정 발주 근거로 단독 사용하지 않음.' : '예측-실적 비교 표본이 없어 예측 신뢰도를 판단하지 않음.'));
        return out;
    }

    function render(body) {
        if (typeof WellPrecision === 'undefined') { body.innerHTML = '<div class="no-data-msg">정밀분석 엔진을 불러오지 못했습니다.</div>'; return; }
        charts.forEach(function (c) { try { c.destroy(); } catch (e) { } }); charts = [];
        var ctx = window._trCtx || {};
        var sites = ctx.sites || [], mk = ctx.mk || '중식';
        var period = window._prcPeriod || '91', channel = window._prcChannel || 'ALL';
        var range = periodRange(ctx.dates || [], period, todayKst());
        var seats = {};
        (window.D || []).forEach(function (row) { seats[row['사업장명']] = row['좌석수']; });
        var t0 = (typeof performance !== 'undefined' ? performance.now() : 0);
        var r = WellPrecision.analyze({
            records: ctx.filtRecs || [], sites: sites, meal: mk, channel: channel, from: range.from, to: range.to,
            holidays: holidayMap(), today: todayKst(), seats: seats,
            /* 추이 탭과 같은 완전입력 기준: 사업장현황상 그날 해당 끼니를 운영하는 사업장만 입력 대상 */
            operatesOn: typeof ctx.siteOperatesMeal === 'function' ? function (s, d, meal) {
                meal = meal || mk;
                return meal === '합계' ? ['조식', '중식', '석식', '야식'].some(function (m) { return ctx.siteOperatesMeal(s, m, d); }) : ctx.siteOperatesMeal(s, meal, d);
            } : null,
            eventTypes: function (d) { return window.WellB1 && window.WellB1.eventTypesFor ? window.WellB1.eventTypesFor(sites, d) : []; },
            forecasts: window._gasForecastCache || [], weather: window._weatherObservations || []
        });
        var elapsed = (typeof performance !== 'undefined' ? performance.now() : 0) - t0;
        /* 신규 데이터가 없거나 일시적으로 비어 있으면 같은 조건의 마지막 정상 분석 결과를 유지한다. */
        var snapKey = [sites.join(','), mk, channel, period].join('|');
        window._prcSnapshots = window._prcSnapshots || {};
        var usingSnapshot = false;
        if (r.basic.operatingDays > 0) window._prcSnapshots[snapKey] = { result: r, at: new Date().toISOString() };
        else if (window._prcSnapshots[snapKey]) { r = window._prcSnapshots[snapKey].result; usingSnapshot = true; }
        window._prcLast = r;
        var open = !mobile();
        var b = r.basic, nw = b.normalWeekday, all = b.all, fc = r.forecast, bl = r.baselines;
        var filters = (typeof mkFilterHTML === 'function' ? mkFilterHTML(mk, ctx.availableSites || sites, window._trendSiteFilter || []) : '') +
            '<div class="prc-filters"><label>분석 기간 <select onchange="window._prcPeriod=this.value;renderTrendReport()">' +
            PERIODS.map(function (p) { return '<option value="' + p[0] + '"' + (p[0] === period ? ' selected' : '') + '>' + p[1] + '</option>'; }).join('') + '</select></label>' +
            '<label>이용 유형 <select onchange="window._prcChannel=this.value;renderTrendReport()">' +
            CHANNELS.map(function (c) { return '<option value="' + c[0] + '"' + (c[0] === channel ? ' selected' : '') + '>' + c[1] + '</option>'; }).join('') + '</select></label></div>';
        var kpi = '<div class="prc-kpis">' + [
            ['정상평일 실적 평균', fmt(bl.normalWeekdayActual.mean), 'n=' + bl.normalWeekdayActual.n + '일 · 제외 없음'],
            ['안정 운영 기준선', fmt(bl.stableBaseline.mean), '저조일 제외(기존 65% 산식) n=' + bl.stableBaseline.n],
            ['저조기 빈도 · 평균 낙폭', bl.low.count + '일 · ' + (bl.low.avgDropPct === null ? '—' : bl.low.avgDropPct.toFixed(1) + '%'), bl.low.frequencyPct === null ? '—' : '정상평일의 ' + bl.low.frequencyPct.toFixed(1) + '% · 최대 ' + (bl.low.maxDropPct === null ? '—' : bl.low.maxDropPct.toFixed(1) + '%')],
            ['전체 운영일 일평균', fmt(all.mean), 'n=' + all.n + '일'],
            ['기간 총식수', fmt(all.total), b.operatingDays + '운영일'],
            ['중앙값 / 표준편차', fmt(all.median) + ' / ' + fmt(all.std), 'CV ' + (all.cv === null ? '—' : (all.cv * 100).toFixed(1) + '%')],
            ['최대 / 최소', fmt(all.max) + ' / ' + fmt(all.min), (b.maxDate || '—').slice(5) + ' / ' + (b.minDate || '—').slice(5)],
            ['예측 WAPE', fc.available ? fmt(fc.wape, 1) + '%' : '—', fc.available ? 'n=' + fc.n + ' · ' + fc.reliability : '비교 표본 없음'],
            ['운영 Risk', r.risks.filter(function (x) { return x.level === 'confirmed'; }).length + ' / ' + r.risks.filter(function (x) { return x.level !== 'confirmed'; }).length, '확인 / 점검후보(28일)'],
            ['데이터 품질', r.trust.quality, '최종 완전입력 ' + (r.trust.lastCompleteDate || '—')]
        ].map(function (k) { return '<div class="prc-kpi"><div class="kl">' + k[0] + '</div><div class="kv">' + k[1] + '</div><div class="kt">' + esc(k[2]) + '</div></div>'; }).join('') + '</div>';
        var head = '<div class="prc-head">' + esc(sites.join(', ') || '전체') + ' · ' + esc(mk) + ' · ' + esc(CHANNELS.filter(function (c) { return c[0] === channel; })[0][1]) +
            ' · ' + (r.trust.period.from || '—') + ' ~ ' + (r.trust.period.to || '—') + '</div>' +
            '<div class="prc-meta">계산 기준일 ' + esc(r.trust.calcDate || '—') + ' · 데이터 갱신일 ' + esc(r.trust.lastDataDate || '—') +
            ' (최종 완전입력 ' + esc(r.trust.lastCompleteDate || '—') + ') · 산식 ' + esc(r.engineVersion) + '</div>' +
            (usingSnapshot ? '<div class="prc-warn">현재 조건에서 새로 계산할 데이터가 없어 ' + esc(window._prcSnapshots[snapKey].at.slice(0, 16).replace('T', ' ')) + ' 마지막 정상 분석 결과를 표시합니다.</div>' : '');
        var story = '<div class="prc-story">' + summaryLines(r).map(function (l) { return '<p>' + l + '</p>'; }).join('') + '</div>';

        /* 6. 추이·예측 */
        var trendSec = section('trend', '📈 식수 추이 및 예측', '<div id="prcChartTrend" class="ch-apex"></div><div class="prc-note">완전 입력된 날만 점으로 표시. 부분 입력·미입력일은 선을 끊어 0으로 표시하지 않음.</div>', open);

        /* 끼니별·이용유형 */
        var mealRows = WellPrecision.MEALS.concat(['합계']).map(function (m) {
            var x = r.meals[m];
            return ['<b style="color:' + MEAL_COLOR[m] + '">' + m + '</b>', fmt(x.ALL.normalWeekday.mean), fmt(x.ALL.all.mean), fmt(x.ALL.all.total), x.ALL.all.n,
                fmt(x.DI.all.mean), fmt(x.TO.all.mean), x.toShare === null ? '—' : x.toShare.toFixed(1) + '%'];
        });
        var mix = r.channelMix.months.map(function (m) { return [m.month, fmt(m.di), fmt(m.to), m.toShare === null ? '—' : m.toShare.toFixed(1) + '%', m.days]; });
        var mealSec = section('meals', '🍱 끼니별 · D/I·T/O 이용 분석',
            table(['끼니', '정상평일 평균', '운영일 평균', '총식수', '표본', 'D/I 평균', 'T/O 평균', 'T/O 비중'], mealRows) +
            '<div class="prc-sub">월별 이용 구성비 변화 (' + esc(r.channelMix.rule) + ')</div>' +
            (mix.length ? table(['월', 'D/I', 'T/O', 'T/O 비중', '비교일'], mix) : '<div class="prc-na">D/I·T/O가 모두 입력된 날이 없음</div>') +
            '<div class="prc-sub">D/I·T/O 변동 기여도 (당월 vs 전월, 정상평일 일평균)</div>' + contributionHtml(r.contribution), open);

        /* 7. 기간 비교 */
        var cmpRows = (r.comparisons.items || []).map(function (i) {
            return [esc(i.label), fmt(i.current.value, 1) + ' <small>(n=' + i.current.n + ')</small>', fmt(i.base.value, 1) + ' <small>(n=' + i.base.n + ')</small>', i.diff === null ? '—' : fmt(i.diff, 1), fmtPct(i.pct), '<small>' + esc(i.note) + '</small>'];
        });
        var cmpSec = section('compare', '📅 기간별 비교 (기준일 ' + (r.comparisons.anchor || '—') + ')',
            (r.comparisons.partialMonth ? '<div class="prc-warn">당월이 부분 기간입니다. 전월 비교는 같은 일자 범위 값을 우선 보세요.</div>' : '') +
            table(['비교', '현재', '비교 대상', '증감', '증감률', '기준'], cmpRows) + '<div id="prcChartCum" class="ch-apex"></div>', open);

        /* 8. 운영조건별 */
        var condRows = r.conditions.rows.map(function (x) { return [x.label, x.stats.n, fmt(x.stats.mean), fmt(x.stats.median), x.cls === 'NORMAL_WEEKDAY' ? '기준' : fmtPct(x.vsNormalPct), x.overlappingTagDays]; });
        var no = r.conditions.notOperating;
        var condSec = section('cond', '🗓️ 운영조건별 분석',
            '<div class="prc-note">분류 우선순위: ' + esc(r.conditions.priority) + ' · ' + esc(r.conditions.rule) + '</div>' +
            table(['조건', '운영일', '평균', '중앙값', '정상평일 대비', '해당 태그 일수'], condRows) +
            '<div class="prc-note">미운영·미입력: 실적 없음 ' + no.noData + '일(미입력/미운영 구분 불가), 0 입력 ' + no.zeroEntered + '일, 부분 입력 ' + no.partial + '일 · 조건 중복일 ' + r.conditions.overlapDays.length + '일</div>' +
            (window.WellB1 && window.WellB1.eventTypesFor ? '' : '<div class="prc-warn">패밀리데이·행사 태그 원천이 연결되지 않은 화면입니다. 행사일이 정상평일에 포함될 수 있습니다.</div>'), open);

        /* 사업장별 비교 */
        var siteSec = r.sitesCompare.length ? section('sites', '🏪 사업장별 비교',
            table(['사업장', '정상평일 평균', '표본', '변동계수', '기간 비중', 'T/O 비중', '저조일', '정상평일 입력률'], r.sitesCompare.map(function (x) {
                return [esc(x.site), fmt(x.normalWeekdayMean), x.normalWeekdayN, x.cv === null ? '—' : (x.cv * 100).toFixed(1) + '%', x.sharePct === null ? '—' : x.sharePct.toFixed(1) + '%',
                    x.toShare === null ? '—' : x.toShare.toFixed(1) + '%', x.lowCount, x.completenessPct === null ? '—' : x.completenessPct.toFixed(0) + '%'];
            })) + '<div class="prc-note">각 사업장을 독립 계산(합산 평균 아님). 입력률 = 정상평일 중 완전 입력된 날 비율.</div>', false) : '';
        var legacySec = section('legacy', '🧮 기존 분석 탭과 산식 비교', legacyHtml(r, ctx, channel), false);

        /* 9. 요일·계절·날씨 */
        var wdRows = r.weekdays.rows.map(function (x) { return [x.label, x.stats.n, fmt(x.stats.mean), fmt(x.stats.std), x.stats.cv === null ? '—' : (x.stats.cv * 100).toFixed(1) + '%', x.sufficient ? '' : '<span class="prc-na">표본 부족</span>']; });
        var seasonRows = r.seasonal.map(function (s) { return [s.month, s.stats.n, fmt(s.stats.mean), fmt(s.stats.std)]; });
        var w = r.weather;
        var weatherHtml = w.available
            ? table(['기온 구간', '표본', '평균', '판단'], w.bins.map(function (x) { return [x.label, x.stats.n, fmt(x.stats.mean), x.sufficient ? '' : '보류(n<5)']; })) +
              '<div class="prc-note">강수일 평균 ' + fmt(w.rain.mean) + '(n=' + w.rain.n + ') vs 무강수 ' + fmt(w.dry.mean) + '(n=' + w.dry.n + ') → ' + fmtPct(w.rainVsDryPct) + ' · ' + esc(w.limits) + '</div>'
            : '<div class="prc-warn">날씨 분석 불가 — ' + esc(w.reason) + '</div>';
        var dowSec = section('dow', '🌤️ 요일 · 계절 · 날씨 영향',
            '<div id="prcChartDow" class="ch-apex"></div>' + table(['요일', '표본', '평균', '표준편차', '변동계수', ''], wdRows) +
            '<div class="prc-note">' + esc(r.weekdays.rule) + '</div><div class="prc-sub">월별(계절) 정상평일 평균</div>' +
            table(['월', '표본', '평균', '표준편차'], seasonRows) + '<div class="prc-sub">날씨</div>' + weatherHtml, false);

        /* 회전율 (참고) */
        var t = r.turnover;
        var turnSec = section('turn', '🔄 회전율 (참고값 · B06 정의 보류)',
            t.available ? '<div class="prc-warn">' + esc(t.status) + '</div>' + table(['끼니', 'T/O 제외', 'T/O 포함', '표본(D/I·전체)'], t.rows.map(function (x) { return [x.meal, fmt(x.excludingTO, 2), fmt(x.includingTO, 2), x.nDI + ' · ' + x.nAll]; })) + '<div class="prc-note">좌석 ' + fmt(t.seats) + ' · ' + esc(t.formula) + '</div>'
                : '<div class="prc-warn">산출 불가 — ' + esc(t.reason) + ' (' + esc(t.status) + ')</div>', false);

        /* 예측 */
        var fcSec = section('fc', '🎯 식수예측 성능',
            fc.available ? table(['표본', 'MAE', 'WAPE', 'MAPE(실제0 제외)', '평균 편향', '과다/과소', '최근 기준일', '신뢰도'],
                [[fc.n, fmt(fc.mae, 1), fmt(fc.wape, 1) + '%', fmt(fc.mape, 1) + '%', fmt(fc.bias, 1), fc.overCount + ' / ' + fc.underCount, fc.latestBaseDate, esc(fc.reliability)]]) +
                '<div class="prc-note">' + esc(fc.rule) + ' · 사후 생성 등 누출 의심 ' + fc.leakageExcluded + '건 제외 · 실제 0인 날 ' + fc.zeroActualExcludedFromMape + '일</div>'
                : '<div class="prc-warn">' + esc(fc.reason) + ' (누출 의심 제외 ' + (fc.leakageExcluded || 0) + '건)</div>', false);

        /* 10. Risk */
        var riskRows = r.risks.slice(0, 40).map(function (x) {
            return [x.date, '<span class="prc-lv prc-lv-' + x.level + '">' + x.levelLabel + '</span>', esc(x.label) + (x.repeated ? ' <span class="prc-rep">반복 ' + x.repeatCount28d + '</span>' : ''), fmt(x.value), fmt(x.expected), esc(x.reason)];
        });
        var riskSec = section('risk', '⚠️ 운영 Risk (최근 28일)',
            (riskRows.length ? table(['일자', '구분', '유형', '실적', '기준/예상', '근거'], riskRows) : '<div class="prc-note">탐지된 항목 없음</div>') +
            '<div class="prc-note">확인된 사실 = 데이터로 확정된 문제(미입력 등). 점검 후보 = 통계적 이상 신호로 원인 확인 필요(원인 단정 아님). 회전율 이상징후는 B06 정의 확정 후 활성화.</div>' +
            '<button type="button" class="hdr-btn" onclick="WellPrecisionView.copyRisks()">Risk JSON 복사 (AI Player 연계용)</button>',
            r.risks.some(function (x) { return x.level === 'confirmed'; }) && open);

        /* 11. 신뢰성 */
        var tr = r.trust;
        var trustSec = section('trust', '🧾 데이터 신뢰성 및 분석 상세',
            table(['항목', '내용'], [
                ['원본 출처', '실적데이터 ' + tr.sources.performanceRows + '행 · 식수추이 연동(일계) ' + tr.sources.baselineRows + '행<br><small>' + esc(tr.sources.sourceNote) + '</small>'],
                ['분석 기간', (tr.period.from || '—') + ' ~ ' + (tr.period.to || '—') + ' (' + tr.period.calendarDays + '일)'],
                ['유효 표본', tr.sampleSize + '운영일 · 입력 커버리지 ' + (tr.coverageRatio * 100).toFixed(1) + '%'],
                ['제외 데이터', tr.exclusions.length ? tr.exclusions.map(function (e) { return esc(e.reason) + ' ' + e.days + '건'; }).join('<br>') : '없음'],
                ['산출식', tr.formulas.map(esc).join('<br>')],
                ['계산 기준일 / 최종 반영일', (tr.calcDate || '—') + ' / 최종 입력 ' + (tr.lastDataDate || '—') + ', 최종 완전입력 ' + (tr.lastCompleteDate || '—')],
                ['데이터 품질', esc(tr.quality) + (tr.snapshotNote ? ' · ' + esc(tr.snapshotNote) : '')],
                ['현장 확정 대기 정의', tr.pendingDefinitions.join(', ')],
                ['엔진', tr.engineVersion + ' · 계산 ' + elapsed.toFixed(0) + 'ms']
            ]), false);

        body.innerHTML = '<div class="prc-wrap">' + filters + head + kpi + story + trendSec + mealSec + cmpSec + condSec + siteSec + dowSec + turnSec + fcSec + riskSec + trustSec + legacySec + '</div>';
        drawCharts(r, mk);
        body.querySelectorAll('details.prc-sec').forEach(function (d) { d.addEventListener('toggle', function () { if (d.open) drawCharts(r, mk); }); });
    }

    function contributionHtml(c) {
        if (!c.available) return '<div class="prc-na">' + esc(c.reason) + '</div>';
        return table(['구분', '전월', '당월', '변화', '기여도'], [
            ['D/I', fmt(c.previous.di), fmt(c.current.di), fmt(c.deltaDI, 1), c.diContributionPct === null ? '—' : c.diContributionPct.toFixed(1) + '%'],
            ['T/O', fmt(c.previous.to), fmt(c.current.to), fmt(c.deltaTO, 1), c.toContributionPct === null ? '—' : c.toContributionPct.toFixed(1) + '%'],
            ['합계', fmt(c.previous.di + c.previous.to), fmt(c.current.di + c.current.to), fmt(c.deltaTotal, 1), '100%']
        ]) + '<div class="prc-note">T/O 비중 ' + (c.toSharePrevious === null ? '—' : c.toSharePrevious.toFixed(1)) + '% → ' + (c.toShareCurrent === null ? '—' : c.toShareCurrent.toFixed(1)) + '% · 표본 ' + c.previous.n + '일 → ' + c.current.n + '일 · ' + esc(c.rule) + '</div>';
    }
    /* 기존 탭(_trCtx)이 실제로 계산한 값과, 엔진이 같은 산식을 독립 재현한 값을 나란히 비교한다. */
    function legacyCompare(r, ctx, channel) {
        var L = r.legacy;
        if (!L || channel !== 'ALL') return null;
        var rows = [
            ['정상 평균(normAvg)', ctx.normAvg, L.normAvg],
            ['전월 정상 평균(prevAvg)', ctx.prevAvg, L.prevAvg],
            ['저조기 평균(lowAvg)', ctx.lowAvg, L.lowAvg],
            ['저조기 낙폭(dropPct)', ctx.dropPct, L.dropPct],
            ['전월비(diffMoM)', ctx.diffMoM, L.diffMoM]
        ];
        return rows.map(function (x) { var tab = x[1] === undefined ? null : x[1]; return { label: x[0], tab: tab, engine: x[2], match: tab === x[2] }; });
    }
    function legacyHtml(r, ctx, channel) {
        var cmp = legacyCompare(r, ctx, channel);
        window._prcLegacyCompare = cmp;
        if (!cmp) return '<div class="prc-note">기존 탭 산식 대조는 이용 유형 "전체"에서만 수행합니다(기존 탭은 D/I·T/O 분리 산식이 없음).</div>';
        var L = r.legacy, bl = r.baselines;
        return table(['지표', '기존 탭 계산값', '엔진 재현값', '일치'], cmp.map(function (x) {
                return [x.label, fmt(x.tab), fmt(x.engine), x.match ? '<span class="prc-up">일치</span>' : '<span class="prc-down">불일치</span>'];
            })) +
            '<div class="prc-sub">정의 차이 (현장 승인 전 기존 산식 유지)</div>' +
            table(['항목', '기존 탭', '정밀분석'], [
                ['정상 평균 범위', '최신 데이터월(' + esc(L.currentMonth) + ')만', '선택 분석 기간 전체'],
                ['저조일(65% 미만)', '정상 평균에서 제외(' + L.lowCount + '일)', '실적 평균에 포함, 안정 기준선에서만 제외(' + bl.low.count + '일)'],
                ['전월 비교', '전월 앞쪽 N개 근무일, 행사일 포함', '전월 동일 일자 범위 정상평일 + 전월 전체 참고'],
                ['데이터 범위', '실적데이터 행만', '실적데이터 우선 + 일계 연동 보완(출처 표시)']
            ]) +
            '<div class="prc-note">공통 산식 적용 방안: 기존 탭 수치는 엔진 legacyTrend()로 동일하게 재현되므로, 현장이 B08(월평균 분모)을 승인하면 기존 탭을 엔진 호출로 교체한다. 승인 전에는 기존 탭 산식을 변경하지 않는다.</div>';
    }

    function drawCharts(r, mk) {
        if (typeof ApexCharts === 'undefined') return;
        var base = typeof APEX_BASE !== 'undefined' ? APEX_BASE : {};
        var color = MEAL_COLOR[mk] || '#38bdf8';
        function make(id, opts) {
            var el = document.getElementById(id);
            if (!el || el.dataset.drawn || !el.offsetParent) return;
            el.dataset.drawn = '1';
            var c = new ApexCharts(el, Object.assign({}, base, opts)); c.render(); charts.push(c);
        }
        var fcMap = {};
        if (r.forecast.available) r.forecast.pairs.forEach(function (p) { fcMap[p.date] = p.pred; });
        make('prcChartTrend', {
            chart: Object.assign({}, base.chart || {}, { type: 'line', height: 230, toolbar: { show: false }, zoom: { enabled: false } }),
            series: [
                { name: '실적', data: r.days.map(function (d) { return { x: d.date, y: d.value }; }) },
                { name: '예측(사전)', data: r.days.map(function (d) { return { x: d.date, y: fcMap[d.date] === undefined ? null : fcMap[d.date] }; }) }
            ],
            colors: [color, '#fbbf24'], stroke: { width: [2, 2], dashArray: [0, 4] }, markers: { size: 2 },
            xaxis: { type: 'category', labels: { rotate: -45, formatter: function (v) { return String(v || '').slice(5); } }, tickAmount: 10 },
            legend: { show: true, labels: { colors: '#cbd5e1' } }, tooltip: { theme: 'dark' }, dataLabels: { enabled: false }
        });
        var cum = r.comparisons.cumulative || [];
        if (cum.length) make('prcChartCum', {
            chart: Object.assign({}, base.chart || {}, { type: 'area', height: 180, toolbar: { show: false } }),
            series: [{ name: '당월 누적', data: cum.map(function (c) { return c.current; }) }, { name: '전월 누적', data: cum.map(function (c) { return c.previous; }) }],
            xaxis: { categories: cum.map(function (c) { return c.day + '일'; }), tickAmount: 8 }, colors: [color, '#64748b'],
            dataLabels: { enabled: false }, stroke: { width: 2 }, legend: { labels: { colors: '#cbd5e1' } }, tooltip: { theme: 'dark' }
        });
        make('prcChartDow', {
            chart: Object.assign({}, base.chart || {}, { type: 'bar', height: 180, toolbar: { show: false } }),
            series: [{ name: '평균', data: r.weekdays.rows.map(function (x) { return x.stats.mean === null ? null : Math.round(x.stats.mean); }) }],
            xaxis: { categories: r.weekdays.rows.map(function (x) { return x.label + '(' + x.stats.n + ')'; }) }, colors: [color],
            dataLabels: { enabled: false }, tooltip: { theme: 'dark' }
        });
    }

    window.WellPrecisionView = {
        render: render,
        copyRisks: function () {
            var text = JSON.stringify((window._prcLast && window._prcLast.risks) || [], null, 2);
            if (navigator.clipboard) navigator.clipboard.writeText(text).then(function () { alert('Risk JSON을 복사했습니다.'); }, function () { alert('복사하지 못했습니다.'); });
        }
    };
    window.renderTabPrecision = render;
})();
