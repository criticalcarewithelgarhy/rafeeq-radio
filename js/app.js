/* رفيق · راديو — screens, remote keys and wiring between Sources, Player and Nav. */
(function () {
  "use strict";
  Lang.apply();

  var $ = function (id) { return document.getElementById(id); };
  /* view: "stations" or "folder". listDesc/rows/full drive "load more";
     parent remembers the folder (countries or genres) a station list was opened from. */
  var state = { cat: null, view: "stations", list: [], loadingToken: 0, searchText: "",
                listDesc: null, rows: 0, full: false, folderItems: [], parent: null,
                filter: "", ready: false, emptyText: "", before: "top" };
  var isTizen = !!(window.tizen && tizen.application);
  var isTvLayout = document.documentElement.classList.contains("tv");

  /* ---------- Tizen remote keys (needs the tv.inputdevice privilege in config.xml) ---------- */
  if (window.tizen && tizen.tvinputdevice) {
    ["ColorF0Red", "ColorF1Green", "ColorF2Yellow", "ColorF3Blue", "ChannelUp", "ChannelDown",
     "MediaPlayPause", "MediaPlay", "MediaPause", "MediaStop",
     "0", "1", "2", "3", "4", "5", "6", "7", "8", "9"].forEach(function (k) {
      try { tizen.tvinputdevice.registerKey(k); } catch (e) { /* key not available on this model */ }
    });
  }

  /* ---------- helpers ---------- */
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function hue(s) { var h = 0; for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360; return h; }
  function initial(name) {
    var n = name.replace(/^(إذاعة|راديو|radio)\s+/i, "").replace(/^ال/, "");
    var m = n.match(/[A-Za-z؀-ۿ]/);
    return m ? m[0].toUpperCase() : "♪";
  }
  function paintLogo(box, station) {
    box.textContent = "";
    box.style.background = "hsl(" + hue(station.label || station.name) + ",42%,64%)";
    box.textContent = station.badge || initial(station.label || station.name);
    if (station.logo && /^https:/.test(station.logo)) {
      var img = new Image();
      img.alt = "";
      img.onload = function () { box.textContent = ""; box.style.background = "#fff"; box.appendChild(img); };
      img.src = station.logo;
    }
  }
  function fmt(n) {
    var s = String(n), out = "";
    while (s.length > 3) { out = T("٬", ",") + s.slice(-3) + out; s = s.slice(0, -3); }
    return s + out;
  }
  var SAVED = T("من آخر تحديث محفوظ", "from the last saved update");
  var toastTimer;
  function toast(msg) {
    var t = $("toast"); t.textContent = msg; t.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.hidden = true; }, 2600);
  }
  function favIndex(id) {
    var f = Store.favorites();
    for (var i = 0; i < f.length; i++) if (f[i].id === id) return i;
    return -1;
  }

  /* ---------- categories ---------- */
  var hasGlobe = !isTvLayout && GlobeView.supported(); // too heavy for TVs, and awkward with a remote
  function isFeed(id) { return id === "headlines" || id === "football"; }
  /* The Android app hides the phone's bars itself, and remembers it. */
  var appFullScreen = !!(window.RafeeqNative && RafeeqNative.fullScreen);
  function setAppFullScreen(on) {
    Store.set("fullscreen", on);
    document.body.classList.toggle("full-screen", on); // the phone's own clock is hidden now, so ours shows
    RafeeqNative.fullScreen(on);
    $("btn-fullscreen").classList.toggle("on", on);
    $("btn-fullscreen").setAttribute("aria-pressed", String(on));
  }
  function renderCats() {
    var box = $("cats");
    Sources.categories.forEach(function (c) {
      if (c.id === "globe" && !hasGlobe) return;
      if (isFeed(c.id)) return; // these have their own menu, see "parts of the app"
      if (c.id === "search" && !isTvLayout) return; // the header has the search box
      var b = el("button", "cat");
      b.dataset.cat = c.id;
      b.appendChild(el("span", "ico", c.ico));
      b.appendChild(el("span", "", c.name));
      b.addEventListener("click", function () { openCat(c.id, true); });
      box.appendChild(b);
    });
    if (!isTvLayout) { // a remote cannot type a link
      var add = el("button", "cat");
      add.dataset.action = "add-open";
      add.appendChild(el("span", "ico", "+"));
      add.appendChild(el("span", "", T("إضافة محطة", "Add a station")));
      box.appendChild(add);
    }
    /* On a phone the header tools live at the end of the menu. */
    var tools = el("div", "menu-tools phone-only");
    [["alarm-toggle", T("المنبه", "Alarm")], ["qibla", T("القبلة", "Qibla")], ["settings", "⚙︎ " + T("الإعدادات", "Settings")]].forEach(function (t) {
      var b = el("button", "chip", t[1]);
      b.dataset.action = t[0];
      tools.appendChild(b);
    });
    box.appendChild(tools);
  }

  /* ---------- settings: one page for what is chosen once ---------- */
  function buildSettings() {
    var box = $("settings-list");
    function group(name) { box.appendChild(el("h3", "", name)); }
    function row(name) { var r = el("div", "set-row"); r.appendChild(el("span", "font-name", name)); return box.appendChild(r); }
    function button(into, action, text, label) {
      var b = el("button", "chip focusable", text);
      b.dataset.action = b.id = action;
      if (label) b.setAttribute("aria-label", label);
      return into.appendChild(b);
    }
    group(T("العرض", "Display"));
    var r = row(T("المظهر", "Look"));
    button(r, "theme-dark", "☾", T("داكن", "Dark")); button(r, "theme-light", "☀︎", T("فاتح", "Light")); button(r, "theme-auto", T("آلي", "Auto"), T("كإعداد الهاتف", "Same as the phone"));
    r = row(T("حجم الخط", "Text size"));
    r.appendChild(el("span", "")).id = "font-pct";
    button(r, "font-down", "A−", T("تصغير الخط", "Smaller text")); button(r, "font-up", "A+", T("تكبير الخط", "Bigger text"));
    r = row(T("نظام الساعة", "Clock"));
    ["12", "24"].forEach(function (n) { button(r, "clock-" + n, Lang.digits(n), n + T(" ساعة", "-hour clock")); });
    if (document.fullscreenEnabled || appFullScreen) {
      r = row(T("الشاشة", "Screen"));
      button(r, "fullscreen", T("ملء الشاشة", "Full screen")).id = "btn-fullscreen";
    }
    group(T("اللغة والبلد", "Language and country"));
    r = row("اللغة · Language");
    button(r, "lang-ar", "العربية").classList.toggle("on", !Lang.en); button(r, "lang-en", "English").classList.toggle("on", Lang.en);
    r = row(T("بلدي", "My country"));
    button(r, "country-open", "").id = "menu-country";
    group(T("الصلاة", "Prayer"));
    r = row(T("مدينة الصلاة", "Prayer city"));
    button(r, "prayer-toggle", "").id = "set-city";
    r = row(T("الأذان", "Adhan"));
    button(r, "prayer-times", T("الأذان والتذكير", "Adhan and reminder")).id = "set-adhan"; button(r, "adhan-voices", T("الصوت", "Voice")).id = "set-voice";
    Array.prototype.forEach.call(document.querySelectorAll("#prayer-panel .prayer-opt"), function (o) { box.appendChild(o); }); // the pause at the adhan and the Hijri date
    if (Ramadan.canWidget) button(row(T("على شاشة الهاتف", "On the home screen")), "widget-add", T("إضافة مواقيت الصلاة", "Add prayer times"));
    group(T("رمضان", "Ramadan"));
    function choose(into, id, label, options, value, fn) {
      var s = el("select", "focusable");
      s.id = id; s.setAttribute("aria-label", label);
      options.forEach(function (o) { var e = el("option", "", o[1]); e.value = o[0]; s.appendChild(e); });
      s.value = String(value);
      s.addEventListener("change", function () { fn(s.value); updateAlarmBadge(); updatePrayerDisplay(); });
      into.appendChild(s);
    }
    var name = T("عدّاد الإفطار والإمساك", "Iftar and imsak countdown");
    choose(row(name), "ramadan-mode", name, [["auto", T("في رمضان", "In Ramadan")], ["on", T("كل يوم (صيام آخر)", "Every day (other fasts)")], ["off", T("بدون", "Off")]], Ramadan.mode(), function (v) { Ramadan.setMode(v); });
    name = T("الإمساك قبل الفجر", "Imsak before Fajr");
    choose(row(name), "imsak-before", name, Ramadan.IMSAK.map(function (n) { return [n, n ? duration(n) : T("مع الفجر", "At Fajr")]; }), Ramadan.imsak(), function (v) { Ramadan.setImsak(+v); });
    button(row(T("منبه السحور", "Suhoor alarm")), "suhoor", "");
    group(T("عن رفيق", "About Rafeeq"));
    r = row(T("رفيق على الشاشة الرئيسية", "Rafeeq on the home screen")); r.id = "set-install";
    button(r, "install", T("تثبيت", "Install"));
    [["about", T("ما هو رفيق", "What Rafeeq is")], ["sources", T("المصادر والتراخيص", "Sources and licences")], ["privacy", T("الخصوصية", "Privacy")]].forEach(function (p) {
      var a = el("a", "focusable", p[1]);
      a.href = (window.RafeeqNative ? "https://rafeeq.elgarhy.uk/" : "") + p[0] + ".html" + (Lang.en ? "#en" : "");
      a.target = "_blank"; a.rel = "noopener"; // the radio goes on playing here
      row("").replaceChild(a, box.lastChild.firstChild);
    });
    paintInstall();
  }
  function paintSettings() {
    var city = Prayer.currentCityId();
    $("set-city").textContent = (city ? Prayer.getDay(city).city : T("اختر مدينتك", "Choose your city")) + " ▾";
    $("set-adhan").disabled = $("set-voice").disabled = !city;
    $("hijri-shift").value = String(Store.get("hijri_shift", 0));
    var early = suhoor();
    $("suhoor").textContent = early ? T("قبل الفجر بـ ", "Before Fajr: ") + duration(early.fajr) : T("ضبط", "Set");
  }
  /* ---------- on the home screen (js/install.js) ---------- */
  var visits = Store.get("visits", 0) + 1;
  Store.set("visits", visits);
  function paintInstall() {
    var way = Install.way();
    if ($("set-install")) $("set-install").hidden = !way;
    $("install-card").hidden = !way || visits < 2 || !!Store.get("install_no", false);
  }
  Install.changed(paintInstall);
  function suhoor() { return Alarm.list().filter(function (a) { return a.fajr; })[0]; }
  /* A panel opened from the settings leads back to them when it closes. */
  var PANELS = ["country-panel", "prayer-panel", "prayer-times", "voice-panel", "alarm-panel", "install-panel"], fromSettings = false;
  function showSettings(on) {
    fromSettings = false;
    if (on) {
      PANELS.concat("add-panel").forEach(function (id) { if ($(id)) $(id).hidden = true; });
      paintSettings();
    }
    $("settings-panel").hidden = !on;
  }
  /* From the menu it starts at the top; some browsers remember where it was. */
  function settingsTop() { $("settings-panel").scrollTop = $("settings-list").scrollTop = 0; }
  function leftSettings() { fromSettings = !$("settings-panel").hidden; $("settings-panel").hidden = true; }
  var voiceAlone = false; // opened from the settings and not from the prayer times
  function closeVoices() {
    $("voice-panel").hidden = true;
    if (!voiceAlone) { $("prayer-times").hidden = false; renderPrayerTimes(); }
  }
  function backToSettings() {
    if (fromSettings && PANELS.every(function (id) { return $(id).hidden; })) showSettings(true);
  }

  /* ---------- the listener's country ---------- */
  function countryNames() { return T(window.RAFEEQ_COUNTRIES_AR, window.RAFEEQ_COUNTRIES_EN); }
  function paintCountry() {
    var name = countryNames()[Prayer.country()] || T("اختر بلدك", "Choose your country");
    $("my-country").textContent = name + " ▾";
    if ($("menu-country")) $("menu-country").textContent = name + " ▾";
  }
  /* Finds a country by its Arabic or its English name. */
  function listCountries() {
    var names = countryNames(), q = Lang.plain($("country-search").value.trim()), auto = names[Prayer.autoCountry()], chosen = Store.get("country", ""), list = $("country-list");
    list.textContent = "";
    function add(cc, text) {
      var b = el("button", "country focusable" + (cc === chosen ? " on" : ""), (cc === chosen ? "✓ " : "") + text);
      b.dataset.action = "country-choose"; b.dataset.cc = cc;
      list.appendChild(b);
    }
    if (!q) add("", T("تلقائي", "Automatic") + (auto ? " · " + auto : ""));
    Object.keys(names).filter(function (c) { return (window.RAFEEQ_ZONES[c] || c === "XK") && (!q || Lang.plain(window.RAFEEQ_COUNTRIES_AR[c] + " " + window.RAFEEQ_COUNTRIES_EN[c]).indexOf(q) >= 0); }) // the names also have codes of the past, such as SU and DD
      .sort(function (a, b) { return q && (Lang.plain(names[b]).indexOf(q) === 0) - (Lang.plain(names[a]).indexOf(q) === 0) || names[a].localeCompare(names[b], T("ar", "en")); })
      .forEach(function (c) { add(c, names[c]); });
    if (!list.firstChild) list.appendChild(el("p", "pt-note", T("لا يوجد بلد بهذا الاسم", "No country with this name")));
  }
  function openCountries() {
    $("prayer-times").hidden = $("voice-panel").hidden = $("alarm-panel").hidden = $("prayer-panel").hidden = true;
    $("country-search").value = "";
    $("country-panel").hidden = false;
    listCountries();
    $("country-list").scrollTop = 0;
    Nav.focus(isTvLayout ? $("country-list").firstChild : $("country-search"));
  }
  function chooseCountry(cc) {
    $("country-panel").hidden = true;
    Store.set("country", cc);
    paintCountry();
    if (window.TvScreen && TvScreen.active()) TvScreen.countryChanged();
    else if (state.cat === "mine" || state.cat === "arabic" || state.cat === "countries" || isFeed(state.cat)) openCat(state.cat, false);
    toast(T("بلدك: ", "Your country: ") + (countryNames()[Prayer.country()] || T("غير معروف", "unknown")));
  }

  function paintTheme() {
    ["dark", "light", "auto"].forEach(function (t) { var b = $("theme-" + t); if (b) { b.classList.toggle("on", Theme.choice() === t); b.setAttribute("aria-pressed", String(Theme.choice() === t)); } });
  }

  /* ---------- parts of the app: radio, TV (js/tv.js), news and football ---------- */
  var hasFeeds = !isTvLayout && !!window.FeedView; // a TV cannot open the stories; the store app has no news
  function paintMode() {
    var on = document.body.classList.contains("tv-mode") ? "tv" : isFeed(state.cat) ? state.cat : "radio";
    document.body.classList.toggle("feed-mode", isFeed(on));
    paintCount(on);
    Array.prototype.forEach.call(document.querySelectorAll("#feed-cats > div"), function (d) { d.hidden = d.dataset.part !== on; });
    ["radio", "tv", "headlines", "football"].forEach(function (m) {
      var b = $("mode-" + m);
      if (!b) return; // left out of this edition
      b.classList.toggle("on", m === on);
      b.setAttribute("aria-pressed", String(m === on));
    });
  }
  /* The small line under the name says how much the open part holds. */
  var counts = {};
  function paintCount(on) { $("dir-count").textContent = counts[on] || "\u00A0"; } // a space keeps the header still
  function setCount(part, text) { counts[part] = text; paintMode(); }
  window.RadioMode = { paint: paintMode, count: setCount };
  function openRadio() { if (isFeed(state.cat)) openCat(state.radioCat || "quran", false); }
  if (hasFeeds) {
    FeedView.menu($("feed-cats"), function (id) { openCat(id, false); });
    $("mode-switch").hidden = false;
    $("mode-radio").addEventListener("click", openRadio);
    ["headlines", "football"].forEach(function (id) {
      $("mode-" + id).addEventListener("click", function () { if (state.cat !== id) openCat(id, false); });
    });
  }

  /* ---------- phone menu ---------- */
  function setMenu(open) {
    document.body.classList.toggle("menu-open", open);
    if (open) document.querySelector(".cats").scrollTop = 0; // it opens with radio, TV, news and football in view, not where it was left
    $("menu-shade").hidden = !open;
    $("btn-menu").setAttribute("aria-expanded", String(open));
  }
  function setParent(p) {
    state.parent = p;
    $("btn-back").hidden = !p || isTvLayout; // the TV remote has its own back key
  }

  function catMeta(id) { return Sources.categories.filter(function (c) { return c.id === id; })[0]; }

  function openCat(id, focusList) {
    if (!isFeed(id) && id !== "search") state.radioCat = id; // where the Radio button goes back to
    state.cat = id;
    paintMode();
    setParent(null);
    state.item = null;
    showLocalFilter(false);
    var meta = catMeta(id);
    if (id !== "search") setFilter(id === "globe" || isFeed(id) ? "" : meta.name); // search keeps its text
    else state.filter = "";
    Array.prototype.forEach.call(document.querySelectorAll(".cat[data-cat]"), function (b) {
      b.classList.toggle("active", b.dataset.cat === id);
      /* On a phone the categories are a sideways strip: keep the chosen one in view. */
      if (b.dataset.cat === id && !isTvLayout) { try { b.scrollIntoView({ block: "nearest", inline: "nearest" }); } catch (e) {} }
    });
    $("list-title").textContent = meta.name;
    $("list-sub").textContent = meta.sub || "";
    $("my-country").hidden = id !== "mine";
    if (id === "mine") { paintCountry(); if (Prayer.country()) $("list-title").textContent = T("محطات ", "Stations: ") + countryNames()[Prayer.country()]; }
    $("search-row").hidden = id !== "search" || !isTvLayout; // elsewhere the header has the search box
    $("grid").scrollTop = 0;
    var token = ++state.loadingToken;
    document.querySelector(".content").classList.toggle("globe-on", id === "globe");
    if (window.FeedView) FeedView.hide();

    if (id === "globe") { openGlobe(); return; }
    GlobeView.hide();
    if (isFeed(id)) {
      state.view = "stations";
      setPaging({});
      renderList([], "");
      FeedView.show(id, function (cat) { openCat(cat, true); });
      return;
    }
    if (id === "search") {
      state.view = "stations";
      renderList(state.searchText ? state.list : [], T("اكتب اسم المحطة أو نوعها واضغط بحث. البحث في دليل Radio Browser العالمي.", "Type a station name or genre and press Search. This searches the worldwide Radio Browser directory."));
      if (focusList) Nav.focus($(isTvLayout ? "search-input" : "top-search"));
      return;
    }
    renderList(null);

    if (meta.folder) {
      state.view = "folder";
      Sources.folder(id).then(function (res) {
        if (token !== state.loadingToken) return;
        state.folderItems = res.items;
        renderFolder(res.items);
        if (res.source === "cache") $("list-sub").textContent = meta.sub + " · " + SAVED;
        if (focusList) focusFirst();
      }, function () {
        if (token !== state.loadingToken) return;
        renderList([], T("تعذّر تحميل القائمة الآن. تأكد من الإنترنت وحاول مرة أخرى.", "Could not load the list. Check your internet connection and try again."));
      });
      return;
    }

    state.view = "stations";
    Sources.load(id).then(function (res) {
      if (token !== state.loadingToken) return;
      var empty = id === "fav"
        ? T("لا توجد محطات مفضلة بعد.\nاختر محطة واضغط الزر الأحمر أو «★ للمفضلة» لتظهر هنا وعلى أزرار الأرقام.", "No favorite stations yet.\nPick a station and press the red button or “☆ Favorite” to keep it here and on the number keys.")
        : id === "mine" && !Prayer.country() ? T("اختر بلدك من القائمة بالأعلى.", "Choose your country above.")
        : id === "recent" ? T("لم تشغّل أي محطة بعد. المحطات التي تسمعها ستظهر هنا.", "Nothing played yet. Stations you listen to will appear here.")
        : T("تعذّر تحميل المحطات الآن. تأكد من الإنترنت وحاول مرة أخرى.", "Could not load stations. Check your internet connection and try again.");
      setPaging(res);
      renderList(res.stations, empty);
      if (res.source === "cache") $("list-sub").textContent = (meta.sub ? meta.sub + " · " : "") + SAVED;
      if (res.source === "seed" && id !== "fav" && id !== "recent") $("list-sub").textContent = T("الدليل غير متاح الآن · قائمة أساسية", "Directory unavailable · basic list");
      if (focusList) focusFirst();
    });
  }

  /* ---------- globe ---------- */
  function openGlobe() {
    state.view = "stations";
    setPaging({});
    renderList([], T("اختر مكاناً على الكرة لتظهر محطاته هنا.", "Pick a place on the globe to see its stations here."));
    GlobeView.show(openPlace).then(function () {
      if (state.cat === "globe" && GlobeView.selected()) openPlace(GlobeView.selected());
    }, function () {
      if (state.cat === "globe") renderList([], T("تعذّر تحميل الكرة الأرضية. تأكد من الإنترنت ثم اضغط على القسم مرة أخرى.", "Could not load the globe. Check your internet connection, then open this section again."));
    });
  }

  /* Tapping a place plays its first working station. If one fails, the next is tried. */
  var AUTO_TRIES = 5, autoQueue = [];
  function autoPlay(stations) {
    var cur = Player.current();
    if (cur && Player.isPlaying() && stations.some(function (s) { return s.id === cur.id; })) return;
    var good = stations.filter(function (s) { return !Store.isBroken(s.id) && !isDead(s.id); });
    playNextAuto((good.length ? good : stations).slice(0, AUTO_TRIES));
  }
  function playNextAuto(queue) {
    if (!queue.length) return;
    playStation(queue[0]); // clears autoQueue
    autoQueue = queue.slice(1);
  }

  function openPlace(place, play) {
    var token = ++state.loadingToken;
    $("list-title").textContent = place.label;
    setFilter(place.label);
    $("list-sub").textContent = "";
    $("grid").scrollTop = 0;
    renderList(null);
    Sources.atPlace(place).then(function (res) {
      if (token !== state.loadingToken) return;
      setPaging(res);
      renderList(res.stations, T("لا توجد محطات تعمل هنا الآن. جرّب مكاناً آخر.", "No working stations here right now. Try another place."));
      $("list-sub").textContent = Lang.count(res.stations.length + (res.full ? "+" : ""), "محطة", "station");
      if (play) autoPlay(res.stations);
    }, function () {
      if (token === state.loadingToken) renderList([], T("تعذّر تحميل المحطات الآن. تأكد من الإنترنت وحاول مرة أخرى.", "Could not load stations. Check your internet connection and try again."));
    });
  }

  function setPaging(res) {
    state.listDesc = res.list && res.list.query != null ? res.list : null;
    state.rows = res.rows || 0;
    state.full = !!(res.full && state.listDesc);
  }

  function focusFirst() { var first = $("grid").querySelector(".st"); if (first) Nav.focus(first); }

  /* ---------- folders (countries, genres) ---------- */
  function renderFolder(items) {
    var grid = $("grid"), empty = $("empty"), lastGroup = null, cat = state.cat;
    grid.textContent = "";
    state.list = [];
    empty.hidden = items.length > 0;
    empty.textContent = state.emptyText = T("لا توجد عناصر.", "Nothing here.");
    state.ready = true;
    var titles = cat === "arabic"
      ? { arab: "" }
      : cat === "countries"
      ? { world: "" }
      : { arab: T("أنواع المحطات العربية", "Arabic station genres"), world: T("أنواع من كل العالم", "Genres from around the world") };
    items.forEach(function (it) {
      if (it.group !== lastGroup) {
        lastGroup = it.group;
        var gt = titles[it.group];
        if (gt) grid.appendChild(el("div", "group-title", gt));
      }
      var card = el("button", "st folder");
      card.setAttribute("role", "listitem");
      card.dataset.id = it.id;
      var logo = el("span", "logo" + (it.kind === "country" ? " flag" : ""));
      paintLogo(logo, { label: it.label, logo: it.logo, badge: it.kind === "country" ? it.code : "♫" });
      card.appendChild(logo);
      var meta = el("span", "meta");
      var nm = el("div", "name", it.label);
      var sub = el("div", "tags", folderCount(it));
      nm.dir = "auto"; sub.dir = "auto";
      meta.appendChild(nm); meta.appendChild(sub);
      card.appendChild(meta);
      card.addEventListener("click", function () { openFolderItem(it); });
      grid.appendChild(card);
    });
    applyFilter();
  }

  /* Arabic genre counts come from a 500-station sample, so they are not shown as totals. */
  function folderCount(it) {
    if (it.group === "arab" && it.kind === "genre") return T("محطات عربية", "Arabic stations");
    return (it.atLeast ? T("أكثر من ", "Over ") : "") + Lang.count(fmt(it.count), "محطة", "station");
  }

  function openFolderItem(it) {
    var meta = catMeta(state.cat);
    setParent({ cat: state.cat, items: state.folderItems, focusId: it.id, scroll: $("grid").scrollTop });
    state.view = "stations";
    state.item = it;
    $("list-title").textContent = it.label;
    setFilter(it.label);
    $("list-sub").textContent = meta.name + " · " + folderCount(it) + T(" · رجوع للعودة", " · Back to return");
    $("grid").scrollTop = 0;
    var token = ++state.loadingToken;
    renderList(null);
    Sources.openFolderItem(it).then(function (res) {
      if (token !== state.loadingToken) return;
      setPaging(res);
      renderList(res.stations, T("تعذّر تحميل محطات «" + it.label + "» الآن. تأكد من الإنترنت.", "Could not load stations for “" + it.label + "”. Check your internet connection."));
      if (res.source === "cache") $("list-sub").textContent += " · " + SAVED;
      focusFirst();
      showLocalFilter(true);
    });
  }

  function backToFolder() {
    showLocalFilter(false);
    var p = state.parent;
    setParent(null);
    state.item = null;
    state.view = "folder";
    state.loadingToken++;
    var meta = catMeta(p.cat);
    $("list-title").textContent = meta.name;
    $("list-sub").textContent = meta.sub || "";
    setFilter(meta.name);
    renderFolder(p.items);
    $("grid").scrollTop = p.scroll || 0;
    var card = $("grid").querySelector('.st[data-id="' + p.focusId.replace(/"/g, "") + '"]');
    Nav.focus(card || $("grid").querySelector(".st"));
  }

  /* ---------- station grid ---------- */
  var healthData = {}; // station id -> { ok }, filled once at startup
  var playedOk = {};   // stations that played here this session; overrides healthData
  function isDead(id) { return !playedOk[id] && !!healthData[id] && !healthData[id].ok; }
  function markWorking(id) {
    playedOk[id] = true;
    Store.clearBroken(id);
    var card = $("grid").querySelector('.st[data-id="' + id.replace(/"/g, "") + '"]');
    if (card) card.classList.remove("broken");
  }

  function renderList(stations, emptyText) {
    var grid = $("grid"), empty = $("empty");
    grid.textContent = "";
    state.ready = stations !== null;
    if (stations === null) { empty.hidden = false; empty.textContent = T("جارِ تحميل المحطات…", "Loading stations…"); state.list = []; return; }
    state.list = stations;
    empty.hidden = stations.length > 0;
    empty.textContent = state.emptyText = emptyText || "";
    var playing = Player.current();
    stations.forEach(function (s) {
      var card = el("button", "st");
      card.setAttribute("role", "listitem");
      card.dataset.id = s.id;
      var logo = el("span", "logo"); paintLogo(logo, s); card.appendChild(logo);
      var meta = el("span", "meta");
      var nm = el("div", "name", s.name), tg = el("div", "tags", s.tags || "");
      nm.dir = "auto"; tg.dir = "auto";
      meta.appendChild(nm); meta.appendChild(tg);
      card.appendChild(meta);
      var fi = favIndex(s.id);
      if (fi >= 0 && fi < 9) card.appendChild(el("span", "fav-num", "★ " + (fi + 1)));
      if (Store.isBroken(s.id) || isDead(s.id)) card.classList.add("broken");
      if (playing && playing.id === s.id) card.classList.add("playing");
      card.addEventListener("click", function () { playStation(s); });
      grid.appendChild(card);
    });
    if (state.full && stations.length) {
      var more = el("button", "st more");
      more.dataset.id = "__more";
      more.appendChild(el("span", "more-ico", "+"));
      var mm = el("span", "meta");
      mm.appendChild(el("div", "name", T("تحميل المزيد", "Load more")));
      mm.appendChild(el("div", "tags", T("٦٠ محطة أخرى", "60 more stations")));
      more.appendChild(mm);
      more.addEventListener("click", loadMore);
      grid.appendChild(more);
    }
    if (state.cat === "fav" && !isTvLayout) { // typing a link with a TV remote is not practical
      var add = el("button", "st more");
      add.dataset.id = "__add"; add.dataset.action = "add-open";
      add.appendChild(el("span", "more-ico", "+"));
      var am = el("span", "meta");
      am.appendChild(el("div", "name", T("إضافة محطة", "Add a station")));
      am.appendChild(el("div", "tags", T("برابط البث", "By stream link")));
      add.appendChild(am);
      grid.appendChild(add);
    }
    applyFilter();
  }

  /* ---------- add a station by its stream link ---------- */
  function openAdd(open) {
    $("add-panel").hidden = !open;
    $("add-error").hidden = true;
    if (open) { $("add-name").value = $("add-url").value = ""; $("add-name").focus(); }
  }
  function saveStation() {
    var name = $("add-name").value.trim(), url = $("add-url").value.trim(), err = "";
    var valid = false;
    try { valid = /^https?:$/.test(new URL(url).protocol); } catch (e) {}
    if (!name) err = T("اكتب اسم المحطة.", "Enter the station name.");
    else if (!valid) err = T("الرابط غير صحيح. يجب أن يبدأ بـ https:// أو http://", "That link is not valid. It must start with https:// or http://");
    else if (/\.(pls|m3u|asx|xspf)(\?|$)/i.test(url)) err = T("هذا رابط قائمة تشغيل. افتحه بمحرر نصوص وانسخ رابط البث من داخله.", "This is a playlist link. Open it in a text editor and copy the stream link inside.");
    else if (Store.favorites().some(function (s) { return s.urls.indexOf(url) >= 0; })) err = T("هذه المحطة موجودة في المفضلة.", "This station is already in your favorites.");
    if (err) { $("add-error").textContent = err; $("add-error").hidden = false; return; }
    var station = { id: "my-" + Date.now().toString(36), name: name, tags: T("أضفتها بنفسك", "Added by you"), country: "", logo: "", urls: [url] };
    Store.toggleFavorite(station);
    openAdd(false);
    openCat("fav", false);
    playStation(station);
    toast(T("أُضيفت «" + name + "» للمفضلة", "“" + name + "” added to favorites"));
  }

  var loadingMore = false;
  function loadMore() {
    if (loadingMore || !state.full || !state.listDesc) return;
    loadingMore = true;
    var btn = $("grid").querySelector(".st.more");
    if (btn) btn.querySelector(".name").textContent = T("جارِ التحميل…", "Loading…");
    var token = state.loadingToken, before = state.list.length;
    Sources.more(state.listDesc, state.rows).then(function (res) {
      loadingMore = false;
      if (token !== state.loadingToken) return;
      state.rows += res.rows || 0;
      state.full = res.full;
      var keepScroll = $("grid").scrollTop;
      renderList(Sources.dedupe(state.list.concat(res.stations)), state.emptyText);
      $("grid").scrollTop = keepScroll;
      var cards = $("grid").querySelectorAll(".st");
      Nav.focus(cards[Math.min(before, cards.length - 1)]);
      if (state.list.length === before) toast(T("لا توجد محطات أخرى هنا", "No more stations here"));
    }, function () {
      loadingMore = false;
      if (btn) btn.querySelector(".name").textContent = T("تحميل المزيد", "Load more");
      toast(T("تعذّر تحميل المزيد. تأكد من الإنترنت.", "Could not load more. Check your internet connection."));
    });
  }

  function markPlayingCard() {
    var p = Player.current();
    Array.prototype.forEach.call(document.querySelectorAll(".st"), function (c) {
      c.classList.toggle("playing", !!p && c.dataset.id === p.id);
    });
  }

  /* ---------- playback ---------- */
  function playStation(s) {
    autoQueue = [];
    Store.clearBroken(s.id);
    Store.setLastStation(s);
    Store.addRecent(s);
    Player.play(s, state.list);
    Sources.reportClick(s);
    markPlayingCard();
  }

  function stepStation(delta) {
    var list = state.list;
    if (!list.length) list = Store.favorites();
    if (!list.length) list = Store.recent();
    if (!list.length) return;
    var cur = Player.current(), i = -1;
    list.forEach(function (s, n) { if (cur && s.id === cur.id) i = n; });
    var n = (i + delta + list.length) % list.length;
    playStation(list[n]);
    var card = $("grid").querySelector('.st[data-id="' + list[n].id.replace(/"/g, "") + '"]');
    if (card) Nav.focus(card);
  }

  function playFavorite(n) {
    var f = Sources.local(Store.favorites()[n - 1]);
    if (f) { playStation(f); toast("★ " + Lang.digits(n) + " · " + f.name); }
    else toast(T("لا توجد محطة مفضلة على الرقم ", "No favorite station on number ") + Lang.digits(n));
  }

  function toggleFavorite() {
    var target = null, foc = Nav.current();
    if (foc && foc.classList.contains("st")) {
      state.list.forEach(function (s) { if (s.id === foc.dataset.id) target = s; });
    }
    target = target || Player.current();
    if (!target) { toast(T("اختر محطة أولاً", "Pick a station first")); return; }
    var added = Store.toggleFavorite(target), fi = favIndex(target.id);
    toast(added ? T("أُضيفت للمفضلة", "Added to favorites") + (fi < 9 ? T(" على الرقم ", " as number ") + (fi + 1) : "") : T("حُذفت من المفضلة", "Removed from favorites"));
    var keepId = foc && foc.dataset && foc.dataset.id;
    if (state.cat === "fav" && !state.parent) openCat("fav", false); else renderList(state.list, state.emptyText);
    if (keepId) { var c = $("grid").querySelector('.st[data-id="' + keepId.replace(/"/g, "") + '"]'); if (c) Nav.focus(c); }
    updateFavButton();
  }

  function updateFavButton() {
    var cur = Player.current(), b = $("btn-fav");
    var on = !!cur && Store.isFavorite(cur.id);
    b.textContent = on ? T("★ في المفضلة", "★ Favorite") : T("☆ للمفضلة", "☆ Favorite");
    b.classList.toggle("on", on);
  }

  Player.on(function (st, info) {
    var s = info.station, status = $("now-status");
    if (st === "sleep") { ScreenUI.updateSleep(info); if (info.fired) toast(T("انتهى مؤقت النوم · تصبح على خير", "Sleep timer finished · good night")); refreshControls(); return; }
    document.body.classList.toggle("playing-on", st === "playing");
    status.classList.toggle("err", st === "error" || st === "blocked");
    if (s) {
      $("now-name").textContent = s.name;
      $("so-name").textContent = s.name;
      paintLogo($("now-art"), s);
    }
    if (st === "connecting") status.textContent = T("جارِ الاتصال…", "Connecting…") + (info.of > 1 ? T(" (رابط ", " (link ") + info.attempt + T(" من ", " of ") + info.of + ")" : "");
    if (st === "playing") { status.textContent = T("يعمل الآن · ", "Playing · ") + Sources.local(s).tags; markWorking(s.id); NowPlaying.start(s); }
    if (st === "buffering") status.textContent = T("الإشارة ضعيفة… جارِ التحميل", "Weak signal… buffering");
    if (st === "paused") { status.textContent = T("متوقف مؤقتاً · اضغط تشغيل", "Paused · press Play"); NowPlaying.stop(); }
    if (st === "stopped") { status.textContent = T("متوقف", "Stopped"); NowPlaying.stop(); }
    if (st === "blocked") status.textContent = T("المتصفح منع التشغيل التلقائي. اضغط تشغيل.", "The browser blocked autoplay. Press Play.");
    if (st === "connecting") NowPlaying.stop();
    if (st === "paused" || st === "stopped") NowPlaying.setPaused();
    if (st === "error") {
      status.textContent = T("هذه المحطة لا تعمل الآن. جرّب محطة أخرى.", "This station is not working right now. Try another.");
      Store.markBroken(s.id);
      var card = $("grid").querySelector('.st[data-id="' + s.id.replace(/"/g, "") + '"]');
      if (card) card.classList.add("broken");
    }
    lastState = st;
    refreshControls();
    if (st === "playing" || st === "stopped") autoQueue = [];
    if (st === "error") playNextAuto(autoQueue);
  });

  var lastState = "idle";
  function refreshControls() {
    var active = lastState === "playing" || lastState === "connecting" || lastState === "buffering";
    $("btn-toggle").textContent = active ? T("إيقاف", "Stop") : T("تشغيل", "Play");
    updateFavButton();
    markPlayingCard();
  }

  /* ---------- sleep timer ---------- */
  function cycleSleep() {
    var m = ScreenUI.cycleSleep();
    toast(m ? T("سيتوقف الراديو بعد " + Lang.digits(m) + " دقيقة", "The radio will stop in " + m + " minutes") : T("تم إلغاء مؤقت النوم", "Sleep timer cancelled"));
  }

  /* ---------- filtering the open list ----------
     The header box does this as you type, and searches everything on Enter.
     The TV layout has no header box; its folders have a box of their own. */
  function tvScreenOn() { return !!(window.TvScreen && TvScreen.active()); }
  function feedOpen() { return !!window.FeedView && isFeed(state.cat) && !tvScreenOn(); }
  function applyFilter() {
    clearTimeout(typing);
    if (feedOpen()) { paintScope(""); FeedView.filter($("top-search").value); return; }
    if (tvScreenOn()) { TvScreen.typed($("top-search").value); return; }
    if (!isTvLayout) {
      var typed = $("top-search").value.trim(), everywhere = state.cat === "search";
      paintScope(typed && (everywhere ? state.before.name : state.filter), everywhere);
      if (everywhere && typed.length > 1 && typed !== state.searchText.trim()) typing = setTimeout(function () { $("search-input").value = typed; runSearch(true); }, 600);
      if (!everywhere && typed.length > 1 && state.ready && state.full && state.listDesc) typing = setTimeout(function () { searchDeeper(typed); }, 500);
    }
    if (!state.ready || (isTvLayout ? $("local-filter-row").hidden : !state.filter)) return;
    var grid = $("grid"), empty = $("empty"), text = $(isTvLayout ? "local-filter" : "top-search").value.trim(), q = Lang.plain(text);
    var tags = {}, visible = 0, all = grid.querySelector(".search-all");
    state.list.forEach(function (s) { tags[s.id] = s.tags; });
    Array.prototype.forEach.call(grid.querySelectorAll(".st:not(.more)"), function (c) {
      var match = !q || Lang.plain(c.querySelector(".name").textContent + " " + (tags[c.dataset.id] || "")).indexOf(q) >= 0;
      c.style.display = match ? "" : "none";
      if (match) visible++;
    });
    Array.prototype.forEach.call(grid.querySelectorAll(".group-title"), function (t) { t.style.display = q ? "none" : ""; });
    empty.hidden = visible > 0;
    empty.textContent = q ? T("لا توجد نتائج لـ «" + text + "» في هذه القائمة", "Nothing in this list matches “" + text + "”") : state.emptyText;
    if (all) all.remove();
    if (q && !isTvLayout) {
      all = el("button", "search-all focusable", T("ابحث عن «" + text + "» في كل المحطات", "Search all stations for “" + text + "”"));
      all.dataset.action = "search-all";
      grid.appendChild(all);
    }
  }
  var typing = 0;
  /* A long list is only loaded in part: the directory knows the rest. */
  function searchDeeper(text) {
    var token = state.loadingToken;
    Sources.within(state.listDesc, text).then(function (res) {
      if (token !== state.loadingToken || $("top-search").value.trim() !== text) return;
      var all = Sources.dedupe(state.list.concat(res.stations));
      if (all.length === state.list.length) return;
      var y = $("grid").scrollTop;
      renderList(all, state.emptyText);
      clearTimeout(typing);
      $("grid").scrollTop = y;
    }, function () {});
  }
  /* The choice under the box. here = the name of the list on the screen; without one there is nothing to choose. */
  function paintScope(here, everywhere) {
    $("search-scope").hidden = !here || isTvLayout;
    if (!here) return;
    $("scope-here").textContent = here;
    $("scope-all").textContent = tvScreenOn() ? T("كل القنوات", "All channels") : T("كل المحطات", "All stations");
    [["scope-here", !everywhere], ["scope-all", !!everywhere]].forEach(function (p) { $(p[0]).classList.toggle("on", p[1]); $(p[0]).setAttribute("aria-pressed", String(p[1])); });
  }
  /* From the search of everything back to where it began; text = what to look for there. */
  function leaveSearch(text) {
    var b = state.before;
    openCat(b.cat, false);
    if (b.item) { state.folderItems = b.items; openFolderItem(b.item); }
    if (!text) return;
    $("top-search").value = text; setSearching(true); applyFilter();
  }
  function searchEverywhere(quiet) {
    var text = $("top-search").value;
    if (state.cat !== "search") state.before = { cat: state.cat, name: state.filter, item: state.item, items: state.folderItems };
    openCat("search", false);
    $("top-search").value = $("search-input").value = text; setSearching(true);
    runSearch(quiet);
    applyFilter();
  }
  /* name = the list the header box filters; empty when it only searches everything. */
  function setFilter(name) {
    var box = $("top-search"), hint = state.cat === "headlines" ? T("ابحث في الأخبار", "Search the news") : state.cat === "football" ? T("ابحث عن فريق", "Search teams")
      : name ? T("ابحث في ", "Search in ") + name : T("ابحث عن محطة", "Search stations");
    state.filter = name;
    box.value = "";
    box.placeholder = hint + "…"; box.setAttribute("aria-label", hint);
    if (document.activeElement !== box) setSearching(false);
    applyFilter();
  }
  function setSearching(on) {
    document.querySelector(".top").classList.toggle("searching", on);
    $("top-clear").hidden = !on;
  }
  /* Empties the header box. From search results it goes back to the section before them. */
  function clearSearch() {
    $("top-search").blur();
    if (!tvScreenOn() && state.cat === "search") { leaveSearch(""); return; }
    $("top-search").value = "";
    setSearching(false);
    applyFilter();
  }
  window.RadioSearch = {
    reset: function () { setFilter(state.filter); },
    scope: paintScope,
    clear: function () { $("top-search").value = ""; if (document.activeElement !== $("top-search")) setSearching(false); },
    hint: function (name) { var hint = T("ابحث في ", "Search in ") + name; $("top-search").placeholder = hint + "…"; $("top-search").setAttribute("aria-label", hint); }
  };

  function showLocalFilter(show) {
    $("local-filter-row").hidden = !show || !isTvLayout;
    if (!show) $("local-filter").value = "";
  }

  $("local-filter").addEventListener("input", function () {
    $("local-filter-clear").hidden = !$("local-filter").value;
    applyFilter();
  });
  $("top-search").addEventListener("input", applyFilter);
  $("top-search").addEventListener("focus", function () { setSearching(true); });
  $("top-search").addEventListener("blur", function () { if (!$("top-search").value) setSearching(false); });
  $("top-clear").addEventListener("mousedown", function (e) { e.preventDefault(); }); // the box must not close before the tap lands
  $("search-input").addEventListener("input", function () {
    $("search-clear").hidden = !$("search-input").value;
  });

  /* ---------- alarm ---------- */
  var alarmsShown = "";
  /* One before Fajr rings at another time every day. */
  function alarmTime(a) {
    var d = a.fajr && Alarm.next(a);
    return d ? ("0" + d.getHours()).slice(-2) + ":" + ("0" + d.getMinutes()).slice(-2) : a.time;
  }
  function updateAlarmBadge() {
    var list = Alarm.list().filter(function (a) { var t = a.fajr && Alarm.next(a); return !a.fajr || t && t - Date.now() < 86400000; }); // one for Ramadan is not in the way all year
    var key = JSON.stringify(list.map(function (a) { return [a.id, alarmTime(a)]; })) + ScreenUI.formatTime("15:00");
    if (key === alarmsShown) return; // keeps the remote's focus where it is
    alarmsShown = key;
    Array.prototype.forEach.call(document.querySelectorAll(".badge-alarm, .alarm-more"), function (b) { b.parentNode.removeChild(b); });
    list.forEach(function (a) {
      var b = el("button", "badge badge-alarm focusable", "⏰ " + ScreenUI.formatTime(alarmTime(a)));
      b.dataset.action = "alarm-edit"; b.dataset.id = a.id; b.title = T("تعديل المنبه", "Edit alarm");
      $("btn-prayer").parentNode.insertBefore(b, $("btn-prayer"));
    });
    if (list.length > 1) { // where only the next one fits, the rest are a tap away
      var more = el("button", "badge alarm-more focusable", "+" + Lang.digits(list.length - 1));
      more.dataset.action = "alarm-toggle"; more.title = T("كل المنبهات", "All alarms");
      $("btn-prayer").parentNode.insertBefore(more, $("btn-prayer"));
    }
  }

  function fireAlarm(station, gentle) {
    toast(T("⏰ وقت المنبه!", "⏰ Alarm!"));
    playStation(Sources.local(station));
    if (gentle) Player.rise();
    updateAlarmBadge();
  }

  /* ---------- alarm panel ---------- */
  var DAYS = [T("الأحد", "Sunday"), T("الاثنين", "Monday"), T("الثلاثاء", "Tuesday"), T("الأربعاء", "Wednesday"), T("الخميس", "Thursday"), T("الجمعة", "Friday"), T("السبت", "Saturday")];
  var DAY_SHORT = Lang.en ? ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"] : ["أحد", "اثن", "ثلا", "أرب", "خمي", "جمع", "سبت"];
  var alarmDays = [], alarmStations = [], alarmId = "";
  function daysText(days) {
    return !days.length ? T("مرة واحدة", "Once") : days.length === 7 ? T("كل يوم", "Every day")
      : T("كل ", "Every ") + [6, 0, 1, 2, 3, 4, 5].filter(function (d) { return days.indexOf(d) >= 0; }).map(function (d) { return DAYS[d]; }).join(T(" و", ", "));
  }
  var RAMADAN_ONLY = T("كل ليلة في رمضان", "Every night of Ramadan");
  /* From the menu: the alarms there are, or the form when there are none. */
  function openAlarms() {
    var list = Alarm.list(), box = $("alarm-list");
    if (!list.length) { openAlarm(""); return; }
    $("alarm-panel").classList.add("listing");
    box.textContent = "";
    list.forEach(function (a) {
      var b = el("button", "alarm-row focusable");
      b.dataset.action = "alarm-edit"; b.dataset.id = a.id;
      b.appendChild(el("b", "", ScreenUI.formatTime(alarmTime(a))));
      var info = el("div");
      if (a.fajr) info.appendChild(el("span", "", T("قبل الفجر بـ ", "Before Fajr: ") + duration(a.fajr)));
      var short = a.days.length > 2 && a.days.length < 7;
      info.appendChild(el("span", "", short ? [6, 0, 1, 2, 3, 4, 5].filter(function (d) { return a.days.indexOf(d) >= 0; }).map(function (d) { return DAY_SHORT[d]; }).join(" \u00B7 ") : a.ramadan ? RAMADAN_ONLY : daysText(a.days)));
      if (a.station && a.station.name) info.appendChild(el("span", "", Sources.local(a.station).name));
      b.appendChild(info);
      box.appendChild(b);
    });
    if (list.length < Alarm.MAX) {
      var add = el("button", "chip focusable", T("+ منبه جديد", "+ New alarm"));
      add.dataset.action = "alarm-new";
      box.appendChild(add);
    }
  }
  function openAlarm(id) {
    alarmId = id;
    $("alarm-panel").classList.remove("listing");
    var set = id ? Alarm.get(id) : null;
    alarmSaved = set && set.station ? Sources.local(set.station) : null;
    $("alarm-time").value = set ? set.time : "07:00";
    showAlarmTime();
    alarmDays = set ? set.days.slice() : [];
    $("alarm-gentle").checked = !!(set && set.gentle);
    $("alarm-kind").value = set && set.fajr ? "fajr" : "";
    $("alarm-before").value = String(set && set.fajr || 45);
    $("alarm-ramadan").checked = set && set.fajr ? !!set.ramadan : true;
    $("alarm-station").textContent = "";
    fillAlarmStations();
    $("alarm-off").hidden = !set;
    $("alarm-add").hidden = !set || Alarm.list().length >= Alarm.MAX;
    $("alarm-save").textContent = set ? T("حفظ التعديل", "Save changes") : T("ضبط المنبه", "Set alarm");
    showAlarmDays();
  }
  /* What it can ring with. Before Fajr: the Quran, or a sound from the phone. */
  var alarmSaved = null, reciters = null;
  function fillAlarmStations() {
    var sel = $("alarm-station"), before = alarmStations[+sel.value], chosen = sel.options.length && before ? before.id : alarmSaved && alarmSaved.id, fajr = $("alarm-kind").value === "fajr", seen = {}, last = Sources.local(Store.lastStation());
    var saved = alarmSaved && (!fajr || alarmSaved.file || alarmSaved.cat === "quran" || /^mq-/.test(alarmSaved.id)) ? [alarmSaved] : [];
    alarmStations = saved.concat(fajr ? window.RAFEEQ_SEED.filter(function (s) { return s.cat === "quran"; }).map(Sources.local).concat(reciters || [])
      : [Sources.local(window.RAFEEQ_SEED[0])].concat(last || [], Store.favorites().map(Sources.local), Store.recent().slice(0, 10).map(Sources.local)), Alarm.sounds())
      .filter(function (s) { if (seen[s.id]) return false; seen[s.id] = 1; return true; });
    sel.textContent = "";
    alarmStations.forEach(alarmOption);
    sel.value = String(Math.max(0, alarmStations.map(function (s) { return s.id; }).indexOf(chosen)));
    if (fajr && !reciters) Sources.load("quran").then(function (res) {
      reciters = res.stations.map(Sources.local);
      if ($("alarm-kind").value === "fajr") fillAlarmStations();
    }, function () {});
  }
  function alarmOption(s, n) {
    var o = document.createElement("option");
    o.value = n; o.textContent = (s.file ? "🎵 " : "") + s.name;
    $("alarm-station").appendChild(o);
  }
  function showAlarmTime() { var t = $("alarm-time").value; $("alarm-time-text").textContent = t ? ScreenUI.formatTime(t) : "--:--"; }
  function showAlarmDays() {
    var box = $("alarm-days"), n = alarmDays.length;
    if (!box.children.length) [6, 0, 1, 2, 3, 4, 5].forEach(function (d) { // the week starts on Saturday
      var b = el("button", "chip focusable", DAY_SHORT[d]);
      b.dataset.action = "alarm-day"; b.dataset.day = d; b.setAttribute("aria-label", DAYS[d]);
      box.appendChild(b);
    });
    Array.prototype.forEach.call(box.children, function (b) {
      var on = alarmDays.indexOf(+b.dataset.day) >= 0;
      b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on));
    });
    var fajr = $("alarm-kind").value === "fajr", ramadan = fajr && $("alarm-ramadan").checked;
    $("alarm-before").hidden = $("alarm-ramadan-row").hidden = !fajr;
    document.querySelector("#alarm-panel .time-box").hidden = fajr;
    box.hidden = ramadan;
    var first = fajr && Ramadan.beforeFajr(Prayer.currentCityId(), +$("alarm-before").value, ramadan, alarmDays)[0];
    $("alarm-repeat").textContent = (ramadan ? RAMADAN_ONLY : n ? daysText(alarmDays) : T("مرة واحدة · اختر أياماً للتكرار", "Once · pick days to repeat"))
      + (first ? T(" · أول مرة: ", " · first: ") + firstText(first) : "");
  }
  /* "الاثنين ٨ فبراير ٤:٢٥ ص" */
  function firstText(at) {
    var d = new Date(at), day = "";
    try { day = d.toLocaleDateString(T("ar-EG", "en-GB"), { weekday: "long", day: "numeric", month: "long" }) + " "; } catch (e) {}
    return day + ScreenUI.formatTime(("0" + d.getHours()).slice(-2) + ":" + ("0" + d.getMinutes()).slice(-2));
  }
  function saveAlarm() {
    var time = $("alarm-time").value, alarm = { id: alarmId, time: time, days: alarmDays.slice(), station: alarmStations[+$("alarm-station").value], gentle: $("alarm-gentle").checked };
    if ($("alarm-kind").value === "fajr") {
      if (!Prayer.currentCityId()) { toast(T("اختر مدينة الصلاة أولاً، فالمنبه يتبع الفجر فيها", "Choose your prayer city first: this alarm follows its Fajr")); return; }
      alarm.fajr = +$("alarm-before").value; alarm.ramadan = $("alarm-ramadan").checked; alarm.time = "04:00"; // the time is worked out from Fajr
      if (alarm.ramadan) {
        alarm.days = [];
        if (Ramadan.mode() === "off") { Ramadan.setMode("auto"); if ($("ramadan-mode")) $("ramadan-mode").value = "auto"; }
      }
      if (!Ramadan.beforeFajr(Prayer.currentCityId(), alarm.fajr, alarm.ramadan, alarm.days).length) { toast(T("لا يعرف هذا الجهاز التاريخ الهجري. اختر الأيام بدلاً من رمضان.", "This device does not know the Hijri calendar. Pick days instead of Ramadan.")); return; }
    } else if (!time) { toast(T("اختر وقت المنبه أولاً", "Choose the alarm time first")); return; }
    var res = Alarm.set(alarm);
    $("alarm-panel").hidden = true;
    updateAlarmBadge();
    toast(res.exact === false ? T("ضُبط المنبه. اسمح لرفيق بالمنبهات حتى يرن في موعده تماماً.", "Alarm set. Allow alarms for Rafeeq so it rings exactly on time.")
      : res.silent ? T("ضُبط المنبه، لكن صوت المنبه في هاتفك مغلق. ارفعه.", "Alarm set, but your phone’s alarm volume is off. Turn it up.")
      : alarm.fajr ? "⏰ " + firstText(Alarm.next(alarm)) : "⏰ " + ScreenUI.formatTime(time) + " · " + T("بعد ", "in ") + duration(Math.max(1, Math.ceil((Alarm.next(alarm) - Date.now()) / 60000))));
  }

  /* ---------- prayer ---------- */
  /* 135 -> "٢ س ١٥ د" */
  function duration(minutes) {
    var h = Math.floor(minutes / 60), m = minutes % 60;
    return (h ? Lang.digits(h) + T(" س", " h") : "") + (h && m ? " " : "") + (m || !h ? Lang.digits(m) + T(" د", " min") : "");
  }

  function updatePrayerDisplay() {
    var cityId = Prayer.currentCityId();
    var btn = $("btn-prayer"), next = $("prayer-next");
    if (!cityId) {
      btn.textContent = T("اختر مدينة للصلاة", "Choose a prayer city");
      btn.hidden = false;
      next.hidden = $("fast-next").hidden = true;
      return;
    }
    btn.hidden = true;
    var info = Prayer.getNext(cityId), fast = Ramadan.next(cityId), iftar = fast && fast.key === "maghrib";
    var same = iftar && info && info.key === "maghrib"; // one line says both
    if (!info) { next.hidden = true; return; }
    /* Format: "دبي · العصر ١٥:٣٢ · ٤٥ د". The city is there so that a wrong one is noticed. */
    var timeAr = ScreenUI.formatTime(info.time);
    next.textContent = "";
    next.appendChild(el("span", "pn-city", Prayer.getCityName(cityId))); // gives way first when the line is full
    next.appendChild(el("span", "pn-time", " \u00B7 " + (same ? T("الإفطار", "Iftar") : info.name) + " " + timeAr + " \u00B7 " + duration(info.minutes)));
    next.hidden = false;
    $("fast-next").hidden = !fast || same;
    if (fast) $("fast-next").textContent = (iftar ? T("🌙 الإفطار ", "🌙 Iftar ") : T("🌙 الإمساك ", "🌙 Imsak ")) + ScreenUI.formatTime(fast.time) + " \u00B7 " + duration(fast.minutes);
    if (!$("prayer-times").hidden) renderPrayerTimes(); // keep the open list current

  }

  /* ---------- adhan ---------- */
  var ADHAN = { "": T("بدون", "Off"), sound: T("أذان", "Adhan"), note: T("إشعار", "Notify") };
  function showAdhanBar(key) {
    $("adhan-bar").hidden = !key;
    if (key) $("adhan-name").textContent = T("أذان ", "Adhan: ") + Prayer.NAMES[key];
  }
  function adhanToast(res, key) {
    var on = key ? Adhan.mode(key) : Adhan.any() ? "sound" : "";
    toast(!on ? (key ? Prayer.NAMES[key] + T(": بدون أذان", ": no adhan") : T("أُوقف الأذان لكل الصلوات", "Adhan off for all prayers"))
      : res.exact === false ? T("اسمح لرفيق بالمنبهات حتى يؤذن في الوقت تماماً.", "Allow alarms for Rafeeq so the adhan is exactly on time.")
      : on === "sound" && res.silent ? T("صوت المنبه في هاتفك مغلق. ارفعه لتسمع الأذان.", "Your phone’s alarm volume is off. Turn it up to hear the adhan.")
      : key ? Prayer.NAMES[key] + ": " + (on === "note" ? T("إشعار فقط", "notification only") : T("أذان", "adhan")) : T("الأذان مفعّل لكل الصلوات", "Adhan on for all prayers"));
  }

  /* ---------- the voice of the adhan ---------- */
  var choosing = false, heard = "", hearing = 0; // "day aaqib" while it is played for choosing
  function hearVoice(kind, id) {
    var same = heard === kind + " " + id && Adhan.playing();
    clearInterval(hearing);
    if (Adhan.playing()) Adhan.stop();
    heard = "";
    if (!same) {
      choosing = true; Adhan.hear(kind, id); choosing = false;
      heard = kind + " " + id;
      // The phone does not say when its own file has ended. It needs a moment to start.
      if (id === "own") { var t = 0; hearing = setInterval(function () { if (++t > 3 && !Adhan.playing()) { clearInterval(hearing); heard = ""; renderVoices(); } }, 1000); }
    }
    renderVoices();
  }
  function renderVoices() {
    var box = $("voice-list"), a = document.activeElement, held = a && box.contains(a) ? [a.dataset.action, a.dataset.kind, a.dataset.id].join() : "";
    function button(cls, action, kind, id) {
      var b = el("button", cls + " focusable");
      b.dataset.action = action; b.dataset.kind = kind; b.dataset.id = id;
      return b;
    }
    box.textContent = "";
    ["day", "fajr"].forEach(function (kind) {
      box.appendChild(el("h3", "voice-head", kind === "fajr" ? T("أذان الفجر", "Fajr") : T("باقي الصلوات", "Other prayers")));
      Adhan.voices(kind).forEach(function (v) {
        var row = el("div", "voice-row"), on = Adhan.voice(kind) === v.id, now = heard === kind + " " + v.id;
        var pick = button("voice-pick" + (on ? " on" : ""), "adhan-choose", kind, v.id), play = button("chip voice-play", "adhan-hear", kind, v.id);
        pick.setAttribute("aria-pressed", on);
        pick.appendChild(el("b", "", v.name)); pick.appendChild(el("span", "", v.from));
        play.textContent = now ? "■" : "▶"; play.setAttribute("aria-label", (now ? T("إيقاف ", "Stop ") : T("استماع: ", "Listen: ")) + v.name);
        row.appendChild(pick); row.appendChild(play); box.appendChild(row);
      });
      if (Adhan.canPick) { var own = button("chip voice-own", "adhan-pick", kind, ""); own.textContent = T("+ أذان من ملفات هاتفك", "+ Adhan from your phone’s files"); box.appendChild(own); }
    });
    if (held) [].forEach.call(box.querySelectorAll("button"), function (b) { if ([b.dataset.action, b.dataset.kind, b.dataset.id].join() === held) b.focus(); });
  }

  function renderPrayerTimes() {
    var day = Prayer.getDay(Prayer.currentCityId()), box = $("pt-list");
    if (!day) { $("prayer-times").hidden = true; return; }
    $("pt-title").textContent = T("مواقيت الصلاة · ", "Prayer times · ") + day.city;
    try { $("pt-date").textContent = day.date.toLocaleDateString(T("ar-EG", "en-GB"), { weekday: "long", day: "numeric", month: "long" }); } catch (e) {}
    $("pt-hijri").textContent = Prayer.hijri(day.date, Store.get("hijri_shift", 0));
    $("adhan-all").textContent = Adhan.any() ? T("إيقاف الأذان", "Adhan off") : T("الأذان لكل الصلوات", "Adhan for all prayers");
    $("pt-note").textContent = Adhan.native ? T("يؤذن رفيق في وقته ولو كان مغلقاً، وزر الصوت يوقفه. إذا كان الهاتف صامتاً يظهر إشعار فقط.", "Rafeeq calls the adhan even when it is closed; a volume button stops it. On a silent phone you only get a notification.")
      : T("يعمل الأذان هنا وهذه الصفحة مفتوحة. ليعمل دائماً استخدم تطبيق رفيق للأندرويد.", "Here the adhan works while this page is open. For every prayer, use the Rafeeq Android app.");
    var held = document.activeElement && box.contains(document.activeElement) ? document.activeElement.dataset.key : "";
    box.textContent = "";
    day.items.forEach(function (p) {
      var d = day.date, early = p.key === "fajr" ? Ramadan.imsakFor(new Date(d.getFullYear(), d.getMonth(), d.getDate() + (p.tomorrow ? 1 : 0)), p.time) : "";
      if (early) {
        var im = el("div", "pt-row pt-imsak");
        im.appendChild(el("span", "pt-name", T("الإمساك", "Imsak") + (p.tomorrow ? T(" (غداً)", " (tomorrow)") : "")));
        im.appendChild(el("span", "pt-time", ScreenUI.formatTime(early)));
        im.appendChild(el("span", "chip pt-adhan"));
        box.appendChild(im);
      }
      var row = el("div", "pt-row" + (p.next ? " next" : ""));
      row.appendChild(el("span", "pt-name", p.name));
      if (p.next) {
        row.appendChild(el("span", "pt-left", T("بعد ", "in ") + duration(p.minutes)));
      }
      row.appendChild(el("span", "pt-time", ScreenUI.formatTime(p.time)));
      if (Adhan.KEYS.indexOf(p.key) < 0) row.appendChild(el("span", "chip pt-adhan")); // sunrise: keeps the times in line
      else {
        var mode = Adhan.mode(p.key), b = el("button", "chip focusable pt-adhan" + (mode ? " on" : ""), ADHAN[mode]);
        b.dataset.action = "adhan-turn"; b.dataset.key = p.key; b.setAttribute("aria-label", T("الأذان: ", "Adhan: ") + Prayer.NAMES[p.key] + " \u00B7 " + ADHAN[mode]);
        row.appendChild(b);
      }
      box.appendChild(row);
      if (held && held === p.key) row.lastChild.focus(); // the list is made again every minute
    });
  }

  function populatePrayerCitySelect() {
    var sel = $("prayer-city"), geo = Store.get("prayer_geo", null);
    sel.textContent = "";
    (geo ? [geo] : []).concat(Prayer.CITIES).forEach(function (c) {
      var opt = document.createElement("option");
      opt.value = c.id;
      opt.textContent = (c.id === "geo" ? "📍 " : "") + Prayer.getCityName(c.id);
      sel.appendChild(opt);
    });
    $("btn-locate").hidden = isTvLayout || !Prayer.canLocate();
  }

  function locatePrayer() {
    var btn = $("btn-locate");
    btn.disabled = true;
    toast(T("جارِ تحديد موقعك…", "Finding your location…"));
    Prayer.locate().then(function (place) {
      btn.disabled = false;
      $("prayer-panel").hidden = true;
      Adhan.sync(false);
      updatePrayerDisplay();
      toast(T("مواقيت الصلاة حسب ", "Prayer times for ") + Prayer.getCityName("geo"));
    }, function (err) {
      btn.disabled = false;
      toast(err && err.code === 1 ? T("لم يُسمح بالموقع. اسمح به من إعدادات المتصفح أو اختر مدينة.", "Location is not allowed. Allow it in your settings or choose a city.")
                                  : T("تعذّر تحديد الموقع. فعّل خدمة الموقع أو اختر مدينة.", "Could not find your location. Turn on location or choose a city."));
    });
  }

  /* ---------- actions ---------- */
  function doAction(name, source) {
    if (name === "settings") { setMenu(false); showSettings($("settings-panel").hidden); settingsTop(); }
    if (source && source.closest("#settings-panel") && /^(country-open|prayer-toggle|prayer-times|adhan-voices|suhoor)$/.test(name)) leftSettings();
    if (name === "toggle") { autoQueue = []; if (Player.current()) Player.toggle(); else toast(T("اختر محطة أولاً", "Pick a station first")); }
    if (name === "menu") setMenu(!document.body.classList.contains("menu-open"));
    if (name === "menu-close") setMenu(false);
    if (name === "folder-back" && state.parent) backToFolder();
    if (name === "now-more") $("btn-more").setAttribute("aria-expanded", String($("now").classList.toggle("more")));
    if (name === "fullscreen" && appFullScreen) setAppFullScreen(!Store.get("fullscreen", false));
    else if (name === "fullscreen") {
      var fs = document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen();
      if (fs && fs.catch) fs.catch(function () { toast(T("ملء الشاشة غير متاح", "Full screen is not available")); });
    }
    if (name === "add-open") openAdd(true);
    if (name === "add-close") openAdd(false);
    if (name === "add-save") saveStation();
    if (name === "fav-current") toggleFavorite();
    if (name === "sleep") cycleSleep();
    if (name === "screen-off") ScreenUI.screenOff(true);
    if (name === "textsize") Store.set("scale", ScreenUI.stepTextScale(0));
    if (name === "font-down") Store.set("scale", ScreenUI.stepTextScale(-1));
    if (name === "font-up") Store.set("scale", ScreenUI.stepTextScale(1));
    if (name === "clock-12" || name === "clock-24" || name === "clock-switch") {
      ScreenUI.setClock12(name === "clock-switch" ? !ScreenUI.is12h() : name === "clock-12");
      Ramadan.sync(); // the widget shows times too
      updateAlarmBadge(); updatePrayerDisplay();
    }
    if (name === "theme-dark" || name === "theme-light" || name === "theme-auto") Theme.set(name.slice(6));
    if (name === "country-open") openCountries();
    if (name === "country-close") $("country-panel").hidden = true;
    if (name === "country-choose") chooseCountry(source.dataset.cc);
    if (name === "lang-ar" || name === "lang-en" || name === "lang-switch") {
      var want = name === "lang-switch" ? T("en", "ar") : name.slice(5);
      if (want !== T("ar", "en")) Lang.set(want);
    }
    if (name === "do-search") runSearch();
    if (name === "search-clear") {
      $("search-input").value = "";
      $("search-clear").hidden = true;
      $("search-input").focus();
    }
    if (name === "search-all" || name === "scope-all") {
      $("top-search").blur();
      if (tvScreenOn()) TvScreen.search($("top-search").value); else if (state.cat !== "search") searchEverywhere(true);
    }
    if (name === "scope-here") { if (tvScreenOn()) TvScreen.here($("top-search").value); else if (state.cat === "search") leaveSearch($("top-search").value); }
    if (name === "top-clear") clearSearch();
    if (name === "local-filter-clear") {
      $("local-filter").value = "";
      $("local-filter-clear").hidden = true;
      applyFilter();
      $("local-filter").focus();
    }
    if (name === "share") {
      var sh = Player.current();
      if (!sh) { toast(T("اختر محطة أولاً", "Pick a station first")); return; }
      if (sh.id.indexOf("my-") === 0) { toast(T("لا يمكن مشاركة محطة أضفتها بنفسك", "Stations you added yourself cannot be shared")); return; } // others cannot look it up
      var site = window.RafeeqNative ? "https://rafeeq.elgarhy.uk/" : location.origin + location.pathname;
      var shUrl = site + "#s=" + encodeURIComponent(sh.id);
      var shText = sh.name + (sh.tags ? " · " + sh.tags : "");
      if (window.RafeeqNative) RafeeqNative.share(sh.name, shText + "\n" + shUrl);
      else if (navigator.share) {
        navigator.share({ title: sh.name, text: shText, url: shUrl }).catch(function () {});
      } else if (navigator.clipboard) {
        navigator.clipboard.writeText(shUrl).then(function () { toast(T("نُسخ رابط المحطة", "Station link copied")); }, function () { toast(T("تعذّر النسخ", "Could not copy")); });
      } else { toast(T("المشاركة غير مدعومة", "Sharing is not supported")); }
    }
    if (name === "report-broken") {
      var rb = Player.current();
      if (!rb) { toast(T("اختر محطة أولاً", "Pick a station first")); return; }
      Store.markBroken(rb.id);
      var rbc = $("grid").querySelector('.st[data-id="' + rb.id.replace(/"/g, "") + '"]');
      if (rbc) rbc.classList.add("broken");
      toast(T("تم الإبلاغ عن «" + rb.name + "» كمحطة لا تعمل", "“" + rb.name + "” reported as not working"));
    }
    if (name === "alarm-toggle") {
      var panel = $("alarm-panel");
      var wasHidden = panel.hidden;
      panel.hidden = !wasHidden;
      $("prayer-panel").hidden = true;
      if (wasHidden) openAlarms();
    }
    if (name === "alarm-edit" || name === "alarm-new") {
      var same = !$("alarm-panel").hidden && !$("alarm-panel").classList.contains("listing") && alarmId === source.dataset.id;
      $("prayer-times").hidden = $("prayer-panel").hidden = true;
      $("alarm-panel").hidden = same; // a second tap on the badge closes it
      if (!same) openAlarm(source.dataset.id || "");
    }
    if (name === "adhan-turn") { var res = Adhan.turn(source.dataset.key); renderPrayerTimes(); adhanToast(res, source.dataset.key); }
    if (name === "adhan-all") { var all = Adhan.set("", Adhan.any() ? "" : "sound"); renderPrayerTimes(); adhanToast(all, ""); }
    if (name === "adhan-voices") {
      voiceAlone = source.id === "set-voice";
      $("prayer-times").hidden = true; $("voice-panel").hidden = false; renderVoices(); $("voice-list").querySelector(".voice-pick.on").focus(); }
    if (name === "adhan-voices-close") { if (Adhan.playing()) Adhan.stop(); closeVoices(); }
    if (name === "adhan-choose") { Adhan.choose(source.dataset.kind, source.dataset.id); renderVoices(); }
    if (name === "adhan-hear") hearVoice(source.dataset.kind, source.dataset.id);
    if (name === "adhan-credits") {
      $("voice-credits").hidden = !$("voice-credits").hidden;
      $("voice-credits").textContent = ["day", "fajr"].map(function (kind) { return Adhan.voices(kind).filter(function (v) { return v.credit; }).map(function (v) { return v.credit; }).join("\n"); }).join("\n") + "\nCC BY 3.0: creativecommons.org/licenses/by/3.0";
    }
    if (name === "adhan-pick") Adhan.pick(source.dataset.kind);
    if (name === "adhan-stop") Adhan.stop();
    if (name === "alarm-day") {
      var day = +source.dataset.day, had = alarmDays.indexOf(day);
      if (had >= 0) alarmDays.splice(had, 1); else alarmDays.push(day);
      showAlarmDays();
    }
    if (name === "alarm-pick") Alarm.pick();
    if (name === "alarm-close") $("alarm-panel").hidden = true;
    if (name === "alarm-set") saveAlarm();
    if (name === "widget-add") Ramadan.addWidget();
    if (name === "install") {
      if (Install.way() === "ask") Install.ask().then(function (yes) { if (!yes) { Store.set("install_no", true); paintInstall(); } });
      else if (Install.way()) { if (source && source.closest("#settings-panel")) leftSettings(); $("install-panel").hidden = false; }
    }
    if (name === "install-no") { Store.set("install_no", true); paintInstall(); }
    if (name === "install-close") $("install-panel").hidden = true;
    if (name === "suhoor") {
      var early = suhoor();
      openAlarm(early ? early.id : "");
      $("alarm-kind").value = "fajr"; fillAlarmStations(); showAlarmDays(); $("alarm-panel").hidden = false;
    }
    if (name === "alarm-cancel") {
      Alarm.cancel(alarmId);
      $("alarm-panel").hidden = true;
      updateAlarmBadge();
      toast(T("تم إلغاء المنبه", "Alarm cancelled"));
    }
    if (name === "prayer-times") {
      var showTimes = $("prayer-times").hidden;
      $("voice-panel").hidden = $("alarm-panel").hidden = $("prayer-panel").hidden = true;
      $("prayer-times").hidden = !showTimes;
      if (showTimes) renderPrayerTimes();
    }
    if (name === "prayer-toggle" || name === "alarm-toggle") $("prayer-times").hidden = true;
    if (name === "prayer-toggle") {
      var pPanel = $("prayer-panel");
      var pWasHidden = pPanel.hidden;
      pPanel.hidden = !pWasHidden;
      $("alarm-panel").hidden = true;
      if (pWasHidden) {
        populatePrayerCitySelect();
        $("hijri-shift").value = String(Store.get("hijri_shift", 0));
        var cityId = Prayer.currentCityId();
        if (cityId) $("prayer-city").value = cityId;
      }
    }
    if (name === "qibla") { $("prayer-times").hidden = $("prayer-panel").hidden = $("alarm-panel").hidden = true; Qibla.open(); }
    if (name === "prayer-locate") locatePrayer();
    if (name === "prayer-close") {
      var selCity = $("prayer-city").value;
      if (selCity) Prayer.setCity(selCity);
      Store.set("hijri_shift", +$("hijri-shift").value);
      Adhan.sync(false);
      $("prayer-panel").hidden = true;
      updatePrayerDisplay();
    }
  }
  document.addEventListener("click", function (e) {
    var b = e.target.closest("[data-action]");
    if (!e.target.closest("#country-panel, [data-action=country-open]")) $("country-panel").hidden = true;
    if (!e.target.closest("#prayer-times, #voice-panel, .prayer-next, #adhan-bar")) $("prayer-times").hidden = $("voice-panel").hidden = true; // tap outside closes it. Before the action, which may draw the list again
    if (!e.target.closest("#settings-panel, [data-action=settings], " + PANELS.map(function (id) { return "#" + id; }).join())) { $("settings-panel").hidden = true; fromSettings = false; }
    if (b) { Nav.focus(b); doAction(b.dataset.action, b); }
    backToSettings();
    if (e.target.closest(".cats button") && !e.target.closest("#mode-switch")) setMenu(false); // those get pressed before choosing something else
  });
  document.addEventListener("fullscreenchange", function () { document.body.classList.toggle("full-screen", !!document.fullscreenElement); });
  document.addEventListener("mouseover", function (e) {
    var t = e.target.closest(".st, .cat, .focusable");
    if (t && t !== Nav.current() && t.tagName !== "INPUT") Nav.focus(t);
  });

  /* Header search box: works from any section. */
  function topSearch() {
    var box = $("top-search");
    if (feedOpen()) { box.blur(); return; } // the list already follows what is typed
    if (!box.value.trim()) { toast(T("اكتب اسم المحطة أولاً", "Type a station name first")); return; }
    box.blur(); // hides the phone keyboard
    if (tvScreenOn()) { TvScreen.entered(box.value); return; }
    // Found here already: nothing more to do. Otherwise everywhere.
    applyFilter(); clearTimeout(typing);
    if (state.cat !== "search" && state.filter && Array.prototype.some.call($("grid").querySelectorAll(".st:not(.more)"), function (c) { return c.style.display !== "none"; })) return;
    searchEverywhere(false);
  }

  function runSearch(quiet) {
    var text = $("search-input").value;
    state.searchText = text;
    if (!text.trim()) { toast(T("اكتب اسم المحطة أولاً", "Type a station name first")); return; }
    renderList(null);
    var token = ++state.loadingToken;
    Sources.search(text).then(function (res) {
      if (token !== state.loadingToken) return;
      setPaging(res);
      renderList(res.stations, T("لا توجد نتائج لـ «" + text + "». جرّب اسماً آخر أو بالإنجليزية.", "No results for “" + text + "”. Try another name."));
      $("list-sub").textContent = Lang.count(res.stations.length + (res.full ? "+" : ""), "نتيجة", "result");
      var first = $("grid").querySelector(".st"); if (first && !quiet) Nav.focus(first);
    }, function () {
      renderList([], T("البحث غير متاح الآن. تأكد من الإنترنت.", "Search is unavailable. Check your internet connection."));
    });
  }

  /* ---------- remote / keyboard ---------- */
  var exitArmed = 0;
  /* Closes whatever is open on top of the page. Returns false if nothing was. */
  function dismiss() {
    if (!$("screen-off").hidden) { ScreenUI.screenOff(false); return true; }
    if (document.body.classList.contains("menu-open")) { setMenu(false); return true; }
    if (Adhan.playing()) { Adhan.stop(); showAdhanBar(null); return true; }
    if (Qibla.close()) return true;
    if (!$("country-panel").hidden) { $("country-panel").hidden = true; return true; }
    if (!$("voice-panel").hidden) { closeVoices(); return true; }
    var open = ["settings-panel", "add-panel", "prayer-times", "prayer-panel", "alarm-panel", "install-panel"].filter(function (id) { return !$(id).hidden; });
    open.forEach(function (id) { $(id).hidden = true; });
    return open.length > 0;
  }
  /* The Android back gesture. Returns false when the app should go to the background. */
  window.RafeeqBack = function () {
    var closed = dismiss();
    backToSettings();
    if (closed || (window.TvScreen && TvScreen.back())) return true;
    if (window.TvScreen && TvScreen.active()) return false; // radio folders are hidden behind the TV screen
    if ($("top-search").value) { clearSearch(); return true; }
    if (state.parent) { backToFolder(); return true; }
    if (isFeed(state.cat)) { openRadio(); return true; }
    return false;
  };

  function back() {
    var foc = Nav.current();
    if (dismiss()) return;
    if (state.parent && foc && !foc.classList.contains("cat")) { backToFolder(); return; }
    if (foc && !foc.classList.contains("cat")) {
      Nav.focus(document.querySelector(".cat.active") || document.querySelector(".cat"));
      return;
    }
    if (Date.now() - exitArmed < 2500) {
      if (isTizen) { try { tizen.application.getCurrentApplication().exit(); } catch (e) {} }
      else toast(T("على التلفزيون: هنا يُغلق التطبيق", "On a TV, the app closes here"));
      return;
    }
    exitArmed = Date.now();
    toast(T("اضغط رجوع مرة أخرى للخروج", "Press Back again to exit"));
  }

  var KEY = { LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40, ENTER: 13, BACK: 10009, ESC: 27, BKSP: 8,
              RED: 403, GREEN: 404, YELLOW: 405, BLUE: 406, CH_UP: 427, CH_DOWN: 428,
              PLAYPAUSE: 10252, PLAY: 415, PAUSE: 19, STOP: 413, PGUP: 33, PGDN: 34, SPACE: 32 };

  document.addEventListener("keydown", function (e) {
    var k = e.keyCode, foc = Nav.current(), inInput = document.activeElement && document.activeElement.tagName === "INPUT";

    if (!$("screen-off").hidden) { e.preventDefault(); ScreenUI.screenOff(false); return; }

    if (!$("add-panel").hidden && k === KEY.ESC) { e.preventDefault(); openAdd(false); return; }
    if (inInput) {
      if (k === KEY.ENTER) {
        var id = document.activeElement.id;
        e.preventDefault();
        if (id === "top-search") topSearch();
        else if (id === "search-input") runSearch();
        else if (id === "add-name") $("add-url").focus();
        else if (id === "add-url") saveStation();
        else document.activeElement.blur();
        return;
      }
      if (k === KEY.DOWN) { e.preventDefault(); var f = $("grid").querySelector('.st:not([style*="none"])') || document.querySelector('[data-action="do-search"]'); Nav.focus(f); return; }
      if (k === KEY.UP || k === KEY.BACK || k === KEY.ESC) { e.preventDefault(); document.activeElement.blur(); Nav.focus(document.querySelector(".cat.active")); return; }
      if (k === KEY.LEFT && document.activeElement.selectionStart === 0) { e.preventDefault(); Nav.move("left"); return; }
      return; // let typing through
    }

    var digit = k >= 48 && k <= 57 ? k - 48 : k >= 96 && k <= 105 ? k - 96 : -1;
    if (digit >= 1) { e.preventDefault(); playFavorite(digit); return; }

    switch (k) {
      case KEY.LEFT: e.preventDefault(); Nav.move("left"); break;
      case KEY.RIGHT: e.preventDefault(); Nav.move("right"); break;
      case KEY.UP: e.preventDefault(); Nav.move("up"); break;
      case KEY.DOWN: e.preventDefault(); Nav.move("down"); break;
      case KEY.ENTER:
        e.preventDefault();
        if (foc) foc.click();
        break;
      case KEY.BACK: case KEY.ESC: case KEY.BKSP: e.preventDefault(); back(); break;
      case KEY.RED: toggleFavorite(); break;
      case KEY.GREEN: cycleSleep(); break;
      case KEY.YELLOW: ScreenUI.screenOff(true); break;
      case KEY.BLUE: openCat("search", true); break;
      case KEY.CH_UP: case KEY.PGUP: e.preventDefault(); stepStation(-1); break;
      case KEY.CH_DOWN: case KEY.PGDN: e.preventDefault(); stepStation(1); break;
      case KEY.PLAYPAUSE: case KEY.SPACE: e.preventDefault(); doAction("toggle"); break;
      case KEY.PLAY: Player.resume(); break;
      case KEY.PAUSE: Player.pause(); break;
      case KEY.STOP: Player.stop(); break;
    }
  });

  /* Opening a category when the focus lands on it keeps the remote flow short. */
  var catHoverTimer;
  document.addEventListener("focusin", function (e) {
    var c = e.target.closest && e.target.closest(".cat[data-cat]");
    clearTimeout(catHoverTimer);
    if (c && (c.dataset.cat !== state.cat || state.parent)) catHoverTimer = setTimeout(function () { openCat(c.dataset.cat, false); }, 350);
  });

  /* Directory size under the name: a live reminder of how much is out there. */
  function showStats() {
    Sources.stats().then(function (st) {
      if (st && st.stations) setCount("radio", Lang.count(fmt(st.stations), "محطة", "station"));
    });
  }

  /* ---------- prayer pause checkbox ---------- */
  if (!isTvLayout) $("hijri-shift").addEventListener("change", function () {
    Store.set("hijri_shift", +$("hijri-shift").value);
    Adhan.sync(false);
    updatePrayerDisplay();
  });
  $("prayer-pause").addEventListener("change", function () {
    Store.set("prayer_pause", $("prayer-pause").checked);
  });
  /* restore saved state */
  $("prayer-pause").checked = !!Store.get("prayer_pause", false);

  $("adhan-before").addEventListener("change", function () {
    var n = +$("adhan-before").value, res = Adhan.setBefore(n);
    toast(!n ? T("لا تذكير قبل الصلاة", "No reminder before the prayer") : res.exact === false ? T("اسمح لرفيق بالمنبهات ليصل التذكير في موعده.", "Allow alarms for Rafeeq so the reminder comes on time.")
      : T("سيذكّرك رفيق قبل كل صلاة بـ ", "A reminder ") + duration(n) + T("", " before every prayer"));
  });
  Adhan.BEFORE.forEach(function (n) {
    var o = el("option", "", n ? Lang.digits(n) + T(n > 10 ? " دقيقة" : " دقائق", " min") : T("بدون", "None"));
    o.value = n; $("adhan-before").appendChild(o);
  });
  $("adhan-before").value = Adhan.before();

  /* ---------- start ---------- */
  renderCats();
  if (!isTvLayout) buildSettings();
  paintCountry();
  $("country-search").addEventListener("input", listCountries);
  Theme.onChange(paintTheme);
  paintTheme();
  if (appFullScreen) setAppFullScreen(Store.get("fullscreen", false));
  showStats();
  ScreenUI.setTextScale(Store.get("scale", Store.get("big", false) ? 1.22 : 1)); // "big" is the old setting

  $("alarm-time").addEventListener("input", showAlarmTime);
  $("alarm-time").addEventListener("change", showAlarmTime);
  [15, 30, 45, 60, 75, 90, 120].forEach(function (n) { var o = el("option", "", T("بـ ", "") + duration(n) + T("", " before Fajr")); o.value = n; $("alarm-before").appendChild(o); });
  ["alarm-kind", "alarm-before", "alarm-ramadan"].forEach(function (id) { $(id).addEventListener("change", showAlarmDays); });
  $("alarm-kind").addEventListener("change", fillAlarmStations);
  $("alarm-pick").hidden = !Alarm.canPick;
  $("alarm-note").hidden = Alarm.native;
  $("alarm-note").textContent = isTvLayout ? T("يعمل المنبه فقط والتلفزيون مفتوح على هذا التطبيق.", "The alarm only works while the TV is on and showing this app.")
    : T("يعمل المنبه فقط وهذه الصفحة مفتوحة والجهاز غير نائم. لمنبه يعتمد عليه استخدم تطبيق رفيق للأندرويد.", "The alarm only works while this page is open and the device is awake. For a reliable alarm, use the Rafeeq Android app.");
  if (window.RafeeqNative && RafeeqNative.setLang) RafeeqNative.setLang(T("ar", "en"));
  document.addEventListener("visibilitychange", function () { if (!document.hidden) updateAlarmBadge(); }); // it may have rung meanwhile
  updateAlarmBadge();
  updatePrayerDisplay();
  window.addEventListener("rafeeq-city", updatePrayerDisplay); // chosen in the Qibla finder
  Prayer.refreshTown().then(function (named) { if (named) updatePrayerDisplay(); });
  Adhan.onChange(function (key) {
    if (!key) heard = "";
    if (!choosing) showAdhanBar(key); // while choosing, the list itself has the stop button
    if (!key && !$("voice-panel").hidden) renderVoices();
  });
  var CANNOT_PLAY = T("لا يستطيع هاتفك تشغيل هذا الملف.", "Your phone cannot play this file.");
  window.RafeeqAlarmPicked = function (file, name, wrong) {
    if (wrong) { toast(wrong === "long" ? T("هذا الملف أطول من ١٠ دقائق. اختر ملفاً أقصر.", "This file is longer than 10 minutes. Pick a shorter one.") : CANNOT_PLAY); return; }
    var sound = Alarm.picked(file, name);
    if ($("alarm-panel").hidden || $("alarm-panel").classList.contains("listing")) { openAlarm(alarmId); $("alarm-panel").hidden = false; } // the phone had closed this screen meanwhile
    var n = alarmStations.map(function (s) { return s.id; }).indexOf(sound.id);
    if (n < 0) { n = alarmStations.push(sound) - 1; alarmOption(sound, n); }
    $("alarm-station").value = String(n);
    toast(T("سيرن المنبه بهذا الملف بعد الحفظ", "The alarm will ring with this file once you save"));
  };
  window.RafeeqAdhanPicked = function (kind, name, wrong) {
    if (wrong) { toast(wrong === "long" ? T("هذا الملف أطول من ١٠ دقائق. اختر ملف أذان.", "This file is longer than 10 minutes. Pick an adhan.") : CANNOT_PLAY); return; }
    Adhan.picked(kind, name); renderVoices(); toast(T("سيؤذن رفيق بهذا الملف", "Rafeeq will use this file"));
  };
  Adhan.sync(false); // the phone gets the times of the coming weeks
  document.addEventListener("visibilitychange", function () { if (!document.hidden && Adhan.native) showAdhanBar(Adhan.playing() ? (Prayer.lastCalled() || "") : null); }); // the way to stop it without a notification
  ScreenUI.startClock(function () {
    Alarm.check(fireAlarm); updateAlarmBadge();
    Adhan.check(function (key) { toast(Prayer.NAMES[key] + T(" – توقف عند الأذان", " – paused for the adhan")); },
      function (key, n) { toast(Prayer.NAMES[key] + T(" بعد ", " in ") + duration(n)); });
    updatePrayerDisplay();
  });
  var last = Sources.local(Store.lastStation());
  if (last) {
    $("now-name").textContent = last.name;
    $("now-status").textContent = T("آخر محطة · اضغط تشغيل", "Last station · press Play");
    paintLogo($("now-art"), last);
    Player.prime(last);
  }
  updateFavButton();
  NowPlaying.setupControls(stepStation);

  /* Shareable link: #s=<station-id> — resolve and prime/play the station. */
  var hashMatch = location.hash && location.hash.match(/^#s=([^&]+)/);
  if (hashMatch) {
    var linkedId = decodeURIComponent(hashMatch[1]);
    history.replaceState(null, "", location.pathname); // clean URL after reading hash
    Sources.resolveById(linkedId).then(function (s) {
      Store.addRecent(s);
      paintLogo($("now-art"), s);
      $("now-name").textContent = s.name;
      $("now-status").textContent = T("محطة مشتركة · اضغط تشغيل", "Shared station · press Play");
      Player.prime(s);
      Player.play(s);
      toast("🔗 " + s.name);
    }, function () {
      toast(T("لم يُعثر على المحطة المشتركة", "The shared station was not found"));
    });
  }

  /* Direct links: #headlines and #football open that section. */
  var linkedCat = location.hash.slice(1);
  if (!isFeed(linkedCat) || !hasFeeds) linkedCat = "";
  openCat(linkedCat || (Store.favorites().length ? "fav" : "quran"), true);

  /* Station health: fetch once at startup, dim confirmed-dead stations. */
  fetch("https://radioproxy.elgarhy.uk/station-health")
    .then(function (r) { return r.json(); })
    .then(function (d) {
      healthData = d.stations || {};
      /* Mark any already-rendered cards that are confirmed dead */
      Object.keys(healthData).forEach(function (id) {
        if (isDead(id)) {
          var card = $("grid").querySelector('.st[data-id="' + id.replace(/"/g, "") + '"]');
          if (card) card.classList.add("broken");
        }
      });
    })
    .catch(function () {});
})();
