/* NomadMate Towing screen (#towing). Fully offline, config-driven, no inline handlers. */
(function () {
  "use strict";

  var cfg = null;
  var cfgReady = fetch("/config/towing.json", { cache: "no-store" })
    .then(function (r) { if (!r.ok) throw new Error("towing config " + r.status); return r.json(); })
    .then(function (c) { cfg = c; return c; })
    .catch(function () { cfg = null; return null; });

  function $(id) { return document.getElementById(id); }
  function text(el, s) { if (el) el.textContent = s == null ? "" : s; }

  var FIELD_IDS = [
    "veh_tare", "veh_gvm", "veh_gcm", "veh_tow_cap", "veh_tbm_limit", "veh_towbar",
    "van_tare", "van_atm", "van_gtm",
    "trip_veh_load", "trip_van_load", "trip_tbm",
    "wb_veh_unhitched", "wb_veh_hitched", "wb_van_unhitched", "wb_van_hitched", "wb_tbm", "wb_combo"
  ];

  function storageKey() {
    return (cfg && cfg.storage_key) || "om_towing_setups_v1";
  }
  function maxSetups() {
    var n = cfg && cfg.max_setups;
    return typeof n === "number" && n >= 1 && n <= 50 ? n : 10;
  }

  function readSetups() {
    try {
      var raw = localStorage.getItem(storageKey());
      var list = raw ? JSON.parse(raw) : [];
      return Array.isArray(list) ? list : [];
    } catch (e) { return []; }
  }
  function writeSetups(list) {
    try { localStorage.setItem(storageKey(), JSON.stringify(list)); return true; }
    catch (e) { return false; }
  }

  function formValues() {
    var out = { name: ($("towName") && $("towName").value || "").trim() };
    FIELD_IDS.forEach(function (id) {
      var el = $(fieldElId(id));
      out[id] = el ? el.value : "";
    });
    return out;
  }
  function fieldElId(id) {
    return "tow_" + id;
  }
  function fillForm(data) {
    data = data || {};
    if ($("towName")) $("towName").value = data.name || "";
    FIELD_IDS.forEach(function (id) {
      var el = $(fieldElId(id));
      if (el) el.value = data[id] != null && data[id] !== "" ? data[id] : "";
    });
  }

  function applyLabels() {
    if (!cfg || !cfg.screen) return;
    var sc = cfg.screen;
    var fields = sc.fields || {};
    text($("towingTitle"), sc.title || "Towing");
    text($("towIntro"), sc.intro || "");
    text($("towSecSetup"), sc.sections.setup);
    text($("towSecVehicle"), sc.sections.vehicle);
    text($("towSecVan"), sc.sections.van);
    text($("towSecTrip"), sc.sections.trip);
    text($("towSecWeighbridge"), sc.sections.weighbridge);
    text($("towSecResults"), sc.sections.results);
    text($("towSecPayload"), sc.sections.payload);
    text($("towSecSources"), sc.sections.sources);
    text($("towNameLabel"), sc.setup_name_label);
    text($("towNameHint"), sc.setup_name_hint);
    if ($("towWorkOut")) $("towWorkOut").textContent = sc.work_out;
    if ($("towSave")) $("towSave").textContent = sc.save;
    if ($("towLoad")) $("towLoad").textContent = sc.load;
    if ($("towDelete")) $("towDelete").textContent = sc.delete;
    if ($("towClear")) $("towClear").textContent = sc.clear;
    text($("towSavedHeading"), sc.saved_heading);
    Object.keys(fields).forEach(function (id) {
      var f = fields[id];
      text($(fieldElId(id) + "Label"), f.label);
      text($(fieldElId(id) + "Hint"), f.hint);
    });
    var cav = cfg.caveat || {};
    text($("towCaveatTitle"), cav.title || "");
    text($("towCaveatText"), cav.text || "");
    text($("towCaveatTitle2"), cav.title || "");
    text($("towCaveatText2"), cav.text || "");
    var list = $("towSourcesList");
    if (list) {
      list.textContent = "";
      (cfg.sources || []).forEach(function (s) {
        var li = document.createElement("li");
        var a = document.createElement("a");
        a.href = s.source_url;
        a.rel = "noopener noreferrer";
        a.target = "_blank";
        a.textContent = s.source_name;
        li.appendChild(a);
        if (s.used_for) {
          var span = document.createElement("span");
          span.textContent = " — " + s.used_for + (s.last_reviewed ? " Last reviewed " + s.last_reviewed + "." : "");
          li.appendChild(span);
        }
        list.appendChild(li);
      });
    }
  }

  function refreshSetupSelect() {
    var sel = $("towSetupSelect");
    if (!sel) return;
    var current = sel.value;
    sel.textContent = "";
    var opt0 = document.createElement("option");
    opt0.value = "";
    opt0.textContent = (cfg && cfg.screen && cfg.screen.saved_empty) ? "Choose a saved setup" : "Choose a saved setup";
    sel.appendChild(opt0);
    readSetups().forEach(function (s) {
      var o = document.createElement("option");
      o.value = s.id;
      o.textContent = s.name || s.id;
      sel.appendChild(o);
    });
    if (current) sel.value = current;
  }

  function kg(n) {
    if (typeof n !== "number" || !isFinite(n)) return "";
    return (Math.round(n * 10) / 10).toLocaleString("en-AU") + " kg";
  }

  function payloadText(remaining, labels) {
    labels = labels || {};
    if (remaining == null) return labels.skipped || "";
    if (remaining < 0) return (labels.over || "This is over the rating by {kg} kg.").replace("{kg}", (Math.round(Math.abs(remaining) * 10) / 10).toLocaleString("en-AU"));
    return (labels.left || "{kg} kg remaining.").replace("{kg}", (Math.round(remaining * 10) / 10).toLocaleString("en-AU"));
  }

  function renderResults(result) {
    var box = $("towResults");
    var payloadBox = $("towPayload");
    var msg = $("towFormMsg");
    if (msg) { msg.hidden = true; msg.textContent = ""; }
    if (!result || !cfg) return;
    if (!result.ok) {
      if (msg) { msg.hidden = false; msg.textContent = cfg.screen.invalid_mass; }
      return;
    }
    var labels = cfg.status_labels || {};
    var overallText = (cfg.overall || {})[result.overall] || "";
    if (result.incomplete && result.overall !== "skipped") {
      overallText = overallText + " " + ((cfg.overall && cfg.overall.incomplete) || "");
    }

    if (box) {
      box.hidden = false;
      box.textContent = "";
      var banner = document.createElement("div");
      banner.className = "tow-overall is-" + result.overall;
      banner.setAttribute("role", "status");
      var bStrong = document.createElement("strong");
      bStrong.textContent = labels[result.overall] || result.overall;
      var bP = document.createElement("p");
      bP.textContent = overallText;
      banner.appendChild(bStrong);
      banner.appendChild(bP);
      box.appendChild(banner);

      var ul = document.createElement("ul");
      ul.className = "tow-checks";
      result.checks.forEach(function (c) {
        var li = document.createElement("li");
        li.className = "tow-check is-" + c.status;
        li.setAttribute("data-check", c.id);
        var h = document.createElement("h3");
        h.textContent = c.title;
        var st = document.createElement("p");
        st.className = "tow-check-status";
        var stLabel = c.status === "low" || c.status === "high" ? (labels.near || "Near the limit") : (labels[c.status] || c.status);
        st.textContent = stLabel;
        var p = document.createElement("p");
        p.className = "tow-check-text";
        p.textContent = c.text;
        var meta = document.createElement("p");
        meta.className = "tow-check-meta";
        var bits = [];
        if (c.value != null) bits.push("This figure: " + kg(c.value));
        if (c.limit != null) bits.push("Rating: " + kg(c.limit));
        if (c.remaining != null && c.status !== "skipped") bits.push(c.remaining < 0 ? "Over by " + kg(Math.abs(c.remaining)) : "Remaining: " + kg(c.remaining));
        if (c.id === "tbm_band" && c.percent != null) bits.push("Tow-ball share: " + c.percent + "%");
        if (c.id === "tbm_band" && c.limit_low != null && c.limit_high != null) bits.push("5–10% band: " + kg(c.limit_low) + " to " + kg(c.limit_high));
        meta.textContent = bits.join(". ");
        var why = document.createElement("p");
        why.className = "tow-check-why";
        why.textContent = c.why || "";
        li.appendChild(h);
        li.appendChild(st);
        li.appendChild(p);
        if (bits.length) li.appendChild(meta);
        if (c.why) li.appendChild(why);
        ul.appendChild(li);
      });
      box.appendChild(ul);

      if (result.notes && result.notes.length) {
        var notes = document.createElement("div");
        notes.className = "tow-notes";
        result.notes.forEach(function (n) {
          var p = document.createElement("p");
          p.className = "tow-note";
          p.setAttribute("data-note", n.id);
          p.textContent = n.text;
          notes.appendChild(p);
        });
        box.appendChild(notes);
      }
    }

    if (payloadBox) {
      payloadBox.hidden = false;
      payloadBox.textContent = "";
      var pl = cfg.payload || {};
      function card(title, detail, remaining, kind) {
        var d = document.createElement("div");
        d.className = "tow-payload-card" + (remaining == null ? " is-skipped" : remaining < 0 ? " is-over" : remaining === 0 ? " is-near" : " is-pass");
        d.setAttribute("data-payload", kind);
        var h = document.createElement("h3");
        h.textContent = title;
        var p = document.createElement("p");
        p.className = "tow-payload-value";
        p.textContent = payloadText(remaining, pl);
        var s = document.createElement("p");
        s.className = "tow-payload-detail";
        s.textContent = detail;
        d.appendChild(h); d.appendChild(p); d.appendChild(s);
        payloadBox.appendChild(d);
      }
      card(pl.van, pl.van_detail, result.payload.van, "van");
      card(pl.vehicle, pl.vehicle_detail, result.payload.vehicle_hitched, "vehicle");
    }
  }

  function workOut() {
    if (!cfg || !rootCalc()) return;
    var vals = formValues();
    var hasAny = FIELD_IDS.some(function (id) { return String(vals[id] || "").trim() !== ""; });
    var msg = $("towFormMsg");
    if (!hasAny) {
      if (msg) { msg.hidden = false; msg.textContent = cfg.screen.need_ratings; }
      if ($("towResults")) $("towResults").hidden = true;
      if ($("towPayload")) $("towPayload").hidden = true;
      return;
    }
    var result = rootCalc().calculate(vals, cfg);
    renderResults(result);
    var results = $("towResults");
    if (results && !results.hidden) {
      try { results.scrollIntoView({ block: "start" }); } catch (e) {}
    }
  }

  function rootCalc() { return window.OMTowing; }

  function saveSetup() {
    var vals = formValues();
    var msg = $("towFormMsg");
    var maxName = (cfg && cfg.max_name_chars) || 60;
    if (!vals.name) {
      if (msg) { msg.hidden = false; msg.textContent = cfg.screen.need_name; }
      if ($("towName")) $("towName").focus();
      return;
    }
    if (vals.name.length > maxName) vals.name = vals.name.slice(0, maxName);
    var list = readSetups();
    var sel = $("towSetupSelect");
    var existing = sel && sel.value ? list.filter(function (s) { return s.id === sel.value; })[0] : null;
    var now = new Date().toISOString();
    if (existing) {
      existing.name = vals.name;
      existing.saved_at = now;
      existing.fields = vals;
    } else {
      if (list.length >= maxSetups()) {
        if (msg) { msg.hidden = false; msg.textContent = cfg.screen.saved_full; }
        return;
      }
      var id = "s" + Date.now();
      list.push({ id: id, name: vals.name, saved_at: now, fields: vals });
      writeSetups(list);
      refreshSetupSelect();
      if (sel) sel.value = id;
      if (msg) { msg.hidden = false; msg.textContent = "Saved on this phone."; }
      return;
    }
    writeSetups(list);
    refreshSetupSelect();
    if (msg) { msg.hidden = false; msg.textContent = "Saved on this phone."; }
  }

  function loadSetup() {
    var sel = $("towSetupSelect");
    if (!sel || !sel.value) return;
    var item = readSetups().filter(function (s) { return s.id === sel.value; })[0];
    if (!item) return;
    fillForm(item.fields || item);
    workOut();
  }

  function deleteSetup() {
    var sel = $("towSetupSelect");
    if (!sel || !sel.value) return;
    var list = readSetups().filter(function (s) { return s.id !== sel.value; });
    writeSetups(list);
    refreshSetupSelect();
  }

  function clearForm() {
    fillForm({});
    if ($("towResults")) { $("towResults").hidden = true; $("towResults").textContent = ""; }
    if ($("towPayload")) { $("towPayload").hidden = true; $("towPayload").textContent = ""; }
    var msg = $("towFormMsg");
    if (msg) { msg.hidden = true; msg.textContent = ""; }
    if ($("towSetupSelect")) $("towSetupSelect").value = "";
    if ($("towName")) $("towName").focus();
  }

  // Optional interface for the on-device weighbridge history. Does not change saved setups.
  window.OMTowingUI = {
    ready: function () { return !!cfg && cfg.enabled !== false; },
    read: function () {
      var v = formValues();
      v.__bad_input = DFields().some(function (id) {
        var el = $(fieldElId(id));
        return !!(el && el.validity && el.validity.badInput);
      });
      v.__config = cfg;
      return v;
    },
    setups: function () { return readSetups().map(function (s) { return s.name || ""; }); },
    load: function (data, message) {
      if (!cfg || cfg.enabled === false) return false;
      fillForm(data);
      if ($("towSetupSelect")) $("towSetupSelect").value = "";
      if (!window.OMTowing) return false;
      renderResults(window.OMTowing.calculate(formValues(), cfg));
      var m = $("towFormMsg");
      if (m) { m.hidden = false; m.textContent = message || ""; }
      return true;
    }
  };
  function DFields() {
    return ["veh_gvm", "veh_gcm", "veh_tow_cap", "veh_tbm_limit", "veh_towbar", "van_atm", "van_gtm",
      "wb_veh_unhitched", "wb_veh_hitched", "wb_van_unhitched", "wb_van_hitched", "wb_tbm", "wb_combo"];
  }

  function wire() {
    if ($("towWorkOut")) $("towWorkOut").addEventListener("click", function (e) { e.preventDefault(); workOut(); });
    if ($("towSave")) $("towSave").addEventListener("click", function (e) { e.preventDefault(); saveSetup(); });
    if ($("towLoad")) $("towLoad").addEventListener("click", function (e) { e.preventDefault(); loadSetup(); });
    if ($("towDelete")) $("towDelete").addEventListener("click", function (e) { e.preventDefault(); deleteSetup(); });
    if ($("towClear")) $("towClear").addEventListener("click", function (e) { e.preventDefault(); clearForm(); });
    var form = $("towForm");
    if (form) form.addEventListener("submit", function (e) { e.preventDefault(); workOut(); });
  }

  function show() {
    if ($("view-towing") && !$("view-towing").hidden) {
      var t = $("towingTitle");
      if (t) { try { t.focus({ preventScroll: true }); } catch (e) { t.focus(); } }
    }
  }

  document.addEventListener("om:calculator-setups-restored", function () { if (cfg) refreshSetupSelect(); });
  window.addEventListener("storage", function (e) { if (cfg && (e.key === storageKey() || e.key === null)) refreshSetupSelect(); });

  cfgReady.then(function () {
    if (!cfg || cfg.enabled === false) return;
    applyLabels();
    refreshSetupSelect();
    wire();
    if (location.hash === "#towing") show();
  });
  cfgReady.then(function () { document.dispatchEvent(new CustomEvent("om:towing-ready")); });
  document.addEventListener("om:towing-shown", function () {
    cfgReady.then(show);
  });
})();
