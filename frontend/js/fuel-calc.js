/* NomadMate fuel range maths. No DOM, no network. */
(function (root) {
  "use strict";
  function own(o, k) { return !!o && Object.prototype.hasOwnProperty.call(o, k); }
  function blank(v) { return v === null || v === undefined || (typeof v === "string" && v.trim() === ""); }
  function fmt(s, v) {
    return String(s == null ? "" : s).replace(/\{(\w+)\}/g, function (m, k) { return own(v, k) ? String(v[k]) : m; });
  }
  function num(v) {
    if (typeof v === "number") return isFinite(v) ? v : NaN;
    if (typeof v !== "string") return NaN;
    var s = v.trim();
    if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(s)) return NaN;
    var n = Number(s);
    return isFinite(n) ? n : NaN;
  }
  function active(k, input) {
    if (k === "jerry_count" || k === "jerry_fuel") return input.use_jerry === "yes";
    if (k === "reserve_litres") return input.reserve_mode === "litres";
    if (k === "reserve_percent") return input.reserve_mode === "percent";
    return true;
  }
  function valid(def, value) {
    if (def.type === "select") return own(def.options, value == null ? "" : String(value));
    if (def.optional && blank(value)) return true;
    var n = num(value);
    return isFinite(n) && n >= def.min && n <= def.max && (!def.whole || Math.floor(n) === n);
  }
  function calculate(input, cfg) {
    input = input || {};
    var errors = [], v = {}, T = cfg.text, eps = 1e-8;
    function check(def, value, label) {
      if (!valid(def, value)) {
        errors.push(def.type === "select" ? fmt(T.invalid_choice, { field: label }) :
          fmt(T.invalid, { field: label, whole: def.whole ? T.whole_number : T.a_number, min: def.min, max: def.max }));
        return def.type === "select" ? "" : 0;
      }
      if (def.type === "select") return String(value);
      return blank(value) ? null : num(value);
    }
    Object.keys(cfg.fields).forEach(function (k) {
      v[k] = active(k, input) ? check(cfg.fields[k], input[k], cfg.fields[k].label) : 0;
    });
    var legs = input.legs;
    if (!Array.isArray(legs)) { errors.push(fmt(T.invalid_choice, { field: T.legs_title })); legs = []; }
    if (legs.length > cfg.max_items) errors.push(fmt(T.too_many, { max: cfg.max_items }));
    var parsed = legs.slice(0, cfg.max_items).map(function (it, i) {
      it = it && typeof it === "object" ? it : {};
      var name = typeof it.name === "string" ? it.name.trim() : "";
      if (!name) { errors.push(T.invalid_name); name = T.leg_name; }
      return {
        name: name,
        distance: check(cfg.columns.distance, it.distance, name + ": " + cfg.columns.distance.label),
        start: i === 0 ? "initial" : check(cfg.columns.start, it.start, name + ": " + cfg.columns.start.label),
        allowance: check(cfg.columns.allowance, it.allowance, name + ": " + cfg.columns.allowance.label)
      };
    });
    if (errors.length) return { ok: false, errors: errors };
    if (v.tank_fuel > v.tank_capacity + eps) errors.push(T.tank_error);
    var initialJerry = v.jerry_count * v.jerry_fuel;
    var reserve = input.reserve_mode === "percent" ? v.tank_capacity * v.reserve_percent / 100 : v.reserve_litres;
    var maximum = v.tank_capacity + initialJerry;
    if (reserve > maximum + eps) errors.push(T.reserve_error);
    if (errors.length) return { ok: false, errors: errors };

    var allowance = v.allowance || 0;
    var rate = v.consumption * (1 + allowance / 100);
    var total = v.tank_fuel + initialJerry;
    var margin = v.tank_capacity * cfg.constants.close_percent / 100;
    function range(fuel) { return Math.max(0, fuel - reserve) / rate * 100; }
    var tank = v.tank_fuel, jerry = initialJerry, deficit = 0;
    var earlierFailure = false, distance = 0, used = 0;
    var rank = { ok: 0, close: 1, far: 2 }, overall = "ok";
    var out = parsed.map(function (leg) {
      var previousDeficit = false;
      if (leg.start === "tank" || leg.start === "all") {
        tank = v.tank_capacity;
        if (leg.start === "all") jerry = initialJerry;
        deficit = 0;
      } else if (deficit > eps) previousDeficit = true;
      var start = tank + jerry - deficit;
      var a = leg.allowance === null ? allowance : leg.allowance;
      var consumption = v.consumption * (1 + a / 100);
      var needed = leg.distance / 100 * consumption;
      var left = start - needed;
      var status = left < reserve - eps ? "far" : (left <= reserve + margin + eps ? "close" : "ok");
      var extra = status === "far" ? reserve - left : 0;
      if (rank[status] > rank[overall]) overall = status;
      var result = {
        name: leg.name, distance: leg.distance, start_mode: leg.start, start: start,
        needed: needed, left: left, status: status, extra: extra, consumption: consumption,
        allowance: a, safe_range: range(start), earlier_failure: earlierFailure,
        previous_deficit: previousDeficit,
        beyond_full: status === "far" && needed + reserve > maximum + eps
      };
      if (left < -eps) {
        deficit = -left; tank = 0; jerry = 0; earlierFailure = true;
      } else {
        var fromTank = Math.min(tank, needed);
        tank -= fromTank;
        jerry = Math.max(0, jerry - (needed - fromTank));
        deficit = 0;
      }
      distance += leg.distance; used += needed;
      return result;
    });
    return {
      ok: true, total: total, tank: v.tank_fuel, jerry: initialJerry, reserve: reserve,
      consumption: rate, allowance: allowance, range: range(total), full_range: range(maximum),
      margin: margin, legs: out, status: overall, distance: distance, used: used,
      cost: v.price === null ? null : used * v.price / 100, price: v.price,
      diesel_low: total * cfg.constants.diesel_kg_min, diesel_high: total * cfg.constants.diesel_kg_max
    };
  }
  function measure(litres, km, cfg) {
    var errors = [], h = cfg.helper, T = cfg.text;
    [["litres", litres], ["km", km]].forEach(function (p) {
      if (!valid(h[p[0]], p[1])) errors.push(fmt(T.invalid, { field: h[p[0]].label, whole: T.a_number, min: h[p[0]].min, max: h[p[0]].max }));
    });
    if (errors.length) return { ok: false, errors: errors };
    // Round upwards to two decimal places so applying the result does not increase the estimated range.
    var value = Math.ceil(num(litres) / num(km) * 100 * 100 - 1e-8) / 100;
    var limits = cfg.fields.consumption;
    if (value < limits.min || value > limits.max) return { ok: false, errors: [fmt(T.helper_range, { min: limits.min, max: limits.max })] };
    return { ok: true, value: value };
  }
  root.OMFuel = { calculate: calculate, measure: measure, active: active, valid: valid, format: fmt, number: num };
})(typeof window !== "undefined" ? window : self);
