/* TK Adventure Co. accounts: Supabase auth wrapper.
   Does nothing (and loads nothing) until SUPABASE_URL and SUPABASE_ANON_KEY are set in js/config.js. */
(function () {
  "use strict";
  var CFG = window.TT_CONFIG || {};
  var URL_ = String(CFG.SUPABASE_URL || "").trim().replace(/\/+$/, "");
  var KEY = String(CFG.SUPABASE_ANON_KEY || "").trim();
  var SDK = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.min.js";
  var EMAIL_DOMAIN = "tkadventures.test";

  var client = null;
  var loading = null;
  var listeners = [];
  var session = null;

  function enabled() { return !!(URL_ && KEY); }

  /* "Kim Ugh" / "kimugh" / " KIM-UGH " -> kimugh@tkadventures.test; a real email passes through. */
  function usernameToEmail(input) {
    var s = String(input || "").trim();
    if (!s) return "";
    if (s.indexOf("@") >= 0) return s.toLowerCase();
    var u = s.toLowerCase().replace(/[^a-z0-9]/g, "");
    return u ? u + "@" + EMAIL_DOMAIN : "";
  }

  function loadSdk() {
    if (window.supabase && window.supabase.createClient) return Promise.resolve();
    return new Promise(function (resolve, reject) {
      var s = document.createElement("script");
      s.src = SDK;
      s.async = true;
      s.onload = function () { resolve(); };
      s.onerror = function () { reject(new Error("Could not load the Supabase library. Check your connection.")); };
      document.head.appendChild(s);
    });
  }

  function notify(event) {
    listeners.slice().forEach(function (fn) { try { fn(session, event); } catch (e) { console.error(e); } });
  }

  function init() {
    if (!enabled()) return Promise.resolve(null);
    if (loading) return loading;
    loading = loadSdk().then(function () {
      client = window.supabase.createClient(URL_, KEY, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false }
      });
      client.auth.onAuthStateChange(function (event, sess) {
        session = sess || null;
        /* Defer so we never call Supabase from inside its own auth callback. */
        setTimeout(function () { notify(event); }, 0);
      });
      return client.auth.getSession().then(function (res) {
        session = (res && res.data && res.data.session) || null;
        notify("INITIAL_SESSION");
        return client;
      });
    }).catch(function (err) {
      loading = null;
      throw err;
    });
    return loading;
  }

  function friendly(err) {
    var m = (err && err.message) || "Something went wrong.";
    if (/invalid login credentials/i.test(m)) return "That username or password did not match. Check both and try again.";
    if (/email not confirmed/i.test(m)) return "That account's email is not confirmed yet.";
    if (/failed to fetch|network/i.test(m)) return "Could not reach the account service. Check your connection and try again.";
    return m;
  }

  function signIn(userOrEmail, password) {
    var email = usernameToEmail(userOrEmail);
    if (!email || !password) return Promise.reject(new Error("Enter your username (or email) and password."));
    return init().then(function (c) {
      return c.auth.signInWithPassword({ email: email, password: password });
    }).then(function (res) {
      if (res.error) throw new Error(friendly(res.error));
      return res.data;
    });
  }

  function signOut() {
    return init().then(function (c) { return c.auth.signOut(); }).then(function (res) {
      if (res && res.error) throw new Error(friendly(res.error));
    });
  }

  window.TT_AUTH = {
    enabled: enabled,
    init: init,
    client: function () { return client; },
    session: function () { return session; },
    user: function () { return session && session.user ? session.user : null; },
    usernameToEmail: usernameToEmail,
    signIn: signIn,
    signOut: signOut,
    friendly: friendly,
    onChange: function (fn) { listeners.push(fn); }
  };
})();
