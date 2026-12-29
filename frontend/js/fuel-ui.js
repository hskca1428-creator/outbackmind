/* NomadMate fuel range calculator (#fuel). Fully offline, config-driven, no inline handlers. */
(function () {
  "use strict";
  var root = document.getElementById("view-fuel");
  if (!root) return;
  var cfg = null, T = null, seq = 0, measured = null;
  var C = window.OMFuel;
  function $(id) { return document.getElementById(id); }
  function f(key, values) { return C.format(T[key], values || {}); }
  function n(v, digits) { return Number(v).toLocaleString("en-AU", { maximumFractionDigits: digits === undefined ? 1 : digits }); }
  function down(v, digits) { var p = Math.pow(10, digits === undefined ? 1 : digits); return Math.max(0, Math.floor(v * p + 1e-8) / p); }
  function up(v, digits) { var p = Math.pow(10, digits === undefined ? 1 : digits); return Math.max(0, Math.ceil(v * p - 1e-8) / p); }
  function lo(v) { return n(down(v)); }
  function hi(v) { return n(up(v)); }
  function el(tag, cls, content) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (content !== undefined && content !== null) e.textContent = String(content).replace(/(\d) (L\/100 km|L|km|kg)\b/g, function (m, digit, unit) { return digit + "\u00a0" + unit.replace(" ", "\u00a0"); });
    return e;
  }
  function message(msgs, focus) {
    var m = $("fuelMsg");
    m.textContent = "";
    if (!msgs || !msgs.length) { m.hidden = true; return; }
    if (typeof msgs === "string") m.textContent = msgs;
    else {
      var ul = el("ul");
      msgs.forEach(function (x) { ul.appendChild(el("li", "", x)); });
      m.appendChild(ul);
    }
    m.hidden = false;
    if (focus) m.focus();
  }
  function inputValue(input) {
    return input.validity && input.validity.badInput ? "invalid" : input.value;
  }
  function rows() { return Array.prototype.slice.call($("fuel_legs").querySelectorAll(".sol-item")); }
  function readItem(row, i) {
    var it = {};
    row.querySelectorAll("[data-fuel-col]").forEach(function (input) {
      var k = input.getAttribute("data-fuel-col");
      it[k] = k === "name" ? input.value.trim() : inputValue(input);
    });
    if (i === 0) it.start = cfg.custom.legs.start;
    return it;
  }
  function values() {
    var out = {};
    Object.keys(cfg.fields).forEach(function (k) { out[k] = inputValue($("fuel_" + k)); });
    out.legs = rows().map(readItem);
    return out;
  }
  function update() {
    var v = values();
    root.querySelectorAll("[data-fuel-wrap]").forEach(function (w) {
      w.hidden = !C.active(w.getAttribute("data-fuel-wrap"), v);
    });
    rows().forEach(function (row, i) {
      var name = row.querySelector('[data-fuel-col="name"]').value.trim() || T.leg_name;
      var label = f("leg_label", { number: i + 1, name: name });
      row.setAttribute("aria-label", label);
      row.querySelector("[data-fuel-remove]").setAttribute("aria-label", f("remove_item", { name: label }));
      row.querySelector('[data-fuel-cell="start"]').hidden = i === 0;
    });
  }
  function addRow(it) {
    it = it || {};
    var row = $("fuel_template").content.firstElementChild.cloneNode(true);
    var prefix = "fuelRow" + (++seq);
    row.querySelectorAll("[data-fuel-col]").forEach(function (input) {
      var k = input.getAttribute("data-fuel-col");
      var label = row.querySelector('label[for="' + input.id + '"]');
      var hint = row.querySelector('[id="' + input.id + 'Hint"]');
      input.id = prefix + "_" + k;
      if (label) label.htmlFor = input.id;
      if (hint) { hint.id = input.id + "Hint"; input.setAttribute("aria-describedby", hint.id); }
      input.value = it[k] === undefined || it[k] === null ? "" : String(it[k]);
    });
    $("fuel_legs").appendChild(row);
    update();
    return row;
  }
  function defaults() {
    var d = {};
    Object.keys(cfg.fields).forEach(function (k) { d[k] = cfg.fields[k].default; });
    d.legs = cfg.starter.legs;
    return d;
  }
  function fill(data) {
    var base = defaults();
    data = data || base;
    Object.keys(cfg.fields).forEach(function (k) {
      var v = Object.prototype.hasOwnProperty.call(data, k) && data[k] !== null && data[k] !== undefined ? data[k] : base[k];
      $("fuel_" + k).value = String(v);
    });
    $("fuel_legs").textContent = "";
    (Array.isArray(data.legs) ? data.legs : base.legs).slice(0, cfg.max_items).forEach(addRow);
    if ($("fuel_price").value !== "") $("fuelSection_cost").open = true;
    update();
  }
  function mark(input, def, allowBad) {
    var bad = allowBad && !C.valid(def, inputValue(input));
    if (bad) {
      input.setAttribute("aria-invalid", "true");
      var det = input.closest("details");
      if (det) det.open = true;
    } else input.removeAttribute("aria-invalid");
  }
  function markInvalid(errors) {
    var v = values();
    Object.keys(cfg.fields).forEach(function (k) {
      mark($("fuel_" + k), cfg.fields[k], !!errors && C.active(k, v));
    });
    if (errors && C.number(v.tank_fuel) > C.number(v.tank_capacity)) $("fuel_tank_fuel").setAttribute("aria-invalid", "true");
    if (errors) {
      var r = C.calculate(v, cfg);
      if (!r.ok && r.errors.indexOf(T.reserve_error) >= 0) {
        $(v.reserve_mode === "percent" ? "fuel_reserve_percent" : "fuel_reserve_litres").setAttribute("aria-invalid", "true");
      }
    }
    rows().forEach(function (row, i) {
      row.querySelectorAll("[data-fuel-col]").forEach(function (input) {
        var k = input.getAttribute("data-fuel-col");
        if (k === "name") {
          if (errors && !input.value.trim()) input.setAttribute("aria-invalid", "true");
          else input.removeAttribute("aria-invalid");
        } else mark(input, cfg.columns[k], !!errors && !(i === 0 && k === "start"));
      });
    });
  }
  function validate() {
    var r = C.calculate(values(), cfg);
    markInvalid(!r.ok);
    return r;
  }
  function render() {
    var r = validate(), box = $("fuelResults");
    box.textContent = ""; box.hidden = true;
    if (!r.ok) { message(r.errors, true); return; }
    message(null);
    var styles = { ok: "pass", close: "near", far: "over" };
    var summaryStyle = r.legs.length ? styles[r.status] : (r.range > 0 ? "pass" : "near");
    var summary = el("div", "tow-overall is-" + summaryStyle);
    summary.id = "fuelSummary";
    summary.appendChild(el("h3", "fuel-range", f("range_title", { range: n(down(r.range, 0), 0) })));
    summary.appendChild(el("p", "", f(r.jerry > 0 ? "range_detail" : "range_detail_tank", { total: lo(r.total), tank: lo(r.tank), jerry: lo(r.jerry), reserve: hi(r.reserve) })));
    summary.appendChild(el("p", "", f(r.allowance > 0 ? "range_consumption" : "range_consumption_none", { value: n(up(r.consumption, 2), 2), allowance: n(r.allowance, 2) })));
    summary.appendChild(el("p", "", f(r.jerry > 0 ? "range_full" : "range_full_tank", { range: n(down(r.full_range, 0), 0) })));
    if (r.reserve === 0) summary.appendChild(el("p", "", T.range_zero_reserve));
    if (r.total <= r.reserve) summary.appendChild(el("p", "", T.range_below_reserve));
    summary.appendChild(el("p", "fuel-summary-status", r.legs.length ? T["summary_" + r.status] : T.no_legs));
    box.appendChild(summary);
    if (r.legs.length) {
      var list = el("ol", "tow-checks");
      r.legs.forEach(function (leg, i) {
        var li = el("li", "tow-check is-" + styles[leg.status]);
        li.id = "fuelResult_" + i;
        li.setAttribute("data-status", leg.status);
        li.appendChild(el("h3", "", f("leg_title", { number: i + 1, name: leg.name, distance: n(leg.distance, 2) })));
        li.appendChild(el("p", "tow-check-status fuel-status", T[leg.status]));
        function line(s) { li.appendChild(el("p", "tow-check-text", s)); }
        line(C.format((r.jerry === 0 && leg.start_mode === "initial") ? T.leg_start_initial_tank :
          ((r.jerry === 0 && leg.start_mode === "tank") ? T.leg_start_tank_only : T["leg_start_" + leg.start_mode]), { fuel: lo(leg.start) }));
        line(f("leg_needed", { fuel: hi(leg.needed), consumption: n(up(leg.consumption, 2), 2) }));
        line(leg.left < -1e-8 ? T.leg_left_empty : f("leg_left", { fuel: lo(leg.left), reserve: hi(r.reserve) }));
        if (leg.status === "far") {
          line(f("leg_far", { extra: hi(leg.extra) }));
          if (leg.previous_deficit) line(T.leg_deficit);
          line(leg.beyond_full ? T.leg_beyond : T.leg_tank_space);
        } else line(C.format(T["leg_" + leg.status], { margin: lo(r.margin) }));
        if (leg.earlier_failure && !leg.previous_deficit) line(T.leg_earlier);
        list.appendChild(li);
      });
      box.appendChild(list);
      box.appendChild(el("p", "tow-note", f("totals", { distance: n(r.distance, 2), fuel: hi(r.used) })));
    }
    if (r.price !== null) {
      var cost = el("div", "tow-check fuel-block");
      cost.id = "fuelCost";
      if (r.legs.length) {
        cost.appendChild(el("h3", "", f("cost", { cost: r.cost.toLocaleString("en-AU", { style: "currency", currency: "AUD" }) })));
        cost.appendChild(el("p", "tow-check-text", f("cost_detail", { fuel: hi(r.used), price: n(r.price, 2) })));
      } else cost.appendChild(el("p", "tow-check-text", T.cost_empty));
      box.appendChild(cost);
    }
    var weight = el("div", "tow-check fuel-block");
    weight.id = "fuelWeight";
    weight.appendChild(el("h3", "", T.weight_title));
    weight.appendChild(el("p", "tow-check-text", f("weight_diesel", { low: n(down(r.diesel_low, 0), 0), high: n(up(r.diesel_high, 0), 0) })));
    weight.appendChild(el("p", "tow-check-text", T.weight_note));
    var link = el("a", "", T.towing_link);
    link.href = "#towing";
    weight.appendChild(link);
    box.appendChild(weight);
    box.appendChild(el("p", "tow-note", T.results_note));
    box.hidden = false;
    var h = $("fuelResultsTitle");
    h.focus({ preventScroll: true });
    h.scrollIntoView({ block: "start" });
  }
  function readSetups() {
    try {
      var raw = localStorage.getItem(cfg.storage_key);
      var list = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(list) || list.some(function (s) { return !s || typeof s !== "object" || typeof s.id !== "string"; })) return null;
      return list;
    } catch (e) { return null; }
  }
  function writeSetups(list) {
    try { localStorage.setItem(cfg.storage_key, JSON.stringify(list)); return true; }
    catch (e) { message(T.save_failed, true); return false; }
  }
  function refresh(selected) {
    var sel = $("fuelSaved"), old = selected === undefined ? sel.value : selected;
    var list = readSetups() || [];
    sel.textContent = "";
    var first = el("option", "", T.choose); first.value = ""; sel.appendChild(first);
    list.forEach(function (s) { var o = el("option", "", s.name); o.value = s.id; sel.appendChild(o); });
    sel.value = list.some(function (s) { return s.id === old; }) ? old : "";
  }
  function save() {
    var name = $("fuelName").value.trim();
    if (!name) {
      $("fuelSavedDetails").open = true;
      message(T.need_name); $("fuelName").focus(); return;
    }
    name = name.slice(0, cfg.max_name_chars);
    var r = validate();
    if (!r.ok) { message(r.errors, true); return; }
    var list = readSetups();
    if (!list) { message(T.save_failed, true); return; }
    var existing = list.filter(function (s) { return String(s.name).toLowerCase() === name.toLowerCase(); })[0];
    if (!existing && list.length >= cfg.max_setups) { message(f("saved_full", { max: cfg.max_setups }), true); return; }
    var id;
    if (existing) id = existing.id;
    else do { id = "fuel" + Date.now().toString(36) + Math.random().toString(36).slice(2, 9); }
      while (list.some(function (s) { return s.id === id; }));
    var v = values(), settings = {};
    Object.keys(cfg.fields).forEach(function (k) {
      var val = String(v[k] == null ? "" : v[k]);
      if (!C.active(k, v) && !C.valid(cfg.fields[k], val)) val = String(cfg.fields[k].default);
      settings[k] = val;
    });
    var rec = { id: id, name: name, saved_at: new Date().toISOString(), settings: settings, legs: v.legs };
    if (Object.keys(settings).some(function (k) { return settings[k].length > 100; }) ||
        rec.legs.some(function (l) { return Object.keys(l).some(function (k) { return String(l[k]).length > 100; }); })) {
      message(T.save_failed, true); return;
    }
    if (existing) list[list.indexOf(existing)] = rec; else list.push(rec);
    if (!writeSetups(list)) return;
    refresh(id);
    message(existing ? T.updated : T.saved);
  }
  function selected() {
    var id = $("fuelSaved").value;
    if (!id) { message(T.choose_first); $("fuelSaved").focus(); return null; }
    return (readSetups() || []).filter(function (s) { return s.id === id; })[0] || null;
  }
  function load() {
    var s = selected();
    if (!s) return;
    $("fuelName").value = s.name || "";
    markInvalid(false);
    fill(Object.assign({}, s.settings || {}, { legs: s.legs || [] }));
    lastInput = JSON.stringify(values());
    render();
  }
  function remove() {
    var s = selected();
    if (!s) return;
    var list = readSetups();
    if (!list) { message(T.save_failed, true); return; }
    if (!writeSetups(list.filter(function (x) { return x.id !== s.id; }))) return;
    refresh("");
    message(T.deleted);
    $("fuelSaved").focus();
  }
  function changed() {
    var current = JSON.stringify(values());
    update();
    if (current === lastInput) return;
    lastInput = current;
    markInvalid(false);
    if (!$("fuelResults").hidden) {
      $("fuelResults").hidden = true;
      message(T.stale);
    }
  }
  var lastInput = "";
  function resetHelper() {
    measured = null;
    $("fuelUse").hidden = true;
    $("fuelHelperMsg").textContent = "";
    ["litres", "km"].forEach(function (k) { $("fuel_helper_" + k).removeAttribute("aria-invalid"); });
  }
  function init() {
    T = cfg.text;
    var form = $("fuelForm");
    form.addEventListener("submit", function (e) { e.preventDefault(); render(); });
    form.addEventListener("input", changed);
    form.addEventListener("change", changed);
    $("fuelAdd").addEventListener("click", function () {
      if (rows().length >= cfg.max_items) { message(f("too_many", { max: cfg.max_items }), true); return; }
      var row = addRow(cfg.custom.legs);
      changed();
      $("fuelLegStatus").textContent = f("legs_announced", { name: cfg.custom.legs.name, action: T.added });
      row.querySelector('[data-fuel-col="name"]').focus();
    });
    $("fuel_legs").addEventListener("click", function (e) {
      var rm = e.target.closest("[data-fuel-remove]");
      if (!rm) return;
      var item = rm.closest(".sol-item"), next = item.nextElementSibling || item.previousElementSibling;
      var name = item.querySelector('[data-fuel-col="name"]').value.trim() || T.leg_name;
      item.remove();
      changed();
      $("fuelLegStatus").textContent = f("legs_announced", { name: name, action: T.removed });
      if (next) next.querySelector('[data-fuel-col="name"]').focus();
      else $("fuelAdd").focus();
    });
    $("fuelHelperForm").addEventListener("submit", function (e) {
      e.preventDefault();
      var r = C.measure(inputValue($("fuel_helper_litres")), inputValue($("fuel_helper_km")), cfg);
      ["litres", "km"].forEach(function (k) { mark($("fuel_helper_" + k), cfg.helper[k], !r.ok); });
      if (!r.ok && r.errors.indexOf(f("helper_range", { min: cfg.fields.consumption.min, max: cfg.fields.consumption.max })) >= 0) {
        ["litres", "km"].forEach(function (k) { $("fuel_helper_" + k).setAttribute("aria-invalid", "true"); });
      }
      measured = r.ok ? r.value : null;
      $("fuelUse").hidden = !r.ok;
      $("fuelHelperMsg").textContent = r.ok ? f("helper_result", { value: n(r.value, 2) }) : r.errors.join(" ");
    });
    $("fuelHelperForm").addEventListener("input", resetHelper);
    $("fuelUse").addEventListener("click", function () {
      if (measured === null) return;
      $("fuel_consumption").value = String(measured);
      changed();
      message(f("helper_used", { value: n(measured, 2) }));
      $("fuel_consumption").focus();
    });
    $("fuelSave").addEventListener("click", save);
    $("fuelLoad").addEventListener("click", load);
    $("fuelDelete").addEventListener("click", remove);
    $("fuelClear").addEventListener("click", function () {
      $("fuelName").value = "";
      fill(defaults());
      lastInput = JSON.stringify(values());
      ["litres", "km"].forEach(function (k) { $("fuel_helper_" + k).value = ""; });
      resetHelper();
      markInvalid(false);
      $("fuelResults").hidden = true;
      $("fuelResults").textContent = "";
      refresh("");
      message(null);
      $("fuelTitle").focus();
    });
    document.addEventListener("om:calculator-setups-restored", function () { refresh(); });
    document.addEventListener("om:fuel-shown", function () { refresh(); });
    window.addEventListener("storage", function (e) {
      if (e.key === cfg.storage_key || e.key === null) refresh();
    });
    lastInput = JSON.stringify(values());
    refresh();
    update();
    root.setAttribute("data-ready", "true");
  }
  fetch("/config/fuel.json", { cache: "no-store" })
    .then(function (r) { if (!r.ok) throw new Error("fuel config " + r.status); return r.json(); })
    .then(function (c) { cfg = c; if (C) init(); })
    .catch(function () {
      var m = $("fuelMsg");
      m.textContent = root.getAttribute("data-load-failed") || "";
      m.hidden = false;
    });
})();
