/* TK Adventure Co. — Master Admin premium toggle.
   Self-contained Account panel section so it does not depend on js/master-admin.js.
   Search a user, then turn premium on or off. RPCs re-check master on the server. */
(function () {
  "use strict";
  var A = window.TT_AUTH;
  var ACC = window.TT_ACCOUNT;
  if (!A || !A.enabled() || !ACC || !ACC.registerSection) return;

  var h = ACC.h;
  var db = ACC.db;
  var uid = ACC.uid;

  var state = {
    ownerId: null,
    accounts: [],
    loaded: false,
    loading: false,
    error: "",
    query: "",
    busy: {},
    messages: {}
  };
  var rootEl = null;

  function isMaster() { return !!(ACC.isMaster && ACC.isMaster()); }

  function resetFor(id) {
    if (state.ownerId === id) return;
    state.ownerId = id;
    state.accounts = [];
    state.loaded = false;
    state.error = "";
    state.query = "";
    state.busy = {};
    state.messages = {};
  }

  function rpcError(e) {
    var m = (e && e.message) ? String(e.message) : "";
    if (/forbidden|master account required/i.test(m)) return "Only the master account can do that.";
    if (ACC.errMsg) return ACC.errMsg(e);
    return m || "Something went wrong. Try again.";
  }

  function matches(a, q) {
    if (!q) return true;
    var hay = [a.display_name, a.username, a.email, a.account_type].join(" ").toLowerCase();
    return q.toLowerCase().split(/\s+/).every(function (part) { return hay.indexOf(part) !== -1; });
  }

  function loadAccounts(force) {
    if (state.loading || (state.loaded && !force)) {
      paint();
      return Promise.resolve();
    }
    state.loading = true;
    state.error = "";
    return db().rpc("tk_admin_list_premium_accounts").then(function (res) {
      if (res.error) throw res.error;
      state.accounts = res.data || [];
      state.loaded = true;
    }).catch(function (e) {
      state.error = rpcError(e);
    }).then(function () {
      state.loading = false;
      paint();
    });
    return Promise.resolve();
  }

  function paint() {
    if (!rootEl || !rootEl.isConnected) rootEl = document.getElementById("master-premium-root") || rootEl;
    if (!rootEl) return;
    if (!isMaster()) { rootEl.textContent = ""; rootEl.hidden = true; return; }
    var active = document.activeElement;
    var keepSearch = active && rootEl.contains(active) && active.getAttribute("data-mp-focus") === "search";
    var selStart = keepSearch && typeof active.selectionStart === "number" ? active.selectionStart : null;
    var selEnd = keepSearch && typeof active.selectionEnd === "number" ? active.selectionEnd : null;
    rootEl.textContent = "";
    rootEl.hidden = false;

    var search = h("input", {
      type: "search",
      id: "mp-acct-search",
      class: "ma-search",
      placeholder: "Search name, username or email",
      "aria-label": "Search accounts for premium",
      autocomplete: "off",
      value: state.query,
      "data-mp-focus": "search",
      oninput: function () {
        state.query = search.value;
        var list = rootEl.querySelector(".mp-list");
        if (list) list.replaceWith(accountList());
      }
    });
    rootEl.appendChild(h("div", { class: "ma-toolbar" }, [search]));

    if (state.loading && !state.loaded) {
      rootEl.appendChild(h("p", { class: "acct-empty", text: "Loading accounts\u2026" }));
    } else if (state.error) {
      rootEl.appendChild(h("p", { class: "acct-status err", role: "alert", text: state.error }));
    } else {
      rootEl.appendChild(accountList());
    }

    if (keepSearch) {
      var f = rootEl.querySelector('[data-mp-focus="search"]');
      if (f) {
        f.focus();
        if (selStart != null) { try { f.setSelectionRange(selStart, selEnd); } catch (e) { /* ignore */ } }
      }
    }
  }

  function accountList() {
    var q = state.query.trim();
    var rows = state.accounts.filter(function (a) { return matches(a, q); });
    var list = h("ul", { class: "ma-list mp-list", "data-mp-list": "premium" });
    if (!rows.length) {
      list.appendChild(h("li", { class: "acct-empty", text: q ? "No accounts match \u201c" + q + "\u201d." : "No accounts yet." }));
      return list;
    }
    rows.forEach(function (a) { list.appendChild(accountRow(a)); });
    return list;
  }

  function accountRow(a) {
    var name = a.display_name || a.username || (a.email || "").split("@")[0] || "Account";
    var type = a.account_type || "individual";
    var treatedPremium = type === "master" || type === "club";
    var on = !!a.premium || treatedPremium;
    var busy = !!state.busy[a.id];
    var meta = [];
    if (a.username) meta.push("@" + a.username);
    if (a.email) meta.push(a.email);
    var note = treatedPremium
      ? (type === "master" ? "Master accounts already use premium saved-area limits." : "Club accounts already use premium saved-area limits.")
      : (a.premium ? "Premium is on. Saved-area limits are 30 areas, unlimited favorites per area." : "Free limits: 3 saved areas, 8 favorites per area.");

    var toggle = h("button", {
      type: "button",
      class: "btn sm" + (a.premium ? " alt" : ""),
      text: busy ? "Saving\u2026" : (a.premium ? "Turn premium off" : "Turn premium on"),
      "data-mp-toggle": a.id,
      disabled: busy || treatedPremium,
      title: treatedPremium ? note : "",
      onclick: function () { setPremium(a, !a.premium); }
    });

    var msg = state.messages[a.id];
    return h("li", { class: "ma-row mp-row", "data-mp-account": a.id }, [
      h("div", { class: "ma-title-line" }, [
        h("b", { class: "ma-title", text: name }),
        h("span", { class: "acct-type-badge acct-type-" + type, text: type === "master" ? "Master" : type === "club" ? "Club" : "Research" }),
        h("span", { class: "mp-pill" + (on ? " on" : ""), text: on ? "Premium limits" : "Free limits" }),
        a.id === uid() ? h("span", { class: "ma-you", text: "You" }) : null
      ]),
      h("span", { class: "ma-sub", text: meta.join(" \u00b7 ") }),
      h("span", { class: "ma-sub ma-sub-dim", text: note }),
      h("div", { class: "ma-actions" }, [toggle]),
      h("p", { class: "acct-status ma-msg" + (msg && msg.kind ? " " + msg.kind : ""), role: "status", text: msg ? msg.text : "" })
    ]);
  }

  function setPremium(a, next) {
    var name = a.display_name || a.username || "account";
    state.busy[a.id] = true;
    state.messages[a.id] = { text: "Saving\u2026", kind: "" };
    paint();
    db().rpc("tk_admin_set_premium", { target_user_id: a.id, new_premium: next }).then(function (res) {
      if (res.error) throw res.error;
      a.premium = next;
      a.premium_source = next ? "master" : null;
      state.messages[a.id] = {
        text: next ? name + " is on premium." : name + " is back on free saved-area limits.",
        kind: "ok"
      };
    }).catch(function (e) {
      state.messages[a.id] = { text: rpcError(e), kind: "err" };
    }).then(function () {
      state.busy[a.id] = false;
      paint();
    });
  }

  function accountSection() {
    if (!isMaster()) { rootEl = null; return null; }
    resetFor(uid());
    rootEl = h("div", { class: "mp-root", id: "master-premium-root" });
    var sec = h("section", { class: "acct-sec mp-sec", "data-section": "master-premium" }, [
      h("div", { class: "ma-head" }, [
        h("h3", { text: "Premium access" }),
        h("button", {
          type: "button", class: "btn alt sm ma-refresh", text: "Refresh",
          onclick: function () { state.messages = {}; loadAccounts(true); }
        })
      ]),
      h("p", { class: "acct-hint", text: "Search an account and turn premium on or off. There is no payment yet; this flag is ready for billing later. Master and club accounts already use premium saved-area limits." }),
      rootEl
    ]);
    paint();
    loadAccounts().then(paint);
    return sec;
  }

  ACC.registerSection(accountSection);

  window.TK_MASTER_PREMIUM = {
    refresh: function () { loadAccounts(true); },
    state: function () { return state; }
  };
})();
