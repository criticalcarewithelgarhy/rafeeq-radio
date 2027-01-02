/* رفيق · تلفزيون — TV channel lists, favorites and search, and in the Android app the private source form.
   Lists and playback come through window.RafeeqNative in the app, so provider addresses and logins never
   reach this page, and through window.TvWeb (js/tv-web.js) on the website, which has the free channels only:
   providers answer phones but not our server, and a secure page may not open their addresses. */
(function () {
  "use strict";
  var web = !window.RafeeqNative && window.TvWeb, native = web || window.RafeeqNative;
  if (!native || !native.tv) return;

  var $ = function (id) { return document.getElementById(id); };
  var PAGE = 60, RECENT_MAX = 30;
  /* The side menu: [id, icon, name], or a heading. The first three are the user's own provider. */
  var TABS = [T("قنواتي", "My channels"), ["live", "◉", T("مباشر", "Live")], ["movie", "▶", T("أفلام", "Movies")], ["series", "▤", T("مسلسلات", "Series")], ["source", "⚙", T("مصدر القنوات", "Channel source")],
              T("قنوات مجانية", "Free channels"), ["home", "⌂", T("قنوات بلدي", "My country")], ["arabic", T("ع", "A"), T("القنوات العربية", "Arabic channels")], ["kinds", "▦", T("حسب النوع", "By type")], ["world", "◍", T("دول العالم", "World countries")],
              T("محفوظات", "Saved"), ["fav", "★", T("المفضلة", "Favorites")], ["recent", "↺", T("شاهدتها مؤخراً", "Recently watched")]];
  /* id, name, one and many (English), counted word (Arabic) */
  var KINDS = [["live", T("مباشر", "Live"), "channel", "channels", "قناة"], ["movie", T("أفلام", "Movies"), "movie", "movies", "فيلم"], ["series", T("مسلسلات", "Series"), "series", "series", "مسلسل"]];
  /* Types of free channels: id, name, the categories of iptv-org in it. The world's lists, feeds/tv/kind-<id>.json, are made with the same ids by server/tvworld.py. */
  var TYPES = [["news", T("أخبار", "News"), "news"], ["religion", T("دينية", "Religion"), "religious"], ["movies", T("أفلام", "Movies"), "movies classic"], ["series", T("مسلسلات", "Series"), "series comedy"],
               ["kids", T("أطفال", "Kids"), "kids animation"], ["sports", T("رياضة", "Sports"), "sports"], ["docs", T("وثائقية وعلوم", "Documentary and science"), "documentary education science outdoor travel"],
               ["music", T("موسيقى", "Music"), "music"], ["variety", T("منوعات", "Variety"), "entertainment culture lifestyle family cooking auto relax public"], ["business", T("اقتصاد", "Business"), "business"], ["parliament", T("برلمان", "Parliament"), "legislative"]];
  var TYPE_ICONS = { news: "📰", religion: "🕌", movies: "🎬", series: "📺", kids: "🧸", sports: "⚽", docs: "🌍", music: "🎵", variety: "✨", business: "📈", parliament: "🏛" };
  if (web) TABS.splice(0, 5); // no private source
  /* items: what is on screen. kind: the open shelf of "mine". token: marks the current screen, so late answers are dropped. */
  var state = { on: false, tab: "arabic", kind: "live", items: [], query: "", token: 0 };
  var stack = [], tokens = 0; // stack: the screens under this one, put back as they were
  var source = { has: false }, free = null, world = {}, WORLD = (web ? "" : "https://rafeeq.elgarhy.uk/") + "feeds/tv/"; // made by server/tvworld.py

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  var toastTimer;
  function toast(msg) {
    var t = $("toast"); t.textContent = msg; t.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.hidden = true; }, 2600);
  }

  /* ---------- native calls ---------- */
  var waiting = {}, lastId = 0;
  window.RafeeqTvReply = function (id, ok, data) {
    var w = waiting[id];
    delete waiting[id];
    if (w) (ok ? w.ok : w.no)(ok ? data : new Error(data));
  };
  function ask(action, args) {
    return new Promise(function (ok, no) {
      var id = ++lastId;
      waiting[id] = { ok: ok, no: no };
      native.tv(id, action, JSON.stringify(args || {}));
    });
  }

  /* ---------- saved lists ---------- */
  function slim(c) { return { id: c.id, name: c.name, logo: c.logo || "", urls: c.urls, vod: c.vod }; }
  function favs() { return Store.get("tv_favs", []); }
  function isFav(id) { return favs().some(function (c) { return c.id === id; }); }
  function toggleFav(c) {
    var had = isFav(c.id), list = favs().filter(function (f) { return f.id !== c.id; });
    if (!had) list.push(slim(c));
    Store.set("tv_favs", list);
    return !had;
  }
  function addRecent(c) {
    var list = Store.get("tv_recent", []).filter(function (r) { return r.id !== c.id; });
    list.unshift(slim(c));
    Store.set("tv_recent", list.slice(0, RECENT_MAX));
  }
  function isMine(c) { return /^(xt|m3|vo|se|ep)-/.test(c.id); }
  function isSeries(c) { return /^se-/.test(c.id); }
  function isKind(id) { return KINDS.some(function (k) { return k[0] === id; }); }
  function markTab(id) {
    Array.prototype.forEach.call(document.querySelectorAll("#tv-cats .cat"), function (b) { b.classList.toggle("active", b.dataset.tab === id); });
  }
  function counted(n, kind) { var k = KINDS.filter(function (k) { return k[0] === kind; })[0]; return Lang.count(n, k[4], k[2], k[3]); }
  /* Free links change: a saved channel uses today's links when the list is loaded. */
  function current(c) {
    if (isMine(c) || !free) return c;
    return free.main.concat(free.more).filter(function (f) { return f.id === c.id; })[0] || c;
  }

  /* ---------- lists ---------- */
  function loadFree() {
    if (free) return Promise.resolve(free);
    return ask("free").then(function (d) {
      free = { main: d.main.map(tidy), more: d.more.map(tidy) };
      return free;
    });
  }
  function tidy(c) {
    return { id: c.id, cats: String(c.category || "").toLowerCase().split(";"), name: Lang.en ? c.name : c.name_ar || c.name, alt: Lang.en ? c.name_ar || "" : c.name, logo: c.logo || "", urls: c.urls || [], dead: c.health === "dead",
             tags: c.category === "news" ? T("أخبار", "News") : c.category === "religious" ? T("قرآن ودين", "Quran and religion") : c.name_ar ? "" : String(c.category || "").split(";").filter(function (k) { return k !== "General" && k !== "Undefined"; }).map(function (k) { return T(CATS[k] || "", k); }).filter(Boolean).join(" · ") };
  }

  /* ---------- channels of every country ---------- */
  function loadWorld(name) {
    if (world[name]) return Promise.resolve(world[name]);
    return fetch(WORLD + name + ".json", { cache: "no-cache" }).then(function (r) { if (!r.ok) throw new Error("http_" + r.status); return r.json(); }).then(function (d) {
      if (name === "index") RadioMode.count("tv", big(d.total) + " " + T("قناة مجانية", "free channels"));
      else d = d.map(function (c) {
        return { id: c.id, name: c.name, alt: c.name, logo: c.logo, urls: c.urls, cc: c.cc, dead: c.health === "dead", tags: c.cc ? countryName(c.cc) : T(CATS[c.cat] || "", c.cat) };
      });
      return world[name] = d;
    }, function () { throw new Error(T("تعذّر تحميل القنوات الآن. تأكد من الإنترنت.", "Could not load the channels. Check your internet connection.")); });
  }
  var CATS = { News: "أخبار", Entertainment: "ترفيه", Religious: "دينية", Music: "موسيقى", Movies: "أفلام", Sports: "رياضة", Series: "مسلسلات", Kids: "أطفال", Documentary: "وثائقية", Education: "تعليمية",
    Culture: "ثقافة", Comedy: "كوميديا", Legislative: "برلمان", Animation: "رسوم متحركة", Lifestyle: "منوعات", Classic: "كلاسيكية", Business: "اقتصاد", Shop: "تسوق", Outdoor: "طبيعة", Travel: "سفر", Family: "عائلية",
    Cooking: "طبخ", Public: "عامة", Auto: "سيارات", Science: "علوم", Weather: "طقس", Relax: "استرخاء" };
  function big(n) { return Lang.digits(String(n).replace(/\B(?=(\d{3})+$)/g, T("٬", ","))); }
  function countryName(cc) { return cc === "INT" ? T("قنوات دولية", "International") : (T(window.RAFEEQ_COUNTRIES_AR, window.RAFEEQ_COUNTRIES_EN) || {})[cc] || cc; }
  function openWorld() {
    var token = clear(T("جارِ تحميل الدول…", "Loading countries…")), mine = Prayer.country();
    loadWorld("index").then(function (d) {
      if (token !== state.token) return;
      say("");
      var list = Object.keys(d.countries).sort(function (a, b) { return near(a, mine) - near(b, mine) || d.countries[b] - d.countries[a]; });
      $("tv-sub").textContent = Lang.count(list.length, "دولة", "country", "countries");
      list.forEach(function (cc) {
        var f = { name: countryName(cc), alt: (T(window.RAFEEQ_COUNTRIES_EN, window.RAFEEQ_COUNTRIES_AR) || {})[cc] || "", count: d.countries[cc], kind: "live", flag: cc === "INT" ? "" : "https://flagcdn.com/w160/" + cc.toLowerCase() + ".png" };
        $("tv-grid").appendChild(folderCard(f, function () { openCountry(cc); }));
      });
      refilter();
    }, retry(token, function () { openTab("world"); }));
  }
  /* The listener's own country first, then the Arab countries, then the others. */
  function near(cc, mine) { return cc === mine ? 0 : Sources.arab.indexOf(cc) >= 0 ? 1 : 2; }

  /* The two Arabic lists as one, with a button for each type that has a few channels. What does not work comes last. */
  function openArabic() {
    var token = clear(T("جارِ تحميل القنوات…", "Loading channels…"));
    loadFree().then(function (f) {
      if (token !== state.token) return;
      var had = {}, all = f.main.concat(f.more).filter(function (c) { var k = Lang.plain(c.alt || c.name); if (had[k] || had[c.id]) return false; return had[k] = had[c.id] = true; });
      all = all.filter(function (c) { return !c.dead; }).concat(all.filter(function (c) { return c.dead; }));
      function of(type) { var cats = type[2].split(" "); return all.filter(function (c) { return c.cats.some(function (k) { return cats.indexOf(k) >= 0; }); }); }
      var types = TYPES.filter(function (t) { return of(t).length > 2; });
      function show(type) {
        var list = type ? of(type) : all;
        clear();
        [null].concat(types).forEach(function (t) {
          var b = tool(t ? t[1] : T("الكل", "All"), function () { show(t); });
          b.classList.toggle("on", t === type); b.setAttribute("aria-pressed", String(t === type));
        });
        $("tv-tools").classList.add("row");
        $("tv-sub").textContent = counted(list.length, "live");
        showLocal(list, T("لا توجد قنوات الآن.", "No channels right now."));
      }
      show(null);
    }, retry(token, function () { openTab("arabic"); }));
  }

  /* Channels of the whole world by type. */
  function openTypes() {
    var token = clear(T("جارِ التحميل…", "Loading…"));
    loadWorld("index").then(function (d) {
      if (token !== state.token) return;
      var list = TYPES.filter(function (t) { return d.kinds && d.kinds[t[0]]; });
      say(list.length ? "" : T("لا توجد قنوات الآن.", "No channels right now."));
      list.forEach(function (t) { $("tv-grid").appendChild(folderCard({ name: t[1], ico: TYPE_ICONS[t[0]], count: d.kinds[t[0]], kind: "live" }, function () { openType(t); })); });
      refilter();
    }, retry(token, function () { openTab("kinds"); }));
  }
  function openType(t) {
    enter();
    head(t[1], "", true);
    var token = clear(T("جارِ تحميل القنوات…", "Loading channels…"));
    loadWorld("kind-" + t[0]).then(function (list) {
      if (token !== state.token) return;
      var mine = Prayer.country(), parts = [[], [], []];
      list.forEach(function (c) { parts[near(c.cc, mine)].push(c); });
      $("tv-sub").textContent = counted(list.length, "live");
      showLocal(parts[0].concat(parts[1], parts[2]), "");
    }, retry(token, function () { pop(); openType(t); }));
  }

  /* The channels of the listener's own country. */
  function openHome() {
    var cc = Prayer.country(), token;
    function other(text) { say(text); changer(); }
    function changer() { var b = tool(T("تغيير البلد", "Change country")); b.dataset.action = "country-open"; }
    if (!cc) { clear(); other(T("لا نعرف بلدك بعد.\nاختره من الزر بالأعلى.", "We do not know your country yet.\nChoose it with the button above.")); return; }
    head(T("قنوات ", "Channels: ") + countryName(cc));
    token = clear(T("جارِ تحميل القنوات…", "Loading channels…"));
    loadWorld("index").then(function (d) { return d.countries[cc] ? loadWorld(cc.toLowerCase()) : []; }).then(function (list) {
      if (token !== state.token) return;
      if (!list.length) { other(T("لا توجد قنوات مجانية من ", "No free channels from ") + countryName(cc) + T(" الآن.", " right now.")); return; }
      $("tv-sub").textContent = counted(list.length, "live");
      changer();
      showLocal(list, "");
    }, retry(token, function () { openTab("home"); }));
  }
  function openCountry(cc) {
    enter();
    head(countryName(cc), "", true);
    var token = clear(T("جارِ تحميل القنوات…", "Loading channels…"));
    loadWorld(cc.toLowerCase()).then(function (list) {
      if (token !== state.token) return;
      $("tv-sub").textContent = counted(list.length, "live");
      showLocal(list, "");
    }, retry(token, function () { pop(); openCountry(cc); }));
  }
  function retry(token, again) {
    return function (e) { if (token === state.token) { say(e.message); tool(T("إعادة المحاولة", "Try again"), again); } };
  }

  function paintLogo(box, c) {
    var m = (c.name || "").match(/[A-Za-z0-9؀-ۿ]/), h = 0;
    for (var i = 0; i < c.name.length; i++) h = (h * 31 + c.name.charCodeAt(i)) % 360;
    box.style.background = "hsl(" + h + ",42%,64%)";
    box.textContent = m ? m[0].toUpperCase() : "▶";
    if (!/^https?:\/\//.test(c.logo || "")) return;
    var img = new Image();
    img.alt = ""; img.loading = "lazy";
    img.onload = function () { box.textContent = ""; box.style.background = "#fff"; img.className = ""; box.appendChild(img); };
    img.onerror = function () { if (img.parentNode) img.parentNode.removeChild(img); };
    img.className = "wait"; // in the page but unseen: lazy images do not load outside it
    img.src = web ? c.logo.replace(/^http:/, "https:") : /^http:/.test(c.logo) ? "/logo?u=" + encodeURIComponent(c.logo) : c.logo;
    box.appendChild(img);
  }

  function card(c) {
    var b = el("div", "st" + (c.dead ? " broken" : "") + (/^(vo|se)-/.test(c.id) ? " poster" : ""));
    b.setAttribute("role", "button"); b.tabIndex = 0; b.dataset.tv = c.id; b.setAttribute("aria-label", c.name);
    var logo = el("span", "logo"), meta = el("span", "meta"), nm = el("div", "name", c.name), tg = el("div", "tags", c.tags || (isSeries(c) ? T("مسلسل", "Series") : /^vo-/.test(c.id) ? T("فيلم", "Movie") : ""));
    paintLogo(logo, c);
    nm.dir = "auto"; tg.dir = "auto";
    meta.appendChild(nm); meta.appendChild(tg);
    var star = el("button", "tv-star");
    function paintStar() {
      var on = isFav(c.id);
      star.textContent = on ? "★" : "☆";
      star.classList.toggle("on", on);
      star.setAttribute("aria-label", (on ? T("إزالة من المفضلة: ", "Remove from favorites: ") : T("إضافة للمفضلة: ", "Add to favorites: ")) + c.name);
    }
    paintStar();
    star.addEventListener("click", function (e) {
      e.stopPropagation();
      toast(toggleFav(c) ? T("أُضيفت للمفضلة", "Added to favorites") : T("حُذفت من المفضلة", "Removed from favorites"));
      paintStar();
      if (state.tab === "fav" && !state.query && !stack.length) openTab("fav");
    });
    b.appendChild(logo); b.appendChild(meta); b.appendChild(star);
    b.addEventListener("click", function () { if (isSeries(c)) openSeries(c); else play(c); });
    return b;
  }

  function folderCard(f, open) {
    var b = el("button", "st folder"), logo = el("span", "logo", f.ico || "▦"), meta = el("span", "meta"), nm = el("div", "name", f.name);
    nm.dir = "auto"; if (f.alt) b.dataset.find = f.alt;
    logo.style.background = "var(--bg-2)"; logo.style.color = "var(--gold)";
    if (f.flag) {
      var img = new Image();
      img.alt = ""; img.loading = "lazy"; logo.className = "logo flag";
      img.onerror = function () { logo.textContent = "▦"; };
      img.src = f.flag;
      logo.textContent = ""; logo.appendChild(img);
    }
    meta.appendChild(nm); meta.appendChild(el("div", "tags", counted(f.count, f.kind || state.kind)));
    b.appendChild(logo); b.appendChild(meta);
    b.addEventListener("click", function () { if (open) open(); else openFolder(f); });
    return b;
  }

  function say(text) { $("tv-empty").textContent = text || ""; $("tv-empty").hidden = !text; }

  function head(title, sub, back) {
    $("tv-title").textContent = title; $("tv-sub").textContent = sub || ""; $("tv-back").hidden = !back;
    if (state.on && !state.query) RadioSearch.hint(title);
  }
  function clear(text) {
    var g = $("tv-grid");
    g.textContent = ""; g.scrollTop = 0;
    state.items = []; state.all = state.find = null; state.text = "";
    $("tv-tools").textContent = ""; $("tv-tools").classList.remove("row");
    $("tv-kinds").hidden = true;
    say(text);
    return state.token = ++tokens;
  }
  /* Adds a page of cards. more(offset) returns a promise of { items, total }. */
  function append(items, total, more) {
    var g = $("tv-grid"), old = g.querySelector(".more");
    if (old) g.removeChild(old);
    state.items = state.items.concat(items);
    items.forEach(function (c) { g.appendChild(card(c)); });
    if (state.items.length >= total || !items.length) return;
    var b = el("button", "st more"), meta = el("span", "meta"), nm = el("div", "name", T("تحميل المزيد", "Load more")), token = state.token;
    b.appendChild(el("span", "more-ico", "+")); meta.appendChild(nm);
    meta.appendChild(el("div", "tags", (total - state.items.length) + T(" أخرى", " more")));
    b.appendChild(meta);
    b.addEventListener("click", function () {
      if (b.disabled) return;
      b.disabled = true; nm.textContent = T("جارِ التحميل…", "Loading…");
      more(state.items.length).then(function (r) { if (token === state.token) append(r.items, r.total, more); },
        function (e) { b.disabled = false; nm.textContent = T("تحميل المزيد", "Load more"); toast(e.message); });
    });
    g.appendChild(b);
  }
  /* A list that is all here. */
  function showLocal(list, empty) {
    state.all = list; state.empty = empty; state.text = "";
    showPart(list, empty);
    refilter();
  }
  function showPart(list, empty) {
    function page(at) { return Promise.resolve({ items: list.slice(at, at + PAGE), total: list.length }); }
    say(list.length ? "" : empty);
    append(list.slice(0, PAGE), list.length, page);
  }
  /* ---------- search in the list on the screen ---------- */
  function refilter() { var t = $("top-search").value.trim(); if (state.on && !state.query && t && t !== state.text) filterHere(t); }
  function filterHere(text) {
    var g = $("tv-grid"), words = Lang.plain(text).split(/\s+/).filter(Boolean), old = g.querySelector(".search-all");
    function fits(t) { t = Lang.plain(t); return words.every(function (w) { return t.indexOf(w) >= 0; }); }
    if (old) g.removeChild(old);
    if (text === state.text) { finish(); return; }
    state.text = text;
    var none = text ? T("لا توجد نتائج لـ «" + text + "» في هذه القائمة", "Nothing in this list matches “" + text + "”") : "";
    function start() { g.textContent = ""; g.scrollTop = 0; state.items = []; }
    if (state.all) {
      start();
      showPart(text ? state.all.filter(function (c) { return fits(c.name + " " + (c.alt || "") + " " + (c.tags || "")); }) : state.all, none || state.empty);
    } else if (state.find) { // a folder of the provider: only the phone has the whole of it
      var token = state.token, page = state.find(text);
      state.found = null;
      page(0).then(function (r) {
        if (token !== state.token || state.text !== text) return;
        start(); say(r.items.length ? "" : none); append(r.items, r.total, page); finish();
        state.found = text;
        if (state.wide === text) enteredFolder(text);
      }, function (e) { if (token === state.token) say(e.message); });
      return;
    } else {
      var seen = 0, cards = g.querySelectorAll(".st");
      Array.prototype.forEach.call(cards, function (c) { var ok = fits(c.querySelector(".name").textContent + " " + (c.dataset.find || "")); c.style.display = ok ? "" : "none"; if (ok) seen++; });
      if (cards.length) say(seen ? "" : none);
    }
    finish();
    function finish() {
      if (!text || !state.on) return;
      var b = el("button", "search-all", T("ابحث عن «" + text + "» في كل القنوات", "Search all channels for “" + text + "”"));
      b.dataset.action = "search-all";
      g.appendChild(b);
    }
  }
  /* The search key in a folder of the provider: its answer comes later. */
  function enteredFolder(text) {
    state.wide = text;
    if (text !== state.text) filterHere(text);
    else if (state.found === text) { state.wide = null; if (text && !state.items.length) search(text); }
    paintWhere();
  }
  function hereName() { for (var i = stack.length - 1; i >= 0 && state.query; i--) if (!stack[i].query) return stack[i].title; return $("tv-title").textContent; }
  function paintWhere() { if (state.on) RadioSearch.scope($("top-search").value.trim() && hereName(), !!state.query); }
  /* Back from the search of everything to the list where it began. */
  function leaveQuery() { while (state.query && stack.length) pop(); markTab(state.tab); }
  /* Before a folder opens, the list under it shows everything again. */
  function enter() {
    if (state.text) { RadioSearch.clear(); filterHere(""); }
    push();
    setTimeout(paintWhere, 0);
  }

  /* Opening a group or a series keeps the screen below, so back returns to the same place. */
  function push() {
    var keep = { all: state.all, find: state.find, empty0: state.empty, items: state.items, token: state.token, query: state.query, kind: state.kind, scroll: $("tv-grid").scrollTop, title: $("tv-title").textContent,
                 sub: $("tv-sub").textContent, back: $("tv-back").hidden, kinds: $("tv-kinds").hidden, empty: $("tv-empty").textContent, nodes: {} };
    ["tv-grid", "tv-tools"].forEach(function (id) {
      var f = keep.nodes[id] = document.createDocumentFragment(), box = $(id);
      while (box.firstChild) f.appendChild(box.firstChild);
    });
    stack.push(keep);
  }
  function pop() {
    var k = stack.pop();
    clear(k.empty);
    ["tv-grid", "tv-tools"].forEach(function (id) { $(id).appendChild(k.nodes[id]); });
    state.all = k.all; state.find = k.find; state.empty = k.empty0;
    state.items = k.items; state.token = k.token; state.query = k.query; state.kind = k.kind;
    head(k.title, k.sub, !k.back);
    $("tv-kinds").hidden = k.kinds;
    $("tv-grid").scrollTop = k.scroll;
    if (k.stale) { state.text = null; filterHere(""); }
  }
  function tool(text, fn) { var b = el("button", "chip", text); if (fn) b.addEventListener("click", fn); $("tv-tools").appendChild(b); return b; }

  function openTab(id) {
    if (id === "source") { openForm(true); return; }
    clearTimeout(typing);
    if (state.on) { RadioSearch.clear(); RadioSearch.scope(""); }
    state.text = "";
    state.tab = id; stack = []; state.query = "";
    Store.set("tv_tab", id);
    markTab(id);
    if (isKind(id)) { openMine(id, false); return; }
    var name = TABS.filter(function (t) { return t[0] === id; })[0][2];
    head(name);
    if (id === "fav") { clear(); showLocal(favs(), T("لا توجد قنوات مفضلة بعد.\nاضغط ☆ على أي قناة لتظهر هنا.", "No favorite channels yet.\nTap ☆ on any channel to keep it here.")); return; }
    if (id === "recent") { clear(); showLocal(Store.get("tv_recent", []), T("القنوات التي تشاهدها ستظهر هنا.", "Channels you watch will appear here.")); return; }
    if (id === "world") { openWorld(); return; }
    if (id === "home") { openHome(); return; }
    if (id === "arabic") { openArabic(); return; }
    if (id === "kinds") { openTypes(); return; }
  }

  /* ---------- the user's own provider ---------- */
  function paintKinds(counts, pick) {
    var box = $("tv-kinds");
    box.textContent = ""; box.hidden = false;
    KINDS.forEach(function (k) {
      var b = el("button", k[0] === state.kind ? "on" : "", k[1] + (counts && counts[k[0]] != null ? " (" + counts[k[0]] + ")" : ""));
      b.dataset.kind = k[0];
      b.setAttribute("aria-pressed", String(k[0] === state.kind));
      b.addEventListener("click", function () { pick(k[0]); });
      box.appendChild(b);
    });
  }
  function openMine(kind, refresh) {
    stack = []; state.query = ""; state.kind = kind;
    head(KINDS.filter(function (k) { return k[0] === kind; })[0][1], source.has ? source.host : "");
    if (!source.has) {
      clear(T("أضف حساب مزود القنوات لتشاهد قنواتك هنا.\nبيانات الدخول تبقى على هاتفك مشفّرة.", "Add your provider account to watch your channels here.\nYour login stays encrypted on your phone."));
      tool(T("＋ إضافة مصدر", "＋ Add a source"), function () { openForm(true); });
      return Promise.resolve();
    }
    var token = clear(T("جارِ التحميل… قد يستغرق ذلك دقيقة في المرة الأولى.", "Loading… the first time can take a minute."));
    return ask("categories", { kind: kind, refresh: refresh }).then(function (r) {
      if (token !== state.token) return;
      say("");
      $("tv-sub").textContent = counted(r.total, kind);
      r.items.forEach(function (f) { $("tv-grid").appendChild(folderCard(f)); });
      refilter();
    }, function (e) {
      if (token !== state.token) return;
      say(e.message);
      tool(T("إعادة المحاولة", "Try again"), function () { openMine(kind, true); });
    });
  }
  function openFolder(f) {
    var kind = state.kind;
    enter();
    head(f.name, counted(f.count, kind), true);
    var token = clear(T("جارِ التحميل…", "Loading…"));
    state.find = function (q) { return function (at) { var a = { kind: kind, cat: f.id, offset: at, limit: PAGE }; if (q) a.q = q; return ask("channels", a); }; };
    var page = state.find("");
    page(0).then(function (r) {
      if (token !== state.token) return;
      say(r.items.length ? "" : T("هذا القسم فارغ.", "This section is empty."));
      append(r.items, r.total, page);
      refilter();
    }, function (e) { if (token === state.token) say(e.message); });
  }

  function openSeries(c) {
    enter();
    head(c.name, "", true);
    var token = clear(T("جارِ تحميل الحلقات…", "Loading episodes…"));
    ask("episodes", { id: c.id }).then(function (r) {
      if (token !== state.token) return;
      function show(n) {
        var s = r.seasons[n];
        $("tv-grid").textContent = ""; $("tv-grid").scrollTop = 0; state.items = [];
        Array.prototype.forEach.call($("tv-tools").children, function (b, i) { b.classList.toggle("on", i === n); });
        $("tv-sub").textContent = Lang.count(s.items.length, "حلقة", "episode");
        showLocal(s.items.map(function (e) {
          return { id: e.id, name: c.name + T(" · م", " · S") + Lang.digits(s.season) + T(" ح", " E") + Lang.digits(e.number), logo: e.logo || c.logo, vod: true, tags: e.title };
        }), "");
      }
      r.seasons.forEach(function (s, n) { tool(T("الموسم ", "Season ") + Lang.digits(s.season), function () { show(n); }); });
      show(0);
    }, function (e) { if (token === state.token) say(e.message); });
  }

  var armed = 0;
  function removeSource() {
    if (Date.now() - armed > 3000) { armed = Date.now(); toast(T("اضغط مرة أخرى لحذف المصدر", "Tap again to remove the source")); return; }
    armed = 0;
    ask("remove").then(function (s) {
      source = s;
      ["tv_favs", "tv_recent"].forEach(function (k) { Store.set(k, Store.get(k, []).filter(function (c) { return !isMine(c); })); });
      openForm(false); showAccount();
      openTab("live");
      toast(T("حُذف المصدر", "Source removed"));
    }, function (e) { toast(e.message); });
  }

  /* Expiry date in words; days is negative once it has passed. */
  function expiry(seconds) {
    if (!seconds) return { text: T("بلا تاريخ انتهاء", "No expiry date"), days: Infinity };
    var days = Math.ceil((seconds * 1000 - Date.now()) / 864e5), date = new Date(seconds * 1000).toLocaleDateString(T("ar-EG", "en-GB"), { day: "numeric", month: "long", year: "numeric" });
    return { text: date + (days > 0 ? T(" · باقي " + Lang.digits(days) + " يوم", " · " + Lang.count(days, "", "day") + " left") : T(" · انتهى", " · expired")), days: days };
  }
  function showAccount() {
    var box = $("tv-account"), menu = document.querySelector('#tv-cats [data-tab="source"] .cat-note');
    box.hidden = menu.hidden = !source.has || source.type === "m3u";
    if (box.hidden) return;
    var e = expiry(source.expires), low = e.days <= 7;
    menu.textContent = (e.days === Infinity ? "" : T("الاشتراك حتى ", "Subscribed until ")) + e.text;
    menu.classList.toggle("bad", low); box.classList.toggle("bad", low);
    box.textContent = "";
    [[T("انتهاء الاشتراك", "Subscription ends"), e.text], [T("حالة الحساب", "Account status"), source.status === "Active" ? T("نشط", "Active") : source.status], [T("الأجهزة المتصلة", "Connected devices"), source.max && source.max !== "0" ? (source.active || "0") + T(" من ", " of ") + source.max : ""]].forEach(function (r) {
      if (!r[1]) return;
      var row = el("div");
      row.appendChild(el("span", "", r[0])); row.appendChild(el("b", "", r[1]));
      box.appendChild(row);
    });
  }
  /* The saved date shows at once; the provider's current answer replaces it. */
  function checkAccount() {
    if (web) return;
    showAccount();
    if (!source.has || source.type === "m3u") return;
    var asked = source;
    ask("account").then(function (a) {
      if (source !== asked) return;
      ["expires", "status", "active", "max"].forEach(function (k) { source[k] = a[k]; });
      showAccount();
    }, function () {});
  }

  function kind() { return $("tv-kind-m3u").classList.contains("on") ? "m3u" : "xtream"; }
  function setKind(k) {
    $("tv-kind-xtream").classList.toggle("on", k === "xtream"); $("tv-kind-m3u").classList.toggle("on", k === "m3u");
    $("tv-f-xtream").hidden = k !== "xtream"; $("tv-f-m3u").hidden = k !== "m3u";
  }
  function openForm(open) {
    $("tv-form").hidden = !open;
    $("tv-form-msg").hidden = true;
    $("tv-manage").hidden = !source.has;
    if (open) checkAccount();
    if (!open) $("tv-pass").value = "";
  }
  var saving = false;
  function saveForm() {
    if (saving) return;
    var msg = $("tv-form-msg"), args = kind() === "m3u"
      ? { type: "m3u", url: $("tv-url").value }
      : { type: "xtream", server: $("tv-server").value, username: $("tv-user").value, password: $("tv-pass").value };
    saving = true;
    msg.hidden = false; msg.classList.remove("bad"); msg.textContent = T("جارِ التحقق من المزود…", "Checking with the provider…");
    ask("save", args).then(function (s) {
      saving = false; source = s;
      openForm(false); checkAccount();
      openTab("live");
      toast(T("حُفظ المصدر", "Source saved"));
    }, function (e) { saving = false; msg.classList.add("bad"); msg.textContent = e.message; });
  }

  /* ---------- search: free lists and the user's own shelves ---------- */
  var typing = 0;
  function search(text) {
    var words = Lang.plain(text.trim()).split(/\s+/), q = text.trim(), found = {}, picked = false, failed = "";
    leaveQuery();
    var stale = state.find && state.text; // a folder of the provider shows only what was found: it is read again on the way back
    if (stale) state.text = ""; else if (state.text) filterHere("");
    push(); state.query = q;
    if (stale) stack[stack.length - 1].stale = true;
    markTab("");
    head(T("بحث: ", "Search: ") + q, "", true);
    var token = clear(T("جارِ البحث…", "Searching…"));
    function mine(kind, at) { return ask("channels", { kind: kind, q: q, offset: at, limit: PAGE }); }
    var free = Promise.all([loadFree().catch(function () { return { main: [], more: [] }; }), loadWorld("all").catch(function () { return []; })]).then(function (r) {
      var f = r[0], had = {}, place = {};
      r[1].forEach(function (c) { place[c.id] = c.tags; });
      return f.main.concat(f.more, r[1]).filter(function (c) {
        var t = Lang.plain(c.name + " " + c.alt + " " + (place[c.id] || "")); // the country's name finds its channels too
        if (had[c.id]) return false;
        had[c.id] = true;
        return words.every(function (w) { return t.indexOf(w) >= 0; });
      });
    });

    function counts() {
      var n = {};
      KINDS.forEach(function (k) { if (found[k[0]]) n[k[0]] = found[k[0]].total + (k[0] === "live" ? found.free.length : 0); });
      return n;
    }
    function show(kind) {
      state.kind = kind;
      var r = found[kind], extra = kind === "live" ? found.free : [], skip = extra.length;
      token = clear();
      if (source.has) paintKinds(counts(), function (k) { picked = true; if (found[k]) show(k); });
      var total = r.total + skip;
      $("tv-sub").textContent = Lang.count(total, "نتيجة", "result") + (kind === "live" && failed ? T(" · قنواتك: ", " · your channels: ") + failed : "");
      say(total ? "" : T("لا توجد نتائج لـ «" + q + "». جرّب الاسم بالإنجليزية.", "No results for “" + q + "”."));
      append(r.items.concat(extra), total, function (at) {
        return mine(kind, at - skip).then(function (m) { return { items: m.items, total: m.total + skip }; });
      });
    }
    function own(kind) {
      if (!source.has) return Promise.resolve({ items: [], total: 0 });
      return mine(kind, 0).catch(function (e) { if (kind === "live") failed = e.message; return { items: [], total: 0 }; });
    }
    Promise.all([free, own("live")]).then(function (r) {
      if (token !== state.token) return;
      found.free = r[0]; found.live = r[1];
      show("live");
      if (!source.has) return;
      ["movie", "series"].reduce(function (before, kind) {
        return before.then(function () {
          if (token !== state.token) return;
          return own(kind).then(function (res) {
            if (token !== state.token) return;
            found[kind] = res;
            var n = counts();
            paintKinds(n, function (k) { picked = true; if (found[k]) show(k); });
            if (!picked && !n[state.kind] && n[kind]) show(kind); // nothing live: go where the results are
          });
        });
      }, Promise.resolve());
    });
  }

  /* ---------- playing ---------- */
  function play(c) {
    var shown = state.items.filter(function (x) { return !isSeries(x); }), list = shown.map(current), at = 0;
    shown.forEach(function (x, i) { if (x.id === c.id) at = i; });
    addRecent(current(c));
    native.playTv(JSON.stringify(list.map(function (x) { return { id: x.id, name: x.name, urls: isMine(x) ? undefined : x.urls, vod: !!x.vod }; })), at);
  }

  /* ---------- switching between radio and TV ---------- */
  function setMode(tv) {
    state.on = tv;
    document.body.classList.toggle("tv-mode", tv);
    $("tv-view").hidden = $("tv-cats").hidden = !tv;
    RadioMode.paint();
    RadioSearch.reset();
    if (tv) RadioSearch.hint($("tv-title").textContent || TABS.filter(function (t) { return t[0] === state.tab; }).map(function (t) { return t[2]; })[0] || T("القنوات", "channels"));
    Store.set("tv_mode", tv);
    if (tv) loadWorld("index").catch(function () {}); // for the count under the name
    if (tv && !$("tv-grid").children.length) openTab(state.tab);
  }

  window.TvScreen = {
    active: function () { return state.on; },
    search: function (text) { clearTimeout(typing); if (text.trim()) search(text); paintWhere(); },
    /* While typing: results come by themselves, and an empty box brings the list back. */
    typed: function (text) {
      clearTimeout(typing);
      text = text.trim(); state.wide = null;
      if (state.query && !text) leaveQuery();
      else if (state.query) typing = setTimeout(function () { if (state.on && state.query && text.length > 1 && text !== state.query) search(text); }, 500);
      else if (state.find) typing = setTimeout(function () { if (state.on && !state.query) filterHere(text); }, 300);
      else filterHere(text);
      paintWhere();
    },
    /* The search key: what is not in this list is looked for everywhere. */
    entered: function (text) { clearTimeout(typing); if (!state.query && state.find) { enteredFolder(text.trim()); return; } if (!state.query) filterHere(text.trim()); if (state.query ? state.query !== text.trim() : !state.items.length && !$("tv-empty").hidden) search(text); },
    here: function (text) { leaveQuery(); filterHere(text.trim()); paintWhere(); },
    countryChanged: function () { if (state.tab === "home" && !stack.length && !state.query) openTab("home"); },
    /* The Android back gesture. Returns false when there is nothing to go back from. */
    back: function () {
      if (!state.on) return false;
      if (!web && !$("tv-form").hidden) { openForm(false); return true; }
      if (state.query && stack.length && !stack[stack.length - 1].query) { RadioSearch.clear(); leaveQuery(); paintWhere(); return true; }
      if (state.text) { RadioSearch.clear(); filterHere(""); paintWhere(); return true; }
      if (stack.length) { RadioSearch.clear(); pop(); if (state.query) $("top-search").value = state.query; paintWhere(); return true; }
      return false;
    }
  };

  /* ---------- start ---------- */
  TABS.forEach(function (t) {
    if (typeof t === "string") { $("tv-cats").appendChild(el("div", "group-title", t)); return; }
    var b = el("button", "cat"), ico = el("span", "ico", t[1]);
    ico.setAttribute("aria-hidden", "true");
    b.dataset.tab = t[0];
    var name = el("span", "", t[2]);
    if (t[0] === "source") { var note = el("div", "cat-note"); note.hidden = true; name.appendChild(note); }
    b.appendChild(ico); b.appendChild(name);
    b.addEventListener("click", function () { openTab(t[0]); });
    $("tv-cats").appendChild(b);
  });
  $("mode-switch").hidden = $("mode-tv").hidden = false;
  $("mode-radio").addEventListener("click", function () { setMode(false); });
  $("mode-tv").addEventListener("click", function () { setMode(true); });
  ["mode-headlines", "mode-football"].forEach(function (id) { $(id).addEventListener("click", function () { setMode(false); }); });
  $("tv-back").addEventListener("click", function () { TvScreen.back(); });
  if (!web) wireForm();
  function wireForm() {
    $("tv-kind-xtream").addEventListener("click", function () { setKind("xtream"); });
    $("tv-kind-m3u").addEventListener("click", function () { setKind("m3u"); });
    $("tv-save").addEventListener("click", saveForm);
    /* The keyboard covers the save button: its own key goes to the next box, then saves. */
    $("tv-form").addEventListener("keydown", function (e) {
      if (e.keyCode !== 13 || e.target.tagName !== "INPUT") return;
      e.preventDefault(); e.stopPropagation();
      if (e.target.id === "tv-server") $("tv-user").focus();
      else if (e.target.id === "tv-user") $("tv-pass").focus();
      else { e.target.blur(); saveForm(); }
    });
    $("tv-refresh").addEventListener("click", function () { openForm(false); openMine(isKind(state.tab) ? state.tab : "live", true); });
    $("tv-remove").addEventListener("click", removeSource);
    $("tv-cancel").addEventListener("click", function () { openForm(false); });
  }

  var hash = window.RafeeqLink || ""; // direct links: #tv opens this part, the others open theirs
  var saved = Store.get("tv_tab", "arabic");
  if (saved === "mine") saved = "live"; // the name in 3.0
  if (TABS.some(function (t) { return typeof t !== "string" && t[0] === saved; })) state.tab = saved;
  ask("status").then(function (s) { source = s; }, function () {}).then(function () { checkAccount(); if (Store.get("tv_mode", false) && !/^#(s=|headlines$|football$)/.test(hash) || hash === "#tv") setMode(true); });
})();
