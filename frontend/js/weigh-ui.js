/* Weighbridge history (#weigh). Records and reports are created on this device. */
(function () {
  "use strict";
  var view = document.getElementById("view-weigh");
  if (!view) return;
  var cfg = null, tow = null, T = null, D = window.OMWeigh;
  var selectedRig = "", mode = "list", currentId = null, pair = null, confirmation = null;

  function $(id) { return document.getElementById(id); }
  function make(tag, attrs, children) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      var v = attrs[k];
      if (v === undefined || v === null || v === false) return;
      if (k === "text") n.textContent = String(v);
      else n.setAttribute(k, v === true ? "" : String(v));
    });
    (children || []).forEach(function (c) { if (c) n.appendChild(c); });
    return n;
  }
  function p(text, cls) { return make("p", { text: text, class: cls }); }
  function fmt(template, values) {
    return String(template).replace(/\{(\w+)\}/g, function (m, k) {
      return values && Object.prototype.hasOwnProperty.call(values, k) ? String(values[k]) : m;
    });
  }
  function num(n) { return typeof n === "number" && isFinite(n); }
  function kg(n) {
    return num(n) ? fmt(T.kg, { value: (Math.round(n * 10) / 10).toLocaleString("en-AU") }) : T.missing;
  }
  function date(s) {
    return new Date(s + "T12:00:00").toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric" });
  }
  function stamp(s) {
    return new Date(s).toLocaleString("en-AU", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
  }
  function button(id, text, fn, cls) {
    var b = make("button", { id: id, type: "button", class: cls || "btn-secondary", text: text });
    b.addEventListener("click", fn);
    return b;
  }
  function actions() { return make("div", { class: "wh-actions" }, Array.prototype.slice.call(arguments)); }
  function card(title, id, children) {
    var n = make("section", { class: "wh-card", id: id });
    if (title) {
      var hid = (id || "whCard") + "Heading";
      n.setAttribute("aria-labelledby", hid);
      n.appendChild(make("h2", { id: hid, text: title, tabindex: "-1" }));
    }
    (children || []).forEach(function (c) { if (c) n.appendChild(c); });
    return n;
  }
  function field(id, label, type, attrs, hint) {
    var input = make(type === "textarea" ? "textarea" : "input",
      Object.assign({ id: id, type: type === "textarea" ? null : type, autocomplete: "off" }, attrs || {}));
    if (type === "textarea") input.removeAttribute("type");
    var wrap = make("div", { class: "wh-field" }, [make("label", { for: id, text: label }), input]);
    if (hint) {
      input.setAttribute("aria-describedby", id + "Hint");
      wrap.appendChild(p(hint, "wh-hint"));
      wrap.lastChild.id = id + "Hint";
    }
    return { input: input, wrap: wrap };
  }
  function select(id, label, options, value) {
    var sel = make("select", { id: id });
    options.forEach(function (o) {
      var opt = make("option", { value: o[0], text: o[1] });
      sel.appendChild(opt);
    });
    if (value !== undefined && value !== null) sel.value = value;
    return { input: sel, wrap: make("div", { class: "wh-field" }, [make("label", { for: id, text: label }), sel]) };
  }
  function dl(rows) {
    var n = make("dl", { class: "wh-dl" });
    rows.forEach(function (r) {
      n.appendChild(make("div", {}, [make("dt", { text: r[0] }), make("dd", { text: r[1] })]));
    });
    return n;
  }
  function badge(status, label) { return make("span", { class: "wh-status is-" + status, text: label }); }
  function announce(text, error) {
    var m = $("whMessage");
    if (!m) return;
    m.textContent = text || "";
    m.hidden = !text;
    m.className = error ? "wh-message wh-error" : "wh-message";
  }
  function focus(n) {
    if (!n) return;
    try { n.focus({ preventScroll: true }); } catch (e) { n.focus(); }
    n.scrollIntoView({ block: "start", behavior: "instant" });
  }
  function records() { return D.load(); }
  function get(id) { return records().records.filter(function (r) { return r.id === id; })[0] || null; }
  function newest(list) { return list.slice().sort(function (a, b) { return D.order(b, a); }); }
  function label(r) {
    return r.ticket ? fmt(T.summary, { rig: r.rig, date: date(r.date), ticket: r.ticket }) :
      fmt(T.summary_plain, { rig: r.rig, date: date(r.date) });
  }
  function optionLabel(r, list) {
    var same = list.filter(function (x) { return x.date === r.date; }).length > 1;
    var s = date(r.date);
    if (same) s += " (" + new Date(r.saved_at).toLocaleTimeString("en-AU", { hour: "numeric", minute: "2-digit", second: "2-digit" }) + ")";
    if (r.ticket) s += ", " + T.ticket_label + " " + r.ticket;
    if (r.notes) s += ", " + (r.notes.length > 45 ? r.notes.slice(0, 45) + "..." : r.notes);
    return s;
  }
  function calculator() {
    try { return window.OMTowingUI && window.OMTowingUI.ready() ? window.OMTowingUI : null; }
    catch (e) { return null; }
  }
  function current() {
    var c = calculator();
    return c ? c.read() : { name: "", __unavailable: true };
  }

  var draft = null, formSource = null;
  function sourceOf(v) {
    var c = v && !v.__unavailable ? D.inspect(v, v.__config || tow) : {};
    return JSON.stringify({ name: String(v.name || "").trim(), input: c.input || {}, reason: c.reason || "" });
  }
  function captureDraft() {
    if (!$("whForm") || !$("whRig")) return;
    draft = {
      rig: $("whRig").value, date: $("whDate").value, place: $("whPlace").value,
      ticket: $("whTicket").value, notes: $("whNotes").value, confirm: $("whConfirmMeasured").checked,
      source: formSource
    };
  }

  function render(shouldFocus) {
    if (!cfg) return;
    var box = $("weighContent");
    box.textContent = "";
    if (!D) { box.appendChild(p(T.load_failed)); return; }
    var state = records();
    if (!state.ok) box.appendChild(p(T.storage_error, "wh-message wh-error"));
    var target = null;
    if (mode === "record") {
      var r = state.records.filter(function (x) { return x.id === currentId; })[0];
      if (r) target = renderRecord(box, r);
      else mode = "list";
    } else if (mode === "compare") {
      var a = state.records.filter(function (x) { return pair && x.id === pair[0]; })[0];
      var b = state.records.filter(function (x) { return pair && x.id === pair[1]; })[0];
      var cmp = D.compare(a, b);
      if (cmp) target = renderComparison(box, cmp);
      else mode = "list";
    }
    if (mode === "list") renderList(box, state);
    if (shouldFocus) focus(target || $("weighTitle"));
  }

  function renderList(box, state) {
    var values = current(), checked = D.inspect(values, values.__config || tow);
    var list = newest(state.records);
    var curName = String(values.name || "").trim();
    formSource = sourceOf(values);
    // A draft confirmed for different calculator figures must not carry over to a new weigh-in.
    if (draft && draft.source !== formSource) draft = null;

    var save = make("details", { class: "wh-card wh-save", id: "whSaveSection" });
    if (checked.reason !== "empty" || !list.length) save.open = true;
    save.appendChild(make("summary", { text: T.save_title }));
    save.appendChild(p(T.measured_only, "wh-hint"));
    if (!calculator()) save.appendChild(p(T.load_unavailable, "wh-message wh-error"));
    else if (!checked.ok) {
      save.appendChild(p(checked.reason === "invalid" ? T.invalid_current : T.no_current, checked.reason === "invalid" ? "wh-error-text" : "wh-hint"));
    }

    var initial = draft || { rig: curName, date: D.today(), place: "", ticket: "", notes: "", confirm: false };
    var rig = field("whRig", T.rig, "text", { maxlength: cfg.max_chars.rig, required: true }, T.rig_hint);
    rig.input.value = initial.rig;
    var names = [], known = Object.create(null);
    function addName(n) {
      if (typeof n !== "string" || !n.trim()) return;
      var k = D.rigKey(n);
      if (!known[k]) { known[k] = true; names.push(n.trim()); }
    }
    var c = calculator();
    if (c) c.setups().forEach(addName);
    list.forEach(function (r) { addName(r.rig); });

    var form = make("form", { id: "whForm", novalidate: true });
    if (Object.keys(checked.input || {}).some(function (k) { return D.readings.indexOf(k) >= 0; })) {
      form.appendChild(make("h3", { text: T.current }));
      form.appendChild(dl(D.readings.map(function (k) { return [cfg.readings[k], kg(checked.input[k])]; })));
    }
    var grid = make("div", { class: "wh-grid" });
    var dateField = field("whDate", T.date, "date", { required: true, max: D.today() });
    dateField.input.value = initial.date;
    var place = field("whPlace", T.place, "text", { maxlength: cfg.max_chars.place });
    var ticket = field("whTicket", T.ticket, "text", { maxlength: cfg.max_chars.ticket });
    var notes = field("whNotes", T.notes, "textarea", { rows: "3", maxlength: cfg.max_chars.notes }, T.notes_hint);
    place.input.value = initial.place; ticket.input.value = initial.ticket; notes.input.value = initial.notes;

    // With no readings, keep the history easy to reach but still explain how to save one.
    if (checked.ok) {
      form.appendChild(rig.wrap);
      if (names.length) {
        var choose = select("whRigChoice", T.choose_rig, [["" , T.choose]].concat(names.map(function (n) { return [n, n]; })));
        choose.input.addEventListener("change", function () { if (choose.input.value) rig.input.value = choose.input.value; });
        form.appendChild(choose.wrap);
      }
      grid.appendChild(dateField.wrap); grid.appendChild(place.wrap); grid.appendChild(ticket.wrap);
      form.appendChild(grid);
      form.appendChild(notes.wrap);
      var check = make("input", { type: "checkbox", id: "whConfirmMeasured" });
      check.checked = !!initial.confirm;
      form.appendChild(make("label", { class: "wh-check", for: "whConfirmMeasured" }, [check, make("span", { text: T.confirm_measured })]));
      form.appendChild(actions(make("button", { id: "whSave", type: "submit", class: "btn-primary", text: T.save })));
    } else {
      form.appendChild(actions(make("a", { class: "wh-linkbtn", href: "#towing", text: T.back })));
    }
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var now = current();
      if (!calculator()) { announce(T.load_unavailable, true); return; }
      var inspection = D.inspect(now, now.__config || tow);
      if (!inspection.ok) { announce(inspection.reason === "invalid" ? T.invalid_current : T.no_current, true); return; }
      var name = rig.input.value.trim();
      if (!name) { announce(T.need_rig, true); rig.input.focus(); return; }
      if (!D.validDate(dateField.input.value) || dateField.input.value > D.today()) {
        announce(T.bad_date, true); dateField.input.focus(); return;
      }
      if (!check || !check.checked) { announce(T.need_confirm, true); if (check) check.focus(); return; }
      // Reuse the spelling already used for this rig.
      var existing = names.filter(function (n) { return D.rigKey(n) === D.rigKey(name); })[0];
      var made = D.create(now, {
        rig: existing || name, date: dateField.input.value, place: place.input.value,
        ticket: ticket.input.value, notes: notes.input.value
      }, now.__config || tow, cfg);
      if (made.error) { announce(T.invalid_current, true); return; }
      var result = D.add(made.record);
      if (result !== "saved") {
        announce(result === "full" ? fmt(T.full, { max: cfg.max_records }) : T.save_failed, true);
        return;
      }
      draft = null;
      selectedRig = D.rigKey(made.record.rig);
      mode = "record"; currentId = made.record.id; confirmation = null;
      render(true);
      announce(T.saved);
    });
    save.appendChild(form);
    box.appendChild(save);

    var history = card(T.history, "whHistory");
    box.appendChild(history);
    if (!list.length) { history.appendChild(p(T.empty)); return; }

    var rigs = [], seen = Object.create(null);
    list.forEach(function (r) {
      var k = D.rigKey(r.rig);
      if (!seen[k]) { seen[k] = true; rigs.push([k, r.rig]); }
    });
    if (!selectedRig || !seen[selectedRig]) {
      selectedRig = curName && seen[D.rigKey(curName)] ? D.rigKey(curName) : rigs[0][0];
    }
    var filter = select("whHistoryRig", T.history_rig, rigs, selectedRig);
    filter.input.addEventListener("change", function () {
      captureDraft(); selectedRig = filter.input.value; render(false);
      $("whHistoryRig").focus();
    });
    history.appendChild(filter.wrap);
    var mine = list.filter(function (r) { return D.rigKey(r.rig) === selectedRig; });
    history.appendChild(p(mine.length === 1 ? T.count_one : fmt(T.count, { count: mine.length }), "wh-hint"));
    var ul = make("ul", { class: "wh-list", id: "whList" });
    mine.forEach(function (r, i) {
      var title = optionLabel(r, mine);
      var b = button("whOpen_" + i, T.open, function () {
        captureDraft(); mode = "record"; currentId = r.id; confirmation = null; announce(""); render(true);
      });
      b.setAttribute("aria-label", T.open + ": " + label(r));
      b.setAttribute("data-record", r.id);
      var item = make("li", { class: "wh-item", "data-record": r.id }, [
        make("div", { class: "wh-item-main" }, [
          make("h3", { text: title }),
          badge(r.snapshot.overall, r.snapshot.overall_label),
          r.place ? p(r.place, "wh-hint") : null
        ]), b
      ]);
      ul.appendChild(item);
    });
    history.appendChild(ul);

    var compare = card(T.compare_title, "whCompareSection");
    box.appendChild(compare);
    if (mine.length < 2) { compare.appendChild(p(T.compare_need, "wh-hint")); return; }
    var opts = mine.map(function (r) { return [r.id, optionLabel(r, mine)]; });
    var first = select("whCompareFirst", T.compare_a, opts, mine[1].id);
    var second = select("whCompareSecond", T.compare_b, opts, mine[0].id);
    compare.appendChild(make("div", { class: "wh-grid" }, [first.wrap, second.wrap]));
    compare.appendChild(actions(button("whCompare", T.compare, function () {
      var x = get(first.input.value), y = get(second.input.value);
      if (!D.compare(x, y)) { announce(T.compare_same, true); focus($("whMessage")); return; }
      captureDraft(); announce("");
      pair = [x.id, y.id]; mode = "compare"; confirmation = null; render(true);
    }, "btn-primary")));
  }

  function backButton() {
    return actions(button("whBackList", T.back_list, function () {
      mode = "list"; confirmation = null; announce(""); render(true);
    }));
  }

  function detailRows(r) {
    var rows = [[T.rig_label, r.rig], [T.date, date(r.date)], [T.saved_at, stamp(r.saved_at)]];
    if (r.place) rows.push([T.place_label, r.place]);
    if (r.ticket) rows.push([T.ticket_label, r.ticket]);
    if (r.notes) rows.push([T.notes_label, r.notes]);
    return rows;
  }
  function checkLines(r, c) {
    var s = r.snapshot, lines = [];
    if (num(c.value)) lines.push(T.value + ": " + kg(c.value) + " (" + (c.basis === "direct" ? T.direct : T.derived) + ")");
    else lines.push(T.value + ": " + T.missing);
    if (c.id === "tbm_band") {
      var range = num(c.limit_low) && num(c.limit_high) ? fmt(T.band_range, { low: kg(c.limit_low), high: kg(c.limit_high) }) : T.missing;
      lines.push(fmt(T.band, { min: s.tbm_band.min_percent, max: s.tbm_band.max_percent }) + ". " + T.limit + ": " + range);
      if (num(c.percent)) lines.push(fmt(T.share, { value: fmt(T.percent, { value: c.percent }) }));
    } else {
      lines.push(T.limit + ": " + kg(c.limit));
      if (num(c.remaining) && c.status !== "skipped") {
        lines.push(c.remaining < 0 ? fmt(T.over_by, { value: kg(-c.remaining) }) : fmt(T.remaining, { value: kg(c.remaining) }));
      }
    }
    return lines;
  }
  function readingRows(r) {
    return D.readings.map(function (k) { return [r.snapshot.labels[k], kg(r.readings[k])]; });
  }
  function recordSections(r, prefix, headingLevel) {
    var s = r.snapshot, out = [];
    out.push(make("div", { class: "wh-overall is-" + s.overall }, [badge(s.overall, s.overall_label), p(s.overall_text)]));
    out.push(dl(detailRows(r)));
    out.push(p(T.snapshot, "wh-hint"));
    out.push(make(headingLevel, { text: T.readings }));
    out.push(dl(readingRows(r)));
    out.push(make(headingLevel, { text: T.limits }));
    out.push(dl(limitRows(r)));
    out.push(make(headingLevel, { text: T.results }));
    var ul = make("ul", { class: "wh-checks" });
    s.checks.forEach(function (c) {
      ul.appendChild(make("li", { class: "wh-result is-" + c.status, "data-check": c.id }, [
        make(headingLevel === "h3" ? "h4" : "h5", { text: c.title }),
        badge(c.status, c.status_label),
        c.text ? p(c.text) : null,
        p(checkLines(r, c).join(". "), "wh-hint")
      ]));
    });
    out.push(ul);
    if (s.notes.length) {
      out.push(make(headingLevel, { text: T.calculator_notes }));
      s.notes.forEach(function (n) { out.push(p(n)); });
    }
    return out;
  }
  function limitRows(r) {
    var s = r.snapshot;
    return D.limits.map(function (k) { return [s.labels[k], kg(r.limits[k])]; }).concat([
      [fmt(T.band_label || "", {}), fmt(T.band_value || "", { min: s.tbm_band.min_percent, max: s.tbm_band.max_percent })],
      [T.near_label, fmt(T.percent, { value: s.near_limit_percent })]
    ]);
  }

  function allSources(rs) {
    var out = [], seen = Object.create(null);
    rs.forEach(function (r) {
      r.snapshot.sources.forEach(function (s) {
        var key = s.url + "|" + s.name + "|" + s.reviewed;
        if (!seen[key]) { seen[key] = true; out.push(s); }
      });
    });
    return out;
  }
  function caveats(rs) {
    var out = [], seen = Object.create(null);
    rs.forEach(function (r) {
      var c = r.snapshot.caveat, key = c.text + "|" + c.certificate;
      if (!seen[key]) { seen[key] = true; out.push(c); }
    });
    return out;
  }
  function footer(box, rs) {
    var n = card(T.sources, "whSources");
    var ul = make("ul", { class: "wh-sources" });
    allSources(rs).forEach(function (s) {
      ul.appendChild(make("li", {}, [make("a", { href: s.url, target: "_blank", rel: "noopener noreferrer",
        text: fmt(T.source_detail, { name: s.name, date: s.reviewed }) })]));
    });
    n.appendChild(ul);
    caveats(rs).forEach(function (c) {
      n.appendChild(make("div", { class: "wh-caveat" }, [make("h3", { text: c.title }), p(c.text), p(c.certificate)]));
    });
    box.appendChild(n);
  }

  function confirmBox(r) {
    if (!confirmation) return null;
    var loading = confirmation === "load";
    var question = loading ? fmt(T.load_question, { date: date(r.date) }) : fmt(T.delete_question, { rig: r.rig, date: date(r.date) });
    var yes = button("whConfirmYes", loading ? T.load_yes : T.delete_yes, function () {
      var fresh = get(r.id);
      if (!fresh) { mode = "list"; confirmation = null; render(true); return; }
      if (loading) {
        confirmation = null;
        applyLoad(fresh);
      } else if (D.remove(fresh.id)) {
        confirmation = null; mode = "list"; currentId = null;
        render(true); announce(T.deleted);
      } else {
        announce(T.delete_failed, true);
      }
    }, loading ? "btn-primary" : "btn-secondary wh-danger");
    var no = button("whConfirmNo", T.cancel, function () {
      var previous = loading ? "whLoad" : "whDelete";
      confirmation = null; render(false); focus($(previous));
    });
    return make("div", { id: "whConfirmation", class: "wh-confirm", role: "group", "aria-labelledby": "whConfirmText", tabindex: "-1" }, [
      make("p", { id: "whConfirmText", text: question }), actions(yes, no)
    ]);
  }

  function applyLoad(r) {
    var c = calculator();
    if (!c) { render(false); announce(T.load_unavailable, true); return; }
    var data = { name: r.rig };
    Object.keys(r.readings).forEach(function (k) { data[k] = r.readings[k] === null ? "" : String(r.readings[k]); });
    Object.keys(r.limits).forEach(function (k) { data[k] = r.limits[k] === null ? "" : String(r.limits[k]); });
    draft = null;
    if (c.load(data, fmt(T.loaded, { date: date(r.date) }))) location.hash = "#towing";
  }

  function renderRecord(box, r) {
    box.appendChild(backButton());
    var n = card(label(r), "whRecord");
    var panel = confirmBox(r);
    if (panel) n.appendChild(panel);
    n.appendChild(actions(
      button("whPrint", T.print, function () { printReport(r, null); }, "btn-primary"),
      button("whLoad", T.load, function () {
        announce("");
        var c = calculator();
        if (!c) { announce(T.load_unavailable, true); return; }
        var fresh = get(r.id);
        if (!fresh) { mode = "list"; render(true); return; }
        var v = c.read();
        var has = Object.keys(v).some(function (k) {
          return k !== "__config" && k !== "__bad_input" && v[k] !== "" && v[k] !== null && v[k] !== undefined;
        }) || v.__bad_input;
        if (has) { confirmation = "load"; render(false); focus($("whConfirmation")); }
        else applyLoad(fresh);
      }),
      button("whDelete", T.delete, function () {
        announce(""); confirmation = "delete"; render(false); focus($("whConfirmation"));
      }, "btn-secondary wh-danger")
    ));
    recordSections(r, "single", "h3").forEach(function (x) { n.appendChild(x); });
    box.appendChild(n);
    footer(box, [r]);
    return n.firstChild;
  }

  function deltaText(d) {
    if (d.missing) {
      var reason = d.missing === "both" ? T.missing_both : d.missing === "from" ? T.missing_from : T.missing_to;
      return fmt(T.cannot_compare, { reason: reason });
    }
    if (d.delta === 0) return T.no_change;
    return d.delta > 0 ? fmt(T.delta_plus, { kg: kg(d.delta) }) : fmt(T.delta_minus, { kg: kg(Math.abs(d.delta)) });
  }
  function compareRow(kind, title, d, status) {
    var children = [
      make("h4", { text: title }),
      dl([[T.earlier, kg(d.from)], [T.later, kg(d.to)], [T.change, deltaText(d)]])
    ];
    (status || []).forEach(function (s) { children.push(p(s)); });
    return make("li", { class: "wh-result", "data-kind": kind, "data-field": d.id }, children);
  }
  function statusLines(c) {
    var out = [
      fmt(T.status_line, { from: c.first.status_label, to: c.second.status_label }),
      c.status_changed ? T.changed : T.same_status
    ];
    if (c.id === "tbm_band") {
      var a = c.first, b = c.second;
      if (a.limit_low !== b.limit_low || a.limit_high !== b.limit_high) {
        var range = function (x) { return num(x.limit_low) && num(x.limit_high) ? fmt(T.band_range, { low: kg(x.limit_low), high: kg(x.limit_high) }) : T.missing; };
        out.push(fmt(T.limit_change, { from: range(a), to: range(b) }));
      }
      if (num(a.percent) || num(b.percent)) {
        out.push(T.earlier + ": " + (num(a.percent) ? fmt(T.percent, { value: a.percent }) : T.missing) + ". " +
          T.later + ": " + (num(b.percent) ? fmt(T.percent, { value: b.percent }) : T.missing) + ".");
      }
    } else if (c.first.limit !== c.second.limit) {
      out.push(fmt(T.limit_change, { from: kg(c.first.limit), to: kg(c.second.limit) }));
    }
    return out;
  }
  function overallLine(cmp) {
    return T.overall + ". " + fmt(T.status_line, {
      from: cmp.first.snapshot.overall_label, to: cmp.second.snapshot.overall_label
    }) + " " + (cmp.first.snapshot.overall !== cmp.second.snapshot.overall ? T.changed : T.same_status) + ".";
  }
  function fieldLabel(cmp, k, store) {
    return cmp.first.snapshot.labels[k] || cmp.second.snapshot.labels[k] || cfg[store][k];
  }
  function sideText(d) { return T.earlier + ": " + kg(d.from) + ". " + T.later + ": " + kg(d.to) + ". " + T.change + ": " + deltaText(d) + "."; }

  function renderComparison(box, cmp) {
    box.appendChild(backButton());
    var n = card(T.compare_result, "whComparison");
    n.appendChild(actions(button("whPrint", T.print, function () { printReport(null, cmp); }, "btn-primary")));
    n.appendChild(p(cmp.first.rig, "wh-rig-name"));
    n.appendChild(p(T.compare_direction, "wh-hint"));
    n.appendChild(dl([
      [T.earlier, label(cmp.first)],
      [T.later, label(cmp.second)]
    ]));
    if (cmp.first.notes) n.appendChild(p(T.earlier + ". " + T.notes_label + ": " + cmp.first.notes, "wh-note"));
    if (cmp.second.notes) n.appendChild(p(T.later + ". " + T.notes_label + ": " + cmp.second.notes, "wh-note"));
    n.appendChild(p(overallLine(cmp), "wh-overall"));

    [["readings", T.readings], ["limits", T.limits]].forEach(function (g) {
      n.appendChild(make("h3", { text: g[1] }));
      var ul = make("ul", { class: "wh-checks" });
      cmp[g[0]].forEach(function (d) { ul.appendChild(compareRow(g[0], fieldLabel(cmp, d.id, g[0]), d)); });
      n.appendChild(ul);
    });
    n.appendChild(make("h3", { text: T.results }));
    var ul = make("ul", { class: "wh-checks" });
    cmp.checks.forEach(function (c) {
      ul.appendChild(compareRow("checks", c.second.title, c, statusLines(c)));
    });
    n.appendChild(ul);
    box.appendChild(n);
    footer(box, [cmp.first, cmp.second]);
    return n.firstChild;
  }

  function plain(rows) { return rows.map(function (r) { return r[0] + ": " + r[1]; }); }
  function printReport(r, cmp) {
    try {
      if (!window.OMPrint) throw new Error("print unavailable");
      var rs = cmp ? [cmp.first, cmp.second] : [r];
      // Use the latest stored copy only if the record still exists.
      if (rs.some(function (x) { return !get(x.id); })) { mode = "list"; render(true); return; }
      var sections = [];
      if (cmp) {
        sections.push({ heading: T.compare_result, paragraphs: [T.compare_direction, overallLine(cmp)] });
        [["readings", T.readings], ["limits", T.limits]].forEach(function (g) {
          sections.push({ heading: g[1], paragraphs: cmp[g[0]].map(function (d) {
            return fieldLabel(cmp, d.id, g[0]) + ". " + sideText(d);
          }) });
        });
        sections.push({ heading: T.results, paragraphs: cmp.checks.map(function (c) {
          return c.second.title + ". " + sideText(c) + " " + statusLines(c).join(". ") + ".";
        }) });
      }
      rs.forEach(function (x, i) {
        var prefix = cmp ? (i === 0 ? T.earlier : T.later) + ": " : "";
        var s = x.snapshot;
        sections.push({ heading: prefix + label(x), paragraphs: [] });
        sections[sections.length - 1].paragraphs = plain(detailRows(x)).concat([T.snapshot, T.overall + ": " + s.overall_label + ". " + s.overall_text]);
        sections.push({ heading: prefix + T.readings, paragraphs: plain(readingRows(x)) });
        sections.push({ heading: prefix + T.limits, paragraphs: plain(limitRows(x)) });
        sections.push({ heading: prefix + T.results, paragraphs: s.checks.map(function (c) {
          return c.title + ": " + c.status_label + ". " + checkLines(x, c).join(". ") + ". " + c.text;
        }) });
        if (s.notes.length) sections.push({ heading: prefix + T.calculator_notes, paragraphs: s.notes.slice() });
      });
      sections.push({ heading: T.sources, paragraphs: allSources(rs).map(function (s) {
        return fmt(T.source_detail, { name: s.name, date: s.reviewed }) + ". " + s.url;
      }) });
      var foot = [];
      caveats(rs).forEach(function (c) { foot.push(c.text.indexOf(c.title) === 0 ? c.text : c.title + ". " + c.text, c.certificate); });
      var printed = window.OMPrint;
      printed.print({
        title: cmp ? T.comparison_print : T.record_title,
        lines: [T.print_brand, fmt(T.printed, { date: date(D.today()) }), T.not_certificate],
        sections: sections, footer: foot
      });
    } catch (e) { announce(T.print_failed, true); }
  }

  function open() {
    if (!cfg) return;
    mode = "list"; confirmation = null;
    var v = current(), name = String(v.name || "").trim();
    if (name && records().records.some(function (r) { return D.rigKey(r.rig) === D.rigKey(name); })) selectedRig = D.rigKey(name);
    announce("");
    render(false);
  }

  document.addEventListener("om:weigh-shown", open);
  document.addEventListener("om:towing-ready", function () {
    if (cfg && !view.hidden && calculator()) {
      if (mode === "list") open();
      else { captureDraft(); render(false); }
    }
  });
  document.addEventListener("om:calculator-setups-restored", changedExternally);
  document.addEventListener("om:local-data-changed", changedExternally);
  window.addEventListener("storage", function (e) {
    if (D && (e.key === D.key || e.key === "om_towing_setups_v1" || e.key === null)) changedExternally();
  });
  function changedExternally() {
    if (!cfg || view.hidden) return;
    captureDraft();
    confirmation = null;
    render(false);
  }

  function getJson(url) {
    return fetch(url, { cache: "no-store" }).then(function (r) {
      if (!r.ok) throw new Error("unavailable");
      return r.json();
    });
  }
  Promise.all([getJson("/config/weigh.json"), getJson("/config/towing.json")]).then(function (r) {
    cfg = r[0]; tow = r[1]; T = cfg.text;
    view.setAttribute("data-ready", "true");
    if (location.hash === "#weigh") open();
  }).catch(function () {
    var box = $("weighContent");
    if (box) box.textContent = view.getAttribute("data-load-failed") || "";
  });
})();
