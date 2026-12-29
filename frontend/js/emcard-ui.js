/* Personal emergency card (#emcard). Local display and editing only; all user content is text. */
(function () {
  "use strict";
  var root = document.getElementById("view-emcard"), D = window.OMEmcard;
  if (!root || !D) return;
  var cfg = null, T = null, mode = "view", baseRaw = null, initialForm = "", discardArmed = false, seq = 0;
  function $(id) { return document.getElementById(id); }
  function f(key, values) {
    return String(T[key] == null ? "" : T[key]).replace(/\{(\w+)\}/g, function (m, k) {
      return values && Object.prototype.hasOwnProperty.call(values, k) ? String(values[k]) : m;
    });
  }
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = String(text);
    return e;
  }
  function button(id, text, cls, fn) {
    var b = el("button", cls || "btn-secondary", text);
    b.type = "button";
    if (id) b.id = id;
    b.addEventListener("click", fn);
    return b;
  }
  function date(iso) {
    if (!iso) return "";
    try {
      return new Date(iso).toLocaleString("en-AU", { timeZone: "Australia/Melbourne", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
    } catch (e) { return iso.slice(0, 10); }
  }
  function message(text, error) {
    var m = $("emcMsg");
    m.textContent = text || "";
    m.hidden = !text;
    if (error && text) {
      if (text && m.focus) m.focus();
    }
  }
  function focusTitle() {
    var t = $("emcardTitle");
    if (!root.hidden) {
      t.focus({ preventScroll: true });
      window.scrollTo(0, 0);
    }
  }
  function sections(card) {
    var out = [];
    function add(heading, g, values, pre) {
      var rows = (pre || []).slice();
      Object.keys(cfg.fields[g]).forEach(function (k) {
        if (values[k]) rows.push({ label: cfg.fields[g][k].label, value: values[k], key: k });
      });
      if (rows.length) out.push({ heading: heading, rows: rows });
    }
    if (card.group_size !== null) out.push({ heading: cfg.sections.group, rows: [{ label: T.group, value: String(card.group_size), key: "group_size" }] });
    card.people.forEach(function (p, i) {
      // Show the name as the person's heading only when there is one.
      var heading = p.name || f("person", { number: i + 1 });
      var copy = Object.assign({}, p, { name: "" });
      var start = out.length;
      add(heading, "person", copy);
      if (out.length === start) out.push({ heading: heading, rows: [] });
    });
    ["contact", "vehicle", "caravan"].forEach(function (g) { add(cfg.sections[g], g, card[g]); });
    return out;
  }
  function mismatch(card) { return card.group_size !== null && card.people.length > card.group_size; }
  function printCard() {
    var state = D.load();
    if (!state.ok || !state.card) { showView(); return; }
    var card = state.card;
    if (!window.OMPrint) { message(T.print_failed, true); return; }
    var spec = {
      title: T.title,
      lines: [f("last_saved", { date: date(card.updated_at) }), T.read_hint],
      sections: sections(card).map(function (s) {
        return { heading: s.heading, paragraphs: s.rows.map(function (r) { return r.label + ": " + r.value; }) };
      }),
      footer: [T.blank_note, T.print_footer]
    };
    window.OMPrint.print(spec);
    var a = $("printArea");
    if (a && a.childNodes.length) a.setAttribute("data-private", "emcard");
  }
  function placePrivacy(afterContent) {
    var privacy = $("emcPrivacy"), content = $("emcContent");
    if (afterContent) content.parentNode.insertBefore(privacy, content.nextSibling);
    else content.parentNode.insertBefore(privacy, $("emcMsg"));
  }
  function showView(note) {
    mode = "view"; discardArmed = false;
    var box = $("emcContent"), state = D.load();
    box.textContent = "";
    placePrivacy(!!(state.ok && state.card));
    if (note !== undefined) message(note);
    if (!state.ok) {
      box.appendChild(el("p", "tow-note", T.read_failed));
      var badActions = el("div", "tow-actions");
      badActions.appendChild(button("emcDelete", T.delete, "btn-secondary btn-danger", confirmDelete));
      box.appendChild(badActions);
      return;
    }
    if (!state.card) {
      box.appendChild(el("p", "emc-empty", T.empty));
      var a = el("div", "tow-actions");
      a.appendChild(button("emcCreate", T.create, "btn-primary", startEdit));
      box.appendChild(a);
      return;
    }
    var card = state.card;
    box.appendChild(el("p", "emc-read-hint", T.read_hint));
    var read = el("div", "emc-read");
    read.id = "emcRead";
    sections(card).forEach(function (s) {
      var sec = el("section", "emc-card");
      sec.appendChild(el("h2", "", s.heading));
      if (s.rows.length) {
        var dl = el("dl");
        s.rows.forEach(function (r) {
          var row = el("div", "emc-row" + (r.key === "allergies" ? " emc-allergy" : ""));
          row.appendChild(el("dt", "", r.label));
          row.appendChild(el("dd", "", r.value));
          dl.appendChild(row);
        });
        sec.appendChild(dl);
      }
      read.appendChild(sec);
    });
    box.appendChild(read);
    if (mismatch(card)) box.appendChild(el("p", "tow-note", T.group_mismatch));
    box.appendChild(el("p", "tow-hint", T.blank_note));
    if (card.updated_at) box.appendChild(el("p", "tow-hint", f("last_saved", { date: date(card.updated_at) })));
    var actions = el("div", "tow-actions emc-actions");
    actions.appendChild(button("emcEdit", T.edit, "btn-primary", startEdit));
    actions.appendChild(button("emcPrint", T.print, "btn-secondary", printCard));
    actions.appendChild(button("emcDelete", T.delete, "btn-secondary btn-danger", confirmDelete));
    box.appendChild(actions);
  }
  function confirmDelete() {
    mode = "delete";
    var box = $("emcContent");
    box.textContent = "";
    message("");
    var panel = el("section", "emc-card emc-confirm");
    panel.id = "emcDeleteConfirm";
    panel.setAttribute("role", "group");
    panel.setAttribute("aria-labelledby", "emcDeleteTitle");
    var h = el("h2", "", T.delete_title); h.id = "emcDeleteTitle";
    panel.appendChild(h);
    panel.appendChild(el("p", "", T.delete_text));
    var a = el("div", "tow-actions");
    a.appendChild(button("emcDeleteCancel", T.delete_cancel, "btn-secondary", function () {
      showView(""); var b = $("emcDelete"); if (b) b.focus();
    }));
    a.appendChild(button("emcDeleteYes", T.delete_confirm, "btn-secondary btn-danger", function () {
      if (D.remove()) { showView(T.deleted); focusTitle(); }
      else message(T.delete_failed, true);
    }));
    panel.appendChild(a);
    box.appendChild(panel);
    $("emcDeleteCancel").focus();
  }
  function field(group, key, value, prefix) {
    var def = cfg.fields[group][key], id = prefix + "_" + key;
    var wrap = el("div", "tow-field");
    var label = el("label", "", def.label); label.htmlFor = id;
    var input = el(def.type === "textarea" ? "textarea" : "input");
    input.id = id;
    if (def.type === "textarea") input.rows = 2;
    else input.type = def.type === "tel" ? "tel" : "text";
    input.maxLength = def.max;
    input.value = value || "";
    input.setAttribute("autocomplete", "off");
    input.setAttribute("spellcheck", "false");
    input.setAttribute("data-emc-field", key);
    wrap.appendChild(label); wrap.appendChild(input);
    if (def.hint) {
      var hint = el("p", "tow-hint", def.hint); hint.id = id + "Hint";
      input.setAttribute("aria-describedby", hint.id);
      wrap.appendChild(hint);
    }
    return wrap;
  }
  function groupFields(container, group, values, prefix) {
    var grid = el("div", "emc-grid");
    Object.keys(cfg.fields[group]).forEach(function (k) {
      var w = field(group, k, values[k], prefix);
      if (cfg.fields[group][k].type === "textarea") w.classList.add("emc-wide");
      grid.appendChild(w);
    });
    container.appendChild(grid);
  }
  function personRows() { return Array.prototype.slice.call($("emcPeople").querySelectorAll(".emc-person")); }
  function labelPeople() {
    personRows().forEach(function (row, i) {
      row.querySelector("legend").textContent = f("person", { number: i + 1 });
      row.querySelector("[data-emc-remove]").setAttribute("aria-label", f("remove_person_label", { number: i + 1 }));
    });
  }
  function addPerson(values, focus) {
    if (personRows().length >= cfg.max_people) { message(f("too_many", { max: cfg.max_people }), true); return; }
    var fs = el("fieldset", "emc-person");
    fs.appendChild(el("legend", ""));
    var empty = {};
    Object.keys(cfg.fields.person).forEach(function (k) { empty[k] = ""; });
    groupFields(fs, "person", values || empty, "emc_p" + (++seq));
    var rm = button(null, T.remove_person, "btn-secondary", function () {
      var next = fs.nextElementSibling || fs.previousElementSibling;
      fs.remove(); labelPeople();
      if (next) next.querySelector("input, textarea").focus();
      else $("emcAddPerson").focus();
      $("emcLive").textContent = T.person_removed;
    });
    rm.setAttribute("data-emc-remove", "");
    fs.appendChild(rm);
    $("emcPeople").appendChild(fs);
    labelPeople();
    if (focus) fs.querySelector("input").focus();
  }
  function collect() {
    var card = D.empty(), errors = [];
    root.querySelectorAll("[aria-invalid]").forEach(function (x) { x.removeAttribute("aria-invalid"); });
    var g = $("emc_group_size"), gv = g.value.trim();
    if ((g.validity && g.validity.badInput) || (gv !== "" && (!/^\d+$/.test(gv) || Number(gv) < cfg.group_size.min || Number(gv) > cfg.group_size.max))) {
      errors.push(f("invalid_group", { min: cfg.group_size.min, max: cfg.group_size.max }));
      g.setAttribute("aria-invalid", "true");
    } else if (gv !== "") card.group_size = Number(gv);
    function read(container, group, prefix) {
      var out = {};
      container.querySelectorAll(":scope .emc-grid [data-emc-field]").forEach(function (input) {
        var k = input.getAttribute("data-emc-field"), def = cfg.fields[group][k];
        out[k] = input.value.trim();
        if (out[k].length > def.max) {
          errors.push(f("invalid_field", { field: prefix + def.label, max: def.max }));
          input.setAttribute("aria-invalid", "true");
        }
      });
      return out;
    }
    personRows().forEach(function (row, i) {
      var p = read(row, "person", f("person", { number: i + 1 }) + ": ");
      if (D.hasValues(p)) card.people.push(p);
    });
    ["contact", "vehicle", "caravan"].forEach(function (name) {
      card[name] = read($("emc_" + name), name, cfg.sections[name] + ": ");
    });
    return { card: card, errors: errors };
  }
  function formSnapshot() {
    var form = $("emcForm");
    if (!form) return "";
    return JSON.stringify(Array.prototype.map.call(form.querySelectorAll("input,textarea"), function (x) { return x.value; }));
  }
  function startEdit() {
    var state = D.load();
    if (!state.ok) { showView(""); return; }
    var card = state.card || D.empty();
    baseRaw = state.raw;
    mode = "edit"; discardArmed = false;
    placePrivacy(false);
    message(""); $("emcLive").textContent = "";
    var box = $("emcContent"); box.textContent = "";
    var form = el("form", "tow-form"); form.id = "emcForm";
    form.setAttribute("novalidate", "");
    form.setAttribute("autocomplete", "off");
    form.appendChild(el("p", "emc-read-hint", T.all_optional));

    var gw = el("div", "tow-field emc-group");
    var gl = el("label", "", cfg.group_size.label); gl.htmlFor = "emc_group_size";
    var gi = el("input"); gi.id = "emc_group_size"; gi.type = "number";
    gi.setAttribute("inputmode", "numeric"); gi.min = String(cfg.group_size.min); gi.max = String(cfg.group_size.max); gi.step = "1";
    gi.setAttribute("autocomplete", "off"); gi.setAttribute("aria-describedby", "emc_group_sizeHint");
    gi.value = card.group_size === null ? "" : String(card.group_size);
    var gh = el("p", "tow-hint", cfg.group_size.hint); gh.id = "emc_group_sizeHint";
    gw.appendChild(gl); gw.appendChild(gi); gw.appendChild(gh); form.appendChild(gw);

    var people = el("section", "emc-edit-section");
    people.appendChild(el("h2", "", cfg.sections.people));
    var list = el("div"); list.id = "emcPeople"; people.appendChild(list);
    var addActions = el("div", "tow-actions");
    addActions.appendChild(button("emcAddPerson", T.add_person, "btn-secondary", function () { addPerson(null, true); }));
    people.appendChild(addActions); form.appendChild(people);

    ["contact", "vehicle", "caravan"].forEach(function (g) {
      var det = el("details", "sol-details emc-details");
      det.id = "emc_" + g;
      det.appendChild(el("summary", "", cfg.sections[g]));
      groupFields(det, g, card[g], "emc_" + g);
      det.open = D.hasValues(card[g]);
      form.appendChild(det);
    });
    var actions = el("div", "tow-actions emc-actions");
    var save = el("button", "btn-primary", T.save); save.type = "submit"; save.id = "emcSave";
    actions.appendChild(save);
    actions.appendChild(button("emcCancel", T.cancel, "btn-secondary", function () {
      if (formSnapshot() !== initialForm && !discardArmed) {
        discardArmed = true;
        $("emcCancel").textContent = cfg.cancel_confirm;
        message(T.discard);
        return;
      }
      showView(""); focusTitle();
    }));
    form.appendChild(actions);
    box.appendChild(form);
    if (card.people.length) card.people.forEach(function (p) { addPerson(p, false); });
    else addPerson(null, false);
    initialForm = formSnapshot();
    form.addEventListener("input", function () {
      if (discardArmed) {
        discardArmed = false;
        $("emcCancel").textContent = T.cancel;
        message("");
      }
    });
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var r = collect();
      if (r.errors.length) {
        var first = form.querySelector("[aria-invalid=true]");
        if (first && first.closest("details")) first.closest("details").open = true;
        message(r.errors.join(" "), true); return;
      }
      if (D.isEmpty(r.card)) { message(T.invalid, true); return; }
      var current = D.load();
      if (!current.ok && current.raw === null) { message(T.save_failed, true); return; }
      if (current.raw !== baseRaw || !current.ok) { message(T.conflict, true); return; }
      saving = true;
      var ok = D.save(r.card);
      saving = false;
      if (!ok) { message(T.save_failed, true); return; }
      showView(T.saved); focusTitle();
    });
    focusTitle();
  }
  var saving = false;
  function externalChange() {
    if (!cfg) return;
    var state = D.load();
    if (!state.card) D.clearPrint();
    if (mode === "edit") {
      // Deleting the card elsewhere also discards an open editor containing its private details.
      if (state.ok && !state.card && baseRaw !== null) {
        showView(root.hidden ? "" : T.deleted);
        return;
      }
      if (state.raw !== baseRaw) message(T.conflict);
      return;
    }
    showView(root.hidden ? "" : T.updated_elsewhere);
  }
  function init() {
    T = cfg.text;
    showView("");
    document.addEventListener("om:emcard-changed", function () {
      if (!saving) externalChange();
    });
    window.addEventListener("storage", function (e) {
      if (e.key === D.key || e.key === null) externalChange();
    });
    document.addEventListener("om:emcard-shown", function () {
      if (mode !== "edit") showView("");
    });
    window.addEventListener("hashchange", function () {
      // Leaving during a deletion confirmation cancels that confirmation.
      if (mode === "delete" && location.hash !== "#emcard") showView("");
    });
    root.setAttribute("data-ready", "true");
  }
  fetch("/config/emcard.json", { cache: "no-store" })
    .then(function (r) { if (!r.ok) throw new Error("unavailable"); return r.json(); })
    .then(function (c) { cfg = c; init(); })
    .catch(function () {
      var m = $("emcMsg");
      m.textContent = root.getAttribute("data-load-failed") || "";
      m.hidden = false;
    });
})();
