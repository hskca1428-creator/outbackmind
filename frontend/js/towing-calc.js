/* NomadMate towing, weight and payload maths. No DOM, no network.
 * window.OMTowing.calculate(input, cfg) returns masses, checks and an overall status.
 * Regulatory thresholds must come from cfg (config/towing.json), never from invented constants here.
 */
(function (root) {
  "use strict";

  var HARD = ["atm", "gtm", "towing_capacity", "towbar", "gvm", "gcm", "tbm_limit"];
  var RANK = { over: 3, near: 2, pass: 1, skipped: 0, info: 0 };

  function isNum(n) { return typeof n === "number" && isFinite(n); }

  function number(v) {
    if (v === null || v === undefined || v === "") return null;
    if (typeof v === "number") return isFinite(v) ? v : null;
    var s = String(v).replace(/,/g, "").trim();
    if (!s) return null;
    var n = Number(s);
    return isFinite(n) ? n : null;
  }

  function pick() {
    var i, n;
    for (i = 0; i < arguments.length; i++) {
      n = number(arguments[i]);
      if (n !== null) return n;
    }
    return null;
  }

  function compare(value, limit, nearPercent) {
    if (!isNum(value) || !isNum(limit)) {
      return { status: "skipped", value: isNum(value) ? value : null, limit: isNum(limit) ? limit : null, remaining: null, ratio: null };
    }
    var remaining = round1(limit - value);
    var ratio = limit === 0 ? null : value / limit;
    var status = "pass";
    if (value > limit) status = "over";
    else if (isNum(nearPercent) && ratio !== null && ratio * 100 >= nearPercent) status = "near";
    return { status: status, value: value, limit: limit, remaining: remaining, ratio: ratio };
  }

  function round1(n) {
    if (!isNum(n)) return n;
    return Math.round(n * 10) / 10;
  }

  function addCheck(list, id, cmp, texts) {
    texts = texts || {};
    var status = cmp.status;
    var key = status;
    if (id === "tbm_band" && (status === "low" || status === "high")) key = status;
    list.push({
      id: id,
      hard: HARD.indexOf(id) !== -1,
      status: status,
      title: texts.title || id,
      text: texts[key] || texts[status] || "",
      why: texts.why || "",
      value: cmp.value,
      limit: cmp.limit,
      remaining: cmp.remaining,
      ratio: cmp.ratio,
      percent: cmp.percent
    });
  }

  function worstHard(checks) {
    var worst = "skipped";
    var i, c, r;
    for (i = 0; i < checks.length; i++) {
      c = checks[i];
      if (!c.hard) continue;
      r = RANK[c.status] || 0;
      if (r > (RANK[worst] || 0)) worst = c.status;
    }
    return worst;
  }

  function brakeNote(gtm, cfg) {
    var br = cfg && cfg.nsw_brakes;
    if (!br || !isNum(gtm) || !Array.isArray(br.bands)) return null;
    var i, b, min, max;
    for (i = 0; i < br.bands.length; i++) {
      b = br.bands[i];
      min = b.min_gtm_kg == null ? -Infinity : b.min_gtm_kg;
      max = b.max_gtm_kg == null ? Infinity : b.max_gtm_kg;
      if (gtm >= min && gtm <= max) {
        return { status: "info", text: b.text, preamble: br.preamble || "" };
      }
    }
    return null;
  }

  function calculate(input, cfg) {
    input = input || {};
    cfg = cfg || {};
    var errors = [];
    var maxMass = isNum(cfg.max_mass_kg) ? cfg.max_mass_kg : 20000;
    var near = isNum(cfg.near_limit_percent) ? cfg.near_limit_percent : 95;
    var band = cfg.tbm_band || {};
    var tbmMin = isNum(band.min_percent) ? band.min_percent : 5;
    var tbmMax = isNum(band.max_percent) ? band.max_percent : 10;
    var heavy = cfg.heavy_vehicle || {};
    var heavyKg = isNum(heavy.threshold_kg) ? heavy.threshold_kg : null;
    var speed = cfg.nsw_speed_note || {};
    var speedKg = isNum(speed.threshold_kg) ? speed.threshold_kg : null;

    function mass(v, name) {
      var n = number(v);
      if (n === null) return null;
      if (n < 0 || n > maxMass) {
        errors.push(name || "mass");
        return null;
      }
      return n;
    }

    var vehTare = mass(input.veh_tare, "veh_tare");
    var vehGvm = mass(input.veh_gvm, "veh_gvm");
    var vehGcm = mass(input.veh_gcm, "veh_gcm");
    var vehTowCap = mass(input.veh_tow_cap, "veh_tow_cap");
    var vehTbmLimit = mass(input.veh_tbm_limit, "veh_tbm_limit");
    var vehTowbar = mass(input.veh_towbar, "veh_towbar");
    var vanTare = mass(input.van_tare, "van_tare");
    var vanAtm = mass(input.van_atm, "van_atm");
    var vanGtm = mass(input.van_gtm, "van_gtm");
    var tripVehLoad = mass(input.trip_veh_load, "trip_veh_load");
    var tripVanLoad = mass(input.trip_van_load, "trip_van_load");
    var tripTbm = mass(input.trip_tbm, "trip_tbm");
    var wbVehU = mass(input.wb_veh_unhitched, "wb_veh_unhitched");
    var wbVehH = mass(input.wb_veh_hitched, "wb_veh_hitched");
    var wbVanU = mass(input.wb_van_unhitched, "wb_van_unhitched");
    var wbVanH = mass(input.wb_van_hitched, "wb_van_hitched");
    var wbTbm = mass(input.wb_tbm, "wb_tbm");
    var wbCombo = mass(input.wb_combo, "wb_combo");

    var estVan = (vanTare !== null && tripVanLoad !== null) ? round1(vanTare + tripVanLoad) : null;
    var estVeh = (vehTare !== null && tripVehLoad !== null) ? round1(vehTare + tripVehLoad) : null;

    var vanTotal = pick(wbVanU, estVan);
    var tbm = pick(wbTbm, tripTbm);
    var vehUnhitched = pick(wbVehU, estVeh);
    var vanWheels = pick(wbVanH, (vanTotal !== null && tbm !== null) ? round1(vanTotal - tbm) : null);
    var vehHitched = pick(wbVehH, (vehUnhitched !== null && tbm !== null) ? round1(vehUnhitched + tbm) : null);
    var combination = pick(wbCombo, (vehUnhitched !== null && vanTotal !== null) ? round1(vehUnhitched + vanTotal) : null);

    var usedWeighbridge = wbVehU !== null || wbVehH !== null || wbVanU !== null || wbVanH !== null || wbTbm !== null || wbCombo !== null;

    var checks = [];
    var ch = (cfg.checks || {});
    addCheck(checks, "atm", compare(vanTotal, vanAtm, near), ch.atm);
    addCheck(checks, "gtm", compare(vanWheels, vanGtm, near), ch.gtm);
    addCheck(checks, "towing_capacity", compare(vanTotal, vehTowCap, near), ch.towing_capacity);
    addCheck(checks, "towbar", compare(vanTotal, vehTowbar, near), ch.towbar);
    addCheck(checks, "gvm", compare(vehHitched, vehGvm, near), ch.gvm);
    addCheck(checks, "gcm", compare(combination, vehGcm, near), ch.gcm);
    addCheck(checks, "tbm_limit", compare(tbm, vehTbmLimit, near), ch.tbm_limit);

    var tbmBand = { status: "skipped", value: tbm, limit: null, remaining: null, ratio: null, percent: null };
    if (isNum(tbm) && isNum(vanTotal) && vanTotal > 0) {
      var pct = (tbm / vanTotal) * 100;
      tbmBand.percent = round1(pct);
      tbmBand.ratio = tbm / vanTotal;
      tbmBand.limit_low = round1(vanTotal * tbmMin / 100);
      tbmBand.limit_high = round1(vanTotal * tbmMax / 100);
      if (pct < tbmMin) tbmBand.status = "low";
      else if (pct > tbmMax) tbmBand.status = "high";
      else tbmBand.status = "pass";
    }
    addCheck(checks, "tbm_band", tbmBand, ch.tbm_band);
    var last = checks[checks.length - 1];
    if (last && last.id === "tbm_band") {
      last.hard = false;
      last.percent = tbmBand.percent;
      last.limit_low = tbmBand.limit_low;
      last.limit_high = tbmBand.limit_high;
      if (last.status === "low") last.text = (ch.tbm_band && ch.tbm_band.low) || last.text;
      if (last.status === "high") last.text = (ch.tbm_band && ch.tbm_band.high) || last.text;
    }

    var notes = [];
    if (isNum(vanGtm) && isNum(vanAtm) && vanGtm > vanAtm) {
      notes.push({ id: "gtm_above_atm", status: "info", text: (cfg.screen && cfg.screen.gtm_above_atm) || "" });
    }
    if (isNum(heavyKg)) {
      var heavyHits = [];
      if (isNum(vanAtm) && vanAtm > heavyKg) heavyHits.push("ATM");
      if (isNum(vehGvm) && vehGvm > heavyKg) heavyHits.push("GVM");
      if (heavyHits.length && heavy.text) {
        notes.push({ id: "heavy_vehicle", status: "info", text: heavy.text, figures: heavyHits, threshold_kg: heavyKg, last_reviewed: heavy.last_reviewed, source_name: heavy.source_name, source_url: heavy.source_url });
      }
    }
    if (isNum(speedKg) && speed.text) {
      if ((isNum(vehGvm) && vehGvm > speedKg) || (isNum(vehGcm) && vehGcm > speedKg) || (isNum(combination) && combination > speedKg)) {
        notes.push({ id: "nsw_speed", status: "info", text: speed.text, threshold_kg: speedKg, last_reviewed: speed.last_reviewed, source_name: speed.source_name, source_url: speed.source_url });
      }
    }
    var br = brakeNote(vanGtm, cfg);
    if (br) notes.push({ id: "nsw_brakes", status: "info", text: (br.preamble ? br.preamble + " " : "") + br.text, last_reviewed: cfg.nsw_brakes && cfg.nsw_brakes.last_reviewed, source_name: cfg.nsw_brakes && cfg.nsw_brakes.source_name, source_url: cfg.nsw_brakes && cfg.nsw_brakes.source_url });

    var hard = worstHard(checks);
    var anyHardRun = checks.some(function (c) { return c.hard && c.status !== "skipped"; });
    var anySkippedHard = checks.some(function (c) { return c.hard && c.status === "skipped" && c.id !== "towbar"; });
    var overall = !anyHardRun ? "skipped" : hard;
    var incomplete = anyHardRun && anySkippedHard;

    var payload = {
      van: isNum(vanAtm) && isNum(vanTotal) ? round1(vanAtm - vanTotal) : null,
      vehicle_hitched: isNum(vehGvm) && isNum(vehHitched) ? round1(vehGvm - vehHitched) : null
    };

    return {
      ok: errors.length === 0,
      errors: errors,
      used_weighbridge: usedWeighbridge,
      masses: {
        van_total: vanTotal,
        van_wheels: vanWheels,
        veh_unhitched: vehUnhitched,
        veh_hitched: vehHitched,
        tbm: tbm,
        combination: combination,
        van_total_from_weighbridge: wbVanU !== null,
        veh_hitched_from_weighbridge: wbVehH !== null
      },
      checks: checks,
      notes: notes,
      payload: payload,
      overall: overall,
      incomplete: incomplete,
      near_limit_percent: near,
      tbm_band: { min_percent: tbmMin, max_percent: tbmMax, percent: tbmBand.percent }
    };
  }

  root.OMTowing = { calculate: calculate, number: number, compare: compare, HARD: HARD };
})(typeof window !== "undefined" ? window : self);
