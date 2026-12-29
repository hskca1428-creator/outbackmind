/* NomadMate water, gas and food planner (#supplies). Fully offline, config-driven, no inline handlers. */
(function () {
  "use strict";
  var root = document.getElementById("view-supplies");
  if (!root) return;
  var cfg = null, T = null, seq = 0, towCfg = null, towPromise = null;
  var C = window.OMSupplies;
  function $(id) { return document.getElementById(id); }
  function f(key, values) { return C.format(T[key], values || {}); }
  function n(v, digits) {
    if (v === null || v === undefined || !isFinite(v)) return "";
    return Number(v).toLocaleString("en-AU", { maximumFractionDigits: digits === undefined ? 1 : digits });
  }
  function down(v, digits) { var p = Math.pow(10, digits); return Math.floor(v * p + 1e-8) / p; }
  function up(v, digits) { var p = Math.pow(10, digits); return Math.ceil(v * p - 1e-8) / p; }
  function duration(v) {
    var x = down(v, 1);
    if (v > 0 && x === 0) return T.days_less;
    return x === 1 ? T.days_one : f("days", { days: n(x) });
  }
  function amount(key, v, mode) {
    var digits = key === "gas" ? 2 : 1;
    var x = mode === "up" ? up(v, digits) : (mode === "down" ? down(v, digits) : v);
    if (v > 0 && x === 0) return f("small_amount", { unit: cfg.units[key] });
    return f("amount", { amount: n(x, digits), unit: cfg.units[key] });
  }
  function el(tag, cls, content) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (content !== undefined && content !== null) e.textContent = String(content);
    return e;
  }
  function message(msgs, focus) {
    var m = $("supMsg");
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
  function inputValue(input, text) {
    if (text) return input.value.trim();
    return input.validity && input.validity.badInput ? "invalid" : input.value;
  }
  function rows(kind) { return Array.prototype.slice.call($("sup_" + kind).querySelectorAll(".sol-item")); }
  function readItem(row) {
    var it = { preset: row.getAttribute("data-preset") || "custom" };
    row.querySelectorAll("[data-sup-col]").forEach(function (input) {
      var k = input.getAttribute("data-sup-col");
      it[k] = inputValue(input, k === "name");
    });
    return it;
  }
  function values() {
    var out = {};
    Object.keys(cfg.fields).forEach(function (k) {
      out[k] = inputValue($("sup_" + k), cfg.fields[k].type === "select");
    });
    Object.keys(cfg.lists).forEach(function (kind) { out[kind] = rows(kind).map(readItem); });
    return out;
  }
  function describe(row) {
    var name = row.querySelector('[data-sup-col="name"]').value.trim() || T.item_name;
    row.setAttribute("aria-label", name);
    row.querySelector("[data-sup-remove]").setAttribute("aria-label", f("remove_item", { name: name }));
  }
  function addRow(kind, it) {
    it = it || {};
    var row = $("sup_template_" + kind).content.firstElementChild.cloneNode(true);
    var prefix = "supRow" + (++seq);
    row.querySelectorAll("[data-sup-col]").forEach(function (input) {
      var k = input.getAttribute("data-sup-col");
      var label = row.querySelector('label[for="' + input.id + '"]');
      input.id = prefix + "_" + k;
      if (label) label.htmlFor = input.id;
      input.removeAttribute("aria-describedby");
      input.value = it[k] === undefined || it[k] === null ? "" : String(it[k]);
    });
    var presetId = it.preset || it.id || "custom";
    row.setAttribute("data-preset", presetId);
    var preset = cfg[kind].filter(function (a) { return a.id === presetId; })[0];
    row.querySelector(".sup-item-hint").textContent = preset ? (preset.hint || "") : (cfg.custom[kind].hint || "");
    describe(row);
    $("sup_" + kind).appendChild(row);
    return row;
  }
  function setRows(kind, items) {
    $("sup_" + kind).textContent = "";
    (Array.isArray(items) ? items : []).slice(0, cfg.max_items).forEach(function (it) { addRow(kind, it); });
  }
  function defaults() {
    var d = {};
    Object.keys(cfg.fields).forEach(function (k) { d[k] = cfg.fields[k].default; });
    Object.keys(cfg.lists).forEach(function (kind) {
      d[kind] = cfg.starter[kind].map(function (id) {
        return cfg[kind].filter(function (a) { return a.id === id; })[0];
      }).filter(Boolean);
    });
    return d;
  }
  function loadTowingConfig() {
    if (towCfg) return Promise.resolve(towCfg);
    if (!towPromise) {
      towPromise = fetch(cfg.towing_config, { cache: "no-store" })
        .then(function (r) { if (!r.ok) throw new Error("towing config"); return r.json(); })
        .then(function (c) { towCfg = c; return c; })
        .catch(function () { towPromise = null; return null; });
    }
    return towPromise;
  }
  // Read only: the supplies planner never writes to the Towing calculator's storage.
  function towingSetups() {
    try {
      var key = towCfg ? towCfg.storage_key : cfg.towing_storage_key;
      var list = JSON.parse(localStorage.getItem(key) || "[]");
      return Array.isArray(list) ? list.filter(function (s) { return s && typeof s === "object" && typeof s.id === "string"; }) : [];
    } catch (e) { return []; }
  }
  function refreshTowing(selected) {
    var sel = $("sup_towing_id"), old = selected === undefined ? sel.value : String(selected || "");
    var list = towingSetups();
    sel.textContent = "";
    Object.keys(cfg.fields.towing_id.options).forEach(function (k) {
      var o = el("option", "", cfg.fields.towing_id.options[k]); o.value = k; sel.appendChild(o);
    });
    list.forEach(function (s) {
      var o = el("option", "", s.name || s.id); o.value = s.id; sel.appendChild(o);
    });
    if (old && !list.some(function (s) { return s.id === old; })) {
      var missing = el("option", "", T.towing_unavailable); missing.value = old; sel.appendChild(missing);
    }
    sel.value = old;
  }
  function towingPayload(v) {
    var none = { available: false, amount: null };
    if (!towCfg || !window.OMTowing || !v.towing_id) return none;
    var s = towingSetups().filter(function (x) { return x.id === v.towing_id; })[0];
    if (!s) return none;
    try {
      var r = window.OMTowing.calculate(s.fields || s, towCfg);
      var a = r.ok && r.payload ? (v.towing_part === "vehicle" ? r.payload.vehicle_hitched : r.payload.van) : null;
      if (typeof a !== "number" || !isFinite(a)) return none;
      return { available: true, amount: a, name: s.name || s.id };
    } catch (e) { return none; }
  }
  function update() {
    var v = values();
    root.querySelectorAll("[data-sup-wrap]").forEach(function (w) {
      w.hidden = !C.active(w.getAttribute("data-sup-wrap"), v);
    });
    $("supGas").hidden = v.use_gas !== "yes";
    Object.keys(cfg.lists).forEach(function (kind) { rows(kind).forEach(describe); });
    var info = $("supTowingInfo");
    info.hidden = v.payload_source !== "towing";
    if (!info.hidden) {
      var t = towingPayload(v);
      var text = t.available ? f("towing_info", { amount: n(t.amount), part: cfg.fields.towing_part.options[v.towing_part] }) :
        (!towingSetups().length ? T.towing_none : (v.towing_id ? T.payload_missing : ""));
      if (info.textContent !== text) info.textContent = text;
    }
  }
  function fill(data) {
    var base = defaults();
    data = data || base;
    Object.keys(cfg.fields).forEach(function (k) {
      var v = Object.prototype.hasOwnProperty.call(data, k) && data[k] !== null && data[k] !== undefined ? data[k] : base[k];
      if (k === "towing_id") refreshTowing(v);
      else $("sup_" + k).value = String(v);
    });
    Object.keys(cfg.lists).forEach(function (kind) {
      var items = data[kind];
      if (items === undefined && kind === "bottles") items = [];
      setRows(kind, items === undefined ? base[kind] : items);
    });
    $("supSection_waste").open = $("sup_use_waste").value === "yes";
    update();
  }
  function markInvalid(errors) {
    root.querySelectorAll("[aria-invalid]").forEach(function (x) { x.removeAttribute("aria-invalid"); });
    if (!errors) return;
    var v = values();
    function mark(input, def) {
      var value = inputValue(input, false), bad = false;
      if (def.type === "select") bad = false;
      else if (!(def.optional && value === "")) {
        var x = C.number(value);
        bad = !isFinite(x) || x < def.min || x > def.max || (def.whole && Math.floor(x) !== x);
      }
      if (bad) input.setAttribute("aria-invalid", "true");
    }
    Object.keys(cfg.fields).forEach(function (k) { if (C.active(k, v)) mark($("sup_" + k), cfg.fields[k]); });
    if (v.use_gas === "yes") Object.keys(cfg.lists).forEach(function (kind) {
      rows(kind).forEach(function (row) {
        row.querySelectorAll("[data-sup-col]").forEach(function (input) {
          var k = input.getAttribute("data-sup-col");
          if (k === "name") { if (!input.value.trim()) input.setAttribute("aria-invalid", "true"); }
          else mark(input, cfg.columns[k]);
        });
      });
    });
    var first = root.querySelector("[aria-invalid=true]");
    if (first) {
      var det = first.closest("details");
      if (det) det.open = true;
    }
  }
  function validate() {
    var v = values(), r = C.calculate(v, cfg, towingPayload(v));
    markInvalid(!r.ok);
    return r;
  }
  function card(list, title, value, details, status, id) {
    var li = el("li", "tow-check" + (status ? " is-" + status : ""));
    if (id) li.id = id;
    li.appendChild(el("h3", "", title));
    if (value !== null && value !== undefined) li.appendChild(el("p", "sol-value", value));
    details.forEach(function (d) { if (d) li.appendChild(el("p", "tow-check-text", d)); });
    list.appendChild(li);
  }
  function joined(keys) { return keys.map(function (k) { return T[k]; }).join(T.join); }
  var lastTowing = null;
  function render() {
    var r = validate(), box = $("supResults"), v = values();
    box.textContent = ""; box.hidden = true;
    if (!r.ok) { message(r.errors, true); return; }
    message(null);
    lastTowing = v.payload_source === "towing" ? JSON.stringify(towingPayload(v)) : null;
    var summary = el("div", "tow-overall is-" + (r.covered ? "pass" : "over"));
    summary.id = "supSummary";
    var title;
    if (r.first.length) title = f("first", { items: joined(r.first), verb: r.first.length === 1 ? T.first_action : T.first_actions });
    else title = T.no_first;
    summary.appendChild(el("h3", "", title));
    if (r.first.length) {
      summary.appendChild(el("p", "", f("first_detail", { duration: duration(r.first_days) })));
      var usable = Object.keys(r.supplies).filter(function (k) {
        return r.supplies[k].enabled && r.supplies[k].reserve_after_days !== null;
      }).map(function (k) { return r.supplies[k].reserve_after_days; });
      if (usable.length) summary.appendChild(el("p", "", f("reserve_first", { duration: duration(Math.min.apply(null, usable)) })));
    }
    summary.appendChild(el("p", "", f(r.covered ? "covered" : "not_covered", { days: n(r.trip_days) })));
    summary.appendChild(el("p", "", f("plan_days", { trip: n(r.trip_days), reserve: n(r.reserve_days) })));
    box.appendChild(summary);
    if (r.low_water) box.appendChild(el("p", "tow-note", f("low_water", { amount: n(r.water_baseline) })));
    if (r.conditions === "hot") box.appendChild(el("p", "tow-note", T.hot_note));

    var list = el("ul", "tow-checks sup-results");
    Object.keys(r.supplies).forEach(function (k) {
      var s = r.supplies[k];
      if (!s.enabled) { card(list, T[k], T.unlimited, [T.gas_off], "skipped", "supResult_" + k); return; }
      var details = [];
      var diff = k === "food" ? s.food_day_difference : s.difference;
      if (k === "food") {
        details.push(f("food_detail", { carried: n(s.empty_days), needed: n(r.total_days) }));
        details.push(f("food_weight", { amount: n(s.carried, 1) }));
      } else {
        details.push(f("supply_detail", { carried: amount(k, s.carried), daily: amount(k, s.daily), needed: amount(k, s.needed, "up") }));
      }
      if (s.empty_days === null) details.push(T.gas_unused);
      if (s.status === "pass") details.push(f("enough", { amount: amount(k, Math.max(0, diff), "down") }));
      else details.push(f("short", { amount: amount(k, -diff, "up") }));
      card(list, T[k], s.empty_days === null ? T.unlimited : duration(s.empty_days), details, s.status, "supResult_" + k);
    });
    box.appendChild(list);

    if (r.waste.length) {
      box.appendChild(el("h3", "sol-subhead", T.waste_title));
      var wl = el("ul", "tow-checks");
      r.waste.forEach(function (w) {
        var val = w.space === 0 ? T.waste_full : (w.full_days === null ? T.waste_unlimited : f("waste_days", { days: duration(w.full_days) }));
        card(wl, T[w.key], val, [f("waste_detail", { space: n(w.space) }), w.status === "over" ? T.waste_near : ""], w.status, "supResult_" + w.key);
      });
      box.appendChild(wl);
    }
    var w = r.weight, weights = el("ul", "tow-checks sup-results");
    weights.className += " sup-weights";
    card(weights, T.weight_title, f("kg", { amount: n(w.total, 1) }), [
      f("weight_detail", { water: n(w.water), gas: n(w.gas, 2), tare: n(w.tare, 2), food: n(w.food, 2), other: n(w.other, 2) }),
      r.waste.length ? f("waste_weight", { amount: n(w.waste) }) : "",
      r.waste.length ? T.waste_note : "",
      f("planned_weight", { amount: n(up(w.planned, 1)) })
    ], "", "supWeight");
    if (r.payload) {
      var p = r.payload, pd = [], pv = null, ps = "near";
      if (p.status === "missing") pd.push(T.payload_missing);
      else {
        pd.push(v.payload_source === "towing" ?
          f("payload_from", { name: towingPayload(v).name, part: cfg.fields.towing_part.options[v.towing_part] }) : T.payload_manual_from);
        pd.push(f("payload_before", { amount: n(p.available) }));
        if (p.status === "pass" || p.status === "over") {
          pd.push(p.included ? T.payload_included : f("payload_excluded", { amount: n(p.share) }));
          pv = p.status === "over" ? f("payload_over", { amount: n(up(-p.remaining, 1)) }) : f("payload_left", { amount: n(down(p.remaining, 1)) });
          ps = p.status;
        } else if (p.status === "unsure") {
          pd.push(f("payload_unsure", { before: n(p.if_excluded), after: n(p.available) }));
        } else pd.push(T.payload_choose);
        if (v.payload_source === "towing" && v.towing_part === "vehicle") pd.push(T.vehicle_note);
      }
      card(weights, T.payload_title, pv, pd, ps, "supPayload");
    }
    box.appendChild(weights);
    if (!r.payload) box.appendChild(el("p", "tow-check-text", T.no_payload));
    box.appendChild(el("p", "tow-note", T.weight_note));
    box.appendChild(el("p", "tow-note", T.results_note));
    box.hidden = false;
    var h = $("supResultsTitle");
    h.focus({ preventScroll: true });
    h.scrollIntoView({ block: "start" });
  }
  function workOut() {
    if ($("sup_payload_source").value === "towing" && !towCfg) {
      loadTowingConfig().then(function () { refreshTowing(); update(); render(); });
    } else render();
  }

  // A damaged store must not be silently overwritten by a new save.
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
    var sel = $("supSaved"), old = selected === undefined ? sel.value : selected;
    var list = readSetups() || [];
    sel.textContent = "";
    var first = el("option", "", T.choose); first.value = ""; sel.appendChild(first);
    list.forEach(function (s) { var o = el("option", "", s.name); o.value = s.id; sel.appendChild(o); });
    sel.value = list.some(function (s) { return s.id === old; }) ? old : "";
    refreshTowing();
    update();
    if (lastTowing !== null && !$("supResults").hidden) {
      var v = values();
      if (v.payload_source === "towing" && JSON.stringify(towingPayload(v)) !== lastTowing) {
        $("supResults").hidden = true;
        message(T.stale);
      }
    }
  }
  function save() {
    var name = $("supName").value.trim();
    if (!name) {
      $("supSavedDetails").open = true;
      message(T.need_name); $("supName").focus(); return;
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
    else do { id = "sup" + Date.now().toString(36) + Math.random().toString(36).slice(2, 9); }
      while (list.some(function (s) { return s.id === id; }));
    var v = values(), settings = {};
    function savedValue(val) {
      // Hidden, inactive entries may be invalid; store them as blank rather than losing the whole setup.
      return String(val == null ? "" : val).slice(0, 100);
    }
    Object.keys(cfg.fields).forEach(function (k) {
      var val = v[k];
      if (!C.active(k, v) && val === "invalid") val = "";
      settings[k] = savedValue(val);
    });
    var rec = { id: id, name: name, saved_at: new Date().toISOString(), settings: settings };
    Object.keys(cfg.lists).forEach(function (kind) {
      rec[kind] = v[kind].map(function (it) {
        var out = { preset: it.preset };
        out.name = it.name || cfg.custom[kind].name;
        cfg.lists[kind].forEach(function (k) { out[k] = savedValue(it[k]); });
        return out;
      });
    });
    if (existing) list[list.indexOf(existing)] = rec; else list.push(rec);
    if (!writeSetups(list)) return;
    refresh(id);
    message(T.saved);
  }
  function selected() {
    var id = $("supSaved").value;
    if (!id) { message(T.choose_first); $("supSaved").focus(); return null; }
    return (readSetups() || []).filter(function (s) { return s.id === id; })[0] || null;
  }
  function load() {
    var s = selected();
    if (!s) return;
    var data = Object.assign({}, s.settings || {}, { bottles: s.bottles || [], appliances: s.appliances || [] });
    $("supName").value = s.name || "";
    markInvalid(false);
    fill(data);
    $("supResults").hidden = true;
    workOut();
  }
  function remove() {
    var s = selected();
    if (!s) return;
    var list = readSetups();
    if (!list) { message(T.save_failed, true); return; }
    if (!writeSetups(list.filter(function (x) { return x.id !== s.id; }))) return;
    refresh("");
    message(T.deleted);
    $("supSaved").focus();
  }
  function changed(note) {
    markInvalid(false);
    update();
    if (!$("supResults").hidden) {
      $("supResults").hidden = true;
      message(note || T.stale);
    } else if (note) message(note);
  }
  function init() {
    T = cfg.text;
    var form = $("supForm");
    form.addEventListener("submit", function (e) { e.preventDefault(); workOut(); });
    var previous = {};
    function track(t) {
      if (t && ["payload_source", "towing_id", "towing_part", "conditions", "water_plan"].indexOf(t.getAttribute("data-sup-field")) >= 0) {
        var k = t.getAttribute("data-sup-field");
        if (!Object.prototype.hasOwnProperty.call(previous, k)) previous[k] = t.value;
      }
    }
    form.addEventListener("focusin", function (e) {
      var k = e.target.getAttribute && e.target.getAttribute("data-sup-field");
      if (k) previous[k] = e.target.value;
    });
    // Keep a snapshot independent of which browser events fire, so input and change together only act once.
    var snapshot = values();
    function onChange(e) {
      var t = e.target;
      if (!t.hasAttribute("data-sup-field") && !t.hasAttribute("data-sup-col")) return;
      var note = null;
      var now = values();
      if (now.conditions !== snapshot.conditions || now.water_plan !== snapshot.water_plan) {
        var plan = cfg.water_plans[now.water_plan];
        if (plan) {
          $("sup_water_per_person").value = String(plan[now.conditions]);
          if (now.water_plan !== snapshot.water_plan) $("sup_extra_water").value = String(plan.extra);
          note = T.condition_changed;
        }
      }
      if (now.payload_source !== snapshot.payload_source || now.towing_id !== snapshot.towing_id || now.towing_part !== snapshot.towing_part) {
        if (now.payload_includes !== "") {
          $("sup_payload_includes").value = "";
          note = T.payload_reset;
        }
        if (now.payload_source === "towing") {
          refreshTowing();
          loadTowingConfig().then(function () { refreshTowing(); update(); });
        }
      }
      if (now.payload_source === "manual" && now.payload_manual !== snapshot.payload_manual && now.payload_includes !== "") {
        // A typed manual figure is a new payload. Ask again rather than reusing the previous answer.
        $("sup_payload_includes").value = "";
        note = T.payload_reset;
      }
      snapshot = values();
      var current = JSON.stringify(snapshot);
      if (current !== lastInput) {
        lastInput = current;
        changed(note);
      }
    }
    var lastInput = JSON.stringify(snapshot);
    form.addEventListener("input", onChange);
    form.addEventListener("change", onChange);
    root.addEventListener("click", function (e) {
      var add = e.target.closest("[data-sup-add], [data-sup-custom]");
      if (add) {
        var custom = add.hasAttribute("data-sup-custom");
        var kind = add.getAttribute(custom ? "data-sup-custom" : "data-sup-add");
        if (rows(kind).length >= cfg.max_items) { message(f("too_many", { max: cfg.max_items }), true); return; }
        var it = custom ? Object.assign({}, cfg.custom[kind], { preset: "custom" }) :
          cfg[kind].filter(function (a) { return a.id === $("sup_pick_" + kind).value; })[0];
        if (!it) return;
        var row = addRow(kind, it);
        sync();
        changed();
        row.querySelector(custom ? '[data-sup-col="name"]' : '[data-sup-col="' + cfg.lists[kind][0] + '"]').focus();
        return;
      }
      var rm = e.target.closest("[data-sup-remove]");
      if (rm) {
        var item = rm.closest(".sol-item"), parent = item.parentElement;
        var next = item.nextElementSibling || item.previousElementSibling;
        item.remove();
        sync(); changed();
        if (next) next.querySelector('[data-sup-col="name"]').focus();
        else $("sup_pick_" + parent.id.replace("sup_", "")).focus();
      }
    });
    function sync() { snapshot = values(); lastInput = JSON.stringify(snapshot); }
    var originalFill = fill;
    fill = function (data) { originalFill(data); sync(); };
    $("supSave").addEventListener("click", save);
    $("supLoad").addEventListener("click", load);
    $("supDelete").addEventListener("click", remove);
    $("supClear").addEventListener("click", function () {
      $("supName").value = "";
      fill(defaults());
      markInvalid(false);
      $("supResults").hidden = true;
      $("supResults").textContent = "";
      refresh("");
      message(null);
      $("suppliesTitle").focus();
    });
    document.addEventListener("om:calculator-setups-restored", function () { refresh(); });
    function shown() {
      refresh();
      if ($("sup_payload_source").value === "towing") loadTowingConfig().then(function () { refresh(); });
    }
    document.addEventListener("om:supplies-shown", shown);
    window.addEventListener("storage", function (e) {
      if (e.key === cfg.storage_key || e.key === cfg.towing_storage_key || e.key === null) refresh();
    });
    refresh();
    shown();
    root.setAttribute("data-ready", "true");
  }
  fetch("/config/supplies.json", { cache: "no-store" })
    .then(function (r) { if (!r.ok) throw new Error("supplies config " + r.status); return r.json(); })
    .then(function (c) { cfg = c; window.OMSuppliesConfig = c; if (C) init(); })
    .catch(function () {
      var m = $("supMsg");
      m.textContent = root.getAttribute("data-load-failed") || "";
      m.hidden = false;
    });
})();
