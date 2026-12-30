/* TK Adventure Co. — Rich Item Detail Popup Window with On-Demand Photo & Info.
   Fetches real photos on demand from:
   1. Import-resolved Commons filename (tags.photo) hotlinked via Special:FilePath
   2. Direct OSM image URL or Wikimedia Commons file/category
   3. OSM wikipedia / wikidata tag (Wikipedia REST summary API: thumbnail + extract)
   4. Tight nearby Wikipedia / Wikimedia Commons geosearch (~250m)
   5. Graceful styled category visual header fallback (zero broken images) + "View photos on Google" link.

   V2 Phase 1 — photo-first popups for every non-radio item:
   - Pre-resolved photoUrl / photoCredit (e.g. OHV catalog) render immediately with no network wait.
   - Persistent localStorage cache (tk_photo_cache_v1): 14-day TTL for hits, 3-day TTL for misses,
     max 300 entries with least-recently-used eviction.
   - Tailored illustrated category/subtype hero banners (inline SVG, no external assets) when no
     free photo exists, keeping the "View photos on Google" action.
   - preload(item) warms the cache + image ahead of a click (used by side-list hover/focus).
   - Ham / GMRS / NOAA radio items (category === "radio") stay details-first: no hero, no lookup. */
(function () {
  "use strict";

  var photoCache = {}; // in-memory (per page load), also de-dupes concurrent lookups
  var inflight = {};
  var STORE_KEY = "tk_photo_cache_v2";
  var THUMB_W = 400;
  var HIT_TTL_MS = 14 * 24 * 60 * 60 * 1000;
  var MISS_TTL_MS = 3 * 24 * 60 * 60 * 1000;
  var MAX_ENTRIES = 300;
  var preloadedImages = {};
  var openItem = null;
  var openSeq = 0;


  /* ---------- Persistent photo cache (localStorage) ---------- */
  function storage() {
    try {
      if (typeof localStorage === "undefined" || !localStorage) return null;
      return localStorage;
    } catch (e) {
      return null;
    }
  }

  function readStore() {
    var st = storage();
    if (!st) return {};
    try {
      var raw = st.getItem(STORE_KEY);
      var obj = raw ? JSON.parse(raw) : {};
      return obj && typeof obj === "object" && !Array.isArray(obj) ? obj : {};
    } catch (e) {
      return {};
    }
  }

  function writeStore(obj) {
    var st = storage();
    if (!st) return;
    try {
      st.setItem(STORE_KEY, JSON.stringify(obj));
    } catch (e) {
      // Quota exceeded: drop the oldest half and retry once
      try {
        var keys = Object.keys(obj).sort(function (a, b) { return (obj[a].a || 0) - (obj[b].a || 0); });
        keys.slice(0, Math.ceil(keys.length / 2)).forEach(function (k) { delete obj[k]; });
        st.setItem(STORE_KEY, JSON.stringify(obj));
      } catch (e2) { /* storage unavailable; memory cache still works */ }
    }
  }

  function cacheKey(item) {
    if (item.id) return String(item.id);
    return "xy:" + Number(item.lat).toFixed(5) + "," + Number(item.lon).toFixed(5) + ":" + String(item.name || "");
  }

  function cacheGet(key) {
    var store = readStore();
    var ent = store[key];
    if (!ent || typeof ent !== "object") return null;
    var now = Date.now();
    var ttl = ent.m && ent.m.url ? HIT_TTL_MS : MISS_TTL_MS;
    if (!ent.t || now - ent.t > ttl) {
      delete store[key];
      writeStore(store);
      return null;
    }
    ent.a = now;
    writeStore(store);
    return ent.m || null;
  }

  function cachePut(key, media) {
    var store = readStore();
    var now = Date.now();
    store[key] = {
      t: now,
      a: now,
      m: {
        url: media.url || "",
        credit: media.credit || "",
        creditUrl: media.creditUrl || "",
        extract: media.extract || "",
        wikiUrl: media.wikiUrl || ""
      }
    };
    // Drop expired entries first, then evict least-recently-used until within the cap
    Object.keys(store).forEach(function (k) {
      var e = store[k];
      var ttl = e && e.m && e.m.url ? HIT_TTL_MS : MISS_TTL_MS;
      if (!e || !e.t || now - e.t > ttl) delete store[k];
    });
    var keys = Object.keys(store);
    if (keys.length > MAX_ENTRIES) {
      keys.sort(function (a, b) { return (store[a].a || 0) - (store[b].a || 0); });
      keys.slice(0, keys.length - MAX_ENTRIES).forEach(function (k) { delete store[k]; });
    }
    writeStore(store);
  }

  function isRadio(item) {
    return !!item && item.category === "radio";
  }

  function preResolvedPhoto(item) {
    var url = String(item.photoUrl || "").trim();
    if (!/^https:\/\//i.test(url)) return null;
    return {
      url: url,
      credit: item.photoCredit || "",
      creditUrl: item.photoCreditUrl || "",
      extract: "",
      wikiUrl: ""
    };
  }

  function warmImage(url) {
    if (!url || preloadedImages[url] || typeof Image === "undefined") return;
    try {
      var img = new Image();
      img.decoding = "async";
      img.src = url;
      preloadedImages[url] = img;
    } catch (e) { /* ignore */ }
  }

  function esc(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function googleMapsUrl(lat, lon) {
    return "https://www.google.com/maps/dir/?api=1&destination=" + lat.toFixed(6) + "," + lon.toFixed(6);
  }
  function appleMapsUrl(lat, lon, name) {
    return "https://maps.apple.com/?daddr=" + lat.toFixed(6) + "," + lon.toFixed(6) + "&q=" + encodeURIComponent(name || "Destination");
  }
  function googlePhotosUrl(item) {
    var q = [item.name, item.address || "", item.subtype || ""].filter(Boolean).join(" ").trim();
    if (!q) q = item.lat.toFixed(4) + "," + item.lon.toFixed(4);
    return "https://www.google.com/search?tbm=isch&q=" + encodeURIComponent(q);
  }

  function shortUrl(url) {
    return String(url || "").replace(/^https?:\/\/(www\.)?/i, "").replace(/\/$/, "");
  }

  function fetchJson(url, timeoutMs) {
    var ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, timeoutMs || 6500);
    return fetch(url, { headers: { Accept: "application/json" }, signal: ctrl ? ctrl.signal : undefined })
      .then(function (r) { return r.ok ? r.json() : null; })
      .catch(function () { return null; })
      .finally(function () { clearTimeout(timer); });
  }

  function stripHtml(html) {
    return String(html || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  }

  function commonsFilenameFromUrl(url) {
    try {
      var u = new URL(String(url || ""), "https://commons.wikimedia.org");
      if (!/wikimedia\.org$/i.test(u.hostname) && !/wikipedia\.org$/i.test(u.hostname)) return "";
      var path = decodeURIComponent(u.pathname || "");
      var thumb = path.match(/\/wikipedia\/commons\/thumb\/[^/]+\/[^/]+\/([^/]+)\//i);
      if (thumb) return commonsFilename(thumb[1]);
      var direct = path.match(/\/wikipedia\/commons\/[^/]+\/[^/]+\/([^/]+)$/i);
      if (direct) return commonsFilename(direct[1]);
      if (path.indexOf("/wiki/") >= 0) {
        var title = path.split("/wiki/")[1] || "";
        if (/^Special:FilePath\//i.test(title)) title = title.replace(/^Special:FilePath\//i, "");
        return commonsFilename(title);
      }
    } catch (e) { /* ignore */ }
    return "";
  }

  function commonsFilename(raw) {
    var s = String(raw || "").trim();
    if (!s || /^Category:/i.test(s)) return "";
    if (/^https?:\/\//i.test(s) || s.indexOf("//") === 0) {
      return commonsFilenameFromUrl(s.indexOf("//") === 0 ? "https:" + s : s);
    }
    s = s.replace(/_/g, " ").trim();
    if (/^File:/i.test(s)) s = s.slice(5).trim();
    if (!s || s.indexOf("/") >= 0 || /^Category:/i.test(s)) return "";
    if (!/\.(jpe?g|png|webp)$/i.test(s)) return "";
    return s;
  }

  function commonsFilePage(filename) {
    return "https://commons.wikimedia.org/wiki/File:" + encodeURIComponent(String(filename || "").replace(/ /g, "_")).replace(/%2F/g, "/");
  }

  function commonsThumbUrl(filename) {
    return "https://commons.wikimedia.org/wiki/Special:FilePath/" +
      encodeURIComponent(String(filename || "").replace(/ /g, "_")) + "?width=" + THUMB_W;
  }

  function creditFromMeta(info) {
    var em = (info && info.extmetadata) || {};
    var artist = stripHtml(em.Artist && em.Artist.value);
    var lic = stripHtml(em.LicenseShortName && em.LicenseShortName.value);
    if (artist.length > 60) artist = artist.slice(0, 57).replace(/\s+$/, "") + "…";
    var parts = [];
    if (artist) parts.push(artist);
    if (lic) parts.push(lic);
    if (parts.length) return parts.join(" / ");
    return "Wikimedia Commons";
  }

  function mediaFromCommonsFile(filename, extra) {
    extra = extra || {};
    var name = commonsFilename(filename);
    if (!name) return null;
    return {
      url: commonsThumbUrl(name),
      credit: extra.credit || "Wikimedia Commons",
      creditUrl: commonsFilePage(name),
      extract: extra.extract || "",
      wikiUrl: extra.wikiUrl || "",
      commonsFile: name
    };
  }

  function resolveCommonsFile(fileTitle) {
    var name = commonsFilename(fileTitle);
    if (!name) {
      var clean = String(fileTitle || "").trim();
      if (/^File:/i.test(clean)) name = commonsFilename(clean);
    }
    if (!name) return Promise.resolve(null);
    var instant = mediaFromCommonsFile(name);
    var u = "https://commons.wikimedia.org/w/api.php?action=query&titles=" + encodeURIComponent("File:" + name) +
      "&prop=imageinfo&iiprop=url|mime|extmetadata&iiurlwidth=" + THUMB_W + "&format=json&origin=*";
    return fetchJson(u).then(function (j) {
      var pages = j && j.query && j.query.pages;
      if (!pages) return instant;
      var keys = Object.keys(pages);
      for (var i = 0; i < keys.length; i++) {
        var page = pages[keys[i]];
        if (!page || page.missing) continue;
        var info = page.imageinfo && page.imageinfo[0];
        if (info && /^image\/(jpeg|png|webp)/i.test(info.mime || "image/jpeg")) {
          return {
            url: instant.url,
            credit: creditFromMeta(info),
            creditUrl: commonsFilePage(name),
            extract: "",
            wikiUrl: "",
            commonsFile: name
          };
        }
      }
      return instant;
    });
  }

  function resolveCommonsCategory(catTitle) {
    var clean = String(catTitle || "").trim();
    if (!clean) return Promise.resolve(null);
    if (!/^Category:/i.test(clean)) clean = "Category:" + clean;
    var u = "https://commons.wikimedia.org/w/api.php?action=query&generator=categorymembers&gcmtitle=" +
      encodeURIComponent(clean) + "&gcmtype=file&gcmlimit=8&prop=imageinfo&iiprop=url|mime|extmetadata&iiurlwidth=" + THUMB_W + "&format=json&origin=*";
    return fetchJson(u).then(function (j) {
      var pages = j && j.query && j.query.pages;
      if (!pages) return null;
      var keys = Object.keys(pages);
      for (var i = 0; i < keys.length; i++) {
        var page = pages[keys[i]];
        var info = page.imageinfo && page.imageinfo[0];
        var name = commonsFilename(page.title || "");
        if (name && info && /^image\/(jpeg|png|webp)/i.test(info.mime || "")) {
          return {
            url: commonsThumbUrl(name),
            credit: creditFromMeta(info),
            creditUrl: commonsFilePage(name),
            extract: "",
            commonsFile: name
          };
        }
      }
      return null;
    });
  }

  function resolveWikipediaTitle(rawTitle) {
    var s = String(rawTitle || "").trim();
    if (!s) return Promise.resolve(null);
    var lang = "en";
    var title = s;
    var m = s.match(/^([a-z]{2,3}):(.+)$/i);
    if (m) { lang = m[1].toLowerCase(); title = m[2].trim(); }
    var u = "https://" + lang + ".wikipedia.org/api/rest_v1/page/summary/" + encodeURIComponent(title.replace(/ /g, "_"));
    return fetchJson(u).then(function (j) {
      if (!j || j.type === "https://mediawiki.org/wiki/HyperSwitch/errors/not_found") return null;
      var thumb = (j.thumbnail && j.thumbnail.source) || (j.originalimage && j.originalimage.source) || "";
      var extract = j.extract || "";
      var wikiUrl = (j.content_urls && j.content_urls.desktop && j.content_urls.desktop.page) || "";
      if (!thumb && !extract) return null;
      var file = commonsFilenameFromUrl(thumb) || commonsFilenameFromUrl((j.originalimage && j.originalimage.source) || "");
      if (file) {
        return resolveCommonsFile(file).then(function (img) {
          if (img && img.url) {
            return {
              url: img.url,
              credit: img.credit,
              creditUrl: img.creditUrl,
              extract: extract,
              wikiUrl: wikiUrl,
              commonsFile: img.commonsFile
            };
          }
          return { url: thumb, credit: thumb ? "Photo via Wikipedia" : "", extract: extract, wikiUrl: wikiUrl };
        });
      }
      return {
        url: thumb,
        credit: thumb ? "Photo via Wikipedia" : "",
        extract: extract,
        wikiUrl: wikiUrl
      };
    });
  }

  function resolveWikidata(qid) {
    var clean = String(qid || "").trim().toUpperCase();
    if (!/^Q\d+$/.test(clean)) return Promise.resolve(null);
    var u = "https://www.wikidata.org/w/api.php?action=wbgetentities&ids=" + encodeURIComponent(clean) +
      "&props=sitelinks|claims&sitefilter=enwiki&format=json&origin=*";
    return fetchJson(u).then(function (j) {
      var ent = j && j.entities && j.entities[clean];
      if (!ent) return null;
      var enTitle = ent.sitelinks && ent.sitelinks.enwiki && ent.sitelinks.enwiki.title;
      var p18 = ent.claims && ent.claims.P18 && ent.claims.P18[0] && ent.claims.P18[0].mainsnak &&
        ent.claims.P18[0].mainsnak.datavalue && ent.claims.P18[0].mainsnak.datavalue.value;

      if (p18) {
        return resolveCommonsFile(p18).then(function (img) {
          if (img && img.url) {
            if (!enTitle) return img;
            return resolveWikipediaTitle("en:" + enTitle).then(function (res) {
              return {
                url: img.url,
                credit: img.credit,
                creditUrl: img.creditUrl,
                extract: (res && res.extract) || "",
                wikiUrl: (res && res.wikiUrl) || "",
                commonsFile: img.commonsFile
              };
            });
          }
          if (enTitle) return resolveWikipediaTitle("en:" + enTitle);
          return null;
        });
      }
      if (enTitle) return resolveWikipediaTitle("en:" + enTitle);
      return null;
    });
  }

  function nameTokens(str) {
    return String(str || "").toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter(function (w) {
      return w.length >= 3 && !/^(the|and|for|park|trail|camp|campground|site|stop|shop|auto|repair|restaurant|cafe|station|hotel|motel|inn|road|street)$/.test(w);
    });
  }

  function titleMatchesItem(title, itemName) {
    var tLow = String(title || "").toLowerCase();
    var nLow = String(itemName || "").toLowerCase();
    if (!nLow || !tLow) return false;
    if (tLow.indexOf(nLow) >= 0 || nLow.indexOf(tLow) >= 0) return true;
    var toks = nameTokens(itemName);
    if (!toks.length) return false;
    var hits = 0;
    for (var i = 0; i < toks.length; i++) {
      if (tLow.indexOf(toks[i]) >= 0) hits++;
    }
    return hits >= Math.min(2, toks.length);
  }

  function geoSearchWikipedia(item) {
    var u = "https://en.wikipedia.org/w/api.php?action=query&list=geosearch&gscoord=" +
      item.lat.toFixed(5) + "|" + item.lon.toFixed(5) + "&gsradius=250&gslimit=5&format=json&origin=*";
    return fetchJson(u).then(function (j) {
      var list = j && j.query && j.query.geosearch;
      if (!Array.isArray(list) || !list.length) return null;
      // Prefer a title that matches the place name
      var pick = null;
      for (var i = 0; i < list.length; i++) {
        if (titleMatchesItem(list[i].title, item.name)) { pick = list[i]; break; }
      }
      // For landmarks / outdoor sites (must-see, camp, hiking, user pins), allow a very close (<160m) landmark match
      if (!pick && (item.category === "mustsee" || item.category === "camp" || item.category === "hiking" || item.isUserPlace)) {
        if (list[0].dist <= 160) pick = list[0];
      }
      if (!pick) return null;
      return resolveWikipediaTitle("en:" + pick.title);
    });
  }

  function geoSearchCommons(item) {
    // Only use Commons geosearch for outdoor landmarks/must-see/camp/hiking/pins so businesses don't get random street photos
    if (item.category !== "mustsee" && item.category !== "camp" && item.category !== "hiking" && !item.isUserPlace) {
      return Promise.resolve(null);
    }
    var u = "https://commons.wikimedia.org/w/api.php?action=query&generator=geosearch&ggsnamespace=6&ggscoord=" +
      item.lat.toFixed(5) + "|" + item.lon.toFixed(5) + "&ggsradius=220&ggslimit=6&prop=imageinfo&iiprop=url|mime&iiurlwidth=720&format=json&origin=*";
    return fetchJson(u).then(function (j) {
      var pages = j && j.query && j.query.pages;
      if (!pages) return null;
      var keys = Object.keys(pages);
      // Prefer filename matching item name, else first valid JPEG/PNG
      var fallback = null;
      for (var i = 0; i < keys.length; i++) {
        var pg = pages[keys[i]];
        var info = pg.imageinfo && pg.imageinfo[0];
        if (!info || !/^image\/(jpeg|png|webp)/i.test(info.mime || "")) continue;
        var url = info.thumburl || info.url;
        if (!url) continue;
        if (titleMatchesItem(pg.title, item.name)) {
          return { url: url, credit: "Photo via Wikimedia Commons", extract: "" };
        }
        if (!fallback) fallback = { url: url, credit: "Nearby photo via Wikimedia Commons", extract: "" };
      }
      return fallback;
    });
  }

  function fetchMediaForItem(item) {
    if (isRadio(item)) return Promise.resolve({ url: "", credit: "", extract: "", wikiUrl: "" });

    // Pre-resolved catalog photo (e.g. data/ohv-parks.json): instant, no network, no cache needed
    var pre = preResolvedPhoto(item);
    if (pre) return Promise.resolve(pre);

    var key = cacheKey(item);
    if (photoCache[key]) return Promise.resolve(photoCache[key]);
    var stored = cacheGet(key);
    if (stored) {
      photoCache[key] = stored;
      return Promise.resolve(stored);
    }
    if (inflight[key]) return inflight[key];

    var p = lookupMediaForItem(item).then(function (out) {
      photoCache[key] = out;
      cachePut(key, out);
      delete inflight[key];
      return out;
    }, function () {
      delete inflight[key];
      return { url: "", credit: "", extract: "", wikiUrl: "" };
    });
    inflight[key] = p;
    return p;
  }

  function lookupMediaForItem(item) {

    var media = item.media || {};
    var chain = Promise.resolve(null);

    // 0. Import-resolved Commons filename: thumbnail URL is known immediately
    if (media.photo) {
      chain = Promise.resolve(mediaFromCommonsFile(media.photo)).then(function (instant) {
        if (!instant) return null;
        return resolveCommonsFile(media.photo).then(function (full) { return full || instant; });
      });
    }

    // 1. Direct OSM image URL or Wikimedia Commons tag
    if (media.image) {
      chain = chain.then(function (res) {
        if (res && res.url) return res;
        var imgStr = String(media.image).trim();
        var named = commonsFilename(imgStr);
        if (named) return resolveCommonsFile(named);
        if (/^https:\/\//i.test(imgStr) && /\.(jpe?g|png|webp)(\?.*)?$/i.test(imgStr)) {
          return { url: imgStr, credit: "Photo via OpenStreetMap", extract: "" };
        }
        return resolveCommonsFile(imgStr);
      });
    }
    if (media.wikimedia_commons) {
      chain = chain.then(function (res) {
        if (res && res.url) return res;
        var wc = String(media.wikimedia_commons).trim();
        if (/^Category:/i.test(wc)) return res;
        return resolveCommonsFile(wc);
      });
    }

    // 2. Wikidata P18 is the preferred place photo when OSM did not name a file
    if (media.wikidata) {
      chain = chain.then(function (res) {
        if (res && res.url && res.extract) return res;
        return resolveWikidata(media.wikidata).then(function (w) {
          if (!w) return res;
          return {
            url: (res && res.url) || w.url || "",
            credit: (res && res.url ? res.credit : w.credit) || "",
            creditUrl: (res && res.url ? res.creditUrl : w.creditUrl) || "",
            extract: (res && res.extract) || w.extract || "",
            wikiUrl: (res && res.wikiUrl) || w.wikiUrl || "",
            commonsFile: (res && res.commonsFile) || w.commonsFile || ""
          };
        });
      });
    }

    // 3. Wikipedia tag for a summary, and a photo if nothing better resolved
    if (media.wikipedia) {
      chain = chain.then(function (res) {
        if (res && res.url && res.extract) return res;
        return resolveWikipediaTitle(media.wikipedia).then(function (w) {
          if (!w) return res;
          return {
            url: (res && res.url) || w.url || "",
            credit: (res && res.url ? res.credit : w.credit) || "",
            creditUrl: (res && res.url ? res.creditUrl : w.creditUrl) || "",
            extract: w.extract || (res && res.extract) || "",
            wikiUrl: w.wikiUrl || (res && res.wikiUrl) || "",
            commonsFile: (res && res.commonsFile) || w.commonsFile || ""
          };
        });
      });
    }

    if (media.wikimedia_commons && /^Category:/i.test(String(media.wikimedia_commons).trim())) {
      chain = chain.then(function (res) {
        if (res && res.url) return res;
        return resolveCommonsCategory(media.wikimedia_commons);
      });
    }

    // 3. Nearby Wikipedia / Wikimedia Commons geosearch (~250m) if we still lack a photo
    chain = chain.then(function (res) {
      if (res && res.url) return res;
      if (item.category === "radio") return res;
      return geoSearchWikipedia(item).then(function (w) {
        if (w && (w.url || w.extract)) {
          return {
            url: (res && res.url) || w.url || "",
            credit: (res && res.url ? res.credit : w.credit) || "",
            creditUrl: (res && res.url ? res.creditUrl : w.creditUrl) || "",
            extract: (res && res.extract) || w.extract || "",
            wikiUrl: (res && res.wikiUrl) || w.wikiUrl || "",
            commonsFile: (res && res.commonsFile) || ""
          };
        }
        return res;
      });
    });

    chain = chain.then(function (res) {
      if (res && res.url) return res;
      if (item.category === "radio") return res;
      return geoSearchCommons(item).then(function (c) {
        if (c && c.url) {
          return {
            url: c.url,
            credit: c.credit,
            extract: (res && res.extract) || "",
            wikiUrl: (res && res.wikiUrl) || ""
          };
        }
        return res || { url: "", credit: "", extract: "", wikiUrl: "" };
      });
    });

    return chain.then(function (finalRes) {
      return finalRes || { url: "", credit: "", extract: "", wikiUrl: "" };
    });
  }

  /* ---------- DOM Container ---------- */
  var scrimEl = null;
  var modalEl = null;

  function ensureDom() {
    if (modalEl) return;
    var stage = document.querySelector(".map-stage") || document.body;

    scrimEl = document.createElement("div");
    scrimEl.className = "item-modal-scrim";
    scrimEl.hidden = true;
    scrimEl.addEventListener("click", close);

    modalEl = document.createElement("aside");
    modalEl.className = "item-modal";
    modalEl.id = "item-modal";
    modalEl.setAttribute("role", "dialog");
    modalEl.setAttribute("aria-modal", "false");
    modalEl.setAttribute("aria-labelledby", "item-modal-title");
    modalEl.hidden = true;

    stage.appendChild(scrimEl);
    stage.appendChild(modalEl);

    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && openItem) {
        close();
      }
    });
  }

  /* ---------- Illustrated category hero artwork (inline SVG, no external files) ---------- */
  function artKind(item) {
    if (item.isUserPlace) return "user";
    if (/^gpx:/i.test(String(item.id || "")) || /^GPX\b/i.test(String(item.subtype || ""))) return "gpx";
    if (item.category === "poi") return item.poiKind === "repair" ? "repair" : "restaurant";
    var c = String(item.category || "");
    if (item.placeKind === "boh") return "ohv";
    if (/^(ohv|camp|hiking|fuel|emergency|mustsee)$/.test(c)) return c;
    return "default";
  }

  var ART_LABELS = {
    restaurant: "Restaurant",
    repair: "Repair & Service",
    ohv: "OHV & Off-Road",
    camp: "Camping",
    hiking: "Trail",
    fuel: "Fuel",
    emergency: "Emergency",
    mustsee: "Must-See",
    user: "Your Place",
    gpx: "GPX Route",
    "default": "Place"
  };

  function svgWrap(inner) {
    return '<svg class="im-art" viewBox="0 0 640 280" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg">' + inner + '</svg>';
  }

  function pines(x0, base, scale, color) {
    var out = "";
    for (var i = 0; i < 5; i++) {
      var x = x0 + i * 34 * scale;
      var h = (52 + (i % 3) * 14) * scale;
      var w = 16 * scale;
      out += '<path d="M' + x + ' ' + base + ' L' + x + ' ' + (base - h * 0.35) + ' L' + (x - w) + ' ' + (base - h * 0.35) +
        ' L' + x + ' ' + (base - h) + ' L' + (x + w) + ' ' + (base - h * 0.35) + ' L' + x + ' ' + (base - h * 0.35) + ' Z" fill="' + color + '"/>';
    }
    return out;
  }

  var ART = {
    restaurant: function () {
      return svgWrap(
        '<defs><linearGradient id="tkA-rest" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7c2d12"/><stop offset="1" stop-color="#c2410c"/></linearGradient></defs>' +
        '<rect width="640" height="280" fill="url(#tkA-rest)"/>' +
        '<circle cx="520" cy="70" r="120" fill="#fb923c" opacity="0.18"/>' +
        '<circle cx="90" cy="240" r="90" fill="#fde68a" opacity="0.10"/>' +
        // table
        '<rect x="0" y="214" width="640" height="66" fill="#431407" opacity="0.55"/>' +
        '<path d="M0 214 H640" stroke="#fed7aa" stroke-opacity="0.35" stroke-width="2"/>' +
        // plate
        '<ellipse cx="320" cy="206" rx="150" ry="34" fill="#fff7ed"/>' +
        '<ellipse cx="320" cy="202" rx="118" ry="24" fill="#ffedd5" stroke="#fdba74" stroke-width="2"/>' +
        // burger
        '<path d="M262 196 C262 160 378 160 378 196 Z" fill="#f59e0b"/>' +
        '<rect x="258" y="194" width="124" height="10" rx="5" fill="#65a30d"/>' +
        '<rect x="260" y="202" width="120" height="12" rx="5" fill="#78350f"/>' +
        '<path d="M260 214 H380 L374 224 H266 Z" fill="#fbbf24"/>' +
        '<circle cx="292" cy="176" r="2.5" fill="#fef3c7"/><circle cx="320" cy="170" r="2.5" fill="#fef3c7"/><circle cx="346" cy="177" r="2.5" fill="#fef3c7"/>' +
        // fork & knife
        '<g stroke="#ffedd5" stroke-width="5" stroke-linecap="round" fill="none"><path d="M150 120 V226"/><path d="M140 120 V150 Q150 160 160 150 V120"/></g>' +
        '<path d="M486 120 Q500 130 496 170 L488 172 V226" stroke="#ffedd5" stroke-width="5" stroke-linecap="round" fill="none"/>' +
        // steam
        '<g stroke="#fed7aa" stroke-width="4" stroke-linecap="round" fill="none" opacity="0.7"><path d="M300 140 q-8 -12 0 -24 q8 -12 0 -24"/><path d="M326 144 q-8 -12 0 -24 q8 -12 0 -24"/><path d="M352 140 q-8 -12 0 -24 q8 -12 0 -24"/></g>'
      );
    },
    repair: function () {
      return svgWrap(
        '<defs><linearGradient id="tkA-rep" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1e293b"/><stop offset="1" stop-color="#334155"/></linearGradient></defs>' +
        '<rect width="640" height="280" fill="url(#tkA-rep)"/>' +
        // garage door
        '<rect x="200" y="56" width="240" height="170" rx="6" fill="#475569"/>' +
        '<g stroke="#334155" stroke-width="3"><path d="M200 90 H440"/><path d="M200 124 H440"/><path d="M200 158 H440"/><path d="M200 192 H440"/></g>' +
        '<rect x="200" y="56" width="240" height="170" rx="6" fill="none" stroke="#94a3b8" stroke-width="4"/>' +
        '<rect x="0" y="226" width="640" height="54" fill="#0f172a"/>' +
        // tire
        '<circle cx="118" cy="196" r="44" fill="#0b1220" stroke="#1f2937" stroke-width="6"/>' +
        '<circle cx="118" cy="196" r="20" fill="#94a3b8"/><circle cx="118" cy="196" r="7" fill="#334155"/>' +
        // wrench
        '<g transform="translate(520 150) rotate(-35)"><rect x="-7" y="-60" width="14" height="120" rx="7" fill="#f59e0b"/>' +
        '<path d="M-22 -78 h14 v16 h16 v-16 h14 v22 a22 22 0 0 1 -44 0 Z" fill="#f59e0b"/>' +
        '<circle cx="0" cy="62" r="16" fill="#f59e0b"/><circle cx="0" cy="62" r="7" fill="#1e293b"/></g>' +
        // gear
        '<g transform="translate(78 70)" fill="#38bdf8" opacity="0.85"><circle r="24"/><circle r="10" fill="#1e293b"/>' +
        '<g>' + [0, 60, 120, 180, 240, 300].map(function (d) { return '<rect x="-6" y="-32" width="12" height="14" rx="2" transform="rotate(' + d + ')"/>'; }).join("") + '</g></g>'
      );
    },
    ohv: function () {
      return svgWrap(
        '<defs><linearGradient id="tkA-ohv" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f59e0b"/><stop offset="0.55" stop-color="#ea580c"/><stop offset="1" stop-color="#9a3412"/></linearGradient></defs>' +
        '<rect width="640" height="280" fill="url(#tkA-ohv)"/>' +
        '<circle cx="500" cy="78" r="38" fill="#fef3c7" opacity="0.9"/>' +
        '<path d="M0 190 Q120 120 250 180 T520 160 T640 180 V280 H0 Z" fill="#c2410c"/>' +
        '<path d="M0 226 Q160 176 320 222 T640 206 V280 H0 Z" fill="#7c2d12"/>' +
        // tire tracks
        '<g stroke="#fcd34d" stroke-width="3" stroke-dasharray="10 9" fill="none" opacity="0.55"><path d="M20 270 Q200 230 380 262 T640 246"/><path d="M20 258 Q200 218 380 250 T640 234"/></g>' +
        // jeep silhouette
        '<g transform="translate(230 128)" fill="#1c1917">' +
        '<path d="M8 62 V40 Q8 30 20 30 H52 L70 8 H150 L164 30 H190 Q202 30 202 44 V62 Z"/>' +
        '<path d="M78 16 H112 V30 H66 Z" fill="#fdba74"/><path d="M120 16 H146 L156 30 H120 Z" fill="#fdba74"/>' +
        '<circle cx="50" cy="66" r="22" fill="#0c0a09"/><circle cx="50" cy="66" r="9" fill="#a8a29e"/>' +
        '<circle cx="162" cy="66" r="22" fill="#0c0a09"/><circle cx="162" cy="66" r="9" fill="#a8a29e"/>' +
        '<rect x="196" y="40" width="10" height="8" fill="#fde68a"/></g>' +
        // dust
        '<g fill="#fed7aa" opacity="0.45"><circle cx="214" cy="206" r="10"/><circle cx="196" cy="198" r="7"/><circle cx="180" cy="208" r="5"/></g>'
      );
    },
    camp: function () {
      return svgWrap(
        '<defs><linearGradient id="tkA-camp" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0b1d3a"/><stop offset="1" stop-color="#1e3a5f"/></linearGradient></defs>' +
        '<rect width="640" height="280" fill="url(#tkA-camp)"/>' +
        '<circle cx="520" cy="64" r="26" fill="#fef9c3"/>' +
        '<g fill="#fef9c3" opacity="0.8"><circle cx="80" cy="40" r="2"/><circle cx="150" cy="70" r="1.6"/><circle cx="230" cy="34" r="2"/><circle cx="330" cy="58" r="1.6"/><circle cx="420" cy="30" r="2"/><circle cx="590" cy="110" r="1.6"/><circle cx="40" cy="100" r="1.5"/></g>' +
        '<path d="M0 200 L120 110 L220 190 L330 96 L450 196 L540 130 L640 200 V280 H0 Z" fill="#16324f"/>' +
        '<path d="M0 230 Q200 200 420 228 T640 220 V280 H0 Z" fill="#0f2a1e"/>' +
        pines(20, 236, 1, "#0b3b2a") + pines(470, 238, 1, "#0b3b2a") +
        // tent
        '<g transform="translate(250 140)"><path d="M70 0 L0 100 H140 Z" fill="#f97316"/><path d="M70 0 L70 100 H140 Z" fill="#c2410c"/><path d="M70 40 L44 100 H96 Z" fill="#431407"/><path d="M70 0 L52 -14 M70 0 L90 -14" stroke="#fed7aa" stroke-width="3"/></g>' +
        // campfire
        '<g transform="translate(440 214)"><path d="M-16 18 L16 8 M-16 8 L16 18" stroke="#78350f" stroke-width="5" stroke-linecap="round"/><path d="M0 -22 C10 -8 14 0 8 12 C4 18 -6 18 -9 10 C-12 2 -4 -6 0 -22 Z" fill="#fbbf24"/><path d="M1 -10 C5 -3 6 2 3 8 C1 11 -3 11 -4 6 C-5 1 0 -3 1 -10 Z" fill="#fef3c7"/></g>'
      );
    },
    hiking: function () {
      return svgWrap(
        '<defs><linearGradient id="tkA-hike" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#bae6fd"/><stop offset="1" stop-color="#e0f2fe"/></linearGradient></defs>' +
        '<rect width="640" height="280" fill="url(#tkA-hike)"/>' +
        '<circle cx="110" cy="62" r="28" fill="#fde68a"/>' +
        '<path d="M0 210 L150 70 L250 170 L360 50 L500 190 L580 120 L640 180 V280 H0 Z" fill="#64748b"/>' +
        '<path d="M126 92 L150 70 L176 96 L160 90 L150 100 L140 90 Z M338 72 L360 50 L384 76 L368 70 L360 80 L350 70 Z" fill="#f8fafc"/>' +
        '<path d="M0 230 L180 140 L300 220 L430 130 L640 230 V280 H0 Z" fill="#166534"/>' +
        '<path d="M300 280 Q330 230 300 200 Q280 176 340 160" stroke="#fef3c7" stroke-width="16" fill="none" stroke-linecap="round" opacity="0.9"/>' +
        pines(20, 262, 1.1, "#14532d") + pines(490, 266, 1.1, "#14532d") +
        // trail sign
        '<g transform="translate(404 150)"><rect x="-3" y="0" width="6" height="90" fill="#78350f"/><path d="M0 8 H58 L70 20 L58 32 H0 Z" fill="#a16207"/><path d="M0 40 H-50 L-62 52 L-50 64 H0 Z" fill="#a16207"/></g>'
      );
    },
    fuel: function () {
      return svgWrap(
        '<defs><linearGradient id="tkA-fuel" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0f766e"/><stop offset="1" stop-color="#134e4a"/></linearGradient></defs>' +
        '<rect width="640" height="280" fill="url(#tkA-fuel)"/>' +
        '<circle cx="90" cy="60" r="110" fill="#5eead4" opacity="0.12"/>' +
        '<rect x="0" y="228" width="640" height="52" fill="#042f2e"/>' +
        // pump
        '<g transform="translate(250 60)"><rect x="0" y="0" width="110" height="170" rx="10" fill="#f8fafc"/><rect x="0" y="0" width="110" height="26" rx="10" fill="#f97316"/>' +
        '<rect x="16" y="42" width="78" height="46" rx="5" fill="#134e4a"/><rect x="26" y="54" width="44" height="8" rx="3" fill="#5eead4"/><rect x="26" y="68" width="30" height="8" rx="3" fill="#5eead4" opacity="0.7"/>' +
        '<rect x="16" y="104" width="78" height="50" rx="5" fill="#e2e8f0"/>' +
        '<path d="M110 60 H134 Q146 60 146 74 V150 Q146 166 160 160" stroke="#0f172a" stroke-width="7" fill="none" stroke-linecap="round"/>' +
        '<rect x="150" y="118" width="16" height="44" rx="4" fill="#0f172a" transform="rotate(-20 158 140)"/></g>' +
        // jerry can
        '<g transform="translate(430 150)"><rect x="0" y="14" width="64" height="66" rx="6" fill="#dc2626"/><rect x="10" y="0" width="30" height="16" rx="3" fill="#991b1b"/><path d="M8 30 L56 64 M56 30 L8 64" stroke="#991b1b" stroke-width="4"/></g>'
      );
    },
    emergency: function () {
      return svgWrap(
        '<defs><linearGradient id="tkA-emg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#991b1b"/><stop offset="1" stop-color="#450a0a"/></linearGradient></defs>' +
        '<rect width="640" height="280" fill="url(#tkA-emg)"/>' +
        '<g stroke="#fecaca" stroke-opacity="0.12" stroke-width="18"><path d="M-40 280 L200 -40"/><path d="M120 320 L360 0"/><path d="M300 320 L540 0"/><path d="M480 320 L720 0"/></g>' +
        // heartbeat line
        '<path d="M0 150 H200 L220 110 L240 190 L262 70 L284 210 L304 150 H640" stroke="#fecaca" stroke-width="5" fill="none" stroke-linejoin="round" opacity="0.75"/>' +
        // shield with cross
        '<g transform="translate(440 50)"><path d="M60 0 L116 20 V78 C116 120 90 150 60 164 C30 150 4 120 4 78 V20 Z" fill="#f8fafc"/><path d="M48 44 H72 V70 H98 V94 H72 V120 H48 V94 H22 V70 H48 Z" fill="#dc2626"/></g>'
      );
    },
    mustsee: function () {
      return svgWrap(
        '<defs><linearGradient id="tkA-must" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#312e81"/><stop offset="0.6" stop-color="#7c3aed"/><stop offset="1" stop-color="#f59e0b"/></linearGradient></defs>' +
        '<rect width="640" height="280" fill="url(#tkA-must)"/>' +
        '<circle cx="470" cy="120" r="46" fill="#fde68a" opacity="0.95"/>' +
        '<path d="M0 220 L110 120 L190 190 L300 90 L420 210 L520 140 L640 220 V280 H0 Z" fill="#4c1d95" opacity="0.85"/>' +
        '<path d="M0 246 Q180 214 360 244 T640 236 V280 H0 Z" fill="#2e1065"/>' +
        // camera
        '<g transform="translate(120 118)"><rect x="0" y="18" width="140" height="92" rx="12" fill="#f8fafc"/><path d="M40 18 L52 0 H90 L102 18 Z" fill="#f8fafc"/><circle cx="70" cy="64" r="30" fill="#312e81"/><circle cx="70" cy="64" r="18" fill="#7c3aed"/><circle cx="62" cy="56" r="6" fill="#ddd6fe"/><circle cx="122" cy="36" r="5" fill="#f59e0b"/></g>' +
        // star
        '<path d="M330 40 l7 16 17 2 -13 12 4 17 -15 -9 -15 9 4 -17 -13 -12 17 -2 Z" fill="#fde68a" opacity="0.9"/>'
      );
    },
    user: function () {
      return svgWrap(
        '<defs><linearGradient id="tkA-user" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0f766e"/><stop offset="1" stop-color="#115e59"/></linearGradient>' +
        '<pattern id="tkA-grid" width="40" height="40" patternUnits="userSpaceOnUse"><path d="M40 0 H0 V40" fill="none" stroke="#99f6e4" stroke-opacity="0.14" stroke-width="1.5"/></pattern></defs>' +
        '<rect width="640" height="280" fill="url(#tkA-user)"/><rect width="640" height="280" fill="url(#tkA-grid)"/>' +
        '<path d="M40 230 C160 200 180 90 320 120 S500 220 610 60" stroke="#fcd34d" stroke-width="5" stroke-dasharray="12 10" fill="none" stroke-linecap="round"/>' +
        '<circle cx="40" cy="230" r="9" fill="#fcd34d"/><circle cx="610" cy="60" r="9" fill="#fcd34d"/>' +
        // pin
        '<g transform="translate(320 132)"><ellipse cx="0" cy="70" rx="26" ry="7" fill="#042f2e" opacity="0.45"/><path d="M0 66 C-34 22 -40 6 -40 -10 A40 40 0 1 1 40 -10 C40 6 34 22 0 66 Z" fill="#ef4444" stroke="#fff" stroke-width="4"/><circle cx="0" cy="-10" r="15" fill="#fff"/></g>'
      );
    },
    gpx: function () {
      return svgWrap(
        '<defs><linearGradient id="tkA-gpx" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#14532d"/><stop offset="1" stop-color="#1e293b"/></linearGradient></defs>' +
        '<rect width="640" height="280" fill="url(#tkA-gpx)"/>' +
        '<path d="M0 210 L140 120 L260 200 L380 110 L520 200 L640 150 V280 H0 Z" fill="#0f3b25" opacity="0.8"/>' +
        '<path d="M60 220 C140 120 220 240 320 150 S480 80 580 120" stroke="#ffffff" stroke-width="12" fill="none" stroke-linecap="round" opacity="0.9"/>' +
        '<path d="M60 220 C140 120 220 240 320 150 S480 80 580 120" stroke="#dc2626" stroke-width="6" fill="none" stroke-linecap="round"/>' +
        '<circle cx="60" cy="220" r="16" fill="#16a34a" stroke="#fff" stroke-width="4"/>' +
        '<circle cx="580" cy="120" r="16" fill="#dc2626" stroke="#fff" stroke-width="4"/>' +
        '<g fill="#fde68a"><circle cx="210" cy="186" r="6"/><circle cx="400" cy="112" r="6"/></g>'
      );
    }
  };
  ART["default"] = ART.mustsee;

  function artSvg(item) {
    var k = artKind(item);
    return (ART[k] || ART["default"])();
  }

  function isRestaurantItem(item) {
    return !!item && item.category === "poi" && item.poiKind === "restaurant";
  }

  function isRepairItem(item) {
    return !!item && item.category === "poi" && item.poiKind === "repair";
  }

  function parkLogoUrl(item) {
    if (!item) return "";
    if (item.parkLogoUrl) return String(item.parkLogoUrl);
    if (item.restaurantLogoUrl) return String(item.restaurantLogoUrl);
    if (item.repairLogoUrl) return String(item.repairLogoUrl);
    if (item.category === "ohv" && item.placeKind !== "boh" && item.ohvKind !== "trail" && window.TK_PARK_LOGOS) {
      return window.TK_PARK_LOGOS.logoUrl(item) || "";
    }
    if (isRestaurantItem(item) && window.TK_RESTAURANT_LOGOS) {
      return window.TK_RESTAURANT_LOGOS.logoUrl(item) || "";
    }
    if (isRepairItem(item) && window.TK_REPAIR_LOGOS) {
      return window.TK_REPAIR_LOGOS.logoUrl(item) || "";
    }
    return "";
  }

  function parkLogoTone(item) {
    if (!item) return "dark";
    if (item.parkLogoTone) return item.parkLogoTone === "light" ? "light" : "dark";
    if (item.restaurantLogoTone) return item.restaurantLogoTone === "light" ? "light" : "dark";
    if (item.repairLogoTone) return item.repairLogoTone === "light" ? "light" : "dark";
    if (isRestaurantItem(item) && window.TK_RESTAURANT_LOGOS && window.TK_RESTAURANT_LOGOS.logoTone) {
      return window.TK_RESTAURANT_LOGOS.logoTone(item) || "dark";
    }
    if (isRepairItem(item) && window.TK_REPAIR_LOGOS && window.TK_REPAIR_LOGOS.logoTone) {
      return window.TK_REPAIR_LOGOS.logoTone(item) || "dark";
    }
    if (window.TK_PARK_LOGOS && window.TK_PARK_LOGOS.logoTone) {
      return window.TK_PARK_LOGOS.logoTone(item) || "dark";
    }
    return "dark";
  }

  function parkLogoHeaderHtml(item) {
    var url = parkLogoUrl(item);
    if (!url) return "";
    var toneCls = parkLogoTone(item) === "light" ? " logo-on-light" : "";
    return '<div class="im-park-logo-wrap' + toneCls + '"><img class="im-park-logo" src="' + esc(url) + '" alt="' + esc((item.name || "Place") + " logo") + '" onerror="this.parentNode.remove();" /></div>';
  }

  function applyRestaurantLogo(item, rec) {
    if (!item || !rec || !rec.url) return;
    item.restaurantLogoUrl = rec.url;
    item.restaurantLogoTone = rec.tone === "light" ? "light" : "dark";
    if (!modalEl || modalEl.hidden) return;
    var hero = document.getElementById("im-hero");
    if (hero && !hero.querySelector(".im-park-logo-wrap")) {
      var wrap = document.createElement("div");
      wrap.innerHTML = parkLogoHeaderHtml(item);
      if (wrap.firstChild) hero.appendChild(wrap.firstChild);
      var badgeIco = hero.querySelector(".im-hero-badge-ico");
      if (badgeIco) badgeIco.remove();
    }
    var badge = modalEl.querySelector(".im-badge");
    if (badge && !badge.querySelector(".im-badge-park-logo")) {
      var ico = badge.querySelector(".im-badge-ico");
      if (ico) ico.remove();
      var img = document.createElement("img");
      img.className = "im-badge-park-logo" + (parkLogoTone(item) === "light" ? " logo-on-light" : "");
      img.src = rec.url;
      img.alt = "";
      img.onerror = function () { img.remove(); };
      badge.insertBefore(img, badge.firstChild);
    }
  }

  function maybeResolveRestaurantLogo(item, seq) {
    if (!isRestaurantItem(item)) return;
    if (!window.TK_RESTAURANT_LOGOS) return;
    var start = window.TK_RESTAURANT_LOGOS.load
      ? window.TK_RESTAURANT_LOGOS.load()
      : Promise.resolve();
    start.then(function () {
      if (seq !== openSeq || !openItem || openItem.id !== item.id) return;
      var curated = window.TK_RESTAURANT_LOGOS.logoUrl(item) || "";
      if (curated) {
        applyRestaurantLogo(item, {
          url: curated,
          tone: window.TK_RESTAURANT_LOGOS.logoTone(item) || "dark"
        });
        return;
      }
      if (!window.TK_RESTAURANT_LOGOS.resolveRemote) return;
      return window.TK_RESTAURANT_LOGOS.resolveRemote(item).then(function (rec) {
        if (seq !== openSeq || !openItem || openItem.id !== item.id) return;
        if (rec && rec.url) applyRestaurantLogo(item, rec);
      });
    }).catch(function () { /* keep the restaurant icon */ });
  }

  function maybeResolveRepairLogo(item, seq) {
    if (!isRepairItem(item)) return;
    if (!window.TK_REPAIR_LOGOS) return;
    var start = window.TK_REPAIR_LOGOS.load
      ? window.TK_REPAIR_LOGOS.load()
      : Promise.resolve();
    start.then(function () {
      if (seq !== openSeq || !openItem || openItem.id !== item.id) return;
      var curated = window.TK_REPAIR_LOGOS.logoUrl(item) || "";
      if (!curated) return;
      item.repairLogoUrl = curated;
      item.repairLogoTone = window.TK_REPAIR_LOGOS.logoTone(item) || "dark";
      applyRestaurantLogo(item, {
        url: curated,
        tone: item.repairLogoTone
      });
    }).catch(function () { /* keep the wrench icon */ });
  }

  function visualHeaderHtml(item, stateClass) {
    var color = item.accentColor || "#334155";
    var icon = item.accentIcon || "";
    var kind = artKind(item);
    var label = item.badgeText || item.subtype || ART_LABELS[kind] || "Location";
    return (
      '<div class="im-hero-fallback im-hero-art im-art-' + kind + " " + (stateClass || "") + '" style="--im-c:' + esc(color) + '">' +
        artSvg(item) +
        '<div class="im-hero-shade" aria-hidden="true"></div>' +
        parkLogoHeaderHtml(item) +
        '<div class="im-hero-caption">' +
          (icon && !parkLogoUrl(item) ? '<span class="im-hero-badge-ico" aria-hidden="true">' + icon + '</span>' : "") +
          '<span class="im-hero-cat-tag">' + esc(label) + '</span>' +
        '</div>' +
        '<a class="im-google-photos-pill" href="' + googlePhotosUrl(item) + '" target="_blank" rel="noopener">View photos on Google &nearr;</a>' +
      '</div>'
    );
  }

  function creditHtml(media) {
    if (!media || !media.credit) return "";
    if (media.creditUrl && /^https:\/\//i.test(media.creditUrl)) {
      return '<a class="im-credit" href="' + esc(media.creditUrl) + '" target="_blank" rel="noopener">' + esc(media.credit) + '</a>';
    }
    return '<span class="im-credit">' + esc(media.credit) + '</span>';
  }

  function renderInfoRows(item) {
    var rows = [];
    if (item.operator) {
      rows.push({ label: "Agency", html: esc(item.operator) });
    }
    if (item.vehicles && item.vehicles.length) {
      rows.push({ label: "Vehicles", html: esc(item.vehicles.join(" · ")) });
    }
    if (item.fee) {
      var feeTxt = item.fee === "yes" ? "Day-use / entry fee" : item.fee === "no" ? "Free" : item.fee;
      rows.push({ label: "Fee", html: esc(feeTxt) });
    }
    if (item.access && item.access !== "yes" && item.access !== "open") {
      rows.push({ label: "Access", html: esc(item.access) });
    }
    if (item.address && item.address !== item.name) {
      rows.push({ label: "Location", html: esc(item.address) });
    }
    if (item.hours) {
      rows.push({ label: "Hours", html: esc(item.hours) });
    }
    if (item.phone) {
      rows.push({ label: "Phone", html: '<a href="tel:' + esc(item.phone) + '">' + esc(item.phone) + '</a>' });
    }
    if (item.website) {
      rows.push({ label: "Website", html: '<a href="' + esc(item.website) + '" target="_blank" rel="noopener">' + esc(shortUrl(item.website)) + ' &nearr;</a>' });
    }
    rows.push({ label: "Coordinates", html: '<span class="im-mono">' + item.lat.toFixed(5) + ", " + item.lon.toFixed(5) + '</span>' });
    if (item.source) {
      rows.push({ label: "Source", html: esc(item.source) });
    }
    return rows.map(function (r) {
      return '<div class="im-row"><span class="im-row-k">' + esc(r.label) + '</span><span class="im-row-v">' + r.html + '</span></div>';
    }).join("");
  }

  function renderSpecs(item) {
    var pairs = [];
    if (item.radioRows && item.radioRows.length) {
      pairs = item.radioRows.slice();
    } else if (item.specs && item.specs.length) {
      pairs = item.specs.slice();
    }
    if (!pairs.length) return "";
    return '<div class="im-specs">' + pairs.map(function (r) {
      return '<div class="im-spec"><span>' + esc(r[0]) + '</span><b>' + esc(r[1]) + '</b></div>';
    }).join("") + '</div>';
  }

  /* ---------- V2 Phase 5: Club Event popup ---------- */
  function isClubEvent(item) {
    return !!item && (item.category === "club" || item.isClubEvent === true);
  }

  function clubLogoHtml(item, cls) {
    var color = /^#[0-9a-fA-F]{6}$/.test(String(item.clubColor || "")) ? item.clubColor : "#2563eb";
    var initials = esc(item.clubInitials || "TK");
    var url = String(item.clubLogoUrl || "");
    var img = /^(https?:|data:image\/)/i.test(url)
      ? '<img class="' + cls + '-img" src="' + esc(url) + '" alt="' + esc(item.clubName || "Club") + ' logo" onerror="this.parentNode.classList.add(&quot;no-logo&quot;);this.remove();" />'
      : "";
    return '<span class="' + cls + (img ? "" : " no-logo") + '" style="--club-color:' + color + '">' +
      '<span class="' + cls + '-initials" aria-hidden="true">' + initials + '</span>' + img + '</span>';
  }

  function clubRow(label, valueHtml) {
    if (!valueHtml) return "";
    return '<div class="im-row"><span class="im-row-k">' + esc(label) + '</span><span class="im-row-v">' + valueHtml + '</span></div>';
  }

  function openClubEvent(item) {
    ensureDom();
    openItem = item;
    openSeq++;
    var color = /^#[0-9a-fA-F]{6}$/.test(String(item.clubColor || "")) ? item.clubColor : (item.accentColor || "#2563eb");
    var lat = Number(item.lat), lon = Number(item.lon);
    var dateText = item.dateText || "";
    var timeText = item.startTimeText || "";
    var diff = item.difficultyLabel || "";
    var dest = [item.destination, item.trail].filter(function (x, i, arr) { return x && arr.indexOf(x) === i; }).join(" · ");
    var contact = String(item.contactLink || "");
    var contactHtml = "";
    if (/^mailto:/i.test(contact)) contactHtml = '<a href="' + esc(contact) + '">Email the club</a>';
    else if (/^https?:\/\//i.test(contact)) contactHtml = '<a href="' + esc(contact) + '" target="_blank" rel="noopener">' + esc(shortUrl(contact)) + ' &nearr;</a>';

    var pills =
      (dateText ? '<span class="ce-pop-pill ce-pop-date">' + esc(dateText) + (item.endDate && item.endDate !== item.eventDate ? ' <small>multi-day</small>' : '') + '</span>' : "") +
      (timeText ? '<span class="ce-pop-pill">Starts ' + esc(timeText) + '</span>' : "") +
      (diff ? '<span class="ce-pop-pill ce-pop-diff diff-' + esc(item.difficulty || "") + '">' + esc(diff) + '</span>' : "");

    var rows =
      clubRow("Date", dateText ? esc(dateText) : "") +
      clubRow("Start time", timeText ? esc(timeText) : "") +
      clubRow("Meeting point", item.meetingPoint ? esc(item.meetingPoint) : "") +
      clubRow("Trail / destination", dest ? esc(dest) : "") +
      clubRow("Vehicles", item.vehicleFocus ? esc(item.vehicleFocus) : "") +
      clubRow("Club contact", contactHtml) +
      (isFinite(lat) && isFinite(lon) ? clubRow("Coordinates", '<span class="im-mono">' + lat.toFixed(5) + ", " + lon.toFixed(5) + '</span>') : "");

    modalEl.innerHTML =
      '<div class="im-hero im-hero-club" id="im-hero" style="--club-color:' + color + '">' +
        '<div class="ce-pop-hero">' +
          '<span class="ce-pop-hero-flag" aria-hidden="true"></span>' +
          clubLogoHtml(item, "ce-pop-logo") +
          '<div class="ce-pop-hero-club">' +
            '<span class="ce-pop-kicker">Club Event</span>' +
            '<span class="ce-pop-club-name">' + esc(item.clubName || "Club") + '</span>' +
          '</div>' +
        '</div>' +
        '<button type="button" class="im-close" id="im-close-btn" aria-label="Close details">&times;</button>' +
      '</div>' +
      '<div class="im-body im-body-club">' +
        '<div class="im-head-row">' +
          '<span class="im-badge ce-pop-club-badge" style="--im-c:' + color + ';--im-bg:#f8fafc">' + esc(item.clubName || "Club") + '</span>' +
          (item.state ? '<span class="im-dist">' + esc(item.stateName || item.state) + '</span>' : "") +
        '</div>' +
        '<h3 class="im-title" id="item-modal-title">' + esc(item.name) + '</h3>' +
        (pills ? '<div class="ce-pop-pills">' + pills + '</div>' : "") +
        (item.description ? '<div class="im-desc" id="im-desc">' + esc(item.description) + '</div>' : "") +
        '<div class="im-rows">' + rows + '</div>' +
        favoriteButtonHtml(item) +
        '<div class="im-actions">' +
          '<a class="btn gold sm" href="' + googleMapsUrl(lat, lon) + '" target="_blank" rel="noopener">Google Maps</a>' +
          '<a class="btn alt sm" href="' + appleMapsUrl(lat, lon, item.name) + '" target="_blank" rel="noopener">Apple Maps</a>' +
          (contactHtml && /^https?:/i.test(contact) ? '<a class="btn alt sm" href="' + esc(contact) + '" target="_blank" rel="noopener">Club link</a>' : "") +
        '</div>' +
      '</div>';

    scrimEl.hidden = false;
    modalEl.hidden = false;
    modalEl.classList.remove("item-modal-radio");
    modalEl.classList.add("item-modal-club");
    var closeBtn = document.getElementById("im-close-btn");
    if (closeBtn) closeBtn.addEventListener("click", close);
    wireFavoriteButton(item);
  }

  function open(item, opts) {
    opts = opts || {};
    ensureDom();
    modalEl.classList.remove("item-modal-club");
    if (isClubEvent(item)) {
      openClubEvent(item);
      return;
    }
    openItem = item;
    var seq = ++openSeq;

    var color = item.accentColor || "#334155";
    var bg = item.accentBg || "#f1f5f9";
    var distHtml = item.distanceText ? '<span class="im-dist">' + esc(item.distanceText) + '</span>' : "";
    var descText = item.description || item.note || "";

    var customActionsHtml = "";
    if (item.isUserPlace) {
      customActionsHtml =
        '<div class="im-user-actions">' +
          (item.isScanCenter
            ? '<span class="up-center-tag">Area scanned here</span>'
            : '<button type="button" class="btn gold sm" data-up="scan" data-id="' + esc(item.userPlaceId) + '">Scan area here</button>') +
          (item.userPlaceType !== "address"
            ? '<button type="button" class="btn alt sm" data-up="edit" data-id="' + esc(item.userPlaceId) + '">Edit</button>'
            : "") +
          '<button type="button" class="btn alt sm" data-up="remove" data-id="' + esc(item.userPlaceId) + '">Remove</button>' +
        '</div>';
    }

    var radio = isRadio(item);
    var pre = radio ? null : preResolvedPhoto(item);
    var cached = null;
    if (!radio && !pre) {
      var ck = cacheKey(item);
      cached = photoCache[ck] || null;
    }
    var heroHtml = radio ? "" : (
      '<div class="im-hero im-hero-photo" id="im-hero">' +
        visualHeaderHtml(item, (pre || (cached && cached.url)) ? "" : "loading") +
        '<button type="button" class="im-close" id="im-close-btn" aria-label="Close details">&times;</button>' +
      '</div>'
    );

    modalEl.innerHTML =
      heroHtml +
      '<div class="im-body' + (radio ? " im-body-radio" : "") + '">' +
        (radio ? '<button type="button" class="im-close im-close-inline" id="im-close-btn" aria-label="Close details">&times;</button>' : "") +
        '<div class="im-head-row">' +
          '<span class="im-badge" style="--im-c:' + esc(color) + ';--im-bg:' + esc(bg) + '">' +
            (parkLogoUrl(item)
              ? '<img class="im-badge-park-logo' + (parkLogoTone(item) === "light" ? " logo-on-light" : "") + '" src="' + esc(parkLogoUrl(item)) + '" alt="" onerror="this.remove();" />'
              : (item.accentIcon ? '<span class="im-badge-ico" aria-hidden="true">' + item.accentIcon + '</span>' : "")) +
            esc(item.badgeText || item.subtype || "Place") +
          '</span>' +
          distHtml +
        '</div>' +
        '<h3 class="im-title" id="item-modal-title">' + esc(item.name) + '</h3>' +
        (window.TT_STATUS ? window.TT_STATUS.badgeHtml(item) : "") +
        (window.TT_STATUS ? window.TT_STATUS.warningHtml(item) : "") +
        '<div class="im-desc" id="im-desc"' + (descText ? '' : ' hidden') + '>' + esc(descText) + '</div>' +
        renderSpecs(item) +
        '<div class="im-rows">' + renderInfoRows(item) + '</div>' +
        customActionsHtml +
        favoriteButtonHtml(item) +
        '<div class="im-actions">' +
          '<a class="btn gold sm" href="' + googleMapsUrl(item.lat, item.lon) + '" target="_blank" rel="noopener">Google Maps</a>' +
          '<a class="btn alt sm" href="' + appleMapsUrl(item.lat, item.lon, item.name) + '" target="_blank" rel="noopener">Apple Maps</a>' +
          '<a class="btn alt sm" href="' + googlePhotosUrl(item) + '" target="_blank" rel="noopener">Photos</a>' +
        '</div>' +
      '</div>';

    scrimEl.hidden = false;
    modalEl.hidden = false;
    modalEl.classList.toggle("item-modal-radio", radio);

    var closeBtn = document.getElementById("im-close-btn");
    if (closeBtn) closeBtn.addEventListener("click", close);
    wireFavoriteButton(item);

    // Radio stays details-first: no photo lookup at all
    if (radio) return;

    maybeResolveRestaurantLogo(item, seq);
    maybeResolveRepairLogo(item, seq);

    function showHeroPhoto(media) {
      var heroEl = document.getElementById("im-hero");
      if (!media || !media.url || !heroEl) return;
      var img = document.createElement("img");
      img.alt = item.name;
      img.className = "im-photo";
      img.decoding = "async";
      img.onload = function () {
        if (seq !== openSeq || !openItem || openItem.id !== item.id) return;
        if (!img.naturalWidth) return;
        heroEl.innerHTML =
          '<img class="im-photo im-photo-in" src="' + esc(media.url) + '" alt="' + esc(item.name) + '" loading="lazy" decoding="async" />' +
          parkLogoHeaderHtml(item) +
          creditHtml(media) +
          '<a class="im-google-photos-pill im-photos-on-photo" href="' + googlePhotosUrl(item) + '" target="_blank" rel="noopener">More photos &nearr;</a>' +
          '<button type="button" class="im-close" id="im-close-btn" aria-label="Close details">&times;</button>';
        var cb = document.getElementById("im-close-btn");
        if (cb) cb.addEventListener("click", close);
      };
      img.onerror = function () {
        // Keep clean styled fallback header (never show broken img)
      };
      img.src = media.url;
    }

    // Stored Commons filename: start the thumbnail immediately; attribution can follow.
    var instantPhoto = (!radio && item.media && item.media.photo) ? mediaFromCommonsFile(item.media.photo) : null;
    if (!instantPhoto && pre) instantPhoto = pre;
    if (instantPhoto) showHeroPhoto(instantPhoto);

    // Fetch photo + Wikipedia summary asynchronously (instant if pre-resolved or cached)
    fetchMediaForItem(item).then(function (media) {
      if (seq !== openSeq || !openItem || openItem.id !== item.id) return;
      var heroEl = document.getElementById("im-hero");
      var descEl = document.getElementById("im-desc");

      if (media && media.extract && descEl && !descText) {
        var snippet = media.extract.length > 260 ? media.extract.slice(0, 257).trim() + "…" : media.extract;
        descEl.innerHTML = esc(snippet) + (media.wikiUrl ? ' <a class="im-wiki-link" href="' + esc(media.wikiUrl) + '" target="_blank" rel="noopener">Wikipedia &nearr;</a>' : "");
        descEl.hidden = false;
      }

      if (heroEl) {
        var fallbackEl = heroEl.querySelector(".im-hero-fallback");
        if (fallbackEl) fallbackEl.classList.remove("loading");
      }

      if (media && media.url) showHeroPhoto(media);
    });
  }

  /* ---------- V2 Phase 2: Save favorite (heart) button ---------- */
  function favoriteButtonHtml(item) {
    var F = window.TK_FAVORITES;
    if (!F || !F.canFavorite || !F.canFavorite(item)) return "";
    var key = F.buildItemKey(item);
    var saved = F.isFavorite(key);
    return '<div class="im-fav-row">' +
      '<button type="button" class="im-fav-btn' + (saved ? " saved" : "") + '" id="im-fav-btn" data-fav-key="' + esc(key) + '" aria-pressed="' + (saved ? "true" : "false") + '">' +
        '<span class="im-fav-ico" aria-hidden="true">' + (saved ? "♥" : "♡") + '</span>' +
        '<span class="im-fav-label">' + (saved ? "Saved" : "Save") + '</span>' +
      '</button>' +
      '<span class="im-fav-msg" id="im-fav-msg" role="status"></span>' +
    '</div>';
  }

  function wireFavoriteButton(item) {
    var btn = modalEl && modalEl.querySelector("#im-fav-btn");
    var F = window.TK_FAVORITES;
    if (!btn || !F) return;
    btn.addEventListener("click", function () {
      var msg = modalEl.querySelector("#im-fav-msg");
      if (msg) { msg.textContent = ""; msg.className = "im-fav-msg"; }
      btn.disabled = true;
      F.toggleFavorite(item).then(function (res) {
        btn.disabled = false;
        if (!msg) return;
        if (res && res.needsSignIn) {
          msg.textContent = "Sign in to save favorites.";
        } else if (res && res.cancelled) {
          msg.textContent = "";
        } else if (res && res.error) {
          msg.textContent = res.error;
          msg.className = "im-fav-msg err";
        } else if (res && res.saved) {
          var row = res.row || {};
          var areaName = res.area && res.area.name;
          msg.textContent = areaName
            ? ("Saved to " + areaName + ".")
            : ("Saved to My Favorites" + (row.state ? " · " + F.stateName(row.state) : "") + ".");
        } else {
          msg.textContent = "Removed from saved favorites.";
        }
        F.syncModalButtons();
      });
    });
  }

  function close() {
    openItem = null;
    openSeq++;
    if (scrimEl) scrimEl.hidden = true;
    if (modalEl) {
      modalEl.hidden = true;
      modalEl.innerHTML = "";
    }
  }

  function preload(item) {
    if (!item || isRadio(item) || isClubEvent(item)) return Promise.resolve(null);
    return fetchMediaForItem(item).then(function (m) {
      if (m && m.url) warmImage(m.url);
      return m;
    }).catch(function () { return null; });
  }

  window.addEventListener("tk:status-ready", function () {
    if (openItem && !isClubEvent(openItem)) open(openItem);
  });

  window.TK_ITEM_MODAL = {
    open: open,
    close: close,
    preload: preload,
    artKind: artKind,
    isOpen: function () { return !!openItem; },
    currentId: function () { return openItem ? openItem.id : null; }
  };
})();
