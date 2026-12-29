/* رفيق · تلفزيون — Android app only: TV channel lists, favorites, search and the private source form.
   Playback is a native full-screen player and all lists come through window.RafeeqNative, so
   provider addresses and logins never reach this page. Does nothing in a browser or on TV. */
(function () {
  "use strict";
  var native = window.RafeeqNative;
  if (!native || !native.tv) return;

  var $ = function (id) { return document.getElementById(id); };
  var PAGE = 60, RECENT_MAX = 30;
  /* id, short name on the tab (all five must fit a 360px phone), full title */
  var TABS = [["mine", "قنواتي", "قنواتي"], ["main", "مجانية", "قنوات مجانية"], ["more", "عربية", "قنوات عربية"],
              ["fav", "★", "المفضلة"], ["recent", "الأخيرة", "شاهدتها مؤخراً"]];
  /* items: what is on screen. next: loads the following page, or null. folder: the open group of "mine". */
  var state = { on: false, tab: "main", items: [], next: null, folder: null, folderScroll: 0, query: "", token: 0 };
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
  function slim(c) { return { id: c.id, name: c.name, logo: c.logo || "", urls: c.urls }; }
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
  function isMine(c) { return /^(xt|m3)-/.test(c.id); }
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
    var b = el("div", "st" + (c.dead ? " broken" : ""));
    b.setAttribute("role", "button"); b.tabIndex = 0; b.dataset.tv = c.id;
    var logo = el("span", "logo"), meta = el("span", "meta"), nm = el("div", "name", c.name), tg = el("div", "tags", c.tags || "");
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
      if (state.tab === "fav" && !state.query) openTab("fav");
    });
    b.appendChild(logo); b.appendChild(meta); b.appendChild(star);
    b.addEventListener("click", function () { play(c); });
    return b;
  }

  function folderCard(f) {
    var b = el("button", "st folder"), logo = el("span", "logo", "▦"), meta = el("span", "meta"), nm = el("div", "name", f.name);
    nm.dir = "auto";
    logo.style.background = "var(--bg-2)"; logo.style.color = "var(--gold)";
    meta.appendChild(nm); meta.appendChild(el("div", "tags", f.count + " قناة"));
    b.appendChild(logo); b.appendChild(meta);
    b.addEventListener("click", function () { state.folderScroll = $("tv-grid").scrollTop; openFolder(f); });
    return b;
  }

  function say(text) { $("tv-empty").textContent = text || ""; $("tv-empty").hidden = !text; }

  function head(title, sub, back) {
    $("tv-title").textContent = title; $("tv-sub").textContent = sub || ""; $("tv-back").hidden = !back;
  }
  function clear(text) {
    var g = $("tv-grid");
    g.textContent = ""; g.scrollTop = 0;
    state.items = []; state.next = null;
    $("tv-tools").textContent = "";
    say(text);
    return ++state.token;
  }
  /* Adds a page of cards. more(offset) returns a promise of { items, total }. */
  function append(items, total, more) {
    var g = $("tv-grid"), old = g.querySelector(".more");
    if (old) g.removeChild(old);
    state.items = state.items.concat(items);
    items.forEach(function (c) { g.appendChild(card(c)); });
    state.next = null;
    if (state.items.length >= total || !items.length) return;
    var b = el("button", "st more"), meta = el("span", "meta"), nm = el("div", "name", "تحميل المزيد"), token = state.token;
    b.appendChild(el("span", "more-ico", "+")); meta.appendChild(nm);
    meta.appendChild(el("div", "tags", (total - state.items.length) + " قناة أخرى"));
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
  function tool(text, fn) { var b = el("button", "chip", text); b.addEventListener("click", fn); $("tv-tools").appendChild(b); }

  function openTab(id) {
    state.tab = id; state.folder = null; state.query = "";
    Store.set("tv_tab", id);
    Array.prototype.forEach.call($("tv-tabs").children, function (b) { b.classList.toggle("on", b.dataset.tab === id); });
    var name = TABS.filter(function (t) { return t[0] === id; })[0][2], token;
    head(name);
    if (id === "fav") { clear(); showLocal(favs(), "لا توجد قنوات مفضلة بعد.\nاضغط ☆ على أي قناة لتظهر هنا."); return; }
    if (id === "recent") { clear(); showLocal(Store.get("tv_recent", []), "القنوات التي تشاهدها ستظهر هنا."); return; }
    if (id === "mine") { openMine(false); return; }
    token = clear("جارِ تحميل القنوات…");
    loadFree().then(function (f) {
      if (token !== state.token) return;
      $("tv-sub").textContent = f[id].length + " قناة";
      showLocal(f[id], "لا توجد قنوات الآن.");
    }, function (e) { if (token === state.token) { say(e.message); tool("إعادة المحاولة", function () { openTab(id); }); } });
  }

  /* ---------- the user's own provider ---------- */
  function openMine(refresh) {
    state.folder = null; state.query = "";
    head("قنواتي", source.has ? source.host : "");
    if (!source.has) {
      clear("أضف حساب مزود القنوات لتشاهد قنواتك هنا.\nبيانات الدخول تبقى على هاتفك مشفّرة.");
      tool("＋ إضافة مصدر", function () { openForm(true); });
      return Promise.resolve();
    }
    var token = clear("جارِ تحميل قنواتك… قد يستغرق ذلك دقيقة في المرة الأولى.");
    tool("تحديث القائمة", function () { openMine(true); });
    tool("تغيير المصدر", function () { openForm(true); });
    tool("حذف المصدر", removeSource);
    return ask("categories", { refresh: refresh }).then(function (r) {
      if (token !== state.token) return;
      say("");
      var end = source.expires ? " · الاشتراك حتى " + new Date(source.expires * 1000).toLocaleDateString("ar-EG") : "";
      $("tv-sub").textContent = r.total + " قناة" + end;
      r.items.forEach(function (f) { $("tv-grid").appendChild(folderCard(f)); });
    }, function (e) { if (token === state.token) say(e.message); });
  }
  function openFolder(f) {
    state.folder = f;
    head(f.name, f.count + " قناة", true);
    nativeList({ cat: f.id }, "لا توجد قنوات في هذا القسم.");
  }
  function nativeList(args, empty) {
    var token = clear("جارِ التحميل…");
    function page(at) {
      return ask("channels", { cat: args.cat, q: args.q, offset: at, limit: PAGE });
    }
    return page(0).then(function (r) {
      if (token !== state.token) return;
      say(r.items.length ? "" : empty);
      append(r.items, r.total, page);
    }, function (e) { if (token === state.token) say(e.message); });
  }

  var armed = 0;
  function removeSource() {
    if (Date.now() - armed > 3000) { armed = Date.now(); toast("اضغط مرة أخرى لحذف المصدر"); return; }
    armed = 0;
    ask("remove").then(function (s) {
      source = s;
      ["tv_favs", "tv_recent"].forEach(function (k) { Store.set(k, Store.get(k, []).filter(function (c) { return !isMine(c); })); });
      openTab("mine");
      toast("حُذف المصدر");
    }, function (e) { toast(e.message); });
  }

  function kind() { return $("tv-kind-m3u").classList.contains("on") ? "m3u" : "xtream"; }
  function setKind(k) {
    $("tv-kind-xtream").classList.toggle("on", k === "xtream"); $("tv-kind-m3u").classList.toggle("on", k === "m3u");
    $("tv-f-xtream").hidden = k !== "xtream"; $("tv-f-m3u").hidden = k !== "m3u";
  }
  function openForm(open) {
    $("tv-form").hidden = !open;
    $("tv-form-msg").hidden = true;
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
      openForm(false);
      openTab("mine");
      toast("حُفظ المصدر");
    }, function (e) { saving = false; msg.classList.add("bad"); msg.textContent = e.message; });
  }

  /* ---------- search: free lists and the user's channels together ---------- */
  function search(text) {
    var words = text.trim().toLowerCase().split(/\s+/);
    state.query = text.trim(); state.folder = null;
    Array.prototype.forEach.call($("tv-tabs").children, function (b) { b.classList.remove("on"); });
    head("بحث: " + state.query, "", true);
    var token = clear("جارِ البحث…");
    var local = loadFree().then(function (f) {
      return f.main.concat(f.more).filter(function (c) {
        var t = (c.name + " " + c.alt).toLowerCase();
        return words.every(function (w) { return t.indexOf(w) >= 0; });
      });
    }, function () { return []; });
    var failed = "";
    function mine(at) { return ask("channels", { q: state.query, offset: at, limit: PAGE }); }
    var own = source.has ? mine(0).catch(function (e) { failed = e.message; return { items: [], total: 0 }; }) : Promise.resolve({ items: [], total: 0 });
    Promise.all([local, own]).then(function (r) {
      if (token !== state.token) return;
      var skip = r[0].length, total = r[1].total + skip;
      $("tv-sub").textContent = total + " نتيجة" + (failed ? " · قنواتك: " + failed : "");
      say(total ? "" : "لا توجد نتائج لـ «" + state.query + "». جرّب الاسم بالإنجليزية.");
      append(r[1].items.concat(r[0]), total, function (at) {
        return mine(at - skip).then(function (m) { return { items: m.items, total: m.total + skip }; });
      });
    });
  }

  /* ---------- playing ---------- */
  function play(c) {
    var list = state.items.map(current), at = 0;
    state.items.forEach(function (x, i) { if (x.id === c.id) at = i; });
    addRecent(current(c));
    native.playTv(JSON.stringify(list.map(function (x) { return { id: x.id, name: x.name, urls: isMine(x) ? undefined : x.urls }; })), at);
  }

  /* ---------- switching between radio and TV ---------- */
  function setMode(tv) {
    state.on = tv;
    document.body.classList.toggle("tv-mode", tv);
    $("tv-view").hidden = !tv;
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
      if (state.folder) { var at = state.folderScroll; openMine(false).then(function () { $("tv-grid").scrollTop = at; }); return true; }
      if (state.query) { openTab(state.tab); return true; }
      return false;
    }
  };

  /* ---------- start ---------- */
  TABS.forEach(function (t) {
    var b = el("button", "chip", t[1]);
    b.dataset.tab = t[0]; b.setAttribute("aria-label", t[2]);
    b.addEventListener("click", function () { openTab(t[0]); });
    $("tv-tabs").appendChild(b);
  });
  $("mode-switch").hidden = false;
  $("mode-radio").addEventListener("click", function () { setMode(false); });
  $("mode-tv").addEventListener("click", function () { setMode(true); });
  $("tv-back").addEventListener("click", function () { TvScreen.back(); });
  $("tv-kind-xtream").addEventListener("click", function () { setKind("xtream"); });
  $("tv-kind-m3u").addEventListener("click", function () { setKind("m3u"); });
  $("tv-save").addEventListener("click", saveForm);
  $("tv-cancel").addEventListener("click", function () { openForm(false); });

  var saved = Store.get("tv_tab", "main");
  if (TABS.some(function (t) { return t[0] === saved; })) state.tab = saved;
  ask("status").then(function (s) { source = s; }, function () {}).then(function () { if (Store.get("tv_mode", false)) setMode(true); });
})();
