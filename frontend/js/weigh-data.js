/* Weighbridge history. On-device records only; each record stores its own snapshot. */
(function (root) {
  "use strict";
  var KEY = "om_weigh_history_v1";
  var READINGS = ["wb_veh_unhitched", "wb_veh_hitched", "wb_van_unhitched", "wb_van_hitched", "wb_tbm", "wb_combo"];
  var LIMITS = ["veh_gvm", "veh_gcm", "veh_tow_cap", "veh_tbm_limit", "veh_towbar", "van_atm", "van_gtm"];
  var CHECKS = ["atm", "gtm", "towing_capacity", "towbar", "gvm", "gcm", "tbm_limit", "tbm_band"];
  var DIRECT = { atm: "wb_van_unhitched", gtm: "wb_van_hitched", towing_capacity: "wb_van_unhitched",
    towbar: "wb_van_unhitched", gvm: "wb_veh_hitched", gcm: "wb_combo", tbm_limit: "wb_tbm", tbm_band: null };
  var STATUSES = ["pass", "near", "over", "skipped", "info", "low", "high"];
  var MAX_RECORDS = 100;

  function clone(x) { return x === undefined ? undefined : JSON.parse(JSON.stringify(x)); }
  function obj(x) { return !!x && typeof x === "object" && !Array.isArray(x); }
  function own(x, k) { return Object.prototype.hasOwnProperty.call(x, k); }
  function num(x) { return typeof x === "number" && isFinite(x); }
  function rigKey(s) { return String(s || "").trim().replace(/\s+/g, " ").toLowerCase(); }
  function today() {
    var d = new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }
  function validDate(s) {
    if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    var d = new Date(s + "T00:00:00Z");
    return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
  }
  function validStamp(s) { return typeof s === "string" && s.length <= 40 && !isNaN(Date.parse(s)); }
  function uid() { return "w" + Date.now().toString(36) + Math.random().toString(36).slice(2, 12); }
  function safeUrl(s) { return typeof s === "string" && /^https:\/\/[^\s]+$/i.test(s) && s.length <= 1500; }

  function clean(x) {
    var bad = false;
    function fail() { bad = true; return null; }
    function str(v, max, required) {
      if (typeof v !== "string" || v.length > max || (required && !v.trim())) { bad = true; return ""; }
      return v;
    }
    function nullable(v) {
      if (v === null || v === undefined) return null;
      if (!num(v) || Math.abs(v) > 100000000) return fail();
      return v;
    }
    function list(v, max) {
      if (!Array.isArray(v) || v.length > max) { bad = true; return []; }
      return v;
    }
    if (!obj(x) || x.schema !== 1 || !obj(x.readings) || !obj(x.limits) || !obj(x.snapshot)) return null;
    if (typeof x.id !== "string" || !/^[A-Za-z0-9_-]{1,80}$/.test(x.id)) return null;
    if (!validDate(x.date) || !validStamp(x.saved_at)) return null;
    var out = {
      id: x.id, schema: 1, rig: str(x.rig, 60, true), date: x.date, saved_at: x.saved_at,
      place: str(x.place, 120), ticket: str(x.ticket, 60), notes: str(x.notes, 500),
      readings: {}, limits: {}, snapshot: {}
    };
    [["readings", READINGS], ["limits", LIMITS]].forEach(function (group) {
      group[1].forEach(function (k) {
        var v = own(x[group[0]], k) ? x[group[0]][k] : null;
        if (v !== null && (!num(v) || v < 0)) bad = true;
        out[group[0]][k] = v;
      });
    });
    if (!READINGS.some(function (k) { return num(out.readings[k]); })) return null;
    var s = x.snapshot, o = out.snapshot;
    if (STATUSES.indexOf(s.overall) < 0 || typeof s.incomplete !== "boolean" || !obj(s.caveat) || !obj(s.labels)) return null;
    o.overall = s.overall;
    o.overall_label = str(s.overall_label, 100);
    o.overall_text = str(s.overall_text, 1500);
    o.incomplete = s.incomplete;
    o.near_limit_percent = nullable(s.near_limit_percent);
    if (!obj(s.tbm_band)) return null;
    o.tbm_band = { min_percent: nullable(s.tbm_band.min_percent), max_percent: nullable(s.tbm_band.max_percent) };
    o.checks = list(s.checks, 8).map(function (c) {
      if (!obj(c) || CHECKS.indexOf(c.id) < 0 || STATUSES.indexOf(c.status) < 0 ||
          ["direct", "derived", "missing"].indexOf(c.basis) < 0) { bad = true; return null; }
      return {
        id: c.id, title: str(c.title, 200), status: c.status, status_label: str(c.status_label, 100),
        text: str(c.text, 2000), value: nullable(c.value), limit: nullable(c.limit), remaining: nullable(c.remaining),
        percent: nullable(c.percent), limit_low: nullable(c.limit_low), limit_high: nullable(c.limit_high), basis: c.basis
      };
    });
    if (o.checks.length !== CHECKS.length || CHECKS.some(function (id, i) { return !o.checks[i] || o.checks[i].id !== id; })) return null;
    o.notes = list(s.notes, 10).map(function (n) { return str(n, 3000); });
    o.labels = {};
    READINGS.concat(LIMITS).forEach(function (k) { o.labels[k] = str(s.labels[k], 200); });
    o.caveat = {
      title: str(s.caveat.title, 200, true), text: str(s.caveat.text, 4000, true),
      certificate: str(s.caveat.certificate, 500, true)
    };
    if (o.caveat.text.toLowerCase().indexOf("guide only") < 0) return null;
    o.sources = list(s.sources, 12).map(function (v) {
      if (!obj(v) || !safeUrl(v.url)) { bad = true; return null; }
      return { name: str(v.name, 300, true), url: v.url, reviewed: str(v.reviewed, 40) };
    });
    return bad ? null : out;
  }

  function inspect(values, towing) {
    var input = {}, bad = false, any = false;
    if (!root.OMTowing || !towing || !values) return { ok: false, reason: "unavailable" };
    READINGS.concat(LIMITS).forEach(function (k) {
      var raw = values[k];
      if (raw === null || raw === undefined || String(raw).trim() === "") return;
      var n = root.OMTowing.number(raw);
      if (n === null || n < 0 || n > towing.max_mass_kg) { bad = true; return; }
      input[k] = n;
      if (READINGS.indexOf(k) >= 0) any = true;
    });
    if (values.__bad_input) bad = true;
    return { ok: !bad && any, reason: bad ? "invalid" : (!any ? "empty" : ""), input: input };
  }

  function create(values, meta, towing, cfg) {
    var checked = inspect(values, towing);
    if (!checked.ok) return { error: checked.reason };
    var input = checked.input;
    // The existing calculation receives only measured readings and limits.
    var r = root.OMTowing.calculate(clone(input), towing);
    if (!r.ok) return { error: "invalid" };
    var overall = cfg.overall[r.overall] || r.overall;
    if (r.incomplete && r.overall !== "skipped") overall += " " + cfg.overall.incomplete;
    function status(s) { return cfg.status_labels[s] || s; }
    var rec = {
      id: uid(), schema: 1,
      rig: String(meta.rig || "").trim().replace(/\s+/g, " "),
      date: meta.date, saved_at: new Date().toISOString(),
      place: String(meta.place || "").trim(), ticket: String(meta.ticket || "").trim(),
      notes: String(meta.notes || "").trim(),
      readings: {}, limits: {},
      snapshot: {
        overall: r.overall, overall_label: status(r.overall), overall_text: overall, incomplete: r.incomplete,
        near_limit_percent: r.near_limit_percent,
        tbm_band: { min_percent: r.tbm_band.min_percent, max_percent: r.tbm_band.max_percent },
        checks: r.checks.map(function (c) {
          var basis = c.value === null || c.value === undefined ? "missing" :
            (DIRECT[c.id] && own(input, DIRECT[c.id]) ? "direct" : "derived");
          return {
            id: c.id, title: c.title, status: c.status, status_label: status(c.status),
            text: c.status === "skipped" ? cfg.text.skipped : c.text,
            value: num(c.value) ? c.value : null, limit: num(c.limit) ? c.limit : null,
            remaining: num(c.remaining) ? c.remaining : null, percent: num(c.percent) ? c.percent : null,
            limit_low: num(c.limit_low) ? c.limit_low : null, limit_high: num(c.limit_high) ? c.limit_high : null,
            basis: c.status === "skipped" && !num(c.value) ? "missing" : basis
          };
        }),
        notes: r.notes.map(function (n) { return n.text; }),
        labels: Object.assign({}, cfg.readings, cfg.limits),
        caveat: { title: towing.caveat.title, text: towing.caveat.text, certificate: cfg.text.not_certificate },
        sources: towing.sources.map(function (s) { return { name: s.source_name, url: s.source_url, reviewed: s.last_reviewed || "" }; })
      }
    };
    READINGS.forEach(function (k) { rec.readings[k] = own(input, k) ? input[k] : null; });
    LIMITS.forEach(function (k) { rec.limits[k] = own(input, k) ? input[k] : null; });
    var cleaned = clean(rec);
    return cleaned ? { record: cleaned } : { error: "invalid" };
  }

  function load() {
    try {
      var raw = localStorage.getItem(KEY);
      if (raw === null) return { ok: true, records: [] };
      var list = JSON.parse(raw);
      if (!Array.isArray(list) || list.length > MAX_RECORDS) return { ok: false, records: [] };
      var cleaned = list.map(clean), ids = Object.create(null);
      for (var i = 0; i < cleaned.length; i++) {
        if (!cleaned[i] || ids[cleaned[i].id]) return { ok: false, records: [] };
        ids[cleaned[i].id] = true;
      }
      return { ok: true, records: cleaned };
    } catch (e) { return { ok: false, records: [] }; }
  }
  function write(list) {
    try {
      localStorage.setItem(KEY, JSON.stringify(list));
      document.dispatchEvent(new CustomEvent("om:weigh-changed"));
      return true;
    } catch (e) { return false; }
  }
  function order(a, b) {
    if (a.date !== b.date) return a.date < b.date ? -1 : 1;
    if (a.saved_at !== b.saved_at) return a.saved_at < b.saved_at ? -1 : 1;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  }
  function add(rec) {
    var c = clean(rec), state = load();
    if (!c || !state.ok) return "failed";
    if (state.records.length >= MAX_RECORDS) return "full";
    if (state.records.some(function (r) { return r.id === c.id; })) return "failed";
    state.records.push(c);
    return write(state.records) ? "saved" : "failed";
  }
  function remove(id) {
    var state = load();
    if (!state.ok) return false;
    var next = state.records.filter(function (r) { return r.id !== id; });
    return next.length !== state.records.length && write(next);
  }
  function restore(incoming) {
    var state = load();
    if (!state.ok) return { added: 0, skipped: incoming.length };
    var added = 0, skipped = 0;
    incoming.forEach(function (x) {
      var c = clean(x);
      if (!c) { skipped++; return; }
      var existing = state.records.filter(function (r) { return r.id === c.id; })[0];
      if (existing && JSON.stringify(existing) === JSON.stringify(c)) return;
      if (state.records.length >= MAX_RECORDS) { skipped++; return; }
      if (existing) {
        var duplicate = state.records.some(function (r) {
          var copy = clone(r); copy.id = c.id;
          return JSON.stringify(copy) === JSON.stringify(c);
        });
        if (duplicate) return;
        do { c.id = uid(); } while (state.records.some(function (r) { return r.id === c.id; }));
      }
      state.records.push(c); added++;
    });
    if (added && !write(state.records)) return { added: 0, skipped: incoming.length };
    return { added: added, skipped: skipped };
  }
  function difference(a, b) {
    var hasA = num(a), hasB = num(b);
    return {
      from: hasA ? a : null, to: hasB ? b : null,
      delta: hasA && hasB ? Math.round((b - a) * 10) / 10 : null,
      missing: !hasA && !hasB ? "both" : !hasA ? "from" : !hasB ? "to" : ""
    };
  }
  function compare(a, b) {
    if (!a || !b || a.id === b.id || rigKey(a.rig) !== rigKey(b.rig)) return null;
    var first = order(a, b) <= 0 ? a : b, second = first === a ? b : a;
    var readings = READINGS.map(function (k) { return Object.assign({ id: k }, difference(first.readings[k], second.readings[k])); });
    var limits = LIMITS.map(function (k) { return Object.assign({ id: k }, difference(first.limits[k], second.limits[k])); });
    var checks = CHECKS.map(function (id) {
      var x = first.snapshot.checks.filter(function (c) { return c.id === id; })[0];
      var y = second.snapshot.checks.filter(function (c) { return c.id === id; })[0];
      return Object.assign({ id: id, first: x, second: y, status_changed: x.status !== y.status }, difference(x.value, y.value));
    });
    return { first: first, second: second, readings: readings, limits: limits, checks: checks };
  }
  root.OMWeigh = {
    key: KEY, readings: READINGS, limits: LIMITS, maxRecords: MAX_RECORDS,
    clean: clean, inspect: inspect, create: create, load: load, add: add, remove: remove,
    restore: restore, compare: compare, order: order, rigKey: rigKey, today: today, validDate: validDate
  };
})(window);
