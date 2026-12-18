/* TK Adventure Co. — Rich Item Detail Popup Window with On-Demand Photo & Info.
   Fetches real photos on demand from:
   1. Direct OSM image URL or Wikimedia Commons file/category
   2. OSM wikipedia / wikidata tag (Wikipedia REST summary API: thumbnail + extract)
   3. Tight nearby Wikipedia / Wikimedia Commons geosearch (~250m)
   4. Graceful styled category visual header fallback (zero broken images) + "View photos on Google" link. */
(function () {
  "use strict";

  var photoCache = {};
  var openItem = null;
  var openSeq = 0;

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

  function resolveCommonsFile(fileTitle) {
    var clean = String(fileTitle || "").trim();
    if (!clean) return Promise.resolve(null);
    if (!/^File:/i.test(clean)) clean = "File:" + clean;
    var u = "https://commons.wikimedia.org/w/api.php?action=query&titles=" + encodeURIComponent(clean) +
      "&prop=imageinfo&iiprop=url&iiurlwidth=720&format=json&origin=*";
    return fetchJson(u).then(function (j) {
      var pages = j && j.query && j.query.pages;
      if (!pages) return null;
      var keys = Object.keys(pages);
      for (var i = 0; i < keys.length; i++) {
        var info = pages[keys[i]].imageinfo && pages[keys[i]].imageinfo[0];
        if (info && (info.thumburl || info.url)) {
          return { url: info.thumburl || info.url, credit: "Photo via Wikimedia Commons", extract: "" };
        }
      }
      return null;
    });
  }

  function resolveCommonsCategory(catTitle) {
    var clean = String(catTitle || "").trim();
    if (!clean) return Promise.resolve(null);
    if (!/^Category:/i.test(clean)) clean = "Category:" + clean;
    var u = "https://commons.wikimedia.org/w/api.php?action=query&generator=categorymembers&gcmtitle=" +
      encodeURIComponent(clean) + "&gcmtype=file&gcmlimit=5&prop=imageinfo&iiprop=url|mime&iiurlwidth=720&format=json&origin=*";
    return fetchJson(u).then(function (j) {
      var pages = j && j.query && j.query.pages;
      if (!pages) return null;
      var keys = Object.keys(pages);
      for (var i = 0; i < keys.length; i++) {
        var info = pages[keys[i]].imageinfo && pages[keys[i]].imageinfo[0];
        if (info && /^image\/(jpeg|png|webp)/i.test(info.mime || "") && (info.thumburl || info.url)) {
          return { url: info.thumburl || info.url, credit: "Photo via Wikimedia Commons", extract: "" };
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
      if (!thumb && !extract) return null;
      return {
        url: thumb,
        credit: thumb ? "Photo via Wikipedia" : "",
        extract: extract,
        wikiUrl: (j.content_urls && j.content_urls.desktop && j.content_urls.desktop.page) || ""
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

      if (enTitle) {
        return resolveWikipediaTitle("en:" + enTitle).then(function (res) {
          if (res && res.url) return res;
          if (p18) {
            return resolveCommonsFile(p18).then(function (img) {
              if (!img) return res;
              return { url: img.url, credit: img.credit, extract: (res && res.extract) || "", wikiUrl: (res && res.wikiUrl) || "" };
            });
          }
          return res;
        });
      }
      if (p18) return resolveCommonsFile(p18);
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
    if (photoCache[item.id]) return Promise.resolve(photoCache[item.id]);

    var media = item.media || {};
    var chain = Promise.resolve(null);

    // 1. Direct OSM image URL or Wikimedia Commons tag
    if (media.image) {
      var imgStr = String(media.image).trim();
      if (/^https:\/\//i.test(imgStr)) {
        chain = Promise.resolve({ url: imgStr, credit: "Photo via OpenStreetMap", extract: "" });
      } else if (/^File:/i.test(imgStr)) {
        chain = resolveCommonsFile(imgStr);
      }
    }
    if (media.wikimedia_commons) {
      chain = chain.then(function (res) {
        if (res && res.url) return res;
        var wc = String(media.wikimedia_commons).trim();
        if (/^Category:/i.test(wc)) return resolveCommonsCategory(wc);
        return resolveCommonsFile(wc);
      });
    }

    // 2. OSM wikipedia / wikidata tag (gives both photo and summary description)
    if (media.wikipedia) {
      chain = chain.then(function (res) {
        return resolveWikipediaTitle(media.wikipedia).then(function (w) {
          if (!w) return res;
          return {
            url: (res && res.url) || w.url || "",
            credit: (res && res.url ? res.credit : w.credit) || "",
            extract: w.extract || (res && res.extract) || "",
            wikiUrl: w.wikiUrl || ""
          };
        });
      });
    } else if (media.wikidata) {
      chain = chain.then(function (res) {
        return resolveWikidata(media.wikidata).then(function (w) {
          if (!w) return res;
          return {
            url: (res && res.url) || w.url || "",
            credit: (res && res.url ? res.credit : w.credit) || "",
            extract: w.extract || (res && res.extract) || "",
            wikiUrl: w.wikiUrl || ""
          };
        });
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
            extract: (res && res.extract) || w.extract || "",
            wikiUrl: (res && res.wikiUrl) || w.wikiUrl || ""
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
      var out = finalRes || { url: "", credit: "", extract: "", wikiUrl: "" };
      photoCache[item.id] = out;
      return out;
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

  function visualHeaderHtml(item, stateClass) {
    var color = item.accentColor || "#334155";
    var icon = item.accentIcon || "";
    var label = item.badgeText || item.subtype || "Location";
    return (
      '<div class="im-hero-fallback ' + (stateClass || "") + '" style="--im-c:' + esc(color) + '">' +
        '<div class="im-hero-pattern" aria-hidden="true"></div>' +
        '<div class="im-hero-badge-ico" aria-hidden="true">' + icon + '</div>' +
        '<span class="im-hero-cat-tag">' + esc(label) + '</span>' +
        '<a class="im-google-photos-pill" href="' + googlePhotosUrl(item) + '" target="_blank" rel="noopener">View photos on Google &nearr;</a>' +
      '</div>'
    );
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

  function open(item, opts) {
    opts = opts || {};
    ensureDom();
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

    modalEl.innerHTML =
      '<div class="im-hero" id="im-hero">' +
        visualHeaderHtml(item, "loading") +
        '<button type="button" class="im-close" id="im-close-btn" aria-label="Close details">&times;</button>' +
      '</div>' +
      '<div class="im-body">' +
        '<div class="im-head-row">' +
          '<span class="im-badge" style="--im-c:' + esc(color) + ';--im-bg:' + esc(bg) + '">' + esc(item.badgeText || item.subtype || "Place") + '</span>' +
          distHtml +
        '</div>' +
        '<h3 class="im-title" id="item-modal-title">' + esc(item.name) + '</h3>' +
        '<div class="im-desc" id="im-desc"' + (descText ? '' : ' hidden') + '>' + esc(descText) + '</div>' +
        renderSpecs(item) +
        '<div class="im-rows">' + renderInfoRows(item) + '</div>' +
        customActionsHtml +
        '<div class="im-actions">' +
          '<a class="btn gold sm" href="' + googleMapsUrl(item.lat, item.lon) + '" target="_blank" rel="noopener">Google Maps</a>' +
          '<a class="btn alt sm" href="' + appleMapsUrl(item.lat, item.lon, item.name) + '" target="_blank" rel="noopener">Apple Maps</a>' +
          '<a class="btn alt sm" href="' + googlePhotosUrl(item) + '" target="_blank" rel="noopener">Photos</a>' +
        '</div>' +
      '</div>';

    scrimEl.hidden = false;
    modalEl.hidden = false;

    var closeBtn = document.getElementById("im-close-btn");
    if (closeBtn) closeBtn.addEventListener("click", close);

    // Fetch photo + Wikipedia summary asynchronously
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

      if (media && media.url && heroEl) {
        var img = new Image();
        img.alt = item.name;
        img.className = "im-photo";
        img.decoding = "async";
        img.onload = function () {
          if (seq !== openSeq || !openItem || openItem.id !== item.id) return;
          if (!img.naturalWidth) return;
          heroEl.innerHTML =
            '<img class="im-photo" src="' + esc(media.url) + '" alt="' + esc(item.name) + '" />' +
            (media.credit ? '<span class="im-credit">' + esc(media.credit) + '</span>' : "") +
            '<button type="button" class="im-close" id="im-close-btn" aria-label="Close details">&times;</button>';
          var cb = document.getElementById("im-close-btn");
          if (cb) cb.addEventListener("click", close);
        };
        img.onerror = function () {
          // Keep clean styled fallback header (never show broken img)
        };
        img.src = media.url;
      }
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

  window.TK_ITEM_MODAL = {
    open: open,
    close: close,
    isOpen: function () { return !!openItem; },
    currentId: function () { return openItem ? openItem.id : null; }
  };
})();
