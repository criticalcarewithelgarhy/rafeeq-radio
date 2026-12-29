/* رفيق · تلفزيون — Android app only: TV channel lists, favorites, search and the private source form.
   Playback is a native full-screen player and all lists come through window.RafeeqNative, so
   provider addresses and logins never reach this page. Does nothing in a browser or on TV. */
(function () {
  "use strict";
  var native = window.RafeeqNative;
  if (!native || !native.tv) return;

  var $ = function (id) { return document.getElementById(id); };
  var PAGE = 60, RECENT_MAX = 30;
  /* The side menu: [id, icon, name], or a heading. The first three are the user's own provider. */
  var TABS = ["قنواتي", ["live", "◉", "مباشر"], ["movie", "▶", "أفلام"], ["series", "▤", "مسلسلات"], ["source", "⚙", "مصدر القنوات"],
              "قنوات مجانية", ["main", "✦", "القنوات الرئيسية"], ["more", "ع", "قنوات عربية أخرى"],
              "محفوظات", ["fav", "★", "المفضلة"], ["recent", "↺", "شاهدتها مؤخراً"]];
  var KINDS = [["live", "مباشر", "قناة"], ["movie", "أفلام", "فيلم"], ["series", "مسلسلات", "مسلسل"]];
  /* items: what is on screen. kind: the open shelf of "mine". token: marks the current screen, so late answers are dropped. */
  var state = { on: false, tab: "main", kind: "live", items: [], query: "", token: 0 };
  var stack = [], tokens = 0; // stack: the screens under this one, put back as they were
  var source = { has: false }, free = null;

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
  function noun(kind) { return KINDS.filter(function (k) { return k[0] === kind; })[0][2]; }
  /* Free links change: a saved channel uses today's links when the list is loaded. */
  function current(c) {
    if (isMine(c) || !free) return c;
    return free.main.concat(free.more).filter(function (f) { return f.id === c.id; })[0] || c;
  }

  /* ---------- lists ---------- */
  function loadFree() {
    if (free) return Promise.resolve(free);
    return ask("free").then(function (d) {
      function tidy(c) {
        return { id: c.id, name: c.name_ar || c.name, alt: c.name, logo: c.logo || "", urls: c.urls || [], dead: c.health === "dead",
                 tags: c.category === "news" ? "أخبار" : c.category === "religious" ? "قرآن ودين" : c.name_ar ? "" : c.category || "" };
      }
      free = { main: d.main.map(tidy), more: d.more.map(tidy) };
      return free;
    });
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
    img.src = /^http:/.test(c.logo) ? "/logo?u=" + encodeURIComponent(c.logo) : c.logo;
    box.appendChild(img);
  }

  function card(c) {
    var b = el("div", "st" + (c.dead ? " broken" : "") + (/^(vo|se)-/.test(c.id) ? " poster" : ""));
    b.setAttribute("role", "button"); b.tabIndex = 0; b.dataset.tv = c.id; b.setAttribute("aria-label", c.name);
    var logo = el("span", "logo"), meta = el("span", "meta"), nm = el("div", "name", c.name), tg = el("div", "tags", c.tags || (isSeries(c) ? "مسلسل" : /^vo-/.test(c.id) ? "فيلم" : ""));
    paintLogo(logo, c);
    nm.dir = "auto"; tg.dir = "auto";
    meta.appendChild(nm); meta.appendChild(tg);
    var star = el("button", "tv-star");
    function paintStar() {
      var on = isFav(c.id);
      star.textContent = on ? "★" : "☆";
      star.classList.toggle("on", on);
      star.setAttribute("aria-label", (on ? "إزالة من المفضلة: " : "إضافة للمفضلة: ") + c.name);
    }
    paintStar();
    star.addEventListener("click", function (e) {
      e.stopPropagation();
      toast(toggleFav(c) ? "أُضيفت للمفضلة" : "حُذفت من المفضلة");
      paintStar();
      if (state.tab === "fav" && !state.query && !stack.length) openTab("fav");
    });
    b.appendChild(logo); b.appendChild(meta); b.appendChild(star);
    b.addEventListener("click", function () { if (isSeries(c)) openSeries(c); else play(c); });
    return b;
  }

  function folderCard(f) {
    var b = el("button", "st folder"), logo = el("span", "logo", "▦"), meta = el("span", "meta"), nm = el("div", "name", f.name);
    nm.dir = "auto";
    logo.style.background = "var(--bg-2)"; logo.style.color = "var(--gold)";
    meta.appendChild(nm); meta.appendChild(el("div", "tags", f.count + " " + noun(state.kind)));
    b.appendChild(logo); b.appendChild(meta);
    b.addEventListener("click", function () { openFolder(f); });
    return b;
  }

  function say(text) { $("tv-empty").textContent = text || ""; $("tv-empty").hidden = !text; }

  function head(title, sub, back) {
    $("tv-title").textContent = title; $("tv-sub").textContent = sub || ""; $("tv-back").hidden = !back;
  }
  function clear(text) {
    var g = $("tv-grid");
    g.textContent = ""; g.scrollTop = 0;
    state.items = [];
    $("tv-tools").textContent = "";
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
    var b = el("button", "st more"), meta = el("span", "meta"), nm = el("div", "name", "تحميل المزيد"), token = state.token;
    b.appendChild(el("span", "more-ico", "+")); meta.appendChild(nm);
    meta.appendChild(el("div", "tags", (total - state.items.length) + " أخرى"));
    b.appendChild(meta);
    b.addEventListener("click", function () {
      if (b.disabled) return;
      b.disabled = true; nm.textContent = "جارِ التحميل…";
      more(state.items.length).then(function (r) { if (token === state.token) append(r.items, r.total, more); },
        function (e) { b.disabled = false; nm.textContent = "تحميل المزيد"; toast(e.message); });
    });
    g.appendChild(b);
  }
  function showLocal(list, empty) {
    function page(at) { return Promise.resolve({ items: list.slice(at, at + PAGE), total: list.length }); }
    say(list.length ? "" : empty);
    append(list.slice(0, PAGE), list.length, page);
  }
  /* Opening a group or a series keeps the screen below, so back returns to the same place. */
  function push() {
    var keep = { items: state.items, token: state.token, query: state.query, kind: state.kind, scroll: $("tv-grid").scrollTop, title: $("tv-title").textContent,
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
    state.items = k.items; state.token = k.token; state.query = k.query; state.kind = k.kind;
    head(k.title, k.sub, !k.back);
    $("tv-kinds").hidden = k.kinds;
    $("tv-grid").scrollTop = k.scroll;
  }
  function tool(text, fn) { var b = el("button", "chip", text); b.addEventListener("click", fn); $("tv-tools").appendChild(b); }

  function openTab(id) {
    if (id === "source") { openForm(true); return; }
    state.tab = id; stack = []; state.query = "";
    Store.set("tv_tab", id);
    markTab(id);
    if (isKind(id)) { openMine(id, false); return; }
    var name = TABS.filter(function (t) { return t[0] === id; })[0][2], token;
    head(name);
    if (id === "fav") { clear(); showLocal(favs(), "لا توجد قنوات مفضلة بعد.\nاضغط ☆ على أي قناة لتظهر هنا."); return; }
    if (id === "recent") { clear(); showLocal(Store.get("tv_recent", []), "القنوات التي تشاهدها ستظهر هنا."); return; }
    token = clear("جارِ تحميل القنوات…");
    loadFree().then(function (f) {
      if (token !== state.token) return;
      $("tv-sub").textContent = f[id].length + " قناة";
      showLocal(f[id], "لا توجد قنوات الآن.");
    }, function (e) { if (token === state.token) { say(e.message); tool("إعادة المحاولة", function () { openTab(id); }); } });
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
      clear("أضف حساب مزود القنوات لتشاهد قنواتك هنا.\nبيانات الدخول تبقى على هاتفك مشفّرة.");
      tool("＋ إضافة مصدر", function () { openForm(true); });
      return Promise.resolve();
    }
    var token = clear("جارِ التحميل… قد يستغرق ذلك دقيقة في المرة الأولى.");
    return ask("categories", { kind: kind, refresh: refresh }).then(function (r) {
      if (token !== state.token) return;
      say("");
      $("tv-sub").textContent = r.total + " " + noun(kind);
      r.items.forEach(function (f) { $("tv-grid").appendChild(folderCard(f)); });
    }, function (e) {
      if (token !== state.token) return;
      say(e.message);
      tool("إعادة المحاولة", function () { openMine(kind, true); });
    });
  }
  function openFolder(f) {
    var kind = state.kind;
    push();
    head(f.name, f.count + " " + noun(kind), true);
    var token = clear("جارِ التحميل…");
    function page(at) { return ask("channels", { kind: kind, cat: f.id, offset: at, limit: PAGE }); }
    page(0).then(function (r) {
      if (token !== state.token) return;
      say(r.items.length ? "" : "هذا القسم فارغ.");
      append(r.items, r.total, page);
    }, function (e) { if (token === state.token) say(e.message); });
  }

  function openSeries(c) {
    push();
    head(c.name, "", true);
    var token = clear("جارِ تحميل الحلقات…");
    ask("episodes", { id: c.id }).then(function (r) {
      if (token !== state.token) return;
      function show(n) {
        var s = r.seasons[n];
        $("tv-grid").textContent = ""; $("tv-grid").scrollTop = 0; state.items = [];
        Array.prototype.forEach.call($("tv-tools").children, function (b, i) { b.classList.toggle("on", i === n); });
        $("tv-sub").textContent = s.items.length + " حلقة";
        showLocal(s.items.map(function (e) {
          return { id: e.id, name: c.name + " · م" + s.season + " ح" + e.number, logo: e.logo || c.logo, vod: true, tags: e.title };
        }), "");
      }
      r.seasons.forEach(function (s, n) { tool("الموسم " + s.season, function () { show(n); }); });
      show(0);
    }, function (e) { if (token === state.token) say(e.message); });
  }

  var armed = 0;
  function removeSource() {
    if (Date.now() - armed > 3000) { armed = Date.now(); toast("اضغط مرة أخرى لحذف المصدر"); return; }
    armed = 0;
    ask("remove").then(function (s) {
      source = s;
      ["tv_favs", "tv_recent"].forEach(function (k) { Store.set(k, Store.get(k, []).filter(function (c) { return !isMine(c); })); });
      openForm(false); showAccount();
      openTab("live");
      toast("حُذف المصدر");
    }, function (e) { toast(e.message); });
  }

  /* Expiry date in words; days is negative once it has passed. */
  function expiry(seconds) {
    if (!seconds) return { text: "بلا تاريخ انتهاء", days: Infinity };
    var days = Math.ceil((seconds * 1000 - Date.now()) / 864e5), date = new Date(seconds * 1000).toLocaleDateString("ar-EG", { day: "numeric", month: "long", year: "numeric" });
    return { text: date + (days > 0 ? " · باقي " + days + " يوم" : " · انتهى"), days: days };
  }
  function showAccount() {
    var box = $("tv-account"), menu = document.querySelector('#tv-cats [data-tab="source"] .cat-note');
    box.hidden = menu.hidden = !source.has || source.type === "m3u";
    if (box.hidden) return;
    var e = expiry(source.expires), low = e.days <= 7;
    menu.textContent = (e.days === Infinity ? "" : "الاشتراك حتى ") + e.text;
    menu.classList.toggle("bad", low); box.classList.toggle("bad", low);
    box.textContent = "";
    [["انتهاء الاشتراك", e.text], ["حالة الحساب", source.status === "Active" ? "نشط" : source.status], ["الأجهزة المتصلة", source.max && source.max !== "0" ? (source.active || "0") + " من " + source.max : ""]].forEach(function (r) {
      if (!r[1]) return;
      var row = el("div");
      row.appendChild(el("span", "", r[0])); row.appendChild(el("b", "", r[1]));
      box.appendChild(row);
    });
  }
  /* The saved date shows at once; the provider's current answer replaces it. */
  function checkAccount() {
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
    msg.hidden = false; msg.classList.remove("bad"); msg.textContent = "جارِ التحقق من المزود…";
    ask("save", args).then(function (s) {
      saving = false; source = s;
      openForm(false); checkAccount();
      openTab("live");
      toast("حُفظ المصدر");
    }, function (e) { saving = false; msg.classList.add("bad"); msg.textContent = e.message; });
  }

  /* ---------- search: free lists and the user's own shelves ---------- */
  function search(text) {
    var words = text.trim().toLowerCase().split(/\s+/), q = text.trim(), found = {}, picked = false, failed = "";
    stack = []; state.query = q;
    markTab("");
    head("بحث: " + q, "", true);
    var token = clear("جارِ البحث…");
    function mine(kind, at) { return ask("channels", { kind: kind, q: q, offset: at, limit: PAGE }); }
    var free = loadFree().then(function (f) {
      return f.main.concat(f.more).filter(function (c) {
        var t = (c.name + " " + c.alt).toLowerCase();
        return words.every(function (w) { return t.indexOf(w) >= 0; });
      });
    }, function () { return []; });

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
      $("tv-sub").textContent = total + " نتيجة" + (kind === "live" && failed ? " · قنواتك: " + failed : "");
      say(total ? "" : "لا توجد نتائج لـ «" + q + "». جرّب الاسم بالإنجليزية.");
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
    $("mode-tv").classList.toggle("on", tv); $("mode-radio").classList.toggle("on", !tv);
    $("mode-tv").setAttribute("aria-pressed", String(tv)); $("mode-radio").setAttribute("aria-pressed", String(!tv));
    $("top-search").value = "";
    $("top-search").placeholder = tv ? "ابحث عن قناة…" : "ابحث عن محطة…";
    $("top-search").setAttribute("aria-label", tv ? "ابحث عن قناة" : "ابحث عن محطة");
    Store.set("tv_mode", tv);
    if (tv && !$("tv-grid").children.length) openTab(state.tab);
  }

  window.TvScreen = {
    active: function () { return state.on; },
    search: search,
    /* The Android back gesture. Returns false when there is nothing to go back from. */
    back: function () {
      if (!state.on) return false;
      if (!$("tv-form").hidden) { openForm(false); return true; }
      if (stack.length) { pop(); return true; }
      if (state.query) { openTab(state.tab); return true; }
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
  $("mode-switch").hidden = false;
  $("mode-radio").addEventListener("click", function () { setMode(false); });
  $("mode-tv").addEventListener("click", function () { setMode(true); });
  $("tv-back").addEventListener("click", function () { TvScreen.back(); });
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

  var saved = Store.get("tv_tab", "main");
  if (saved === "mine") saved = "live"; // the name in 3.0
  if (TABS.some(function (t) { return typeof t !== "string" && t[0] === saved; })) state.tab = saved;
  ask("status").then(function (s) { source = s; }, function () {}).then(function () { checkAccount(); if (Store.get("tv_mode", false)) setMode(true); });
})();
