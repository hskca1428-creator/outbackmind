/* NomadMate solar and 12 V power maths. No DOM, no network.
 * Defaults, limits, battery types and sunlight data come from config/solar.json. */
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
  function up(n) { return Math.ceil(n - 1e-8); }
  function period(cfg, key) {
    if (own(cfg.seasons, key)) return cfg.seasons[key];
    var m = /^m(0|[1-9]|1[01])$/.exec(String(key || ""));
    if (m) { var i = Number(m[1]); return { label: cfg.months[i], months: [i] }; }
    return null;
  }
  function sunlight(input, cfg) {
    var p = period(cfg, input.season);
    if (input.region === "custom") return { sun: num(input.custom_sun), low: num(input.custom_sun), high: num(input.custom_sun), place: cfg.text.custom_region, period: p ? p.label : "", custom: true };
    if (!own(cfg.regions, input.region) || !p) return null;
    var r = cfg.regions[input.region], total = 0, days = 0, vals = [];
    p.months.forEach(function (i) {
      total += r.monthly[i] * cfg.month_days[i];
      days += cfg.month_days[i];
      vals.push(r.monthly[i]);
    });
    return { sun: total / days, low: Math.min.apply(null, vals), high: Math.max.apply(null, vals), place: r.label, period: p.label, custom: false };
  }
  function calculate(input, cfg) {
    var errors = [], T = cfg.text, L = cfg.limits;
    function read(v, key, label, optional) {
      if (optional && blank(v)) return null;
      var n = num(v), lim = L[key];
      if (!isFinite(n) || n < lim.min || n > lim.max) {
        errors.push(fmt(T.invalid, { field: label, min: lim.min, max: lim.max }));
        return null;
      }
      return n;
    }
    input = input || {};
    var items = Array.isArray(input.items) ? input.items : [];
    if (!items.length) return { ok: false, errors: [T.need_items] };
    if (items.length > cfg.max_items) return { ok: false, errors: [fmt(T.too_many_items, { max: cfg.max_items })] };
    var days = read(input.days, "days", T.days);
    var inv = read(input.inverter, "inverter", T.inverter);
    var loss = read(input.system_loss, "loss", T.system_loss);
    var heat = read(input.heat_loss, "loss", T.heat_loss);
    var eb = read(input.existing_battery, "battery", T.existing_battery, true);
    var es = read(input.existing_solar, "solar", T.existing_solar, true);
    var charge = read(input.charge, "charge", T.charge, true);
    if (input.region === "custom") read(input.custom_sun, "custom_sun", T.custom_sun);
    else if (!own(cfg.regions, input.region)) errors.push(fmt(T.invalid_choice, { field: T.region }));
    if (!period(cfg, input.season)) errors.push(fmt(T.invalid_choice, { field: T.season }));
    if (!own(cfg.batteries, input.battery_type)) errors.push(fmt(T.invalid_choice, { field: T.battery_type }));

    var loads = [], total = 0, medical = false;
    items.forEach(function (it, i) {
      it = it && typeof it === "object" ? it : {};
      var name = typeof it.name === "string" ? it.name.trim() : "";
      if (!name) { errors.push(fmt(T.invalid_name, { n: i + 1 })); name = String(i + 1); }
      var q = read(it.qty, "qty", name + ": " + T.qty);
      var w = read(it.watts, "watts", name + ": " + T.watts);
      var h = read(it.hours, "hours", name + ": " + T.hours);
      var d = read(it.duty, "duty", name + ": " + T.duty);
      if (!own(cfg.supply, it.supply)) errors.push(fmt(T.invalid_choice, { field: name + ": " + T.supply }));
      if (q === null || w === null || h === null || d === null || inv === null) return;
      var wh = q * w * h * d / 100;
      if (it.supply === "ac") wh = wh / (inv / 100);
      total += wh; loads.push({ name: name, wh: wh });
      if ((it.medical || /cpap/i.test(name)) && wh > 0) medical = true;
    });
    if (errors.length) return { ok: false, errors: errors };
    var sun = sunlight(input, cfg), V = cfg.voltage, batteries = {};
    Object.keys(cfg.batteries).forEach(function (k) {
      var b = cfg.batteries[k];
      var delivered = sun.sun * (1 - loss / 100) * (1 - heat / 100) * b.charge_efficiency_percent / 100;
      var exact = total * days / V / (b.usable_percent / 100);
      batteries[k] = {
        label: b.label, usable_percent: b.usable_percent,
        exact_ah: exact, ah: up(exact),
        delivered_per_watt: delivered,
        solar_exact_w: total / delivered, solar_w: up(total / delivered)
      };
    });
    var chosen = batteries[input.battery_type], existing = {};
    if (eb !== null) {
      var c = charge === null ? 100 : charge;
      var reserve = 100 - chosen.usable_percent;
      var usable = eb * V * Math.max(0, c - reserve) / 100;
      existing.battery = {
        charge: c, usable_wh: usable,
        no_sun_days: total > 0 ? usable / total : null,
        status: eb + 1e-8 >= chosen.exact_ah ? "pass" : "over"
      };
    }
    if (es !== null) {
      var gen = es * chosen.delivered_per_watt, diff = gen - total;
      existing.solar = { generated_wh: gen, balance_wh: diff, status: diff >= -1e-8 ? "pass" : "over" };
      if (eb !== null && diff < -1e-8) existing.deficit_days = existing.battery.usable_wh / -diff;
    }
    return {
      ok: true, daily_wh: total, daily_ah: total / V, days: days, loads: loads,
      sun: sun, batteries: batteries, battery_type: input.battery_type,
      existing: existing, medical: medical
    };
  }
  root.OMSolar = { calculate: calculate, sunlight: sunlight, format: fmt, number: num };
})(typeof window !== "undefined" ? window : self);
