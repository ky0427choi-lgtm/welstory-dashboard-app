/* =====================================================
   14-trend-fixes.js — 기존 분석 탭 결함 4건의 순수 보정 함수 (WELDASH PHASE 1)
   DOM·전역 의존 없음(브라우저 window.WellTrendFix / Node require 공용).
   결함 → 수정 전/후 산식은 docs/weldash/METRICS_SPEC.md에 기록.
   ===================================================== */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.WellTrendFix = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    /* 결함 1: 저조일이 없으면 낙폭을 산출하지 않는다(기존: lowAvg=0 → 100%). */
    function dropPct(normAvg, lowValues) {
        var xs = (lowValues || []).filter(function (v) { return typeof v === 'number' && v > 0; });
        if (!xs.length || !(normAvg > 0)) return null;
        var lowAvg = Math.round(xs.reduce(function (a, b) { return a + b; }, 0) / xs.length);
        return Math.round((1 - lowAvg / normAvg) * 100);
    }

    /* 결함 2: 주간 비교·예측에는 "완료된 주"만 사용한다.
       주 완료 = 그 주의 마지막 영업일(월~금 중 휴일 아닌 마지막 날)까지 데이터가 들어온 주.
       진행 중인 주는 비교 대상에서 빼고 별도 표시용으로 반환한다. */
    function addDays(ymd, k) { var t = Date.UTC(+ymd.slice(0, 4), +ymd.slice(5, 7) - 1, +ymd.slice(8, 10)) + k * 86400000; return new Date(t).toISOString().slice(0, 10); }
    function dow(ymd) { return new Date(Date.UTC(+ymd.slice(0, 4), +ymd.slice(5, 7) - 1, +ymd.slice(8, 10))).getUTCDay(); }
    /* weekStart: 호출 측 주 번호 체계의 첫날(기존 탭은 일요일 시작). 7일 창 안의 마지막 영업일(월~금, 휴일 제외). */
    function lastBusinessDayOfWeek(weekStart, isHoliday) {
        var last = null;
        for (var k = 0; k < 7; k++) {
            var d = addDays(weekStart, k), w = dow(d);
            if (w > 0 && w < 6 && (!isHoliday || !isHoliday(d))) last = d;
        }
        return last; /* 영업일이 없는 주는 null → 완료로 간주 */
    }
    /* weeks: [{key, start:'YYYY-MM-DD', dates:[...]}], latestDataDate: 전체 데이터 최종일 */
    function splitCompleteWeeks(weeks, latestDataDate, isHoliday) {
        var complete = [], partial = null;
        weeks.forEach(function (w) {
            var lastBiz = lastBusinessDayOfWeek(w.start, isHoliday);
            if (lastBiz && latestDataDate < lastBiz) partial = w; else complete.push(w);
        });
        return { complete: complete, partial: partial };
    }
    function sundayWeekStart(ymd) { return addDays(ymd, -dow(ymd)); }

    /* 결함 3: 요일별 정상 평균 대상일 = 완전 입력 + 평일 + 공휴일·행사일 아님(주말은 주말 통계로 별도). */
    function isNormalDowDate(date, ctx) {
        var w = dow(date);
        if (w === 0 || w === 6) return false;
        if (ctx.isHoliday && ctx.isHoliday(date)) return false;
        if (ctx.hasEvent && ctx.hasEvent(date)) return false;
        return !ctx.isComplete || !!ctx.isComplete(date);
    }
    function isWeekendStatDate(date, ctx) {
        var w = dow(date);
        return (w === 0 || w === 6) && (!ctx.isComplete || !!ctx.isComplete(date));
    }

    /* 결함 4: 예측 행의 실제값이 비어 있으면 실적데이터(입력된 끼니)로 매칭한다.
       meal: '중식' | 'DI_중식' | 'TO_중식'. 대상일 실적이 없거나 해당 끼니 미입력이면 null. */
    function entered(rec, key) {
        if (!rec) return false;
        var flag = rec['entered_' + key];
        if (flag === true) return true;
        if (flag === false) return false;
        return rec[key] !== '' && rec[key] !== null && rec[key] !== undefined;
    }
    function num(v) { var x = Number(v); return isFinite(x) ? x : 0; }
    function actualFromPerformance(rec, meal) {
        if (!rec) return null;
        var m = /^(DI|TO)_(.+)$/.exec(meal);
        if (m) return entered(rec, meal) ? num(rec[meal]) : null;
        var di = 'DI_' + meal, to = 'TO_' + meal;
        if (!entered(rec, di) && !entered(rec, to)) return null;
        return (entered(rec, di) ? num(rec[di]) : 0) + (entered(rec, to) ? num(rec[to]) : 0);
    }
    function buildPerformanceIndex(records) {
        var idx = {};
        (records || []).forEach(function (r) {
            if (!r || !r.date || !r.siteName || r.isBaseline) return;
            idx[r.date + '|' + r.siteName] = r;
        });
        return idx;
    }
    /* 반환: {actual, source:'forecast'|'performance'|null} */
    function resolveActual(row, perfIndex) {
        if (row.actual !== '' && row.actual !== null && row.actual !== undefined) return { actual: num(row.actual), source: 'forecast' };
        var v = actualFromPerformance(perfIndex[row.targetDate + '|' + row.siteName], row.meal);
        return v === null ? { actual: null, source: null } : { actual: v, source: 'performance' };
    }

    return {
        dropPct: dropPct, splitCompleteWeeks: splitCompleteWeeks, sundayWeekStart: sundayWeekStart, lastBusinessDayOfWeek: lastBusinessDayOfWeek,
        isNormalDowDate: isNormalDowDate, isWeekendStatDate: isWeekendStatDate,
        actualFromPerformance: actualFromPerformance, buildPerformanceIndex: buildPerformanceIndex, resolveActual: resolveActual
    };
});
