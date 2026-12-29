/* NomadMate water, LPG gas and food planner maths. No DOM, no network. */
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
    if (k === "water_per_pet" || k === "food_per_pet") return num(input.pets) !== 0;
    if (/^(grey|black)_/.test(k)) return input.use_waste === "yes";
    if (k === "payload_manual") return input.payload_source === "manual";
    if (k === "towing_id" || k === "towing_part") return input.payload_source === "towing";
    if (k === "payload_share" || k === "payload_includes") return input.payload_source !== "none";
    return true;
  }
  function calculate(input, cfg, towing) {
    input = input || {};
    var errors = [], v = {}, T = cfg.text;
    function check(def, value, label, id) {
      if (def.type === "select") {
        var s = value == null ? "" : String(value);
        if (id === "towing_id") {
          if (!s) errors.push(fmt(T.invalid_choice, { field: label }));
          return s;
        }
        if (!own(def.options, s)) errors.push(fmt(T.invalid_choice, { field: label }));
        return s;
      }
      if (def.optional && blank(value)) return null;
      if (id === "payload_includes") return value;
      var n = num(value);
      if (!isFinite(n) || n < def.min || n > def.max || (def.whole && Math.floor(n) !== n)) {
        errors.push(fmt(T.invalid, { field: label, whole: def.whole ? T.whole_number : T.a_number, min: def.min, max: def.max }));
        return 0;
      }
      return n;
    }
    Object.keys(cfg.fields).forEach(function (k) {
      var def = cfg.fields[k];
      if (!active(k, input)) {
        v[k] = def.type === "select" ? def.default : (def.optional ? null : 0);
        return;
      }
      if (k === "payload_includes") {
        v[k] = input[k] == null ? "" : String(input[k]);
        if (!own(def.options, v[k])) errors.push(fmt(T.invalid_choice, { field: def.label }));
        return;
      }
      v[k] = check(def, input[k], def.label, k);
    });
    var gasUsed = 0, gas = 0, tare = 0;
    function rows(kind) {
      var list = input[kind];
      if (!Array.isArray(list)) { errors.push(fmt(T.invalid_choice, { field: T[kind] || kind })); return []; }
      if (list.length > cfg.max_items) errors.push(fmt(T.too_many, { max: cfg.max_items }));
      return list.slice(0, cfg.max_items).map(function (it) {
        it = it && typeof it === "object" ? it : {};
        var name = typeof it.name === "string" ? it.name.trim() : "";
        if (!name) { errors.push(T.invalid_name); name = T.item_name; }
        var out = {};
        cfg.lists[kind].forEach(function (k) {
          out[k] = check(cfg.columns[k], it[k], name + ": " + cfg.columns[k].label, k);
        });
        return out;
      });
    }
    if (v.use_gas === "yes") {
      rows("bottles").forEach(function (b) {
        gas += b.count * b.capacity * b.fill / 100;
        tare += b.count * b.tare;
      });
      rows("appliances").forEach(function (a) {
        var rate = a.unit === "mj" ? a.rate / cfg.constants.mj_per_kg : a.rate / 1000;
        gasUsed += a.qty * rate * a.hours;
      });
    }
    if (errors.length) return { ok: false, errors: errors };

    var days = v.trip_days + v.reserve_days;
    var waterDaily = v.people * v.water_per_person + v.pets * v.water_per_pet;
    var foodDaily = v.people * v.food_per_person + v.pets * v.food_per_pet;
    function supply(key, carried, daily, extra) {
      var needed = daily * days + extra;
      var difference = carried - needed;
      return {
        key: key, carried: carried, daily: daily, needed: needed, enabled: true,
        empty_days: daily > 0 ? carried / daily : null,
        reserve_after_days: daily > 0 ? Math.max(0, (carried - extra) / daily - v.reserve_days) : null,
        status: difference >= -1e-8 ? "pass" : "over", difference: difference
      };
    }
    var supplies = {
      water: supply("water", v.water_carried, waterDaily, v.extra_water),
      gas: supply("gas", gas, gasUsed, 0),
      food: supply("food", v.food_days * foodDaily, foodDaily, 0)
    };
    supplies.gas.enabled = v.use_gas === "yes";
    // Food is entered in days. Zero weight does not create or remove food.
    if (supplies.food.enabled) {
      supplies.food.empty_days = v.food_days;
      supplies.food.reserve_after_days = Math.max(0, v.food_days - v.reserve_days);
      supplies.food.food_day_difference = v.food_days - days;
      supplies.food.status = v.food_days - days >= -1e-8 ? "pass" : "over";
    }
    var finite = Object.keys(supplies).filter(function (k) {
      return supplies[k].enabled && supplies[k].empty_days !== null;
    });
    var firstDays = finite.length ? Math.min.apply(null, finite.map(function (k) { return supplies[k].empty_days; })) : null;
    var first = finite.filter(function (k) { return Math.abs(supplies[k].empty_days - firstDays) < 1e-8; });

    var waste = [], wasteWeight = 0;
    if (v.use_waste === "yes") {
      ["grey", "black"].forEach(function (k) {
        var cap = v[k + "_capacity"], cur = v[k + "_current"], daily = v[k + "_daily"];
        if (cur > cap) errors.push(fmt(T.waste_error, { field: T[k] }));
        var space = Math.max(0, cap - cur);
        var full = daily > 0 ? space / daily : null;
        waste.push({ key: k, space: space, full_days: full, status: full !== null && full < v.trip_days - 1e-8 || (cap === 0 && daily > 0) ? "over" : "pass" });
        wasteWeight += cur * cfg.constants.water_kg_per_l;
      });
    }
    var kg = cfg.constants.water_kg_per_l;
    var weight = {
      water: v.water_carried * kg, gas: gas, tare: tare, food: supplies.food.carried,
      other: v.other_weight, waste: wasteWeight
    };
    weight.total = weight.water + weight.gas + weight.tare + weight.food + weight.other + weight.waste;
    weight.planned = supplies.water.needed * kg + supplies.gas.needed + tare + days * foodDaily + v.other_weight + wasteWeight;

    var payload = null;
    if (v.payload_source !== "none") {
      var available = v.payload_source === "manual" ? v.payload_manual :
        (towing && towing.available && isFinite(towing.amount) && towing.amount !== null ? towing.amount : null);
      var share = v.payload_share === null ? weight.total : v.payload_share;
      if (share > weight.total + 1e-8) errors.push(T.share_error);
      if (available === null) payload = { status: "missing" };
      else if (v.payload_includes === "no" || v.payload_includes === "yes") {
        var remaining = v.payload_includes === "yes" ? available : available - share;
        payload = { status: remaining < -1e-8 ? "over" : "pass", available: available, share: share,
          included: v.payload_includes === "yes", remaining: remaining };
      } else {
        payload = { status: v.payload_includes === "unsure" ? "unsure" : "choose",
          available: available, share: share, if_excluded: available - share };
      }
    }
    if (errors.length) return { ok: false, errors: errors };
    var plan = cfg.water_plans[v.water_plan];
    return {
      ok: true, trip_days: v.trip_days, reserve_days: v.reserve_days, total_days: days,
      supplies: supplies, first: first, first_days: firstDays,
      covered: Object.keys(supplies).every(function (k) { return !supplies[k].enabled || supplies[k].status === "pass"; }),
      waste: waste, weight: weight, payload: payload, conditions: v.conditions,
      water_baseline: plan[v.conditions],
      low_water: v.water_per_person < plan[v.conditions]
    };
  }
  root.OMSupplies = { calculate: calculate, active: active, format: fmt, number: num };
})(typeof window !== "undefined" ? window : self);
