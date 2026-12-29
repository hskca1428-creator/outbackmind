/* NomadMate Solar screen (#solar). Fully offline, config-driven, no inline handlers. */
(function () {
  "use strict";
  var root = document.getElementById("view-solar");
  if (!root) return;
  var cfg = null, T = null, seq = 0, calculatedValues = null;
  var C = window.OMSolar;
  function $(id) { return document.getElementById(id); }
  function f(key, values) { return C.format(T[key], values || {}); }
  var SETTINGS = {
    battery_type: "solBatteryType", days: "solDays", region: "solRegion", season: "solSeason",
    custom_sun: "solCustomSun", inverter: "solInverter", system_loss: "solLoss", heat_loss: "solHeat",
    existing_battery: "solExistingBattery", existing_solar: "solExistingSolar", charge: "solCharge"
  };
  function n(v, digits) {
    if (v === null || v === undefined || !isFinite(v)) return "";
    return Number(v).toLocaleString("en-AU", { maximumFractionDigits: digits === undefined ? 1 : digits });
  }
  function el(tag, cls, content) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (content !== undefined && content !== null) e.textContent = String(content);
    return e;
  }
  function message(msgs, focus) {
    var m = $("solMsg");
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
  function rows() { return Array.prototype.slice.call($("solItems").querySelectorAll(".sol-item")); }
  function readItem(row) {
    var it = { preset: row.getAttribute("data-preset") || "custom", medical: row.getAttribute("data-medical") === "true" };
    row.querySelectorAll("[data-solar-field]").forEach(function (input) {
      var k = input.getAttribute("data-solar-field");
      it[k] = k === "name" ? input.value.trim() : input.value;
      if (k !== "name" && input.validity && input.validity.badInput) it[k] = "invalid";
    });
    return it;
  }
  function values() {
    var out = { items: rows().map(readItem) };
    Object.keys(SETTINGS).forEach(function (k) {
      var input = $(SETTINGS[k]);
      out[k] = input.validity && input.validity.badInput ? "invalid" : input.value;
    });
    if (out.region !== "custom") out.custom_sun = "";
    return out;
  }
  function describe(row) {
    var name = row.querySelector('[data-solar-field="name"]').value.trim();
    row.setAttribute("aria-label", name || T.item_name);
    row.querySelector("[data-solar-remove]").setAttribute("aria-label", f("remove_item", { name: name || T.item_name }));
  }
  function setRows(items) {
    var list = $("solItems");
    list.textContent = "";
    items.forEach(function (it) { addRow(it); });
    update();
  }
  function addRow(it) {
    var row = $("solTemplate").content.firstElementChild.cloneNode(true);
    var prefix = "solRow" + (++seq);
    row.querySelectorAll("[data-solar-field]").forEach(function (input) {
      var k = input.getAttribute("data-solar-field");
      var label = row.querySelector('label[for="' + input.id + '"]');
      input.id = prefix + "_" + k;
      if (label) label.htmlFor = input.id;
    });
    row.setAttribute("data-preset", it.preset || it.id || "custom");
    row.setAttribute("data-medical", it.medical ? "true" : "false");
    row.querySelectorAll("[data-solar-field]").forEach(function (input) {
      var k = input.getAttribute("data-solar-field");
      input.value = it[k] === undefined || it[k] === null ? "" : String(it[k]);
    });
    var preset = cfg.appliances.filter(function (a) { return a.id === row.getAttribute("data-preset"); })[0];
    row.querySelector(".sol-item-hint").textContent = preset ? preset.hint : cfg.custom.hint;
    describe(row);
    $("solItems").appendChild(row);
    return row;
  }
  function starter() {
    return cfg.defaults.starter_items.map(function (id) {
      return cfg.appliances.filter(function (a) { return a.id === id; })[0];
    }).filter(Boolean);
  }
  function defaults() {
    var d = cfg.defaults;
    return {
      battery_type: d.battery_type, days: d.days, region: d.region, season: d.season, custom_sun: "",
      inverter: d.inverter_percent, system_loss: d.system_loss_percent, heat_loss: d.heat_loss_percent,
      existing_battery: "", existing_solar: "", charge: ""
    };
  }
  function fill(data, items) {
    var base = defaults();
    Object.keys(SETTINGS).forEach(function (k) {
      var v = data && Object.prototype.hasOwnProperty.call(data, k) && data[k] !== null && data[k] !== undefined ? data[k] : base[k];
      $(SETTINGS[k]).value = String(v);
    });
    var d = defaults();
    if (["inverter", "system_loss", "heat_loss"].some(function (k) { return $(SETTINGS[k]).value !== String(d[k]); })) $("solLossDetails").open = true;
    $("solExistingDetails").open = !!($("solExistingBattery").value || $("solExistingSolar").value || $("solCharge").value);
    setRows(items);
  }
  function updateSun() {
    var v = values(), custom = v.region === "custom";
    $("solCustomSunWrap").hidden = !custom;
    var s = C.sunlight(v, cfg), out = "";
    if (s && isFinite(s.sun)) {
      out = custom ? f("sun_custom", { sun: n(s.sun, 2) }) :
        f(/^m[0-9]+$/.test(v.season) ? "sun_month" : "sun_info", { place: s.place, period: s.period, sun: n(s.sun, 2), low: n(s.low, 2), high: n(s.high, 2) });
    }
    if ($("solSunInfo").textContent !== out) $("solSunInfo").textContent = out;
  }
  function update() {
    var list = rows();
    $("solEmpty").hidden = list.length > 0;
    list.forEach(function (row) {
      var it = readItem(row), inv = C.number($("solInverter").value);
      var q = C.number(it.qty), w = C.number(it.watts), h = C.number(it.hours), d = C.number(it.duty);
      var wh = q * w * h * d / 100;
      if (it.supply === "ac") wh = inv > 0 ? wh / (inv / 100) : NaN;
      var energy = row.querySelector(".sol-item-energy");
      describe(row);
      energy.textContent = isFinite(wh) ? f(it.supply === "ac" ? "item_energy_ac" : "item_energy", { wh: n(wh, 1) }) : "";
    });
    updateSun();
  }
  function card(list, title, value, details, status, id) {
    var li = el("li", "tow-check" + (status ? " is-" + status : ""));
    if (id) li.id = id;
    var h = el("h3", "", title);
    li.appendChild(h);
    if (value !== null && value !== undefined) li.appendChild(el("p", "sol-value", value));
    details.forEach(function (d) { if (d) li.appendChild(el("p", "tow-check-text", d)); });
    list.appendChild(li);
    return li;
  }
  function markInvalid(errors) {
    root.querySelectorAll("[aria-invalid]").forEach(function (x) { x.removeAttribute("aria-invalid"); });
    if (!errors) return;
    root.querySelectorAll("#solForm input[type=number]").forEach(function (x) {
      if (x.id === "solCustomSun" && $("solRegion").value !== "custom") return;
      var optional = ["solExistingBattery", "solExistingSolar", "solCharge"].indexOf(x.id) >= 0;
      if (optional && x.value === "" && !x.validity.badInput) return;
      var v = C.number(x.value);
      if (!isFinite(v) || v < Number(x.min) || v > Number(x.max)) x.setAttribute("aria-invalid", "true");
    });
    root.querySelectorAll('[data-solar-field="name"]').forEach(function (x) {
      if (!x.value.trim()) x.setAttribute("aria-invalid", "true");
    });
    var invalid = root.querySelector("[aria-invalid=true]");
    if (invalid) {
      var det = invalid.closest("details");
      if (det) det.open = true;
    }
  }
  function validate() {
    var r = C.calculate(values(), cfg);
    markInvalid(!r.ok);
    return r;
  }
  function workOut() {
    var r = validate(), box = $("solResults");
    calculatedValues = JSON.stringify(values());
    box.textContent = "";
    box.hidden = true;
    if (!r.ok) { message(r.errors, true); return; }
    message(null);
    var chosen = r.batteries[r.battery_type];
    if (r.daily_wh === 0) box.appendChild(el("p", "tow-note", T.zero_use));
    if (r.medical) {
      var med = el("p", "tow-overall is-near", T.medical);
      med.id = "solMedical";
      box.appendChild(med);
    }
    var list = el("ul", "tow-checks sol-summary");
    card(list, T.daily_title, f("daily", { wh: n(r.daily_wh) }), [f("daily_detail", { ah: n(r.daily_ah) })], "", "solDaily");
    function batteryCard(k) {
      var b = r.batteries[k];
      card(list, f("battery_title", { type: b.label }), f("battery", { ah: n(b.ah, 0) }),
        [f("battery_detail", { days: n(r.days, 1), usable: n(b.usable_percent) }),
         f("solar_for_type", { w: n(b.solar_w, 0) })], "", "solBattery_" + k);
    }
    card(list, T.solar_title, f("solar", { w: n(chosen.solar_w, 0) }),
      [f("solar_detail", { type: chosen.label })], "", "solPanels");
    batteryCard(r.battery_type);
    Object.keys(r.batteries).forEach(function (k) { if (k !== r.battery_type) batteryCard(k); });
    box.appendChild(list);
    box.appendChild(el("p", "tow-check-text sol-gap", $("solSunInfo").textContent));

    if (r.existing.battery || r.existing.solar) {
      box.appendChild(el("h3", "sol-subhead", f("existing_results")));
      box.lastChild.textContent += " (" + chosen.label + ")";
      var ex = el("ul", "tow-checks");
      if (r.existing.solar) {
        var s = r.existing.solar;
        var diff = s.status === "pass" ? f("surplus", { amount: n(s.balance_wh) }) : f("deficit", { amount: n(-s.balance_wh) });
        var sd = [f("existing_solar_detail", { gen: n(s.generated_wh), use: n(r.daily_wh), diff: diff })];
        if (r.existing.deficit_days !== undefined) sd.push(f("deficit_days", { days: n(r.existing.deficit_days) }));
        card(ex, s.status === "pass" ? T.existing_solar_pass : T.existing_solar_over, null, sd, s.status, "solExistingSolarResult");
      }
      if (r.existing.battery) {
        var b = r.existing.battery;
        var detail = b.no_sun_days === null ? T.zero_use :
          f("existing_battery_detail", { charge: n(b.charge), usable: n(b.usable_wh), days: n(b.no_sun_days), hours: n(b.no_sun_days * 24) });
        card(ex, b.status === "pass" ? T.existing_battery_pass : T.existing_battery_over, null, [detail], b.status, "solExistingBatteryResult");
      }
      box.appendChild(ex);
    }
    var breakdown = el("details", "sol-details");
    breakdown.appendChild(el("summary", "", T.breakdown_title));
    var ul = el("ul");
    r.loads.forEach(function (l) { ul.appendChild(el("li", "", f("breakdown", { name: l.name, wh: n(l.wh) }))); });
    breakdown.appendChild(ul);
    box.appendChild(breakdown);
    box.appendChild(el("p", "tow-note", T.results_note));
    box.hidden = false;
    var h = $("solResultsTitle");
    h.focus({ preventScroll: true });
    h.scrollIntoView({ block: "start" });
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
    try {
      localStorage.setItem(cfg.storage_key, JSON.stringify(list));
      return true;
    } catch (e) { message(T.save_failed, true); return false; }
  }
  function refresh(selected) {
    var sel = $("solSaved"), old = selected === undefined ? sel.value : selected;
    var list = readSetups() || [];
    sel.textContent = "";
    var first = el("option", "", T.choose); first.value = ""; sel.appendChild(first);
    list.forEach(function (s) {
      var o = el("option", "", s.name); o.value = s.id; sel.appendChild(o);
    });
    sel.value = list.some(function (s) { return s.id === old; }) ? old : "";
  }
  function newId(list) {
    var id;
    do { id = "sol" + Date.now().toString(36) + Math.random().toString(36).slice(2, 9); }
    while (list.some(function (s) { return s.id === id; }));
    return id;
  }
  function save() {
    var name = $("solName").value.trim();
    if (!name) { message(T.need_name); $("solName").focus(); return; }
    name = name.slice(0, cfg.max_name_chars);
    var v = values(), r = validate();
    if (!r.ok) { message(r.errors, true); return; }
    var list = readSetups();
    if (!list) { message(T.save_failed, true); return; }
    var existing = list.filter(function (s) { return String(s.name).toLowerCase() === name.toLowerCase(); })[0];
    if (!existing && list.length >= cfg.max_setups) { message(f("saved_full", { max: cfg.max_setups }), true); return; }
    var id = existing ? existing.id : newId(list);
    var items = v.items;
    delete v.items;
    var rec = { id: id, name: name, saved_at: new Date().toISOString(), settings: v, items: items };
    if (existing) list[list.indexOf(existing)] = rec; else list.push(rec);
    if (!writeSetups(list)) return;
    refresh(id);
    message(T.saved);
  }
  function selected() {
    var id = $("solSaved").value;
    if (!id) { message(T.choose_first); $("solSaved").focus(); return null; }
    return (readSetups() || []).filter(function (s) { return s.id === id; })[0] || null;
  }
  function load() {
    var s = selected();
    if (!s) return;
    var data = Object.assign({}, s.settings || {});
    // Accept a setting only if it is still offered. Otherwise keep the default and tell the user.
    var missing = false;
    [["battery_type", cfg.batteries], ["region", cfg.regions], ["season", null]].forEach(function (pair) {
      var k = pair[0], v = data[k], ok;
      if (k === "season") ok = Object.prototype.hasOwnProperty.call(cfg.seasons, v) || /^m(0|[1-9]|1[01])$/.test(String(v));
      else ok = (k === "region" && v === "custom") || Object.prototype.hasOwnProperty.call(pair[1], v);
      if (!ok) { data[k] = defaults()[k]; missing = true; }
    });
    $("solName").value = s.name || "";
    fill(data, Array.isArray(s.items) ? s.items : []);
    $("solResults").hidden = true;
    if (missing) { markInvalid(false); message(T.changed_options, true); return; }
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
    $("solSaved").focus();
  }
  function changed() {
    markInvalid(false);
    update();
    if (!$("solResults").hidden) {
      $("solResults").hidden = true;
      message(T.stale);
    }
  }
  function add(custom) {
    if (rows().length >= cfg.max_items) { message(f("too_many_items", { max: cfg.max_items }), true); return; }
    var it = custom ? Object.assign({}, cfg.custom, { preset: "custom", medical: false }) :
      cfg.appliances.filter(function (a) { return a.id === $("solPreset").value; })[0];
    if (!it) return;
    var row = addRow(it);
    changed();
    var target = row.querySelector(custom ? '[data-solar-field="name"]' : '[data-solar-field="qty"]');
    target.focus();
  }
  function init() {
    T = cfg.text;
    rows().forEach(function (row) { describe(row); });
    update();
    refresh();
    var form = $("solForm");
    form.addEventListener("submit", function (e) { e.preventDefault(); workOut(); });
    form.addEventListener("change", function (e) {
      if (e.target.id === "solRegion") updateSun();
    });
    form.addEventListener("change", function (e) {
      if (e.target.tagName !== "SELECT" || e.target.id === "solSaved" || e.target.id === "solPreset") return;
      if (!$("solResults").hidden && JSON.stringify(values()) !== calculatedValues) changed();
    });
    form.addEventListener("input", function (e) {
      if (e.target.id === "solName" || e.target.id === "solSaved" || e.target.id === "solPreset") return;
      changed();
    });
    $("solAdd").addEventListener("click", function () { add(false); });
    $("solCustom").addEventListener("click", function () { add(true); });
    $("solItems").addEventListener("click", function (e) {
      var b = e.target.closest("[data-solar-remove]");
      if (!b) return;
      var row = b.closest(".sol-item"), next = row.nextElementSibling || row.previousElementSibling;
      row.remove();
      changed();
      if (next) next.querySelector('[data-solar-field="name"]').focus();
      else $("solPreset").focus();
    });
    $("solSave").addEventListener("click", save);
    $("solLoad").addEventListener("click", load);
    $("solDelete").addEventListener("click", remove);
    $("solClear").addEventListener("click", function () {
      $("solName").value = "";
      $("solLossDetails").open = false;
      fill(defaults(), starter());
      markInvalid(false);
      $("solResults").hidden = true;
      $("solResults").textContent = "";
      refresh("");
      message(null);
      $("solarTitle").focus();
    });
    document.addEventListener("om:calculator-setups-restored", function () { refresh(); });
    document.addEventListener("om:solar-shown", function () { refresh(); });
    window.addEventListener("storage", function (e) { if (e.key === cfg.storage_key || e.key === null) refresh(); });
    root.setAttribute("data-ready", "true");
  }
  fetch("/config/solar.json", { cache: "no-store" })
    .then(function (r) { if (!r.ok) throw new Error("solar config " + r.status); return r.json(); })
    .then(function (c) {
      cfg = c; window.OMSolarConfig = c;
      if (C) init();
    })
    .catch(function () {
      var m = $("solMsg");
      m.textContent = root.getAttribute("data-load-failed") || "";
      m.hidden = false;
    });
})();
