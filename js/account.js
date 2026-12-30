/* TK Adventure Co. accounts UI: sign in, profile, rig, activity preferences, saved favorites.
   Needs js/auth.js and a configured Supabase project. With empty keys it adds nothing to the page. */
(function () {
  "use strict";
  var A = window.TT_AUTH;
  if (!A || !A.enabled()) return;

  var MAX_AVATAR = 2 * 1024 * 1024;
  var AVATAR_TYPES = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
  var ACTIVITIES = [
    { id: "offroad", label: "Off-road" },
    { id: "overland", label: "Overland" },
    { id: "hiking", label: "Hiking" },
    { id: "camping", label: "Camping" }
  ];
  var RIG_FIELDS = [
    { k: "make", label: "Make", ph: "Dodge" },
    { k: "model", label: "Model", ph: "Power Wagon" },
    { k: "year", label: "Year", ph: "2022", type: "number" },
    { k: "lift", label: "Lift", ph: "2 in" },
    { k: "tire_size", label: "Tire size", ph: "35x12.50R17" },
    { k: "winch", label: "Winch", ph: "12,000 lb" },
    { k: "lockers", label: "Lockers", ph: "Front and rear" },
    { k: "skids", label: "Skids", ph: "Full skid plates" }
  ];

  var overlay = null, panel = null, lastFocus = null, headBtn = null;
  var data = { profile: null, rig: null, prefs: [], avatarUrl: "" };
  var loadedFor = null;
  var extraSections = [];

  /* ---------- tiny DOM helper ---------- */
  function h(tag, attrs, kids) {
    var el = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      var v = attrs[k];
      if (v == null || v === false) return;
      if (k === "class") el.className = v;
      else if (k === "text") el.textContent = v;
      else if (k.slice(0, 2) === "on") el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? "" : v);
    });
    (kids || []).forEach(function (c) {
      if (c == null) return;
      el.appendChild(typeof c === "string" ? document.createTextNode(c) : c);
    });
    return el;
  }
  function db() { return A.client(); }
  function uid() { var u = A.user(); return u ? u.id : null; }
  function setStatus(el, msg, kind) {
    el.textContent = msg || "";
    el.className = "acct-status" + (kind ? " " + kind : "");
  }
  function errMsg(e) { return (e && e.message) ? A.friendly(e) : "Something went wrong. Try again."; }

  /* ---------- V2 Phase 3: account types ----------
     'individual' = research individual (default), 'club' = club/company, 'master' = owner.
     Signed out, or before the profile loads, the type is null. */
  var ACCOUNT_TYPES = { individual: "Research", club: "Club", master: "Master" };
  function getAccountType() {
    if (!uid() || !data.profile) return null;
    var t = data.profile.account_type;
    return Object.prototype.hasOwnProperty.call(ACCOUNT_TYPES, t) ? t : "individual";
  }
  function isMaster() { return getAccountType() === "master"; }
  function isClub() { return getAccountType() === "club"; }
  function isIndividual() { return getAccountType() === "individual"; }
  /* Research (individual) accounts cannot share photos. Profile pictures and favorites are unaffected. */
  function canSharePhotos() { var t = getAccountType(); return t === "club" || t === "master"; }
  function accountTypeLabel() { var t = getAccountType(); return t ? ACCOUNT_TYPES[t] : ""; }
  var TYPE_HELPERS = {
    getAccountType: getAccountType, isMaster: isMaster, isClub: isClub,
    isIndividual: isIndividual, canSharePhotos: canSharePhotos, accountTypeLabel: accountTypeLabel
  };

  /* ---------- header button ---------- */
  function mountHeaderButton() {
    var existing = document.getElementById("acct-btn");
    if (existing) {
      headBtn = existing;
      if (!headBtn.getAttribute("type")) headBtn.setAttribute("type", "button");
      headBtn.setAttribute("aria-haspopup", "dialog");
      if (!headBtn.querySelector(".acct-btn-av")) headBtn.insertBefore(h("span", { class: "acct-btn-av", "aria-hidden": "true" }), headBtn.firstChild);
      if (!headBtn.querySelector(".acct-btn-txt")) headBtn.appendChild(h("span", { class: "acct-btn-txt", text: "Log in" }));
      headBtn.addEventListener("click", openPanel);
      return;
    }
    var host = document.querySelector(".head-right");
    if (!host) return;
    headBtn = h("button", { type: "button", class: "acct-btn", id: "acct-btn", "aria-haspopup": "dialog", onclick: openPanel }, [
      h("span", { class: "acct-btn-av", "aria-hidden": "true" }),
      h("span", { class: "acct-btn-txt", text: "Log in" })
    ]);
    host.insertBefore(headBtn, host.firstChild);
  }
  function refreshHeaderButton() {
    if (!headBtn) return;
    var user = A.user();
    var av = headBtn.querySelector(".acct-btn-av");
    var txt = headBtn.querySelector(".acct-btn-txt");
    av.textContent = "";
    if (user) {
      var name = (data.profile && data.profile.display_name) || userLabel(user);
      txt.textContent = name;
      headBtn.classList.add("in");
      headBtn.setAttribute("aria-label", name ? "Account, " + name : "Your account");
      if (data.avatarUrl) av.appendChild(h("img", { src: data.avatarUrl, alt: "" }));
      else av.textContent = (name || "?").charAt(0).toUpperCase();
    } else {
      txt.textContent = "Log in";
      headBtn.setAttribute("aria-label", "Log in");
      headBtn.classList.remove("in");
    }
  }
  function userLabel(user) {
    var md = user.user_metadata || {};
    return md.display_name || md.username || (user.email || "").split("@")[0];
  }

  /* ---------- panel shell ---------- */
  function openPanel() {
    lastFocus = document.activeElement;
    if (!overlay) {
      panel = h("div", { class: "acct-panel", role: "dialog", "aria-modal": "true", "aria-labelledby": "acct-title", tabindex: "-1" });
      overlay = h("div", { class: "acct-overlay", onmousedown: function (e) { if (e.target === overlay) closePanel(); } }, [panel]);
      document.body.appendChild(overlay);
      document.addEventListener("keydown", onKey);
    }
    overlay.hidden = false;
    document.body.classList.add("acct-open");
    render();
    var first = panel.querySelector("input, button");
    (first || panel).focus();
  }
  function closePanel() {
    if (!overlay) return;
    overlay.hidden = true;
    document.body.classList.remove("acct-open");
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }
  function onKey(e) {
    if (!overlay || overlay.hidden) return;
    if (e.key === "Escape") { e.preventDefault(); closePanel(); return; }
    if (e.key !== "Tab") return;
    var f = panel.querySelectorAll("a[href], button:not([disabled]), input:not([disabled]), textarea, select");
    if (!f.length) return;
    var first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }
  /* Re-render the open account panel, but never throw away text the user is
     typing (e.g. while a favorites list refresh arrives). */
  function rerenderPreservingEdits() {
    if (!panel) return;
    var a = document.activeElement;
    if (uid() && a && panel.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && a.type !== "file") {
      renderPending = true;
      if (!a.__tkRerender) {
        a.__tkRerender = true;
        a.addEventListener("blur", function () {
          setTimeout(function () {
            if (renderPending && overlay && !overlay.hidden) { renderPending = false; rerenderPreservingEdits(); }
          }, 0);
        });
      }
      return;
    }
    renderPending = false;
    render();
  }
  var renderPending = false;

  var authView = "signin";
  var confirmEmail = "";
  var accountDeleted = false;
  var deleteStep = "";

  function render() {
    if (!panel) return;
    panel.textContent = "";
    var user = A.user();
    if (A.isRecovery && A.isRecovery()) { renderRecovery(); return; }
    if (mockDeleteEnabled() && !user && !accountDeleted) { renderMockAccount(); return; }
    if (!user) {
      if (accountDeleted) renderDeleted();
      else if (authView === "signup") renderSignUp();
      else if (authView === "forgot") renderForgot();
      else if (authView === "confirm") renderConfirmSent();
      else renderSignIn();
    } else renderAccount(user);
  }
  function titleBar(title, sub) {
    return h("div", { class: "acct-head" }, [
      h("div", {}, [h("h2", { id: "acct-title", text: title }), sub ? h("p", { class: "acct-sub", text: sub }) : null]),
      h("button", { type: "button", class: "acct-x", "aria-label": "Close account panel", onclick: closePanel, text: "\u00d7" })
    ]);
  }

  /* ---------- signed out ---------- */
  function switchAuth(view) {
    authView = view;
    render();
    var first = panel.querySelector("input, button");
    if (first) first.focus();
  }

  function authSwitch(prompt, action, view) {
    return h("p", { class: "acct-switch" }, [
      prompt + " ",
      h("button", { type: "button", class: "acct-link", text: action, onclick: function () { switchAuth(view); } })
    ]);
  }

  function renderSignIn() {
    var status = h("p", { class: "acct-status", role: "status" });
    var notice = A.urlAuthNotice ? A.urlAuthNotice() : null;
    if (notice) setStatus(status, notice.text, notice.kind);
    var user = h("input", { id: "acct-user", type: "text", autocomplete: "username", autocapitalize: "none", spellcheck: "false", required: true, placeholder: "you@email.com or username" });
    var pass = h("input", { id: "acct-pass", type: "password", autocomplete: "current-password", required: true });
    var btn = h("button", { type: "submit", class: "btn", text: "Sign in" });
    var form = h("form", { class: "acct-form", novalidate: true, onsubmit: function (e) {
      e.preventDefault();
      btn.disabled = true; setStatus(status, "Signing in\u2026");
      A.signIn(user.value, pass.value).then(function () {
        setStatus(status, "");
      }).catch(function (err) {
        setStatus(status, errMsg(err), "err");
        btn.disabled = false;
        pass.focus();
      });
    } }, [
      h("label", { for: "acct-user", text: "Email or username" }), user,
      h("label", { for: "acct-pass", text: "Password" }), pass,
      btn, status
    ]);
    panel.appendChild(titleBar("Sign in", "Save your rig, activity preferences and favorite parks and places to your account."));
    panel.appendChild(form);
    panel.appendChild(h("p", { class: "acct-fine" }, [
      h("button", { type: "button", class: "acct-link", text: "Forgot password?", onclick: function () { switchAuth("forgot"); } })
    ]));
    panel.appendChild(authSwitch("Need an account?", "Create one", "signup"));
    panel.appendChild(h("p", { class: "acct-fine", text: "You can search, plan trips and browse every page without an account." }));
  }

  function renderSignUp() {
    var status = h("p", { class: "acct-status", role: "status" });
    var email = h("input", { id: "acct-email", type: "email", autocomplete: "email", autocapitalize: "none", spellcheck: "false", required: true, placeholder: "you@email.com" });
    var display = h("input", { id: "acct-display", type: "text", autocomplete: "name", maxlength: "60", required: true, placeholder: "How your name appears" });
    var username = h("input", { id: "acct-username", type: "text", autocomplete: "username", autocapitalize: "none", spellcheck: "false", maxlength: "30", required: true, placeholder: "trailname" });
    var pass = h("input", { id: "acct-new-pass", type: "password", autocomplete: "new-password", required: true, minlength: String(A.minPassword || 8) });
    var pass2 = h("input", { id: "acct-new-pass2", type: "password", autocomplete: "new-password", required: true });
    var btn = h("button", { type: "submit", class: "btn", text: "Create account", disabled: true });
    var agree = h("input", { id: "acct-agree", type: "checkbox", required: true });
    function syncAgree() { btn.disabled = !agree.checked; }
    agree.addEventListener("change", syncAgree);
    display.addEventListener("input", function () {
      if (!username.dataset.touched) username.value = A.normalizeUsername(display.value);
    });
    username.addEventListener("input", function () { username.dataset.touched = "1"; });
    var form = h("form", { class: "acct-form", novalidate: true, onsubmit: function (e) {
      e.preventDefault();
      if (!agree.checked) { setStatus(status, "Confirm that you are 18 or older and agree to the Terms and Privacy Policy.", "err"); agree.focus(); return; }
      if (pass.value !== pass2.value) { setStatus(status, "Those passwords do not match.", "err"); pass2.focus(); return; }
      btn.disabled = true; setStatus(status, "Creating account\u2026");
      A.signUp({
        email: email.value,
        password: pass.value,
        displayName: display.value,
        username: username.value
      }).then(function (data) {
        confirmEmail = email.value.trim();
        if (data && data.session) {
          authView = "signin";
          setStatus(status, "");
          return;
        }
        authView = "confirm";
        render();
      }).catch(function (err) {
        setStatus(status, errMsg(err), "err");
        syncAgree();
      });
    } }, [
      h("label", { for: "acct-email", text: "Email" }), email,
      h("label", { for: "acct-display", text: "Display name" }), display,
      h("label", { for: "acct-username", text: "Username" }), username,
      h("label", { for: "acct-new-pass", text: "Password" }), pass,
      h("p", { class: "acct-hint", text: "At least " + (A.minPassword || 8) + " characters." }),
      h("label", { for: "acct-new-pass2", text: "Confirm password" }), pass2,
      h("label", { class: "acct-agree", for: "acct-agree" }, [
        agree,
        h("span", {}, [
          "I am 18 or older and agree to the ",
          h("a", { href: "terms.html", target: "_blank", rel: "noopener", text: "Terms", onclick: function (ev) { ev.stopPropagation(); } }),
          " and ",
          h("a", { href: "privacy.html", target: "_blank", rel: "noopener", text: "Privacy Policy", onclick: function (ev) { ev.stopPropagation(); } }),
          "."
        ])
      ]),
      btn, status
    ]);
    panel.appendChild(titleBar("Create account", "You must be 18 or older. New accounts start as a normal Research account. Club access still needs approval."));
    panel.appendChild(form);
    panel.appendChild(authSwitch("Already have an account?", "Sign in", "signin"));
  }

  function renderConfirmSent() {
    panel.appendChild(titleBar("Check your email", confirmEmail || "Confirm your address to finish signing up."));
    panel.appendChild(h("p", { class: "acct-confirm", text: "Check your email to confirm your account. Open the link in that message and you will return to this site, signed in." }));
    panel.appendChild(h("p", { class: "acct-fine", text: "If you do not see it, look in spam or wait a minute. Confirmation emails can be delayed." }));
    panel.appendChild(authSwitch("Already confirmed?", "Sign in", "signin"));
  }

  function renderForgot() {
    var status = h("p", { class: "acct-status", role: "status" });
    var user = h("input", { id: "acct-reset-user", type: "text", autocomplete: "username", autocapitalize: "none", spellcheck: "false", required: true, placeholder: "you@email.com or username" });
    var btn = h("button", { type: "submit", class: "btn", text: "Send reset email" });
    var form = h("form", { class: "acct-form", novalidate: true, onsubmit: function (e) {
      e.preventDefault();
      btn.disabled = true; setStatus(status, "Sending\u2026");
      A.resetPassword(user.value).then(function () {
        setStatus(status, "If that account exists, a reset email is on the way. Open the link to choose a new password.", "ok");
      }).catch(function (err) {
        setStatus(status, errMsg(err), "err");
      }).then(function () { btn.disabled = false; });
    } }, [
      h("label", { for: "acct-reset-user", text: "Email or username" }), user,
      btn, status
    ]);
    panel.appendChild(titleBar("Forgot password", "We will email a reset link to the address on the account."));
    panel.appendChild(form);
    panel.appendChild(authSwitch("Remembered it?", "Sign in", "signin"));
  }

  function renderRecovery() {
    var status = h("p", { class: "acct-status", role: "status" });
    var pass = h("input", { id: "acct-recover-pass", type: "password", autocomplete: "new-password", required: true });
    var pass2 = h("input", { id: "acct-recover-pass2", type: "password", autocomplete: "new-password", required: true });
    var btn = h("button", { type: "submit", class: "btn", text: "Save new password" });
    var form = h("form", { class: "acct-form", novalidate: true, onsubmit: function (e) {
      e.preventDefault();
      if (pass.value !== pass2.value) { setStatus(status, "Those passwords do not match.", "err"); return; }
      btn.disabled = true; setStatus(status, "Saving\u2026");
      A.updatePassword(pass.value).then(function () {
        setStatus(status, "Password updated. You are signed in.", "ok");
        render();
      }).catch(function (err) {
        setStatus(status, errMsg(err), "err");
        btn.disabled = false;
      });
    } }, [
      h("label", { for: "acct-recover-pass", text: "New password" }), pass,
      h("label", { for: "acct-recover-pass2", text: "Confirm new password" }), pass2,
      btn, status
    ]);
    panel.appendChild(titleBar("Choose a new password", "This reset link signs you in so you can set a new password."));
    panel.appendChild(form);
  }

  /* ---------- signed in ---------- */
  function renderAccount(user) {
    var name = (data.profile && data.profile.display_name) || userLabel(user);
    var head = titleBar("Your account", user.email);
    var type = getAccountType();
    if (type) {
      head.querySelector("h2").insertAdjacentElement("afterend",
        h("span", { class: "acct-type-badge acct-type-" + type, text: ACCOUNT_TYPES[type], title: "Account type: " + ACCOUNT_TYPES[type] }));
    }
    panel.appendChild(head);
    if (type === "individual") {
      panel.appendChild(h("p", { class: "acct-type-note", text: "Photo sharing is disabled for research accounts. Your profile picture and favorites stay available." }));
    }
    var body = h("div", { class: "acct-body" });
    panel.appendChild(body);
    body.appendChild(profileSection(user, name));
    body.appendChild(rigSection());
    body.appendChild(prefsSection());
    extraSections.forEach(function (fn) {
      try { var el = fn(user); if (el) body.appendChild(el); } catch (e) { console.error("account section failed", e); }
    });
    body.appendChild(deleteSection());
    body.appendChild(h("div", { class: "acct-foot" }, [
      h("button", { type: "button", class: "btn alt", text: "Sign out", onclick: function () {
        A.signOut().catch(function (e) { alert(errMsg(e)); });
      } })
    ]));
  }

  function renderDeleted() {
    panel.appendChild(titleBar("Account deleted", "Your account is closed."));
    panel.appendChild(h("p", { class: "acct-confirm", text: "Your account was deleted. You are signed out. Trail, park, and restroom ratings and suggested pins you submitted stay on the map without your name." }));
    panel.appendChild(authSwitch("Want to browse the map?", "Close", "signin"));
    var closeBtn = panel.querySelector(".acct-switch .acct-link");
    if (closeBtn) closeBtn.onclick = function () { accountDeleted = false; closePanel(); };
  }

  function mockDeleteEnabled() {
    try {
      var host = String(location.hostname || "");
      var local = host === "localhost" || host === "127.0.0.1";
      return local && /(?:^|[?&])mockDelete=1(?:&|$)/.test(String(location.search || ""));
    } catch (e) {
      return false;
    }
  }

  function finishDeleted() {
    accountDeleted = true;
    deleteStep = "";
    var done = A.user() ? A.signOut() : Promise.resolve();
    return done.catch(function () {}).then(function () {
      render();
    });
  }

  function storageError(err, fallback) {
    var m = (err && (err.message || err.error || err.msg)) || fallback;
    return new Error(m);
  }

  function removeOwnAvatars(client, userId) {
    var bucket = client.storage.from("avatars");
    return bucket.list(userId, { limit: 100 }).then(function (listed) {
      if (listed.error) throw storageError(listed.error, "Could not list your profile picture. Account deletion stopped.");
      var files = (listed.data || []).filter(function (f) { return f && f.name; });
      if (!files.length) return null;
      var paths = files.map(function (f) { return userId + "/" + f.name; });
      return bucket.remove(paths).then(function (removed) {
        if (removed.error) throw storageError(removed.error, "Could not remove your profile picture. Account deletion stopped.");
      });
    });
  }

  function mockStorageBucket() {
    var store = window.__tkMockStorage || (window.__tkMockStorage = { listed: [], removed: [] });
    return {
      list: function (folder) {
        store.listed.push(folder);
        return Promise.resolve({ data: [{ name: "avatar-1.jpg" }], error: null });
      },
      remove: function (paths) {
        if (/(?:^|[?&])mockAvatarFail=1(?:&|$)/.test(String(location.search || ""))) {
          return Promise.resolve({ data: null, error: { message: "Could not remove your profile picture. Account deletion stopped." } });
        }
        store.removed = paths.slice();
        return Promise.resolve({ data: paths, error: null });
      }
    };
  }

  function deleteMyAccount() {
    if (mockDeleteEnabled()) {
      var mockUser = "mock-user";
      return Promise.resolve()
        .then(function () { return removeOwnAvatars({ storage: { from: function () { return mockStorageBucket(); } } }, mockUser); });
    }
    var client = db();
    var userId = uid();
    if (!client || !userId) return Promise.reject(new Error("Sign in to delete your account."));
    return client.rpc("tk_account_delete_guard").then(function (res) {
      if (res.error) throw res.error;
      return removeOwnAvatars(client, userId);
    }).then(function () {
      return client.rpc("delete_my_account");
    }).then(function (res) {
      if (res.error) throw res.error;
      return res.data;
    });
  }

  function renderMockAccount() {
    panel.appendChild(titleBar("Your account", "mock-delete@localhost"));
    var body = h("div", { class: "acct-body" });
    panel.appendChild(body);
    body.appendChild(h("p", { class: "acct-hint", text: "Local mock account for checking the delete flow. This does not call the live database." }));
    body.appendChild(deleteSection());
  }

  function deleteSection() {
    var status = h("p", { class: "acct-status", role: "status" });
    if (deleteStep !== "confirm") {
      return section("Delete account", "This removes your profile, saved places, vehicles, and club memberships. Ratings and suggested pins stay, without your name.", [
        h("button", { type: "button", class: "btn alt", text: "Delete account", onclick: function () {
          deleteStep = "confirm";
          render();
        } })
      ]);
    }
    var typed = h("input", { id: "acct-delete-confirm", type: "text", autocomplete: "off", spellcheck: "false", placeholder: "DELETE" });
    var go = h("button", { type: "button", class: "btn", text: "Permanently delete account", disabled: true });
    typed.addEventListener("input", function () {
      go.disabled = typed.value.trim() !== "DELETE";
    });
    go.addEventListener("click", function () {
      if (typed.value.trim() !== "DELETE") {
        setStatus(status, "Type DELETE to confirm.", "err");
        typed.focus();
        return;
      }
      go.disabled = true;
      setStatus(status, "Deleting account\u2026");
      deleteMyAccount().then(function () {
        return finishDeleted();
      }).catch(function (err) {
        setStatus(status, errMsg(err), "err");
        go.disabled = typed.value.trim() !== "DELETE";
      });
    });
    return section("Confirm delete", "Type DELETE to permanently close this account. This cannot be undone.", [
      h("label", { for: "acct-delete-confirm", text: "Type DELETE" }), typed,
      h("div", { class: "acct-delete-actions" }, [
        go,
        h("button", { type: "button", class: "btn alt", text: "Cancel", onclick: function () {
          deleteStep = "";
          render();
        } })
      ]),
      status
    ]);
  }

  function section(title, hint, kids) {
    return h("section", { class: "acct-sec" }, [h("h3", { text: title }), hint ? h("p", { class: "acct-hint", text: hint }) : null].concat(kids));
  }

  /* profile: avatar + display name */
  function profileSection(user, name) {
    var status = h("p", { class: "acct-status", role: "status" });
    var avBox = h("div", { class: "acct-avatar" });
    function paintAvatar() {
      avBox.textContent = "";
      if (data.avatarUrl) avBox.appendChild(h("img", { src: data.avatarUrl, alt: "Your profile picture" }));
      else avBox.appendChild(h("span", { "aria-hidden": "true", text: (name || "?").charAt(0).toUpperCase() }));
    }
    paintAvatar();
    var file = h("input", { type: "file", id: "acct-file", accept: "image/jpeg,image/png,image/webp", class: "acct-file", onchange: function () {
      var f = file.files && file.files[0];
      file.value = "";
      if (!f) return;
      if (!AVATAR_TYPES[f.type]) { setStatus(status, "Choose a JPG, PNG or WebP image.", "err"); return; }
      if (f.size > MAX_AVATAR) { setStatus(status, "That image is " + (f.size / 1048576).toFixed(1) + " MB. The limit is 2 MB.", "err"); return; }
      setStatus(status, "Uploading\u2026");
      uploadAvatar(f).then(function () {
        setStatus(status, "Profile picture updated.", "ok");
        paintAvatar(); refreshHeaderButton();
      }).catch(function (e) { setStatus(status, errMsg(e), "err"); });
    } });
    var nameIn = h("input", { id: "acct-name", type: "text", maxlength: "60", value: name, autocomplete: "name" });
    var save = h("button", { type: "button", class: "btn", text: "Save name", onclick: function () {
      var v = nameIn.value.trim();
      if (!v) { setStatus(status, "Enter a display name.", "err"); return; }
      save.disabled = true;
      upsertProfile({ display_name: v }).then(function () {
        setStatus(status, "Name saved.", "ok"); refreshHeaderButton();
      }).catch(function (e) { setStatus(status, errMsg(e), "err"); }).then(function () { save.disabled = false; });
    } });
    return section("Profile", "JPG, PNG or WebP, up to 2 MB.", [
      h("div", { class: "acct-row" }, [avBox, h("div", { class: "acct-col" }, [
        h("label", { for: "acct-file", class: "btn alt acct-filebtn", text: "Upload picture" }), file
      ])]),
      h("label", { for: "acct-name", text: "Display name" }), nameIn, save, status
    ]);
  }

  function upsertProfile(patch) {
    var row = Object.assign({ id: uid() }, patch);
    return db().from("profiles").upsert(row, { onConflict: "id" }).select().single().then(function (res) {
      if (res.error) throw res.error;
      data.profile = res.data;
    });
  }
  function signedAvatar(path) {
    if (!path) return Promise.resolve("");
    return db().storage.from("avatars").createSignedUrl(path, 3600).then(function (res) {
      return res.error || !res.data ? "" : res.data.signedUrl;
    });
  }
  function uploadAvatar(file) {
    var old = data.profile && data.profile.avatar_path;
    var path = uid() + "/avatar-" + Date.now() + "." + AVATAR_TYPES[file.type];
    return db().storage.from("avatars").upload(path, file, { contentType: file.type, upsert: false }).then(function (res) {
      if (res.error) throw res.error;
      return upsertProfile({ avatar_path: path });
    }).then(function () {
      if (old && old !== path) db().storage.from("avatars").remove([old]);
      return signedAvatar(path);
    }).then(function (url) { data.avatarUrl = url; });
  }

  /* rig */
  function rigSection() {
    var status = h("p", { class: "acct-status", role: "status" });
    var rig = data.rig || {};
    var inputs = {};
    var grid = h("div", { class: "acct-grid" });
    RIG_FIELDS.forEach(function (f) {
      var attrs = { id: "rig-" + f.k, type: f.type || "text", placeholder: f.ph, maxlength: f.type ? null : "80", value: rig[f.k] == null ? "" : String(rig[f.k]) };
      if (f.type === "number") { attrs.min = "1900"; attrs.max = "2100"; attrs.inputmode = "numeric"; }
      inputs[f.k] = h("input", attrs);
      grid.appendChild(h("div", {}, [h("label", { for: "rig-" + f.k, text: f.label }), inputs[f.k]]));
    });
    var notes = h("textarea", { id: "rig-notes", rows: "3", maxlength: "1000", placeholder: "Anything else about your rig, like recovery gear, fridge, roof tent\u2026" });
    notes.value = rig.notes || "";
    var save = h("button", { type: "button", class: "btn", text: "Save rig", onclick: function () {
      var row = { user_id: uid(), notes: notes.value.trim() || null };
      RIG_FIELDS.forEach(function (f) {
        var v = inputs[f.k].value.trim();
        row[f.k] = v === "" ? null : (f.type === "number" ? parseInt(v, 10) : v);
      });
      if (row.year != null && (isNaN(row.year) || row.year < 1900 || row.year > 2100)) { setStatus(status, "Year must be between 1900 and 2100.", "err"); return; }
      save.disabled = true;
      db().from("rigs").upsert(row, { onConflict: "user_id" }).select().single().then(function (res) {
        if (res.error) throw res.error;
        data.rig = res.data;
        setStatus(status, "Rig saved.", "ok");
      }).catch(function (e) { setStatus(status, errMsg(e), "err"); }).then(function () { save.disabled = false; });
    } });
    return section("About your rig", "Make, model, year and mods.", [grid, h("label", { for: "rig-notes", text: "Notes" }), notes, save, status]);
  }

  /* preferences */
  function prefsSection() {
    var status = h("p", { class: "acct-status", role: "status" });
    var boxes = {};
    var wrap = h("div", { class: "acct-chips", role: "group", "aria-label": "Activity preferences" });
    ACTIVITIES.forEach(function (a) {
      var cb = h("input", { type: "checkbox", id: "pref-" + a.id, value: a.id });
      cb.checked = data.prefs.indexOf(a.id) >= 0;
      boxes[a.id] = cb;
      wrap.appendChild(h("label", { class: "acct-chip", for: "pref-" + a.id }, [cb, h("span", { text: a.label })]));
    });
    var save = h("button", { type: "button", class: "btn", text: "Save preferences", onclick: function () {
      var picked = ACTIVITIES.filter(function (a) { return boxes[a.id].checked; }).map(function (a) { return a.id; });
      save.disabled = true;
      db().from("preferences").upsert({ user_id: uid(), activities: picked }, { onConflict: "user_id" }).select().single().then(function (res) {
        if (res.error) throw res.error;
        data.prefs = res.data.activities || [];
        setStatus(status, "Preferences saved.", "ok");
      }).catch(function (e) { setStatus(status, errMsg(e), "err"); }).then(function () { save.disabled = false; });
    } });
    return section("Activity preferences", "Pick as many as you like.", [wrap, save, status]);
  }

  /* ---------- data loading ---------- */
  function loadAccountData() {
    var id = uid();
    if (!id) { data = { profile: null, rig: null, prefs: [], avatarUrl: "" }; loadedFor = null; return Promise.resolve(); }
    var c = db();
    return Promise.all([
      c.from("profiles").select("*").eq("id", id).maybeSingle(),
      c.from("rigs").select("*").eq("user_id", id).maybeSingle(),
      c.from("preferences").select("*").eq("user_id", id).maybeSingle()
    ]).then(function (r) {
      data.profile = r[0].data || null;
      data.rig = r[1].data || null;
      data.prefs = (r[2].data && r[2].data.activities) || [];
      var failed = r.filter(function (x) { return x.error; })[0];
      if (failed) console.error("TK Adventure Co. account load:", failed.error);
      return signedAvatar(data.profile && data.profile.avatar_path);
    }).then(function (url) { data.avatarUrl = url; loadedFor = id; });
  }

  function onAuthChange() {
    var id = uid();
    var p = (id && id !== loadedFor) || !id ? loadAccountData() : Promise.resolve();
    p.catch(function (e) { console.error(e); }).then(function () {
      if (window.TrailTrip && TrailTrip.applyAccountPrefs) TrailTrip.applyAccountPrefs(data.prefs);
      refreshHeaderButton();
      /* Don't rebuild an in-progress sign-in form when the initial session
         arrives; testers may already be typing. Rebuild when signed in (to
         show account data) or when the sign-in fields are not on screen. */
      if (overlay && !overlay.hidden) {
        if (uid() || A.isRecovery() || !panel.querySelector("#acct-user")) rerenderPreservingEdits();
      }
    });
  }

  function start() {
    mountHeaderButton();
    A.onChange(onAuthChange);
    A.init().then(function () {
      var notice = A.urlAuthNotice && A.urlAuthNotice();
      if (notice || (A.isRecovery && A.isRecovery())) openPanel();
    }).catch(function (e) {
      console.error("TK Adventure Co. accounts:", e);
      if (headBtn) { headBtn.querySelector(".acct-btn-txt").textContent = "Accounts unavailable"; headBtn.disabled = true; }
    });
  }
  /* Extra account sections (club management lives in js/club-manage.js). */
  function loadExtra(src, then) {
    var sc = document.createElement("script");
    sc.src = src; sc.async = true;
    if (then) sc.onload = then;
    document.head.appendChild(sc);
  }
  window.TT_ACCOUNT = {
    open: openPanel, close: closePanel,
    getAccountType: getAccountType, isMaster: isMaster, isClub: isClub,
    isIndividual: isIndividual, canSharePhotos: canSharePhotos, accountTypeLabel: accountTypeLabel,
    h: h, db: db, uid: uid, section: section, setStatus: setStatus, errMsg: errMsg,
    registerSection: function (fn) {
      extraSections.push(fn);
      if (overlay && !overlay.hidden && A.user()) rerenderPreservingEdits();
    },
    /* Lets extra sections (My Favorites) refresh the open panel in place. */
    refresh: function () {
      if (overlay && !overlay.hidden && A.user()) rerenderPreservingEdits();
    },
    isOpen: function () { return !!(overlay && !overlay.hidden); }
  };
  Object.keys(TYPE_HELPERS).forEach(function (k) { A[k] = TYPE_HELPERS[k]; });
  /* Standalone GPX app: legacy club-manage/notify extras are not loaded here. */
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
