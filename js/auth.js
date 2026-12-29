/* TK Adventure Co. accounts: Supabase auth wrapper.
   Does nothing (and loads nothing) until SUPABASE_URL and SUPABASE_ANON_KEY are set in js/config.js. */
(function () {
  "use strict";
  var CFG = window.TT_CONFIG || {};
  var URL_ = String(CFG.SUPABASE_URL || "").trim().replace(/\/+$/, "");
  var KEY = String(CFG.SUPABASE_ANON_KEY || "").trim();
  var SDK = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.min.js";
  var EMAIL_DOMAIN = "tkadventures.test";
  var MIN_PASSWORD = 8;

  var client = null;
  var loading = null;
  var listeners = [];
  var session = null;
  var recoveryMode = false;

  function enabled() { return !!(URL_ && KEY); }

  /* Current site URL, including the GitHub Pages /tk-adventures/ base or the
     custom-domain root. Used as emailRedirectTo so confirmation and reset
     links return to whichever host the person signed up from. */
  function siteRedirectUrl() {
    var path = String(window.location.pathname || "/");
    path = path.replace(/index\.html$/i, "");
    if (path.slice(-1) !== "/") path += "/";
    return window.location.origin + path;
  }

  /* "Kim Ugh" / "kimugh" / " KIM-UGH " -> kimugh@tkadventures.test; a real email passes through. */
  function usernameToEmail(input) {
    var s = String(input || "").trim();
    if (!s) return "";
    if (s.indexOf("@") >= 0) return s.toLowerCase();
    var u = s.toLowerCase().replace(/[^a-z0-9]/g, "");
    return u ? u + "@" + EMAIL_DOMAIN : "";
  }

  function normalizeUsername(input) {
    return String(input || "").trim().toLowerCase().replace(/[^a-z0-9]/g, "");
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
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
      });
      client.auth.onAuthStateChange(function (event, sess) {
        session = sess || null;
        if (event === "PASSWORD_RECOVERY") recoveryMode = true;
        if (event === "SIGNED_OUT") recoveryMode = false;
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
    if (/invalid login credentials/i.test(m)) return "That email, username, or password did not match. Check both and try again.";
    if (/email not confirmed/i.test(m)) return "Confirm your email first. Check your inbox for the TK Adventure Co. message.";
    if (/user already registered|already been registered/i.test(m)) return "That email already has an account. Sign in, or use Forgot password.";
    if (/password should be at least|password is known to be weak|weak password/i.test(m)) return "Use a password with at least " + MIN_PASSWORD + " characters.";
    if (/rate limit|over_email_send_rate_limit|email rate/i.test(m)) return "Too many emails were sent just now. Wait a bit and try again.";
    if (/signup.*disabled|signups not allowed/i.test(m)) return "New accounts are not open yet. Try again later.";
    if (/failed to fetch|network/i.test(m)) return "Could not reach the account service. Check your connection and try again.";
    return m;
  }

  function signIn(userOrEmail, password) {
    var email = usernameToEmail(userOrEmail);
    if (!email || !password) return Promise.reject(new Error("Enter your email (or username) and password."));
    return init().then(function (c) {
      return c.auth.signInWithPassword({ email: email, password: password });
    }).then(function (res) {
      if (res.error) throw new Error(friendly(res.error));
      return res.data;
    });
  }

  function signUp(opts) {
    opts = opts || {};
    var email = String(opts.email || "").trim().toLowerCase();
    var password = String(opts.password || "");
    var displayName = String(opts.displayName || "").trim();
    var username = normalizeUsername(opts.username || displayName);
    if (!email || email.indexOf("@") < 0) return Promise.reject(new Error("Enter a valid email address."));
    if (password.length < MIN_PASSWORD) return Promise.reject(new Error("Use a password with at least " + MIN_PASSWORD + " characters."));
    if (!displayName) return Promise.reject(new Error("Enter a display name."));
    if (username.length < 3) return Promise.reject(new Error("Username must be at least 3 letters or numbers."));
    return init().then(function (c) {
      return c.auth.signUp({
        email: email,
        password: password,
        options: {
          emailRedirectTo: siteRedirectUrl(),
          data: { username: username, display_name: displayName }
        }
      });
    }).then(function (res) {
      if (res.error) throw new Error(friendly(res.error));
      return res.data;
    });
  }

  function resetPassword(emailOrUser) {
    var email = usernameToEmail(emailOrUser);
    if (!email || email.indexOf("@") < 0) return Promise.reject(new Error("Enter the email or username for the account."));
    return init().then(function (c) {
      return c.auth.resetPasswordForEmail(email, { redirectTo: siteRedirectUrl() });
    }).then(function (res) {
      if (res.error) throw new Error(friendly(res.error));
    });
  }

  function updatePassword(password) {
    password = String(password || "");
    if (password.length < MIN_PASSWORD) return Promise.reject(new Error("Use a password with at least " + MIN_PASSWORD + " characters."));
    return init().then(function (c) {
      return c.auth.updateUser({ password: password });
    }).then(function (res) {
      if (res.error) throw new Error(friendly(res.error));
      recoveryMode = false;
      return res.data;
    });
  }

  function signOut() {
    return init().then(function (c) { return c.auth.signOut(); }).then(function (res) {
      if (res && res.error) throw new Error(friendly(res.error));
    });
  }

  function urlAuthNotice() {
    var hash = String(window.location.hash || "").replace(/^#/, "");
    var search = String(window.location.search || "").replace(/^\?/, "");
    var params = new URLSearchParams(hash || search);
    var err = params.get("error_description") || params.get("error");
    if (err) return { kind: "err", text: decodeURIComponent(err.replace(/\+/g, " ")) };
    var type = params.get("type");
    if (type === "signup" || type === "email" || type === "invite") {
      return { kind: "ok", text: "Email confirmed. You are signed in." };
    }
    if (type === "recovery") {
      recoveryMode = true;
      return { kind: "ok", text: "Choose a new password for your account." };
    }
    return null;
  }

  window.TT_AUTH = {
    enabled: enabled,
    init: init,
    client: function () { return client; },
    session: function () { return session; },
    user: function () { return session && session.user ? session.user : null; },
    usernameToEmail: usernameToEmail,
    normalizeUsername: normalizeUsername,
    siteRedirectUrl: siteRedirectUrl,
    minPassword: MIN_PASSWORD,
    signIn: signIn,
    signUp: signUp,
    resetPassword: resetPassword,
    updatePassword: updatePassword,
    signOut: signOut,
    friendly: friendly,
    isRecovery: function () { return recoveryMode; },
    urlAuthNotice: urlAuthNotice,
    onChange: function (fn) { listeners.push(fn); }
  };
})();
