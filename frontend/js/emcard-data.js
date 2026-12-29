/* Personal emergency card storage. Device only: no network, logging or sync.
   read() returns a structured copy that other on-device features can reuse. */
(function () {
  "use strict";
  var KEY = "om_emergency_card_v1";
  var LIMITS = {"person":{"name":100,"age":30,"conditions":500,"allergies":500,"medications":500,"notes":500},"contact":{"name":100,"phone":40,"relationship":60},"vehicle":{"make_model":100,"colour":60,"rego":30},"caravan":{"make_model":100,"colour":60,"rego":30}};
  var MAX_PEOPLE = 20, GROUP_MAX = 999;
  function own(o, k) { return !!o && Object.prototype.hasOwnProperty.call(o, k); }
  function obj(o) { return !!o && typeof o === "object" && !Array.isArray(o); }
  function emptyGroup(g) {
    var out = {};
    Object.keys(LIMITS[g]).forEach(function (k) { out[k] = ""; });
    return out;
  }
  function empty() {
    return { schema: 1, updated_at: "", group_size: null, people: [], contact: emptyGroup("contact"), vehicle: emptyGroup("vehicle"), caravan: emptyGroup("caravan") };
  }
  function clean(x) {
    if (!obj(x) || x.schema !== 1) return null;
    var bad = false;
    function group(g, src) {
      var out = emptyGroup(g);
      if (src === undefined) return out;
      if (!obj(src)) { bad = true; return out; }
      Object.keys(LIMITS[g]).forEach(function (k) {
        if (!own(src, k)) return;
        if (typeof src[k] !== "string" || src[k].length > LIMITS[g][k]) { bad = true; return; }
        out[k] = src[k].trim();
      });
      return out;
    }
    var out = empty();
    if (x.group_size !== undefined && x.group_size !== null) {
      if (typeof x.group_size !== "number" || !Number.isInteger(x.group_size) || x.group_size < 1 || x.group_size > GROUP_MAX) bad = true;
      else out.group_size = x.group_size;
    }
    if (x.people !== undefined) {
      if (!Array.isArray(x.people) || x.people.length > MAX_PEOPLE) return null;
      x.people.forEach(function (p) {
        if (!obj(p)) { bad = true; return; }
        var person = group("person", p);
        if (hasValues(person)) out.people.push(person);
      });
    }
    ["contact", "vehicle", "caravan"].forEach(function (g) { out[g] = group(g, x[g]); });
    if (x.updated_at !== undefined) {
      if (typeof x.updated_at !== "string" || x.updated_at.length > 40 ||
          (x.updated_at !== "" && !isFinite(Date.parse(x.updated_at)))) bad = true;
      else out.updated_at = x.updated_at;
    }
    return bad || isEmpty(out) ? null : out;
  }
  function hasValues(g) { return Object.keys(g).some(function (k) { return g[k] !== ""; }); }
  function content(x) {
    return JSON.stringify([x.group_size, x.people, x.contact, x.vehicle, x.caravan]);
  }
  function isEmpty(x) {
    return x.group_size === null && !x.people.length && !hasValues(x.contact) && !hasValues(x.vehicle) && !hasValues(x.caravan);
  }
  function raw() {
    try { return { ok: true, value: localStorage.getItem(KEY) }; }
    catch (e) { return { ok: false, value: null }; }
  }
  function load() {
    var r = raw();
    if (!r.ok) return { ok: false, card: null, raw: null };
    if (r.value === null) return { ok: true, card: null, raw: null };
    try {
      var card = clean(JSON.parse(r.value));
      return { ok: !!card, card: card, raw: r.value };
    } catch (e) { return { ok: false, card: null, raw: r.value }; }
  }
  function changed() {
    document.dispatchEvent(new CustomEvent("om:emcard-changed"));
  }
  function write(card) {
    var c = clean(card);
    if (!c) return false;
    try { localStorage.setItem(KEY, JSON.stringify(c)); }
    catch (e) { return false; }
    changed();
    return true;
  }
  function save(card) {
    var c = clean(card);
    if (!c) return false;
    c.updated_at = new Date().toISOString();
    return write(c);
  }
  function clearPrint() {
    var a = document.getElementById("printArea");
    if (a && a.getAttribute("data-private") === "emcard") {
      a.textContent = "";
      a.removeAttribute("data-private");
    }
  }
  function remove() {
    try { localStorage.removeItem(KEY); }
    catch (e) { return false; }
    clearPrint();
    changed();
    return true;
  }
  function restore(card) {
    var incoming = clean(card);
    if (!incoming) return "invalid";
    var current = load();
    if (!current.ok) return "failed";
    if (!current.card) return write(incoming) ? "restored" : "failed";
    return content(current.card) === content(incoming) ? "same" : "conflict";
  }
  window.OMEmcard = {
    key: KEY, limits: LIMITS, maxPeople: MAX_PEOPLE,
    empty: empty, clean: clean, load: load, save: save, remove: remove,
    read: function () { return load().card; },
    restore: restore, replace: write, clearPrint: clearPrint,
    isEmpty: isEmpty, hasValues: hasValues
  };
})();
