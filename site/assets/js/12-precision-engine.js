/* =====================================================
   12-precision-engine.js — 정밀분석 순수 계산 엔진 (WELDASH)
   - 브라우저(window.WellPrecision)와 Node(require) 공용. DOM/전역 의존 없음.
   - 원칙: 미입력은 null(0으로 강제 변환 금지), 끼니·이용유형 독립 계산,
     정상평일과 전체 운영일 분리, 모든 결과에 표본 수·제외 사유·산식 기록.
   - B05~B09(주말열·회전율·조업일수·월평균·달력)는 현장 승인 전이므로
     회전율은 "현행 앱 산식 참고값"으로만 산출하고 확정 지표로 표시하지 않는다.
   ===================================================== */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.WellPrecision = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    var ENGINE_VERSION = 'precision-1.0.0';
    var MEALS = ['조식', '중식', '석식', '야식'];
    var CHANNELS = ['DI', 'TO'];
    var DOW = ['일', '월', '화', '수', '목', '금', '토'];
    /* 조건 우선순위: 숫자가 작을수록 우선. 겹치는 날짜는 tags에 모두 남기고 primary는 1개. */
    var CLASS_PRIORITY = ['HOLIDAY', 'WEEKEND', 'FAMILY_DAY', 'EVENT', 'NORMAL_WEEKDAY'];
    var CLASS_LABEL = {
        HOLIDAY: '공휴일', WEEKEND: '주말', FAMILY_DAY: '패밀리데이', EVENT: '행사·특식',
        NORMAL_WEEKDAY: '정상 평일', NO_DATA: '미입력·미운영(구분 불가)', ZERO: '0 입력일'
    };

    /* ---------- 날짜 유틸 (UTC 산술로 시간대 영향 제거) ---------- */
    function isYmd(s) { return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s); }
    function toUtc(ymd) { return Date.UTC(+ymd.slice(0, 4), +ymd.slice(5, 7) - 1, +ymd.slice(8, 10)); }
    function fromUtc(ms) { return new Date(ms).toISOString().slice(0, 10); }
    function addDays(ymd, k) { return fromUtc(toUtc(ymd) + k * 86400000); }
    function dow(ymd) { return new Date(toUtc(ymd)).getUTCDay(); }
    function daysBetween(a, b) { return Math.round((toUtc(b) - toUtc(a)) / 86400000); }
    function monthOf(ymd) { return ymd.slice(0, 7); }
    function prevMonth(ym) {
        var y = +ym.slice(0, 4), m = +ym.slice(5, 7) - 1;
        if (m === 0) { y--; m = 12; }
        return y + '-' + String(m).padStart(2, '0');
    }

    /* ---------- 값 판정: 입력값 또는 null ---------- */
    function parseNum(v) {
        if (v === null || v === undefined) return null;
        if (typeof v === 'number') return isFinite(v) ? v : null;
        var t = String(v).trim();
        if (!t || t === '-') return null;
        var x = Number(t.replace(/,/g, ''));
        return isFinite(x) ? x : null;
    }
    /* 계약 v2 입력 플래그가 있으면 그것을 따르고, 없으면 값 존재 여부로 판정한다. */
    function fieldValue(row, key) {
        var flag = row['entered_' + key];
        var v = parseNum(row[key]);
        if (flag === false) return null;
        if (flag === true) return v === null ? null : v;
        return v;
    }
    /* channel: 'ALL' | 'DI' | 'TO'. 베이스라인(일계 연동) 행은 DI/TO 구분이 없으므로 채널 분리값은 null. */
    function mealValue(row, meal, channel) {
        if (row.isBaseline) {
            if (channel !== 'ALL') return null;
            return fieldValue(row, 'DI_' + meal); /* 병합 단계에서 끼니 실적이 DI_ 필드에 저장됨 */
        }
        if (channel === 'DI' || channel === 'TO') return fieldValue(row, channel + '_' + meal);
        var di = fieldValue(row, 'DI_' + meal), to = fieldValue(row, 'TO_' + meal);
        if (di === null && to === null) return null;
        return (di || 0) + (to || 0); /* 한 채널만 입력: 입력된 채널 합. 미입력 채널을 0으로 "생성"하지 않고 합계에만 반영 */
    }
    function valueFor(row, meal, channel) {
        if (meal !== '합계') return mealValue(row, meal, channel);
        var sum = 0, any = false;
        for (var i = 0; i < MEALS.length; i++) {
            var v = mealValue(row, MEALS[i], channel);
            if (v !== null) { sum += v; any = true; }
        }
        return any ? sum : null;
    }

    /* ---------- 통계 ---------- */
    function describe(values) {
        var xs = values.filter(function (v) { return typeof v === 'number' && isFinite(v); });
        var n = xs.length;
        if (!n) return { n: 0, total: null, mean: null, median: null, std: null, min: null, max: null, cv: null };
        var sorted = xs.slice().sort(function (a, b) { return a - b; });
        var total = xs.reduce(function (a, b) { return a + b; }, 0);
        var mean = total / n;
        var median = n % 2 ? sorted[(n - 1) / 2] : (sorted[n / 2 - 1] + sorted[n / 2]) / 2;
        var std = n > 1 ? Math.sqrt(xs.reduce(function (a, b) { return a + (b - mean) * (b - mean); }, 0) / (n - 1)) : null;
        return { n: n, total: total, mean: mean, median: median, std: std, min: sorted[0], max: sorted[n - 1], cv: std !== null && mean ? std / mean : null };
    }
    function pct(a, b) { return (a === null || b === null || b === 0) ? null : (a - b) / b * 100; }
    function round(v, d) { if (v === null || v === undefined || !isFinite(v)) return null; var k = Math.pow(10, d || 0); return Math.round(v * k) / k; }

    /* ---------- 날짜 분류 ---------- */
    function classifyDate(ymd, ctx) {
        var tags = [];
        if (ctx.holidays && ctx.holidays[ymd]) tags.push('HOLIDAY');
        var w = dow(ymd);
        if (w === 0 || w === 6) tags.push('WEEKEND');
        var ev = ctx.eventTypes ? ctx.eventTypes(ymd) : [];
        if (ev.indexOf('FAMILY_DAY') >= 0) tags.push('FAMILY_DAY');
        if (ev.some(function (t) { return t !== 'FAMILY_DAY'; })) tags.push('EVENT');
        if (!tags.length) tags.push('NORMAL_WEEKDAY');
        var primary = CLASS_PRIORITY.filter(function (c) { return tags.indexOf(c) >= 0; })[0];
        return { primary: primary, tags: tags, dow: w, holidayName: ctx.holidays ? (ctx.holidays[ymd] || '') : '' };
    }

    /* ---------- 일자별 시계열 구성 ----------
       완전 입력일만 집계값을 가진다. 선택 사업장 중 그 끼니를 기간 내 한 번이라도
       입력한 사업장을 "대상 사업장"으로 보고, 대상 사업장이 모두 입력한 날만 complete. */
    /* analyze() 1회 동안만 유효한 메모: 같은 (레코드, 사업장, 끼니, 채널, 기간) 시계열 재계산 방지 */
    var _memo = null;
    function buildDaily(records, opt) {
        if (_memo && _memo.records === records) {
            var mk = [(opt.sites || []).join(''), opt.meal, opt.channel, opt.from || '', opt.to || ''].join('|');
            if (!_memo.map[mk]) _memo.map[mk] = buildDailyRaw(records, opt);
            return _memo.map[mk];
        }
        return buildDailyRaw(records, opt);
    }
    function buildDailyRaw(records, opt) {
        var sites = opt.sites && opt.sites.length ? opt.sites : uniq(records.map(function (r) { return r.siteName; }));
        var siteSet = {}; sites.forEach(function (s) { siteSet[s] = true; });
        var from = opt.from, to = opt.to;
        var rows = records.filter(function (r) {
            return r && isYmd(r.date) && siteSet[r.siteName] && (!from || r.date >= from) && (!to || r.date <= to);
        });
        /* 중복 (날짜, 사업장) 탐지: 실적 행이 베이스라인보다 우선, 같은 등급이면 마지막 행 유지 */
        var byKey = {}, duplicates = [];
        rows.forEach(function (r) {
            var k = r.date + '|' + r.siteName, cur = byKey[k];
            if (cur) {
                duplicates.push(k);
                if (cur.isBaseline && !r.isBaseline) byKey[k] = r;
                else if (!cur.isBaseline === !r.isBaseline) byKey[k] = r;
            } else byKey[k] = r;
        });
        var uniqueRows = Object.keys(byKey).map(function (k) { return byKey[k]; });
        var expected = sites.filter(function (s) {
            return uniqueRows.some(function (r) { return r.siteName === s && valueFor(r, opt.meal, opt.channel) !== null; });
        });
        var dateSet = {};
        uniqueRows.forEach(function (r) { dateSet[r.date] = true; });
        /* 첫 실적일 이전은 "미입력"이 아니라 데이터 수집 이전이므로 분석 구간에서 제외한다. */
        var sortedDates = Object.keys(dateSet).sort();
        var first = sortedDates[0] && (!from || from < sortedDates[0]) ? sortedDates[0] : from;
        var last = to || sortedDates.slice(-1)[0];
        var days = [];
        if (!first || !last) return { days: days, expectedSites: expected, sites: sites, duplicates: duplicates, rows: uniqueRows };
        var idx = {};
        uniqueRows.forEach(function (r) { (idx[r.date] = idx[r.date] || []).push(r); });
        for (var d = first; d <= last; d = addDays(d, 1)) {
            var list = idx[d] || [], entered = [], missing = [], value = 0, baselineRows = 0;
            /* 선택적 opt.operatesOn(site, date): 그날 해당 끼니를 운영하는 사업장만 입력 대상으로 본다
               (추이 탭의 사업장현황 기준 완전입력 판정과 동일). 없으면 기존 규칙(데이터가 있는 모든 사업장). */
            var expectedToday = typeof opt.operatesOn === 'function' ? expected.filter(function (s) { return opt.operatesOn(s, d, opt.meal); }) : expected;
            expectedToday.forEach(function (s) {
                var r = list.filter(function (x) { return x.siteName === s; })[0];
                var v = r ? valueFor(r, opt.meal, opt.channel) : null;
                if (v === null) missing.push(s); else { entered.push(s); value += v; if (r.isBaseline) baselineRows++; }
            });
            var cls = classifyDate(d, opt);
            var status = !expectedToday.length || !entered.length ? 'none' : (missing.length ? 'partial' : 'complete');
            days.push({
                date: d, dow: cls.dow, cls: cls.primary, tags: cls.tags, holidayName: cls.holidayName,
                status: status, value: status === 'complete' ? value : null, partialValue: status === 'partial' ? value : null,
                enteredSites: entered, missingSites: missing, baselineRows: baselineRows
            });
        }
        return { days: days, expectedSites: expected, sites: sites, duplicates: uniq(duplicates), rows: uniqueRows };
    }
    function uniq(a) { var o = {}, out = []; a.forEach(function (x) { if (!o[x]) { o[x] = true; out.push(x); } }); return out; }

    /* 운영일 = 완전 입력 + 값 > 0. 0 입력일은 실제 0(또는 미운영)으로 별도 집계하고 평균에서 제외. */
    function isOperating(day) { return day.status === 'complete' && day.value > 0; }

    function basicStats(days) {
        var op = days.filter(isOperating);
        var normal = op.filter(function (d) { return d.cls === 'NORMAL_WEEKDAY'; });
        var all = describe(op.map(function (d) { return d.value; }));
        var nw = describe(normal.map(function (d) { return d.value; }));
        var maxDay = op.filter(function (d) { return d.value === all.max; })[0];
        var minDay = op.filter(function (d) { return d.value === all.min; })[0];
        return {
            all: all, normalWeekday: nw,
            operatingDays: op.length, normalWeekdays: normal.length,
            zeroDays: days.filter(function (d) { return d.status === 'complete' && d.value === 0; }).length,
            partialDays: days.filter(function (d) { return d.status === 'partial'; }).length,
            noDataDays: days.filter(function (d) { return d.status === 'none'; }).length,
            calendarDays: days.length,
            maxDate: maxDay ? maxDay.date : null, minDate: minDay ? minDay.date : null
        };
    }

    /* ---------- 끼니별·이용유형별 ---------- */
    function mealBreakdown(records, opt) {
        var out = {};
        MEALS.concat(['합계']).forEach(function (meal) {
            var res = {};
            ['ALL', 'DI', 'TO'].forEach(function (ch) {
                var daily = buildDaily(records, mergeOpt(opt, { meal: meal, channel: ch }));
                res[ch] = basicStats(daily.days);
            });
            var di = res.DI.all.total, to = res.TO.all.total;
            res.diShare = di !== null && to !== null && di + to > 0 ? di / (di + to) * 100 : null;
            res.toShare = res.diShare === null ? null : 100 - res.diShare;
            out[meal] = res;
        });
        return out;
    }
    /* 월별 DI/TO 구성비 변화 (DI·TO 모두 완전 입력된 날만, 같은 날짜 집합 사용) */
    function channelMix(records, opt) {
        var di = buildDaily(records, mergeOpt(opt, { channel: 'DI' })).days;
        var to = buildDaily(records, mergeOpt(opt, { channel: 'TO' })).days;
        var toMap = {}; to.forEach(function (d) { toMap[d.date] = d; });
        var months = {}, excluded = 0;
        di.forEach(function (d) {
            var t = toMap[d.date];
            if (d.status !== 'complete' || !t || t.status !== 'complete') { if (d.status !== 'none') excluded++; return; }
            var m = monthOf(d.date);
            months[m] = months[m] || { month: m, di: 0, to: 0, days: 0 };
            months[m].di += d.value; months[m].to += t.value; months[m].days++;
        });
        var list = Object.keys(months).sort().map(function (m) {
            var x = months[m], tot = x.di + x.to;
            return { month: m, di: x.di, to: x.to, days: x.days, toShare: tot ? x.to / tot * 100 : null };
        });
        return { months: list, excludedDays: excluded, rule: 'DI·TO 모두 완전 입력된 날짜만 비교(베이스라인 일계 행 제외)' };
    }

    /* ---------- 기간 비교 ---------- */
    function latestComplete(days, beforeOrOn) {
        for (var i = days.length - 1; i >= 0; i--) {
            if ((!beforeOrOn || days[i].date <= beforeOrOn) && isOperating(days[i])) return days[i];
        }
        return null;
    }
    function dayMap(days) { var m = {}; days.forEach(function (d) { m[d.date] = d; }); return m; }
    function cmp(label, cur, base, note) {
        var diff = cur.value !== null && base.value !== null ? cur.value - base.value : null;
        return { label: label, current: cur, base: base, diff: diff, pct: pct(cur.value, base.value), note: note || '' };
    }
    function meanOf(list) { var s = describe(list.map(function (d) { return d.value; })); return { value: s.mean, n: s.n, dates: list.map(function (d) { return d.date; }) }; }

    function periodComparisons(days, anchorDate) {
        var map = dayMap(days);
        var anchor = latestComplete(days, anchorDate);
        if (!anchor) return { anchor: null, items: [], reason: '완전 입력된 운영일이 없어 비교 불가' };
        var A = anchor.date, items = [];
        var one = function (d) { return d && isOperating(d) ? { value: d.value, n: 1, dates: [d.date] } : { value: null, n: 0, dates: d ? [d.date] : [] }; };
        var cur = one(anchor);
        items.push(cmp('전일 대비', cur, one(map[addDays(A, -1)]), '직전 달력일(' + addDays(A, -1) + ') 기준. 휴일·미입력이면 비교 불가'));
        items.push(cmp('동일 요일 대비(1주 전)', cur, one(map[addDays(A, -7)]), addDays(A, -7) + ' (' + DOW[anchor.dow] + ')'));
        /* 전주 대비: 이번 주 월~기준일과 지난주 같은 요일 집합만 비교(부분 주 왜곡 방지) */
        var weekStart = addDays(A, -((anchor.dow + 6) % 7));
        var thisWeek = [], lastWeek = [];
        for (var d = weekStart; d <= A; d = addDays(d, 1)) {
            var a = map[d], b = map[addDays(d, -7)];
            if (a && b && isOperating(a) && isOperating(b)) { thisWeek.push(a); lastWeek.push(b); }
        }
        items.push(cmp('전주 대비(동일 요일 구성)', meanOf(thisWeek), meanOf(lastWeek), '두 주 모두 운영한 요일 ' + thisWeek.length + '일만 일평균 비교'));
        /* 당월 평균 대비: 기준일과 같은 분류(정상평일 등)의 당월 평균 */
        var mon = monthOf(A);
        var sameClass = days.filter(function (x) { return monthOf(x.date) === mon && x.date < A && isOperating(x) && x.cls === anchor.cls; });
        items.push(cmp('당월 평균 대비(' + CLASS_LABEL[anchor.cls] + ')', cur, meanOf(sameClass), '기준일 이전 당월 동일 분류일 평균'));
        /* 전월 대비: 정상 평일 일평균, 같은 일자 범위(1일~기준일 일자)로 맞춘 비교 + 전월 전체 참고 */
        var pm = prevMonth(mon), dom = +A.slice(8, 10);
        var curNw = days.filter(function (x) { return monthOf(x.date) === mon && x.date <= A && isOperating(x) && x.cls === 'NORMAL_WEEKDAY'; });
        var prevSame = days.filter(function (x) { return monthOf(x.date) === pm && +x.date.slice(8, 10) <= dom && isOperating(x) && x.cls === 'NORMAL_WEEKDAY'; });
        var prevFull = days.filter(function (x) { return monthOf(x.date) === pm && isOperating(x) && x.cls === 'NORMAL_WEEKDAY'; });
        var monthEnd = fromUtc(Date.UTC(+mon.slice(0, 4), +mon.slice(5, 7), 0));
        var partial = A < monthEnd;
        items.push(cmp('전월 대비(정상평일, 동일 일자 범위)', meanOf(curNw), meanOf(prevSame), (partial ? '당월 부분기간(1~' + dom + '일) · ' : '') + '전월 1~' + dom + '일 정상평일과 비교'));
        items.push(cmp('전월 대비(정상평일, 전월 전체 참고)', meanOf(curNw), meanOf(prevFull), partial ? '부분 월 vs 전체 월: 요일·행사 구성 차이로 왜곡 가능' : ''));
        /* 누적 실적: 당월 vs 전월 같은 일자까지 */
        var cumCur = 0, cumPrev = 0, nCur = 0, nPrev = 0, series = [];
        for (var k = 1; k <= 31; k++) {
            var dd = String(k).padStart(2, '0'), c = map[mon + '-' + dd], p = map[pm + '-' + dd];
            if (c && c.value !== null && c.date <= A) { cumCur += c.value; nCur++; }
            if (p && p.value !== null && k <= dom) { cumPrev += p.value; nPrev++; }
            if (k <= dom) series.push({ day: k, current: cumCur, previous: cumPrev });
        }
        items.push(cmp('누적 실적(당월 vs 전월 동일 일자)', { value: cumCur, n: nCur, dates: [] }, { value: cumPrev, n: nPrev, dates: [] }, '완전 입력일 합계. 운영일 수 차이: ' + (nCur - nPrev) + '일'));
        return { anchor: A, anchorClass: anchor.cls, partialMonth: partial, items: items, cumulative: series };
    }

    /* ---------- 운영조건별 ---------- */
    function conditionAnalysis(days) {
        var groups = {};
        CLASS_PRIORITY.forEach(function (c) { groups[c] = []; });
        var tagCounts = {}, overlap = [];
        days.forEach(function (d) {
            if (d.tags.length > 1) overlap.push({ date: d.date, tags: d.tags, primary: d.cls });
            if (!isOperating(d)) return;
            groups[d.cls].push(d.value);
            d.tags.forEach(function (t) { tagCounts[t] = (tagCounts[t] || 0) + 1; });
        });
        var normalMean = describe(groups.NORMAL_WEEKDAY).mean;
        var rows = CLASS_PRIORITY.map(function (c) {
            var s = describe(groups[c]);
            return { cls: c, label: CLASS_LABEL[c], stats: s, vsNormalPct: c === 'NORMAL_WEEKDAY' ? 0 : pct(s.mean, normalMean), overlappingTagDays: tagCounts[c] || 0 };
        });
        var noOp = days.filter(function (d) { return d.status === 'none'; }).length;
        var zero = days.filter(function (d) { return d.status === 'complete' && d.value === 0; }).length;
        return {
            rows: rows, overlapDays: overlap,
            notOperating: { noData: noOp, zeroEntered: zero, partial: days.filter(function (d) { return d.status === 'partial'; }).length },
            priority: CLASS_PRIORITY.map(function (c) { return CLASS_LABEL[c]; }).join(' > '),
            rule: '한 날짜에 조건이 겹치면 우선순위가 높은 1개 분류에만 평균을 반영(합계 일치). 중복 태그 일수는 별도 표시.'
        };
    }

    /* ---------- 요일·계절·날씨 ---------- */
    function weekdayAnalysis(days) {
        var b = [[], [], [], [], [], [], []];
        days.forEach(function (d) { if (isOperating(d) && d.cls !== 'HOLIDAY' && d.cls !== 'FAMILY_DAY' && d.cls !== 'EVENT') b[d.dow].push(d.value); });
        return {
            rows: [1, 2, 3, 4, 5, 6, 0].map(function (w) { var s = describe(b[w]); return { dow: w, label: DOW[w], stats: s, sufficient: s.n >= 4 }; }),
            rule: '공휴일·패밀리데이·행사일 제외. 표본 4일 미만은 참고용'
        };
    }
    function seasonalAnalysis(days) {
        var m = {};
        days.forEach(function (d) { if (isOperating(d) && d.cls === 'NORMAL_WEEKDAY') (m[monthOf(d.date)] = m[monthOf(d.date)] || []).push(d.value); });
        return Object.keys(m).sort().map(function (k) { return { month: k, stats: describe(m[k]) }; });
    }
    var TEMP_BINS = [[-99, 0, '0℃ 미만'], [0, 10, '0~10℃'], [10, 20, '10~20℃'], [20, 28, '20~28℃'], [28, 99, '28℃ 이상']];
    function weatherAnalysis(days, weather) {
        var obs = (weather || []).filter(function (w) { return w && isYmd(w.date) && (parseNum(w.tempAvg) !== null || parseNum(w.precipMm) !== null); });
        if (!obs.length) return { available: false, reason: '관측 날씨 원천 미연결. 기존 화면의 기온은 월별 서울 평년값(하드코딩)이라 일자별 분석에 사용하지 않음.' };
        var wm = {}; obs.forEach(function (w) { wm[w.date] = w; });
        var nw = days.filter(function (d) { return isOperating(d) && d.cls === 'NORMAL_WEEKDAY' && wm[d.date]; });
        var bins = TEMP_BINS.map(function (b) {
            var xs = nw.filter(function (d) { var t = parseNum(wm[d.date].tempAvg); return t !== null && t >= b[0] && t < b[1]; }).map(function (d) { return d.value; });
            var s = describe(xs); return { label: b[2], stats: s, sufficient: s.n >= 5 };
        });
        var rain = describe(nw.filter(function (d) { return (parseNum(wm[d.date].precipMm) || 0) > 0; }).map(function (d) { return d.value; }));
        var dry = describe(nw.filter(function (d) { return parseNum(wm[d.date].precipMm) === 0; }).map(function (d) { return d.value; }));
        return {
            available: true, matchedDays: nw.length, bins: bins, rain: rain, dry: dry, rainVsDryPct: pct(rain.mean, dry.mean),
            limits: '정상평일만 사용(행사·휴일과 겹친 날 제외). 단순 비교이며 인과관계가 아님. 구간 표본 5일 미만은 판단 보류.'
        };
    }

    /* ---------- 회전율 (B06 보류: 현행 앱 산식 참고값) ---------- */
    function turnoverReference(records, opt, seatsBySite) {
        var seats = 0, missingSeats = [];
        (opt.sites || []).forEach(function (s) { var v = parseNum(seatsBySite && seatsBySite[s]); if (v && v > 0) seats += v; else missingSeats.push(s); });
        if (!seats || missingSeats.length) return { available: false, reason: '좌석수 미확보 사업장: ' + (missingSeats.join(', ') || '전체'), status: 'B06 정의 보류' };
        var rows = MEALS.map(function (meal) {
            var di = basicStats(buildDaily(records, mergeOpt(opt, { meal: meal, channel: 'DI' })).days).all;
            var all = basicStats(buildDaily(records, mergeOpt(opt, { meal: meal, channel: 'ALL' })).days).all;
            return { meal: meal, excludingTO: di.mean === null ? null : di.mean / seats, includingTO: all.mean === null ? null : all.mean / seats, nDI: di.n, nAll: all.n };
        });
        return {
            available: true, seats: seats, rows: rows, status: 'B06 정의 보류 — 현행 앱 산식 참고값',
            formula: 'T/O 제외 = DI 일평균 ÷ 현재 좌석수, T/O 포함 = (DI+TO) 일평균 ÷ 현재 좌석수. 좌석수는 이력 없는 현재값.'
        };
    }

    /* ---------- 예측 성능 (데이터 누출 방지) ---------- */
    function forecastEvaluation(records, forecasts, opt) {
        var sites = opt.sites || [], meals = opt.meal === '합계' ? MEALS : [opt.meal];
        var chanPrefix = opt.channel === 'ALL' ? '' : opt.channel + '_';
        var wanted = meals.map(function (m) { return chanPrefix + m; });
        var leakage = 0, picked = {};
        (forecasts || []).forEach(function (f) {
            if (!f || !isYmd(f.targetDate) || !isYmd(f.baseDate) || sites.indexOf(f.siteName) < 0 || wanted.indexOf(f.meal) < 0) return;
            if (f.baseDate >= f.targetDate) { leakage++; return; }
            var created = f.createdAt ? String(f.createdAt).slice(0, 10) : '';
            if (isYmd(created) && created >= f.targetDate) { leakage++; return; } /* 대상일 이후 생성 = 사후 예측 */
            var k = f.targetDate + '|' + f.siteName + '|' + f.meal, cur = picked[k];
            if (!cur || f.baseDate > cur.baseDate || (f.baseDate === cur.baseDate && String(f.createdAt || '') > String(cur.createdAt || ''))) picked[k] = f;
        });
        var recMap = {};
        (records || []).forEach(function (r) {
            if (r.isBaseline && opt.channel !== 'ALL') return;
            var k = r.date + '|' + r.siteName;
            if (!recMap[k] || recMap[k].isBaseline || !r.isBaseline) recMap[k] = r; /* 실적 행 우선 */
        });
        var byDate = {};
        Object.keys(picked).forEach(function (k) {
            var f = picked[k], r = recMap[f.targetDate + '|' + f.siteName];
            var meal = f.meal.replace(/^(DI|TO)_/, '');
            var actual = r ? mealValue(r, meal, opt.channel) : null;
            var pred = parseNum(f.predicted);
            var e = byDate[f.targetDate] = byDate[f.targetDate] || { date: f.targetDate, pred: 0, actual: 0, parts: 0, missing: 0, baseDate: f.baseDate };
            if (pred === null || actual === null) { e.missing++; return; }
            e.pred += pred; e.actual += actual; e.parts++;
            if (f.baseDate < e.baseDate) e.baseDate = f.baseDate;
        });
        var expectedParts = sites.length * meals.length;
        var pairs = Object.keys(byDate).sort().map(function (d) { return byDate[d]; })
            .filter(function (e) { return e.parts === expectedParts && e.missing === 0; })
            .filter(function (e) { return (!opt.from || e.date >= opt.from) && (!opt.to || e.date <= opt.to); });
        var n = pairs.length;
        if (!n) return { available: false, n: 0, leakageExcluded: leakage, reason: '예측값과 실제값이 모두 있는 비교일 없음' };
        var abs = 0, act = 0, bias = 0, over = 0, under = 0, apeSum = 0, apeN = 0, zeroActual = 0;
        pairs.forEach(function (p) {
            var e = p.pred - p.actual; p.error = e; p.absError = Math.abs(e);
            p.ape = p.actual > 0 ? Math.abs(e) / p.actual * 100 : null;
            abs += Math.abs(e); act += p.actual; bias += e;
            if (e > 0) over++; else if (e < 0) under++;
            if (p.ape === null) zeroActual++; else { apeSum += p.ape; apeN++; }
        });
        var wape = act > 0 ? abs / act * 100 : null;
        var reliability = n < 10 ? '표본 부족(10일 미만)' : wape === null ? '산출 불가' : wape < 10 ? '양호(WAPE<10%)' : wape < 20 ? '보통(10~20%)' : '낮음(≥20%)';
        return {
            available: true, n: n, mae: abs / n, wape: wape, mape: apeN ? apeSum / apeN : null, bias: bias / n,
            overCount: over, underCount: under, zeroActualExcludedFromMape: zeroActual, leakageExcluded: leakage,
            tendency: Math.abs(bias / n) < (abs / n) * 0.2 ? '편향 없음' : (bias > 0 ? '과다 예측 경향' : '과소 예측 경향'),
            reliability: reliability, latestBaseDate: pairs[pairs.length - 1].baseDate, pairs: pairs,
            rule: '대상일 이전 기준일·생성일의 최신 예측 1건만 사용. 선택 사업장·끼니 전부 예측·실제가 있는 날만 비교. 실제 0인 날은 MAPE에서 제외(WAPE는 포함).'
        };
    }

    /* ---------- 운영 Risk 탐지 (확인된 사실 vs 점검 후보 구분) ---------- */
    function detectRisks(days, forecastEval, opt) {
        var risks = [], A = opt.anchorDate || (days.length ? days[days.length - 1].date : null);
        if (!A) return risks;
        /* 미입력 탐지는 마지막 완전 입력일 이후(신규 데이터 미입력 구간)까지 포함한다. */
        var lastDay = days.length ? days[days.length - 1].date : A;
        var end = lastDay > A ? lastDay : A;
        var recentFrom = addDays(end, -27);
        var normalHist = days.filter(function (d) { return isOperating(d) && d.cls === 'NORMAL_WEEKDAY'; });
        days.forEach(function (d) {
            if (d.date < recentFrom || d.date > end) return;
            if (d.status === 'partial') risks.push(risk('DATA_MISSING', 'confirmed', d, null, null, '일부 사업장 미입력: ' + d.missingSites.join(', '), opt));
            else if (d.status === 'none' && d.cls === 'NORMAL_WEEKDAY') risks.push(risk('DATA_MISSING', 'confirmed', d, null, null, '정상 평일 실적 미입력(미운영 여부 확인 필요)', opt));
            if (!isOperating(d)) return;
            if (d.cls === 'NORMAL_WEEKDAY') {
                var hist = normalHist.filter(function (h) { return h.date < d.date; }).slice(-20);
                var s = describe(hist.map(function (h) { return h.value; }));
                if (s.n >= 8 && s.std) {
                    var z = (d.value - s.mean) / s.std;
                    if (Math.abs(z) >= 2) risks.push(risk('OUT_OF_RANGE', 'candidate', d, d.value, s.mean, '직전 정상평일 ' + s.n + '일 평균 대비 ' + round(z, 1) + 'σ', opt));
                }
            }
            var wk = days.filter(function (x) { return x.date === addDays(d.date, -7); })[0];
            if (wk && isOperating(wk) && wk.cls === d.cls) {
                var p = pct(d.value, wk.value);
                if (p !== null && Math.abs(p) >= 30) risks.push(risk(p < 0 ? 'SUDDEN_DROP' : 'SUDDEN_RISE', 'candidate', d, d.value, wk.value, '1주 전 동일 요일 대비 ' + round(p, 1) + '%', opt));
            }
            if ((d.cls === 'HOLIDAY' || d.cls === 'WEEKEND') && normalHist.length >= 5) {
                var nm = describe(normalHist.slice(-20).map(function (h) { return h.value; })).mean;
                if (nm && d.value >= nm) risks.push(risk('CONDITION_MISMATCH', 'candidate', d, d.value, nm, CLASS_LABEL[d.cls] + '인데 정상평일 평균 이상 — 운영 조건 기록 확인', opt));
            }
        });
        if (forecastEval && forecastEval.available && forecastEval.wape !== null) {
            forecastEval.pairs.forEach(function (p) {
                if (p.date < recentFrom || p.date > A || p.ape === null) return;
                if (p.ape >= 20 && p.ape >= 2 * forecastEval.wape) risks.push(risk('FORECAST_ERROR_SPIKE', 'candidate', { date: p.date }, p.actual, p.pred, '예측 오차 ' + round(p.ape, 1) + '% (기간 WAPE ' + round(forecastEval.wape, 1) + '%의 2배 이상)', opt));
            });
        }
        var counts = {};
        risks.forEach(function (r) { counts[r.type] = (counts[r.type] || 0) + 1; });
        risks.forEach(function (r) { r.repeated = counts[r.type] >= 3; r.repeatCount28d = counts[r.type]; });
        return risks.sort(function (a, b) { return a.date < b.date ? 1 : -1; });
    }
    var RISK_LABEL = {
        DATA_MISSING: '데이터 미입력·누락', OUT_OF_RANGE: '정상 범위 이탈', SUDDEN_DROP: '급감', SUDDEN_RISE: '급증',
        CONDITION_MISMATCH: '운영조건 대비 비정상', FORECAST_ERROR_SPIKE: '예측 오차 급증'
    };
    function risk(type, level, d, value, expected, reason, opt) {
        return {
            schema: 'weldash.risk.v1', type: type, label: RISK_LABEL[type], level: level,
            levelLabel: level === 'confirmed' ? '확인된 사실' : '점검 후보', date: d.date, cls: d.cls || null,
            meal: opt.meal, channel: opt.channel, sites: opt.sites || [], value: value, expected: expected === null ? null : round(expected, 1),
            reason: reason
        };
    }

    /* ---------- 신뢰성·추적 ---------- */
    function trust(daily, opt, extra) {
        var days = daily.days, rows = daily.rows;
        var baselineRows = rows.filter(function (r) { return r.isBaseline; }).length;
        var lastDataDate = rows.map(function (r) { return r.date; }).sort().slice(-1)[0] || null;
        var lastComplete = latestComplete(days, null);
        var bs = basicStats(days);
        var exclusions = [];
        if (bs.partialDays) exclusions.push({ reason: '일부 사업장 미입력(부분 입력일)', days: bs.partialDays });
        if (bs.noDataDays) exclusions.push({ reason: '실적 없음(미입력·미운영 구분 불가)', days: bs.noDataDays });
        if (bs.zeroDays) exclusions.push({ reason: '0 입력일(평균에서 제외, 실제 0·미운영 확인 필요)', days: bs.zeroDays });
        if (daily.duplicates.length) exclusions.push({ reason: '중복 (날짜·사업장) 행 — 실적 우선·최신 1행만 사용', days: daily.duplicates.length });
        if (opt.channel !== 'ALL' && baselineRows) exclusions.push({ reason: '일계 연동(베이스라인) 행은 DI/TO 구분 불가로 제외', days: baselineRows });
        var staleDays = lastComplete && opt.today ? daysBetween(lastComplete.date, opt.today) : null;
        var ratio = bs.calendarDays ? (bs.operatingDays + bs.zeroDays) / bs.calendarDays : 0;
        var quality = bs.operatingDays < 10 ? '불충분' : (bs.partialDays > bs.operatingDays * 0.1 || daily.duplicates.length ? '주의' : '양호');
        return {
            engineVersion: ENGINE_VERSION,
            sources: { performanceRows: rows.length - baselineRows, baselineRows: baselineRows, sourceNote: '실적데이터(일별 입력) 우선, 식수추이 연동 일계는 실적 없는 날짜만 보완' },
            period: { from: days.length ? days[0].date : null, to: days.length ? days[days.length - 1].date : null, calendarDays: bs.calendarDays },
            sampleSize: bs.operatingDays, coverageRatio: ratio, exclusions: exclusions,
            formulas: [
                '일 식수 = 선택 사업장 × 선택 끼니 × 선택 이용유형 합(대상 사업장 모두 입력된 날만)',
                '운영일 = 완전 입력 & 식수 > 0, 정상평일 = 공휴일·주말·패밀리데이·행사 아닌 운영일',
                '표준편차 = 표본표준편차(n−1), 중앙값 = 정렬 중앙값',
                '전월 대비 = (당월 정상평일 평균 − 전월 동일 일자범위 정상평일 평균) ÷ 전월 값 × 100'
            ],
            calcDate: opt.today || null, lastDataDate: lastDataDate, lastCompleteDate: lastComplete ? lastComplete.date : null,
            staleDays: staleDays, snapshotNote: staleDays !== null && staleDays > 3 ? '최근 ' + staleDays + '일 신규 입력 없음 — 마지막 완전 입력일 기준으로 표시' : '',
            quality: quality, pendingDefinitions: ['B05 주말 열', 'B06 회전율', 'B07 조업일수', 'B08 월간 평균 분모', 'B09 사내 달력'],
            extra: extra || {}
        };
    }

    /* ---------- 정상평일 실적 평균 / 안정 운영 기준선 / 저조기 ----------
       실적 평균은 어떤 날도 제외하지 않는다. 안정 기준선만 기존 65% 산식으로 저조일을 뺀 값이며
       "기존 산식 적용"으로 표시한다(현장 승인 전 확정 기준 아님). */
    var LOW_RATIO = 0.65;
    function baselines(days) {
        var nw = days.filter(function (d) { return isOperating(d) && d.cls === 'NORMAL_WEEKDAY'; });
        var actual = describe(nw.map(function (d) { return d.value; }));
        var cut = actual.mean === null ? null : actual.mean * LOW_RATIO;
        var low = cut === null ? [] : nw.filter(function (d) { return d.value < cut; });
        var stable = nw.filter(function (d) { return low.indexOf(d) < 0; });
        var st = describe(stable.map(function (d) { return d.value; }));
        var lowS = describe(low.map(function (d) { return d.value; }));
        var drops = low.map(function (d) { return st.mean ? (1 - d.value / st.mean) * 100 : null; }).filter(function (x) { return x !== null; });
        return {
            normalWeekdayActual: actual,
            stableBaseline: st,
            low: {
                stats: lowS, count: low.length, frequencyPct: nw.length ? low.length / nw.length * 100 : null,
                avgDropPct: drops.length ? drops.reduce(function (a, b) { return a + b; }, 0) / drops.length : null,
                maxDropPct: drops.length ? Math.max.apply(null, drops) : null, threshold: cut,
                dates: low.map(function (d) { return d.date; })
            },
            rule: '정상평일 실적 평균 = 정상평일 운영일 전체(제외 없음). 저조일 = 실적 평균의 65% 미만(기존 산식). 안정 운영 기준선 = 저조일 제외 평균(기존 산식 적용, B08 승인 전 참고).'
        };
    }

    /* ---------- 기존 추이 탭 산식 재현 (08-trend-report.js renderTrendReport) ----------
       운영 산식을 덮어쓰지 않고 비교·검증용으로만 재현한다. days는 전체 이력(기간 필터 없음). */
    function legacyTrend(days, holidays) {
        var wd = days.filter(function (d) { return d.status === 'complete' && d.value !== null && (d.cls === 'NORMAL_WEEKDAY' || d.cls === 'FAMILY_DAY' || d.cls === 'EVENT'); });
        /* 기존 wdDates = 주말·공휴일 아닌 완전입력일, 후보 = B1 행사·휴일 제외 */
        var cand = wd.filter(function (d) { return d.cls === 'NORMAL_WEEKDAY'; });
        var pos = cand.filter(function (d) { return d.value > 0; });
        var midAvg = pos.length ? pos.reduce(function (a, d) { return a + d.value; }, 0) / pos.length : 0;
        var low = cand.filter(function (d) { return d.value > 0 && d.value < midAvg * LOW_RATIO; });
        var lowSet = {}; low.forEach(function (d) { lowSet[d.date] = true; });
        var normal = cand.filter(function (d) { return !lowSet[d.date] && d.value > 0; });
        if (!days.length) return null;
        var maxDate = days.filter(function (d) { return d.status !== 'none'; }).map(function (d) { return d.date; }).slice(-1)[0];
        if (!maxDate) return null;
        var cur = monthOf(maxDate), prev = prevMonth(cur);
        var y = +cur.slice(0, 4), m = +cur.slice(5, 7), last = new Date(Date.UTC(y, m, 0)).getUTCDate(), expected = 0;
        for (var k = 1; k <= last; k++) { var w = dow(cur + '-' + String(k).padStart(2, '0')); if (w > 0 && w < 6 && !(holidays && holidays[cur + '-' + String(k).padStart(2, '0')])) expected++; }
        var curWd = wd.filter(function (d) { return monthOf(d.date) === cur; });
        var partial = curWd.length < expected;
        var mean = function (xs) { return xs.length ? xs.reduce(function (a, b) { return a + b; }, 0) / xs.length : 0; };
        var norm30 = normal.filter(function (d) { return monthOf(d.date) === cur; });
        var normAvg = Math.round(mean(norm30.map(function (d) { return d.value; })));
        var prevAll = normal.filter(function (d) { return monthOf(d.date) === prev; });
        var prevN = partial ? prevAll.slice(0, norm30.length) : prevAll;
        var prevAvg = Math.round(mean(prevN.map(function (d) { return d.value; })));
        var prevWdAll = wd.filter(function (d) { return monthOf(d.date) === prev; });
        var prevWd = partial ? prevWdAll.slice(0, curWd.length) : prevWdAll;
        var cA = mean(curWd.map(function (d) { return d.value; })), pA = mean(prevWd.map(function (d) { return d.value; }));
        var lowAvg = Math.round(mean(low.map(function (d) { return d.value; })));
        return {
            /* dropPct는 PHASE1 수정 산식(저조일 없으면 null). 수정 전 값은 dropPctBeforeFix로 보존 */
            normAvg: normAvg, prevAvg: prevAvg, lowAvg: lowAvg,
            dropPct: low.length && normAvg > 0 ? Math.round((1 - lowAvg / normAvg) * 100) : null,
            dropPctBeforeFix: normAvg > 0 ? Math.round((1 - lowAvg / normAvg) * 100) : 0,
            diffMoM: pA > 0 ? Math.round((cA - pA) / pA * 100) : null, lowCount: low.length, normalCount: normal.length,
            midAvgWd: midAvg, currentMonth: cur, partial: partial,
            notes: [
                '정상 평균: 최신 데이터월만, 전체 이력 평균의 65% 미만 저조일 제외',
                '전월비: 행사일 포함 평일 전체 평균, 부분월이면 전월 앞쪽 N개 근무일과 비교',
                '저조기 낙폭 = 1 − 저조일 평균 ÷ 정상 평균'
            ]
        };
    }

    /* ---------- D/I·T/O 변동 기여도 (당월 vs 전월 동일 일자범위, 정상평일, 양 채널 완전입력일) ---------- */
    function channelContribution(records, opt, anchor) {
        if (!anchor) return { available: false, reason: '기준일 없음' };
        var di = dayMap(buildDaily(records, mergeOpt(opt, { channel: 'DI', from: null })).days);
        var to = dayMap(buildDaily(records, mergeOpt(opt, { channel: 'TO', from: null })).days);
        var cur = monthOf(anchor), prev = prevMonth(cur), dom = +anchor.slice(8, 10);
        function avg(month) {
            var sd = 0, st = 0, n = 0;
            Object.keys(di).forEach(function (d) {
                var a = di[d], b = to[d];
                if (monthOf(d) !== month || +d.slice(8, 10) > dom || a.cls !== 'NORMAL_WEEKDAY') return;
                if (a.status !== 'complete' || !b || b.status !== 'complete' || a.value + b.value <= 0) return;
                sd += a.value; st += b.value; n++;
            });
            return n ? { di: sd / n, to: st / n, n: n } : null;
        }
        var c = avg(cur), p = avg(prev);
        if (!c || !p) return { available: false, reason: '당월·전월 모두 D/I·T/O 완전입력 정상평일이 필요(당월 ' + (c ? c.n : 0) + '일, 전월 ' + (p ? p.n : 0) + '일)' };
        var dDI = c.di - p.di, dTO = c.to - p.to, dT = dDI + dTO;
        return {
            available: true, current: c, previous: p, deltaDI: dDI, deltaTO: dTO, deltaTotal: dT,
            diContributionPct: dT ? dDI / dT * 100 : null, toContributionPct: dT ? dTO / dT * 100 : null,
            toShareCurrent: (c.di + c.to) ? c.to / (c.di + c.to) * 100 : null, toSharePrevious: (p.di + p.to) ? p.to / (p.di + p.to) * 100 : null,
            rule: '정상평일 일평균 변화량을 D/I·T/O로 분해. 기여도 = 채널 변화 ÷ 전체 변화(전체 변화가 0이면 산출 불가). 1~' + dom + '일 동일 범위.'
        };
    }

    /* ---------- 사업장별 비교 (각 사업장 독립 계산) ---------- */
    function siteComparison(records, opt) {
        var rows = (opt.sites || []).map(function (s) {
            var o = mergeOpt(opt, { sites: [s] });
            var d = buildDaily(records, o).days;
            var b = basicStats(d), bl = baselines(d);
            var di = basicStats(buildDaily(records, mergeOpt(o, { channel: 'DI' })).days).all.total;
            var to = basicStats(buildDaily(records, mergeOpt(o, { channel: 'TO' })).days).all.total;
            var nwDays = d.filter(function (x) { return x.cls === 'NORMAL_WEEKDAY'; }).length;
            return {
                site: s, normalWeekdayMean: b.normalWeekday.mean, normalWeekdayN: b.normalWeekday.n, operatingDays: b.operatingDays,
                cv: b.normalWeekday.cv, total: b.all.total, toShare: di !== null && to !== null && di + to > 0 ? to / (di + to) * 100 : null,
                lowCount: bl.low.count, missingWeekdays: d.filter(function (x) { return x.cls === 'NORMAL_WEEKDAY' && x.status === 'none'; }).length,
                completenessPct: nwDays ? b.normalWeekdays / nwDays * 100 : null
            };
        });
        var grand = rows.reduce(function (a, r) { return a + (r.total || 0); }, 0);
        rows.forEach(function (r) { r.sharePct = grand && r.total !== null ? r.total / grand * 100 : null; });
        return rows;
    }

    function mergeOpt(a, b) { var o = {}, k; for (k in a) o[k] = a[k]; for (k in b) o[k] = b[k]; return o; }

    /* ---------- 진입점 ---------- */
    function analyze(input) {
        _memo = { records: input.records || [], map: {} };
        try { return analyzeRaw(input, _memo.records); } finally { _memo = null; }
    }
    function analyzeRaw(input, recordsIn) {
        var opt = {
            sites: input.sites || [], meal: input.meal || '중식', channel: input.channel || 'ALL',
            from: input.from || null, to: input.to || null, holidays: input.holidays || {},
            eventTypes: input.eventTypes || function () { return []; }, today: input.today || null,
            operatesOn: typeof input.operatesOn === 'function' ? input.operatesOn : null
        };
        var records = recordsIn;
        var daily = buildDaily(records, opt);
        var anchor = latestComplete(daily.days, null);
        opt.anchorDate = anchor ? anchor.date : null;
        /* 기간 비교는 전월 데이터가 필요하므로 from 제약 없이 별도 구성 */
        var fullDaily = opt.from ? buildDaily(records, mergeOpt(opt, { from: null })).days : daily.days;
        var fc = forecastEvaluation(records, input.forecasts, opt);
        /* 기존 탭 산식 재현은 실적데이터 행(베이스라인 제외)·전체 이력으로 계산한다(기존과 동일 범위). */
        var legacyDays = buildDaily(records.filter(function (r) { return !r.isBaseline; }), mergeOpt(opt, { from: null, to: null })).days;
        return {
            engineVersion: ENGINE_VERSION,
            options: { sites: opt.sites, meal: opt.meal, channel: opt.channel, from: opt.from, to: opt.to },
            days: daily.days,
            basic: basicStats(daily.days),
            baselines: baselines(daily.days),
            legacy: legacyTrend(legacyDays, opt.holidays),
            contribution: channelContribution(records, opt, opt.anchorDate),
            sitesCompare: opt.sites.length > 1 ? siteComparison(records, opt) : [],
            meals: mealBreakdown(records, opt),
            channelMix: channelMix(records, opt),
            comparisons: periodComparisons(fullDaily, opt.to),
            conditions: conditionAnalysis(daily.days),
            weekdays: weekdayAnalysis(daily.days),
            seasonal: seasonalAnalysis(daily.days),
            weather: weatherAnalysis(daily.days, input.weather),
            turnover: turnoverReference(records, opt, input.seats),
            forecast: fc,
            risks: detectRisks(daily.days, fc, opt),
            trust: trust(daily, opt, { expectedSites: daily.expectedSites })
        };
    }

    return {
        ENGINE_VERSION: ENGINE_VERSION, MEALS: MEALS, CLASS_LABEL: CLASS_LABEL, CLASS_PRIORITY: CLASS_PRIORITY, DOW: DOW,
        analyze: analyze, describe: describe, baselines: baselines, legacyTrend: legacyTrend, channelContribution: channelContribution, siteComparison: siteComparison, valueFor: valueFor, classifyDate: classifyDate, buildDaily: buildDaily,
        forecastEvaluation: forecastEvaluation, periodComparisons: periodComparisons, detectRisks: detectRisks,
        weatherAnalysis: weatherAnalysis, addDays: addDays, round: round
    };
});
