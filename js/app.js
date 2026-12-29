/* رفيق · راديو — screens, remote keys and wiring between Sources, Player and Nav. */
(function () {
  "use strict";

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
    while (s.length > 3) { out = "," + s.slice(-3) + out; s = s.slice(0, -3); }
    return s + out;
  }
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
  function renderCats() {
    var box = $("cats");
    Sources.categories.forEach(function (c) {
      if (c.id === "globe" && !hasGlobe) return;
      if (c.id === "search" && !isTvLayout) return; // the header has the search box
      var b = el("button", "cat");
      b.dataset.cat = c.id;
      b.appendChild(el("span", "ico", c.ico));
      b.appendChild(el("span", "", c.name));
      b.addEventListener("click", function () { openCat(c.id, true); });
      box.appendChild(b);
    });
    /* On a phone the header tools live at the end of the menu. */
    var tools = el("div", "menu-tools phone-only");
    [["add-open", "＋ إضافة محطة"], ["prayer-toggle", "مدينة الصلاة"], ["alarm-toggle", "المنبه"], ["fullscreen", "ملء الشاشة"]].forEach(function (t) {
      if (t[0] === "fullscreen" && !document.fullscreenEnabled) return;
      var b = el("button", "chip", t[1]);
      b.dataset.action = t[0];
      tools.appendChild(b);
    });
    var font = el("div", "font-ctl"), down = el("button", "chip", "A−"), up = el("button", "chip", "A+"), pct = el("span", "", "");
    down.dataset.action = "font-down"; down.setAttribute("aria-label", "تصغير الخط");
    up.dataset.action = "font-up"; up.setAttribute("aria-label", "تكبير الخط");
    pct.id = "font-pct";
    [el("span", "font-name", "حجم الخط"), down, pct, up].forEach(function (n) { font.appendChild(n); });
    tools.appendChild(font);
    var clock = el("div", "font-ctl");
    clock.appendChild(el("span", "font-name", "نظام الساعة"));
    ["12", "24"].forEach(function (n) {
      var b = el("button", "chip", n);
      b.id = "clock-" + n; b.dataset.action = "clock-" + n; b.setAttribute("aria-label", n + " ساعة");
      clock.appendChild(b);
    });
    tools.appendChild(clock);
    box.appendChild(tools);
  }

  /* ---------- phone menu ---------- */
  function setMenu(open) {
    document.body.classList.toggle("menu-open", open);
    $("menu-shade").hidden = !open;
    $("btn-menu").setAttribute("aria-expanded", String(open));
  }
  function setParent(p) {
    state.parent = p;
    $("btn-back").hidden = !p || isTvLayout; // the TV remote has its own back key
  }

  function catMeta(id) { return Sources.categories.filter(function (c) { return c.id === id; })[0]; }

  function openCat(id, focusList) {
    state.cat = id;
    setParent(null);
    showLocalFilter(false);
    var meta = catMeta(id);
    if (id !== "search") setFilter(id === "globe" ? "" : meta.name); // search keeps its text
    else state.filter = "";
    Array.prototype.forEach.call(document.querySelectorAll(".cat[data-cat]"), function (b) {
      b.classList.toggle("active", b.dataset.cat === id);
      /* On a phone the categories are a sideways strip: keep the chosen one in view. */
      if (b.dataset.cat === id && !isTvLayout) { try { b.scrollIntoView({ block: "nearest", inline: "nearest" }); } catch (e) {} }
    });
    $("list-title").textContent = meta.name;
    $("list-sub").textContent = meta.sub || "";
    $("search-row").hidden = id !== "search" || !isTvLayout; // elsewhere the header has the search box
    $("grid").scrollTop = 0;
    var token = ++state.loadingToken;
    document.querySelector(".content").classList.toggle("globe-on", id === "globe");

    if (id === "globe") { openGlobe(); return; }
    GlobeView.hide();
    if (id === "search") {
      state.view = "stations";
      renderList(state.searchText ? state.list : [], "اكتب اسم المحطة أو نوعها واضغط بحث. البحث في دليل Radio Browser العالمي.");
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
        if (res.source === "cache") $("list-sub").textContent = meta.sub + " · من آخر تحديث محفوظ";
        if (focusList) focusFirst();
      }, function () {
        if (token !== state.loadingToken) return;
        renderList([], "تعذّر تحميل القائمة الآن. تأكد من الإنترنت وحاول مرة أخرى.");
      });
      return;
    }

    state.view = "stations";
    Sources.load(id).then(function (res) {
      if (token !== state.loadingToken) return;
      var empty = id === "fav"
        ? "لا توجد محطات مفضلة بعد.\nاختر محطة واضغط الزر الأحمر أو «★ للمفضلة» لتظهر هنا وعلى أزرار الأرقام."
        : id === "recent" ? "لم تشغّل أي محطة بعد. المحطات التي تسمعها ستظهر هنا."
        : "تعذّر تحميل المحطات الآن. تأكد من الإنترنت وحاول مرة أخرى.";
      setPaging(res);
      renderList(res.stations, empty);
      if (res.source === "cache") $("list-sub").textContent = (meta.sub ? meta.sub + " · " : "") + "من آخر تحديث محفوظ";
      if (res.source === "seed" && id !== "fav" && id !== "recent") $("list-sub").textContent = "الدليل غير متاح الآن · قائمة أساسية";
      if (focusList) focusFirst();
    });
  }

  /* ---------- globe ---------- */
  function openGlobe() {
    state.view = "stations";
    setPaging({});
    renderList([], "اختر مكاناً على الكرة لتظهر محطاته هنا.");
    GlobeView.show(openPlace).then(function () {
      if (state.cat === "globe" && GlobeView.selected()) openPlace(GlobeView.selected());
    }, function () {
      if (state.cat === "globe") renderList([], "تعذّر تحميل الكرة الأرضية. تأكد من الإنترنت ثم اضغط على القسم مرة أخرى.");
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
      renderList(res.stations, "لا توجد محطات تعمل هنا الآن. جرّب مكاناً آخر.");
      $("list-sub").textContent = res.stations.length + (res.full ? "+" : "") + " محطة";
      if (play) autoPlay(res.stations);
    }, function () {
      if (token === state.loadingToken) renderList([], "تعذّر تحميل المحطات الآن. تأكد من الإنترنت وحاول مرة أخرى.");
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
    empty.textContent = state.emptyText = "لا توجد عناصر.";
    state.ready = true;
    var titles = cat === "arabic"
      ? { arab: "" }
      : cat === "countries"
      ? { world: "" }
      : { arab: "أنواع المحطات العربية", world: "أنواع من كل العالم" };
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
      /* Arabic genre counts come from a 500-station sample, so they are not shown as totals. */
      var countText = it.group === "arab" && it.kind === "genre" ? "" : fmt(it.count) + " محطة";
      var subText = [countText, it.sub && it.sub !== it.label ? it.sub : ""].filter(Boolean).join(" · ");
      var sub = el("div", "tags", subText);
      nm.dir = "auto"; sub.dir = "auto";
      meta.appendChild(nm); meta.appendChild(sub);
      card.appendChild(meta);
      card.addEventListener("click", function () { openFolderItem(it); });
      grid.appendChild(card);
    });
    applyFilter();
  }

  function openFolderItem(it) {
    var meta = catMeta(state.cat);
    setParent({ cat: state.cat, items: state.folderItems, focusId: it.id, scroll: $("grid").scrollTop });
    state.view = "stations";
    $("list-title").textContent = it.label;
    setFilter(it.label);
    $("list-sub").textContent = meta.name + (it.group === "arab" && it.kind === "genre" ? "" : " · " + fmt(it.count) + " محطة") + " · رجوع للعودة";
    $("grid").scrollTop = 0;
    var token = ++state.loadingToken;
    renderList(null);
    Sources.openFolderItem(it).then(function (res) {
      if (token !== state.loadingToken) return;
      setPaging(res);
      renderList(res.stations, "تعذّر تحميل محطات «" + it.label + "» الآن. تأكد من الإنترنت.");
      if (res.source === "cache") $("list-sub").textContent += " · من آخر تحديث محفوظ";
      focusFirst();
      showLocalFilter(true);
    });
  }

  function backToFolder() {
    showLocalFilter(false);
    var p = state.parent;
    setParent(null);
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
    if (stations === null) { empty.hidden = false; empty.textContent = "جارِ تحميل المحطات…"; state.list = []; return; }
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
      mm.appendChild(el("div", "name", "تحميل المزيد"));
      mm.appendChild(el("div", "tags", "60 محطة أخرى"));
      more.appendChild(mm);
      more.addEventListener("click", loadMore);
      grid.appendChild(more);
    }
    if (state.cat === "fav" && !isTvLayout) { // typing a link with a TV remote is not practical
      var add = el("button", "st more");
      add.dataset.id = "__add"; add.dataset.action = "add-open";
      add.appendChild(el("span", "more-ico", "+"));
      var am = el("span", "meta");
      am.appendChild(el("div", "name", "إضافة محطة"));
      am.appendChild(el("div", "tags", "برابط البث"));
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
    if (!name) err = "اكتب اسم المحطة.";
    else if (!valid) err = "الرابط غير صحيح. يجب أن يبدأ بـ https:// أو http://";
    else if (/\.(pls|m3u|asx|xspf)(\?|$)/i.test(url)) err = "هذا رابط قائمة تشغيل. افتحه بمحرر نصوص وانسخ رابط البث من داخله.";
    else if (Store.favorites().some(function (s) { return s.urls.indexOf(url) >= 0; })) err = "هذه المحطة موجودة في المفضلة.";
    if (err) { $("add-error").textContent = err; $("add-error").hidden = false; return; }
    var station = { id: "my-" + Date.now().toString(36), name: name, tags: "أضفتها بنفسك", country: "", logo: "", urls: [url] };
    Store.toggleFavorite(station);
    openAdd(false);
    openCat("fav", false);
    playStation(station);
    toast("أُضيفت «" + name + "» للمفضلة");
  }

  var loadingMore = false;
  function loadMore() {
    if (loadingMore || !state.full || !state.listDesc) return;
    loadingMore = true;
    var btn = $("grid").querySelector(".st.more");
    if (btn) btn.querySelector(".name").textContent = "جارِ التحميل…";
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
      if (state.list.length === before) toast("لا توجد محطات أخرى هنا");
    }, function () {
      loadingMore = false;
      if (btn) btn.querySelector(".name").textContent = "تحميل المزيد";
      toast("تعذّر تحميل المزيد. تأكد من الإنترنت.");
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
    var f = Store.favorites()[n - 1];
    if (f) { playStation(f); toast("★ " + n + " · " + f.name); }
    else toast("لا توجد محطة مفضلة على الرقم " + n);
  }

  function toggleFavorite() {
    var target = null, foc = Nav.current();
    if (foc && foc.classList.contains("st")) {
      state.list.forEach(function (s) { if (s.id === foc.dataset.id) target = s; });
    }
    target = target || Player.current();
    if (!target) { toast("اختر محطة أولاً"); return; }
    var added = Store.toggleFavorite(target), fi = favIndex(target.id);
    toast(added ? "أُضيفت للمفضلة" + (fi < 9 ? " على الرقم " + (fi + 1) : "") : "حُذفت من المفضلة");
    var keepId = foc && foc.dataset && foc.dataset.id;
    if (state.cat === "fav" && !state.parent) openCat("fav", false); else renderList(state.list, state.emptyText);
    if (keepId) { var c = $("grid").querySelector('.st[data-id="' + keepId.replace(/"/g, "") + '"]'); if (c) Nav.focus(c); }
    updateFavButton();
  }

  function updateFavButton() {
    var cur = Player.current(), b = $("btn-fav");
    var on = !!cur && Store.isFavorite(cur.id);
    b.textContent = on ? "★ في المفضلة" : "☆ للمفضلة";
    b.classList.toggle("on", on);
  }

  Player.on(function (st, info) {
    var s = info.station, status = $("now-status");
    if (st === "sleep") { ScreenUI.updateSleep(info); if (info.fired) toast("انتهى مؤقت النوم · تصبح على خير"); refreshControls(); return; }
    document.body.classList.toggle("playing-on", st === "playing");
    status.classList.toggle("err", st === "error" || st === "blocked");
    if (s) {
      $("now-name").textContent = s.name;
      $("so-name").textContent = s.name;
      paintLogo($("now-art"), s);
    }
    if (st === "connecting") status.textContent = info.of > 1 ? "جارِ الاتصال… (رابط " + info.attempt + " من " + info.of + ")" : "جارِ الاتصال…";
    if (st === "playing") { status.textContent = "يعمل الآن · " + (s.tags || ""); markWorking(s.id); NowPlaying.start(s); }
    if (st === "buffering") status.textContent = "الإشارة ضعيفة… جارِ التحميل";
    if (st === "paused") { status.textContent = "متوقف مؤقتاً · اضغط تشغيل"; NowPlaying.stop(); }
    if (st === "stopped") { status.textContent = "متوقف"; NowPlaying.stop(); }
    if (st === "blocked") status.textContent = "المتصفح منع التشغيل التلقائي. اضغط تشغيل.";
    if (st === "connecting") NowPlaying.stop();
    if (st === "paused" || st === "stopped") NowPlaying.setPaused();
    if (st === "error") {
      status.textContent = "هذه المحطة لا تعمل الآن. جرّب محطة أخرى.";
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
    $("btn-toggle").textContent = active ? "إيقاف" : "تشغيل";
    updateFavButton();
    markPlayingCard();
  }

  /* ---------- sleep timer ---------- */
  function cycleSleep() {
    var m = ScreenUI.cycleSleep();
    toast(m ? "سيتوقف الراديو بعد " + m + " دقيقة" : "تم إلغاء مؤقت النوم");
  }

  /* ---------- filtering the open list ----------
     The header box does this as you type, and searches everything on Enter.
     The TV layout has no header box; its folders have a box of their own. */
  function tvScreenOn() { return !!(window.TvScreen && TvScreen.active()); }
  function applyFilter() {
    if (!state.ready || tvScreenOn() || (isTvLayout ? $("local-filter-row").hidden : !state.filter)) return;
    var grid = $("grid"), empty = $("empty"), text = $(isTvLayout ? "local-filter" : "top-search").value.trim(), q = text.toLowerCase();
    var tags = {}, visible = 0, all = grid.querySelector(".search-all");
    state.list.forEach(function (s) { tags[s.id] = s.tags; });
    Array.prototype.forEach.call(grid.querySelectorAll(".st:not(.more)"), function (c) {
      var match = !q || (c.querySelector(".name").textContent + " " + (tags[c.dataset.id] || "")).toLowerCase().indexOf(q) >= 0;
      c.style.display = match ? "" : "none";
      if (match) visible++;
    });
    Array.prototype.forEach.call(grid.querySelectorAll(".group-title"), function (t) { t.style.display = q ? "none" : ""; });
    empty.hidden = visible > 0;
    empty.textContent = q ? "لا توجد نتائج لـ «" + text + "» في هذه القائمة" : state.emptyText;
    if (all) all.remove();
    if (q && !isTvLayout) {
      all = el("button", "search-all focusable", "ابحث عن «" + text + "» في كل المحطات");
      all.dataset.action = "search-all";
      grid.appendChild(all);
    }
  }
  /* name = the list the header box filters; empty when it only searches everything. */
  function setFilter(name) {
    var box = $("top-search"), hint = name ? "ابحث في " + name : "ابحث عن محطة";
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
    if (!tvScreenOn() && state.cat === "search") { openCat(state.before, false); return; }
    $("top-search").value = "";
    setSearching(false);
    applyFilter();
  }
  window.RadioSearch = { reset: function () { setFilter(state.filter); } };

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
  function updateAlarmBadge() {
    var badge = $("alarm-badge");
    var text = Alarm.badge();
    if (text) { badge.textContent = text; badge.hidden = false; }
    else { badge.hidden = true; }
  }

  function fireAlarm(stationId) {
    toast("\u23F0 \u0648\u0642\u062a \u0627\u0644\u0645\u0646\u0628\u0647!");
    if (stationId === "quran") {
      openCat("quran", false);
      /* Play first station in quran list once it loads — wait briefly for Sources.load */
      setTimeout(function () {
        var first = $("grid").querySelector(".st");
        if (first) first.click();
      }, 1800);
    } else {
      var last = Store.lastStation();
      if (last) playStation(last);
    }
    updateAlarmBadge();
  }

  /* ---------- prayer ---------- */
  function toArabicNum(n) {
    return String(n).replace(/\d/g, function (d) { return "\u0660\u0661\u0662\u0663\u0664\u0665\u0666\u0667\u0668\u0669"[d]; });
  }

  /* 135 -> "٢ س ١٥ د" */
  function duration(minutes) {
    var h = Math.floor(minutes / 60), m = minutes % 60;
    return (h ? toArabicNum(h) + " س" : "") + (h && m ? " " : "") + (m || !h ? toArabicNum(m) + " د" : "");
  }

  function updatePrayerDisplay() {
    var cityId = Prayer.currentCityId();
    var btn = $("btn-prayer"), next = $("prayer-next");
    if (!cityId) {
      btn.textContent = "\u0627\u062e\u062a\u0631 \u0645\u062f\u064a\u0646\u0629 \u0644\u0644\u0635\u0644\u0627\u0629";
      btn.hidden = false;
      next.hidden = true;
      return;
    }
    btn.hidden = true;
    var info = Prayer.getNext(cityId);
    if (!info) { next.hidden = true; return; }
    /* Format: "العصر ١٥:٣٢ · ٤٥ د" */
    var timeAr = toArabicNum(ScreenUI.formatTime(info.time));
    next.textContent = info.name + " " + timeAr + " \u00B7 " + duration(info.minutes);
    next.hidden = false;
    if (!$("prayer-times").hidden) renderPrayerTimes(); // keep the open list current

    /* Prayer pause: if minutes === 0, pause player */
    var pauseChecked = Store.get("prayer_pause", false);
    if (pauseChecked && info.minutes === 0) {
      Player.pause();
      toast(info.name + " \u2013 \u062a\u0648\u0642\u0641 \u0639\u0646\u062f \u0627\u0644\u0623\u0630\u0627\u0646");
    }
  }

  function renderPrayerTimes() {
    var day = Prayer.getDay(Prayer.currentCityId()), box = $("pt-list");
    if (!day) { $("prayer-times").hidden = true; return; }
    $("pt-title").textContent = "مواقيت الصلاة · " + day.city;
    try { $("pt-date").textContent = day.date.toLocaleDateString("ar-EG", { weekday: "long", day: "numeric", month: "long" }); } catch (e) {}
    box.textContent = "";
    day.items.forEach(function (p) {
      var row = el("div", "pt-row" + (p.next ? " next" : ""));
      row.appendChild(el("span", "pt-name", p.name));
      if (p.next) {
        row.appendChild(el("span", "pt-left", "بعد " + duration(p.minutes)));
      }
      row.appendChild(el("span", "pt-time", toArabicNum(ScreenUI.formatTime(p.time))));
      box.appendChild(row);
    });
  }

  function populatePrayerCitySelect() {
    var sel = $("prayer-city"), geo = Store.get("prayer_geo", null);
    sel.textContent = "";
    (geo ? [geo] : []).concat(Prayer.CITIES).forEach(function (c) {
      var opt = document.createElement("option");
      opt.value = c.id;
      opt.textContent = c.name;
      sel.appendChild(opt);
    });
    $("btn-locate").hidden = isTvLayout || !Prayer.canLocate();
  }

  function locatePrayer() {
    var btn = $("btn-locate");
    btn.disabled = true;
    toast("جارِ تحديد موقعك…");
    Prayer.locate().then(function (place) {
      btn.disabled = false;
      $("prayer-panel").hidden = true;
      updatePrayerDisplay();
      toast("مواقيت الصلاة حسب " + place.name);
    }, function (err) {
      btn.disabled = false;
      toast(err && err.code === 1 ? "لم يُسمح بالموقع. اسمح به من إعدادات المتصفح أو اختر مدينة."
                                  : "تعذّر تحديد الموقع. فعّل خدمة الموقع أو اختر مدينة.");
    });
  }

  /* ---------- actions ---------- */
  function doAction(name) {
    if (name === "toggle") { autoQueue = []; if (Player.current()) Player.toggle(); else toast("اختر محطة أولاً"); }
    if (name === "menu") setMenu(!document.body.classList.contains("menu-open"));
    if (name === "menu-close") setMenu(false);
    if (name === "folder-back" && state.parent) backToFolder();
    if (name === "now-more") $("btn-more").setAttribute("aria-expanded", String($("now").classList.toggle("more")));
    if (name === "fullscreen") {
      var fs = document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen();
      if (fs && fs.catch) fs.catch(function () { toast("ملء الشاشة غير متاح"); });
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
      updateAlarmBadge(); updatePrayerDisplay();
    }
    if (name === "do-search") runSearch();
    if (name === "search-clear") {
      $("search-input").value = "";
      $("search-clear").hidden = true;
      $("search-input").focus();
    }
    if (name === "search-all") topSearch();
    if (name === "top-clear") clearSearch();
    if (name === "local-filter-clear") {
      $("local-filter").value = "";
      $("local-filter-clear").hidden = true;
      applyFilter();
      $("local-filter").focus();
    }
    if (name === "share") {
      var sh = Player.current();
      if (!sh) { toast("اختر محطة أولاً"); return; }
      if (sh.id.indexOf("my-") === 0) { toast("لا يمكن مشاركة محطة أضفتها بنفسك"); return; } // others cannot look it up
      var site = window.RafeeqNative ? "https://radio.elgarhy.uk/" : location.origin + location.pathname;
      var shUrl = site + "#s=" + encodeURIComponent(sh.id);
      var shText = sh.name + (sh.tags ? " · " + sh.tags : "");
      if (window.RafeeqNative) RafeeqNative.share(sh.name, shText + "\n" + shUrl);
      else if (navigator.share) {
        navigator.share({ title: sh.name, text: shText, url: shUrl }).catch(function () {});
      } else if (navigator.clipboard) {
        navigator.clipboard.writeText(shUrl).then(function () { toast("نُسخ رابط المحطة"); }, function () { toast("تعذّر النسخ"); });
      } else { toast("المشاركة غير مدعومة"); }
    }
    if (name === "report-broken") {
      var rb = Player.current();
      if (!rb) { toast("اختر محطة أولاً"); return; }
      Store.markBroken(rb.id);
      var rbc = $("grid").querySelector('.st[data-id="' + rb.id.replace(/"/g, "") + '"]');
      if (rbc) rbc.classList.add("broken");
      toast("تم الإبلاغ عن «" + rb.name + "» كمحطة لا تعمل");
    }
    if (name === "alarm-toggle") {
      var panel = $("alarm-panel");
      var wasHidden = panel.hidden;
      panel.hidden = !wasHidden;
      $("prayer-panel").hidden = true;
      if (wasHidden) {
        var existing = Alarm.get();
        if (existing && existing.time) $("alarm-time").value = existing.time;
      }
    }
    if (name === "alarm-set") {
      var timeVal = $("alarm-time").value;
      if (!timeVal) { toast("اختر وقت المنبه أولاً"); return; }
      var stVal = $("alarm-station").value;
      Alarm.set(timeVal, stVal);
      $("alarm-panel").hidden = true;
      updateAlarmBadge();
      toast("\u23F0 \u062a\u0645 \u062a\u0639\u064a\u064a\u0646 \u0627\u0644\u0645\u0646\u0628\u0647 \u0639\u0644\u0649 " + toArabicNum(ScreenUI.formatTime(timeVal)));
    }
    if (name === "alarm-cancel") {
      Alarm.cancel();
      $("alarm-panel").hidden = true;
      updateAlarmBadge();
      toast("\u062a\u0645 \u0625\u0644\u063a\u0627\u0621 \u0627\u0644\u0645\u0646\u0628\u0647");
    }
    if (name === "prayer-times") {
      var showTimes = $("prayer-times").hidden;
      $("alarm-panel").hidden = $("prayer-panel").hidden = true;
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
        var cityId = Prayer.currentCityId();
        if (cityId) $("prayer-city").value = cityId;
      }
    }
    if (name === "prayer-locate") locatePrayer();
    if (name === "prayer-close") {
      var selCity = $("prayer-city").value;
      if (selCity) Prayer.setCity(selCity);
      $("prayer-panel").hidden = true;
      updatePrayerDisplay();
    }
  }
  document.addEventListener("click", function (e) {
    var b = e.target.closest("[data-action]");
    if (b) { Nav.focus(b); doAction(b.dataset.action); }
    if (!e.target.closest("#prayer-times, #prayer-next")) $("prayer-times").hidden = true; // tap outside closes it
    if (e.target.closest(".cats button") && !e.target.closest(".font-ctl, #mode-switch")) setMenu(false); // these get pressed before choosing something else
  });
  document.addEventListener("mouseover", function (e) {
    var t = e.target.closest(".st, .cat, .focusable");
    if (t && t !== Nav.current() && t.tagName !== "INPUT") Nav.focus(t);
  });

  /* Header search box: works from any section. */
  function topSearch() {
    var box = $("top-search");
    if (!box.value.trim()) { toast("اكتب اسم المحطة أولاً"); return; }
    if (window.TvScreen && TvScreen.active()) { box.blur(); TvScreen.search(box.value); return; }
    $("search-input").value = box.value;
    box.blur(); // hides the phone keyboard
    if (state.cat !== "search") state.before = state.cat;
    openCat("search", false);
    runSearch();
  }

  function runSearch() {
    var text = $("search-input").value;
    state.searchText = text;
    if (!text.trim()) { toast("اكتب اسم المحطة أولاً"); return; }
    renderList(null);
    var token = ++state.loadingToken;
    Sources.search(text).then(function (res) {
      if (token !== state.loadingToken) return;
      setPaging(res);
      renderList(res.stations, "لا توجد نتائج لـ «" + text + "». جرّب اسماً آخر أو بالإنجليزية.");
      $("list-sub").textContent = res.stations.length + (res.full ? "+" : "") + " نتيجة";
      var first = $("grid").querySelector(".st"); if (first) Nav.focus(first);
    }, function () {
      renderList([], "البحث غير متاح الآن. تأكد من الإنترنت.");
    });
  }

  /* ---------- remote / keyboard ---------- */
  var exitArmed = 0;
  /* Closes whatever is open on top of the page. Returns false if nothing was. */
  function dismiss() {
    if (!$("screen-off").hidden) { ScreenUI.screenOff(false); return true; }
    if (document.body.classList.contains("menu-open")) { setMenu(false); return true; }
    var open = ["add-panel", "prayer-times", "prayer-panel", "alarm-panel"].filter(function (id) { return !$(id).hidden; });
    open.forEach(function (id) { $(id).hidden = true; });
    return open.length > 0;
  }
  /* The Android back gesture. Returns false when the app should go to the background. */
  window.RafeeqBack = function () {
    if (dismiss() || (window.TvScreen && TvScreen.back())) return true;
    if (window.TvScreen && TvScreen.active()) return false; // radio folders are hidden behind the TV screen
    if ($("top-search").value) { clearSearch(); return true; }
    if (state.parent) { backToFolder(); return true; }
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
      else toast("على التلفزيون: هنا يُغلق التطبيق");
      return;
    }
    exitArmed = Date.now();
    toast("اضغط رجوع مرة أخرى للخروج");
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

  /* Directory size on the brand line: a live reminder of how much is out there. */
  function showStats() {
    Sources.stats().then(function (st) {
      if (st && st.stations) $("dir-count").textContent = fmt(st.stations) + " محطة في الدليل";
    });
  }

  /* ---------- prayer pause checkbox ---------- */
  $("prayer-pause").addEventListener("change", function () {
    Store.set("prayer_pause", $("prayer-pause").checked);
  });
  /* restore saved state */
  $("prayer-pause").checked = !!Store.get("prayer_pause", false);

  /* ---------- start ---------- */
  renderCats();
  showStats();
  ScreenUI.setTextScale(Store.get("scale", Store.get("big", false) ? 1.22 : 1)); // "big" is the old setting

  updateAlarmBadge();
  updatePrayerDisplay();
  ScreenUI.startClock(function () { Alarm.check(fireAlarm); updatePrayerDisplay(); });
  var last = Store.lastStation();
  if (last) {
    $("now-name").textContent = last.name;
    $("now-status").textContent = "آخر محطة · اضغط تشغيل";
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
      $("now-status").textContent = "محطة مشتركة · اضغط تشغيل";
      Player.prime(s);
      Player.play(s);
      toast("🔗 " + s.name);
    }, function () {
      toast("لم يُعثر على المحطة المشتركة");
    });
  }

  openCat(Store.favorites().length ? "fav" : "quran", true);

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
