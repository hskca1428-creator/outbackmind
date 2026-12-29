/* Emergency message (#emmsg). Drafts exist only in memory while this screen is open.
   Nothing is stored, queued or sent by NomadMate. Sharing requires the user's own action. */
(function () {
  "use strict";
  var root = document.getElementById("view-emmsg");
  if (!root) return;
  var cfg = null, T = null, F = null, active = false, watchId = null, watchToken = 0;
  var s = null, u = {}, timer = null;

  // Use a small builder that supports child nodes without writing HTML.
  function make(tag, attrs, children) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      var v = attrs[k];
      if (v === undefined || v === null || v === false) return;
      if (k === "text") n.textContent = String(v);
      else n.setAttribute(k, v === true ? "" : String(v));
    });
    (children || []).forEach(function (c) { n.appendChild(c); });
    return n;
  }
  function $(id) { return document.getElementById(id); }
  function fmt(template, values) {
    return String(template).replace(/\{(\w+)\}/g, function (m, k) {
      return values && Object.prototype.hasOwnProperty.call(values, k) ? String(values[k]) : m;
    });
  }
  function clean(v) { return String(v == null ? "" : v).replace(/\s+/g, " ").trim(); }
  function trimEnd(v) { return clean(v).replace(/[.!?]+$/, ""); }
  function button(id, text, cls, fn) {
    var b = make("button", { id: id, type: "button", class: cls || "btn-secondary", text: text });
    b.addEventListener("click", fn);
    return b;
  }
  function readCard() {
    try { return window.OMEmcard ? window.OMEmcard.read() : null; }
    catch (e) { return null; }
  }
  function normalFix(p) {
    if (!p) return null;
    var lat = p.lat, lon = p.lon;
    if (typeof lat !== "number" || typeof lon !== "number" || !isFinite(lat) || !isFinite(lon) ||
        Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
    return {
      lat: lat, lon: lon,
      acc: typeof p.acc === "number" && isFinite(p.acc) && p.acc >= 0 ? p.acc : null,
      ts: typeof p.ts === "number" && isFinite(p.ts) && p.ts > 0 ? p.ts : null,
      reused: !!p.reused
    };
  }
  function timeText(ts) {
    if (!ts) return T.time_unknown;
    try {
      return new Date(ts).toLocaleString("en-AU", {
        day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
        second: "2-digit", hourCycle: "h23", timeZoneName: "short"
      });
    } catch (e) { return new Date(ts).toISOString(); }
  }
  function coords(p) {
    var d = cfg.limits.coordinate_decimals;
    return p.lat.toFixed(d) + ", " + p.lon.toFixed(d);
  }
  function locationText() {
    if (s.mode === "gps" && s.fix) {
      var p = s.fix;
      return fmt(F.gps, {
        coords: coords(p),
        accuracy: p.acc === null ? T.unknown : fmt(F.accuracy, { metres: Math.round(p.acc) }),
        time: timeText(p.ts)
      });
    }
    if (s.mode === "manual" && clean(s.manual)) return fmt(F.manual, { location: trimEnd(s.manual) });
    return "";
  }
  function generate() {
    var parts = [];
    var inc = cfg.incidents.filter(function (x) { return x.id === s.incident; })[0];
    var loc = locationText();
    if (!inc && !loc && !clean(s.note)) return "";
    if (inc) parts.push(inc.message);
    if (loc) parts.push(loc);
    var c = s.card;
    if (c && s.group && c.group_size !== null) {
      parts.push(c.group_size === 1 ? F.group_one : fmt(F.group, { count: c.group_size }));
    }
    if (c && s.vehicle) {
      ["vehicle", "caravan"].forEach(function (g) {
        var v = c[g], bits = [];
        var desc = [v.colour, v.make_model].map(trimEnd).filter(Boolean).join(" ");
        if (desc) bits.push(desc);
        if (v.rego) bits.push(fmt(F.rego, { rego: trimEnd(v.rego) }));
        if (bits.length) parts.push(fmt(F[g], { details: bits.join(", ") }));
      });
    }
    if (clean(s.note)) {
      var note = clean(s.note);
      parts.push(/[.!?]$/.test(note) ? note : note + ".");
    }
    if (c) {
      if (s.names) {
        var names = c.people.map(function (p) { return trimEnd(p.name); }).filter(Boolean);
        if (names.length) parts.push(fmt(F.names, { names: names.join(", ") }));
      }
      if (s.medical) {
        c.people.forEach(function (p, i) {
          var details = ["conditions", "allergies", "medications", "notes"].filter(function (k) { return clean(p[k]); })
            .map(function (k) { return fmt(F[k], { value: trimEnd(p[k]) }); });
          if (details.length) {
            var person = s.names && clean(p.name) ? trimEnd(p.name) : fmt(F.person, { number: i + 1 });
            parts.push(fmt(F.medical, { person: person, details: details.join("; ") }));
          }
        });
      }
    }
    return parts.join(" ");
  }
  function show(n, visible) { n.hidden = !visible; }
  function setStatus(text) { u.status.textContent = text || ""; }

  function refresh() {
    if (!s || !u.preview) return;
    if (u.manualLong) show(u.manualLong, s.mode === "manual" && Array.from(s.manual).length > cfg.limits.manual_location_max);
    var text = u.preview.value;
    var count = Array.from(text).length;
    u.count.textContent = count === 1 ? T.count_one : fmt(T.count, { count: count });
    show(u.long, count > cfg.limits.warn_after_chars);
    // Basic ASCII letters, digits, spaces and common punctuation are safe for standard SMS encoding.
    show(u.special, /[^A-Za-z0-9 .,;:\-\/()'?!_@#&+*=]/.test(text));
    show(u.privateWarning, !!(text && (s.names || s.medical)));
    show(u.missing, !!text && !locationText());
    var loc = locationText(), missingCoords = false;
    if (text && loc) {
      if (s.mode === "gps" && s.fix) missingCoords = text.indexOf(loc) === -1;
      else if (s.mode === "manual") missingCoords = text.indexOf(trimEnd(s.manual)) === -1;
    }
    show(u.missingCoords, missingCoords);
    show(u.conflict, s.edited && s.pending);
    var blocked = !clean(text) || (s.edited && s.pending);
    u.copy.disabled = blocked;
    u.share.disabled = blocked;
    show(u.rebuild, s.edited);

    if (s.mode === "gps" && s.fix) {
      var p = s.fix;
      var values = { coords: coords(p), accuracy: p.acc === null ? T.unknown : fmt(T.metres, { metres: Math.round(p.acc) }), time: timeText(p.ts) };
      var status = fmt(p.reused ? T.gps_status_reuse : T.gps_status, values);
      if (u.locStatus.textContent !== status) u.locStatus.textContent = status;
      var old = !p.ts || Date.now() - p.ts > cfg.gps.stale_after_s * 1000;
      show(u.stale, old);
    } else {
      var other = s.mode === "manual" && clean(s.manual) ? fmt(T.manual_status, { location: clean(s.manual) }) : T.no_location;
      if (u.locStatus.textContent !== other) u.locStatus.textContent = other;
      show(u.stale, false);
    }
    u.gps.textContent = watchId !== null ? T.use_gps : (s.fix ? T.update_gps : T.use_gps);
    show(u.stop, watchId !== null);
  }

  function changed() {
    var next = generate();
    if (s.edited) {
      if (next !== s.generated) s.pending = true;
    } else {
      u.preview.value = next;
      s.pending = false;
    }
    s.generated = next;
    s.rebuildArmed = false;
    refresh();
  }
  function rebuild() {
    s.edited = false; s.pending = false; s.rebuildArmed = false;
    s.generated = generate();
    u.preview.value = s.generated;
    refresh();
  }

  function stopWatch() {
    watchToken++;
    try {
      if (watchId !== null && navigator.geolocation) navigator.geolocation.clearWatch(watchId);
    } catch (e) { /* Location controls remain usable. */ }
    watchId = null;
    if (s && u.preview) refresh();
  }
  function acceptFix(p) {
    var fix = normalFix(p);
    if (!fix) return;
    s.fix = fix;
    s.mode = "gps";
    changed();
  }
  function startGps() {
    if (!s) return;
    if (watchId !== null) return;
    setStatus("");
    u.gpsError.hidden = true;
    // Choosing GPS again returns to the previous GPS fix while waiting for a new one.
    if (s.fix && s.mode !== "gps") { s.mode = "gps"; changed(); }
    if (!navigator.geolocation) { gpsError(T.gps_unavailable); return; }
    var token = ++watchToken;
    u.gpsProgress.textContent = T.searching;
    try {
      watchId = navigator.geolocation.watchPosition(function (pos) {
        if (!active || !s || token !== watchToken) return;
        acceptFix({ lat: pos.coords.latitude, lon: pos.coords.longitude, acc: pos.coords.accuracy, ts: pos.timestamp });
        u.gpsProgress.textContent = "";
        u.gpsError.hidden = true;
        if (s.fix && s.fix.acc !== null && s.fix.acc <= cfg.gps.good_accuracy_m &&
            s.fix.ts && Date.now() - s.fix.ts <= cfg.gps.stale_after_s * 1000) stopWatch();
      }, function (err) {
        if (!active || !s || token !== watchToken) return;
        if (err && err.code === 3) {
          u.gpsProgress.textContent = T.searching;
          return;
        }
        stopWatch();
        gpsError(err && err.code === 1 ? T.denied : err && err.code === 2 ? T.gps_error : T.gps_unavailable);
      }, {
        enableHighAccuracy: cfg.gps.enable_high_accuracy,
        maximumAge: cfg.gps.maximum_age_ms,
        timeout: cfg.gps.timeout_ms
      });
    } catch (e) {
      stopWatch();
      gpsError(T.gps_unavailable);
    }
    refresh();
  }
  function gpsError(text) {
    u.gpsProgress.textContent = "";
    u.gpsError.textContent = text;
    u.gpsError.hidden = false;
  }
  function manualInput() {
    if (watchId !== null) stopWatch();
    u.gpsProgress.textContent = "";
    s.manual = u.manual.value;
    s.mode = "manual";
    changed();
  }
  function check(id, label, key, fn) {
    var input = make("input", { type: "checkbox", id: id, autocomplete: "off" });
    input.checked = !!s[key];
    input.addEventListener("change", function () {
      s[key] = input.checked;
      if (fn) fn(); else changed();
    });
    u[key] = input;
    return make("label", { class: "emm-check", for: id }, [input, make("span", { text: label })]);
  }
  function field(id, label, hint, attrs) {
    var input = make("textarea", Object.assign({ id: id, rows: "2", autocomplete: "off", spellcheck: "false", "aria-describedby": id + "Hint" }, attrs || {}));
    var wrap = make("div", { class: "emm-field" }, [
      make("label", { for: id, text: label }),
      input,
      make("p", { id: id + "Hint", class: "emm-hint", text: hint })
    ]);
    return { input: input, wrap: wrap };
  }

  function syncCard() {
    if (s && JSON.stringify(readCard()) !== JSON.stringify(s.card)) cardChanged();
  }
  function copy() {
    syncCard();
    if (!s || u.copy.disabled) return;
    var text = u.preview.value, draft = s;
    function failed() {
      if (s !== draft || !active) return;
      u.preview.focus();
      u.preview.select();
      u.preview.setSelectionRange(0, u.preview.value.length);
      u.manualCopy.textContent = T.copy_failed;
      u.manualCopy.hidden = false;
      setStatus("");
    }
    u.manualCopy.hidden = true;
    try {
      if (!navigator.clipboard || !navigator.clipboard.writeText) { failed(); return; }
      navigator.clipboard.writeText(text).then(function () {
        if (s === draft && active) setStatus(T.copied);
      }, failed);
    } catch (e) { failed(); }
  }
  function share() {
    syncCard();
    if (!s || u.share.disabled || typeof navigator.share !== "function") return;
    var draft = s;
    try {
      Promise.resolve(navigator.share({ text: u.preview.value })).then(function () {
        if (s === draft && active) setStatus(T.shared);
      }, function (err) {
        if (s !== draft || !active) return;
        setStatus(err && err.name === "AbortError" ? T.share_closed : T.share_failed);
      });
    } catch (e) { setStatus(T.share_failed); }
  }

  function clearCardControls() {
    u.card.textContent = "";
    var c = s.card;
    u.card.hidden = false;
    u.card.appendChild(make("legend", { text: T.card_title }));
    if (!c) {
      u.card.appendChild(make("p", { class: "emm-hint", text: T.card_none }));
      return;
    }
    if (c.group_size !== null) u.card.appendChild(check("emmGroup", T.include_group, "group"));
    if (window.OMEmcard && (OMEmcard.hasValues(c.vehicle) || OMEmcard.hasValues(c.caravan))) {
      u.card.appendChild(check("emmVehicle", T.include_vehicle, "vehicle"));
    }
    if (c.people.length) {
      u.card.appendChild(make("p", { id: "emmPrivateHint", class: "emm-hint", text: T.private_hint + " " + T.edited_privacy }));
      var names = check("emmNames", T.include_names, "names", privateChanged);
      var medical = check("emmMedical", T.include_medical, "medical", privateChanged);
      u.names.setAttribute("aria-describedby", "emmPrivateHint");
      u.medical.setAttribute("aria-describedby", "emmPrivateHint");
      u.card.appendChild(names);
      u.card.appendChild(medical);
    }
  }
  function privateChanged() {
    // Rebuild immediately so removing consent also removes private details from an edited preview.
    rebuild();
    setStatus("");
    u.manualCopy.hidden = true;
  }

  function open() {
    if (!cfg) return;
    close();
    active = true;
    s = { incident: "", note: "", mode: "", fix: null, manual: "", card: readCard(),
          group: true, vehicle: true, names: false, medical: false, edited: false, pending: false,
          generated: "", rebuildArmed: false };
    try {
      if (window.OMEmergencyLocation) {
        var previous = normalFix(window.OMEmergencyLocation.last());
        if (previous) { previous.reused = true; s.fix = previous; s.mode = "gps"; }
      }
    } catch (e) { /* The message can still use a new fix or a typed location. */ }

    var box = $("emmsgContent");
    box.textContent = "";
    var form = make("div", { id: "emmsgForm" });

    var incidentFields = make("fieldset", { class: "emm-group", id: "emmIncidents" }, [make("legend", { text: T.incident })]);
    var choices = make("div", { class: "emm-choices" });
    cfg.incidents.forEach(function (inc) {
      var id = "emmIncident_" + inc.id;
      var input = make("input", { type: "radio", name: "emmIncident", id: id, value: inc.id, autocomplete: "off" });
      input.addEventListener("change", function () { if (input.checked) { s.incident = inc.id; changed(); } });
      choices.appendChild(make("label", { class: "emm-choice", for: id }, [input, make("span", { text: inc.label })]));
    });
    incidentFields.appendChild(choices);
    var note = field("emmNote", T.note, fmt(T.note_hint, { max: cfg.limits.note_max }), { maxlength: cfg.limits.note_max });
    u.note = note.input;
    u.note.addEventListener("input", function () { s.note = u.note.value; changed(); });
    incidentFields.appendChild(note.wrap);
    form.appendChild(incidentFields);

    var location = make("fieldset", { class: "emm-group" }, [make("legend", { text: T.location })]);
    u.gps = button("emmGps", T.use_gps, "btn-primary", startGps);
    u.stop = button("emmStopGps", T.stop_gps, "btn-secondary", function () { stopWatch(); u.gpsProgress.textContent = ""; u.gps.focus(); });
    u.locStatus = make("p", { id: "emmLocationStatus", class: "emm-location", role: "status" });
    u.gpsProgress = make("p", { id: "emmGpsProgress", class: "emm-hint", role: "status" });
    u.gpsError = make("p", { id: "emmGpsError", class: "emm-warning", role: "alert", hidden: true });
    u.stale = make("p", { id: "emmStale", class: "emm-warning", text: fmt(T.stale, { seconds: cfg.gps.stale_after_s }), hidden: true });
    var manual = field("emmManual", T.manual_label, T.manual_hint, {});
    u.manual = manual.input;
    u.manualLong = make("p", { id: "emmManualLong", class: "emm-warning", text: fmt(T.manual_long, { max: cfg.limits.manual_location_max }), hidden: true });
    manual.wrap.appendChild(u.manualLong);
    u.manual.addEventListener("input", manualInput);
    [make("div", { class: "emm-actions" }, [u.gps, u.stop]), u.gpsProgress, u.gpsError, u.locStatus, u.stale, manual.wrap,
     make("p", { class: "emm-hint", text: T.phone_time })].forEach(function (n) { location.appendChild(n); });
    form.appendChild(location);

    u.card = make("fieldset", { class: "emm-group", id: "emmCard" });
    clearCardControls();
    form.appendChild(u.card);

    var previewSection = make("section", { class: "emm-group", id: "emmPreviewSection" });
    u.preview = make("textarea", { id: "emmPreview", rows: "6", autocomplete: "off", spellcheck: "false",
      "aria-describedby": "emmPreviewHint emmCount emmLong emmMissing" });
    u.preview.addEventListener("input", function () {
      s.edited = true;
      s.rebuildArmed = false;
      u.manualCopy.hidden = true;
      // Keep the edited text stable while the user changes it.
      if (watchId !== null) { stopWatch(); u.gpsProgress.textContent = ""; }
      setStatus("");
      refresh();
    });
    u.count = make("p", { id: "emmCount", class: "emm-count" });
    u.long = make("p", { id: "emmLong", class: "emm-warning", text: fmt(T.long, { limit: cfg.limits.warn_after_chars }), hidden: true });
    u.special = make("p", { id: "emmSpecial", class: "emm-hint", text: T.special, hidden: true });
    u.privateWarning = make("p", { id: "emmPrivateWarning", class: "emm-warning", text: T.private_warning, hidden: true });
    u.missing = make("p", { id: "emmMissing", class: "emm-warning", text: T.missing_location, hidden: true });
    u.missingCoords = make("p", { id: "emmMissingCoords", class: "emm-warning", text: T.missing_coords, hidden: true });
    u.rebuild = button("emmRebuild", T.rebuild, "btn-secondary", function () {
      if (s.edited && !s.rebuildArmed) {
        s.rebuildArmed = true;
        setStatus(T.rebuild_confirm);
        return;
      }
      rebuild(); setStatus(""); u.manualCopy.hidden = true;
    });
    var keep = button("emmKeep", T.keep, "btn-secondary", function () {
      s.pending = false; s.rebuildArmed = false; setStatus(""); refresh();
    });
    u.conflict = make("div", { id: "emmConflict", class: "emm-warning", hidden: true }, [
      make("p", { text: T.edited, role: "status" }), keep
    ]);
    u.copy = button("emmCopy", T.copy, "btn-primary", copy);
    u.share = button("emmShare", T.share, "btn-secondary", share);
    u.share.hidden = typeof navigator.share !== "function";
    u.clear = button("emmClear", T.clear, "btn-secondary", function () {
      open();
      var first = $("emmsgTitle");
      if (first) first.focus({ preventScroll: true });
      window.scrollTo(0, 0);
    });
    u.status = make("p", { id: "emmStatus", role: "status", "aria-live": "polite" });
    u.manualCopy = make("p", { id: "emmManualCopy", class: "emm-warning", role: "alert", hidden: true });

    [
      make("label", { for: "emmPreview", class: "emm-preview-label", text: T.preview }),
      make("p", { id: "emmPreviewHint", class: "emm-hint", text: T.preview_hint }),
      u.preview, u.count, u.long, u.special, u.privateWarning, u.missing, u.missingCoords,
      u.conflict, make("div", { class: "emm-actions" }, [u.copy, u.share]),
      u.manualCopy, u.status,
      make("div", { class: "emm-actions" }, [u.rebuild, u.clear]),
      make("p", { class: "emm-hint", text: T.limit_info })
    ].forEach(function (n) { previewSection.appendChild(n); });
    form.appendChild(previewSection);
    box.appendChild(form);
    rebuild();
    timer = setInterval(function () { if (active) refresh(); }, 1000);
    root.setAttribute("data-ready", "true");
  }

  function close() {
    stopWatch();
    clearInterval(timer);
    timer = null;
    active = false;
    var box = $("emmsgContent");
    if (box) {
      Array.prototype.forEach.call(box.querySelectorAll("textarea,input"), function (n) {
        n.value = "";
        if (n.type === "checkbox" || n.type === "radio") n.checked = false;
      });
      box.textContent = "";
    }
    s = null;
    u = {};
  }

  function cardChanged() {
    if (!active || !s) return;
    var next = readCard();
    if (JSON.stringify(next) === JSON.stringify(s.card)) return;
    s.card = next;
    s.names = false;
    s.medical = false;
    clearCardControls();
    rebuild();
    u.manualCopy.hidden = true;
    setStatus(T.privacy_reset);
  }

  document.addEventListener("om:emmsg-shown", function () { if (!active) open(); });
  window.addEventListener("hashchange", function () {
    if (location.hash !== "#emmsg" && active) close();
  });
  window.addEventListener("pagehide", function () { if (active) close(); });
  window.addEventListener("pageshow", function (e) {
    if (e.persisted && location.hash === "#emmsg" && !active) open();
  });
  document.addEventListener("om:emcard-changed", cardChanged);
  document.addEventListener("om:local-data-changed", cardChanged);
  window.addEventListener("storage", function (e) {
    if (window.OMEmcard && (e.key === window.OMEmcard.key || e.key === null)) cardChanged();
  });

  function load() {
    return fetch("/config/emmsg.json", { cache: "no-store" })
      .then(function (r) { if (!r.ok) throw new Error("unavailable"); return r.json(); })
      .then(function (c) {
        cfg = c; T = c.text; F = c.format;
        if (location.hash === "#emmsg" && !active) open();
      })
      .catch(function () {
        var box = $("emmsgContent");
        if (box) box.textContent = root.getAttribute("data-load-failed") || "";
      });
  }
  load();
})();
