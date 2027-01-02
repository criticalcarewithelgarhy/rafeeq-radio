/* رفيق · راديو — headlines and football. The files are made by server/feeds.py; stories open on
   the publisher's own site. Exposes window.FeedView. Depends on window.Store and window.ScreenUI. */
(function () {
  "use strict";

  var BASE = (window.RafeeqNative ? "https://rafeeq.elgarhy.uk/" : "") + "feeds/";
  var SECTIONS = [["top", T("أهم الأخبار", "Top stories")], ["mideast", T("الشرق الأوسط", "Middle East")], ["business", T("اقتصاد", "Business")],
                  ["science", T("علوم وصحة وتقنية", "Science, health & tech")], ["sport", T("رياضة", "Sport")]];
  /* For the menu, which is there before the file is. The same list as in server/feeds.py. */
  var LEAGUES = [["4829", T("الدوري المصري", "Egyptian League")], ["4480", T("دوري أبطال أوروبا", "Champions League")], ["4328", T("الدوري الإنجليزي", "Premier League")],
                 ["4335", T("الدوري الإسباني", "La Liga")], ["4332", T("الدوري الإيطالي", "Serie A")], ["4331", T("الدوري الألماني", "Bundesliga")], ["4334", T("الدوري الفرنسي", "Ligue 1")]];
  /* The league of the listener's own country comes first. */
  var HOME = { EG: "4829", GB: "4328", ES: "4335", IT: "4332", DE: "4331", FR: "4334" };
  function homeFirst(list, id) { var mine = HOME[Prayer.country()]; return list.slice().sort(function (a, b) { return (id(b) === mine) - (id(a) === mine); }); }
  var ICONS = { top: "▤", mideast: "◍", business: "▲", science: "✦", sport: "◆" };
  var KEEP_MS = 5 * 60e3;
  var box = document.getElementById("feed-view"), files = {}, kind = "", openCat = null, token = 0;

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  /* An older copy is shown when the server cannot be reached. */
  function load(name) {
    var f = files[name];
    if (f && Date.now() - f.at < KEEP_MS) return Promise.resolve(f.data);
    return fetch(BASE + name, { cache: "no-cache" }).then(function (r) {
      if (!r.ok) throw new Error("http_" + r.status);
      return r.json();
    }).then(function (d) { files[name] = { at: Date.now(), data: d }; return d; },
            function (e) { if (f) return f.data; throw e; });
  }

  function ago(t) {
    var m = Math.max(0, Math.round(Date.now() / 60e3 - t / 60));
    if (m < 1) return T("الآن", "Just now");
    if (m < 60) return T("منذ " + Lang.digits(m) + " د", m + " min ago");
    if (m < 1440) return T("منذ " + Lang.digits(Math.floor(m / 60)) + " س", Math.floor(m / 60) + " h ago");
    return dayName(new Date(t * 1000));
  }

  var DAYS = T(["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"], ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]);
  var MONTHS = T(["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"],
                 ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]);
  function dayName(d) {
    var a = new Date(d.getFullYear(), d.getMonth(), d.getDate()), n = new Date();
    var away = Math.round((a - new Date(n.getFullYear(), n.getMonth(), n.getDate())) / 86400e3);
    if (away === 0) return T("اليوم", "Today");
    if (away === 1) return T("غداً", "Tomorrow");
    if (away === -1) return T("أمس", "Yesterday");
    return DAYS[d.getDay()] + " " + Lang.digits(d.getDate()) + " " + MONTHS[d.getMonth()];
  }

  /* ---------- frame: a strip of choices and a list ---------- */
  function tabs(items, chosen, pick, inMenu) { // inMenu: a wide screen shows the same choices in its side menu
    var strip = el("div", "feed-tabs" + (inMenu ? " in-menu" : ""));
    items.forEach(function (i) {
      var on = i[0] === chosen, b = el("button", "chip focusable" + (on ? " on" : ""), i[1]);
      b.dataset.tab = i[0];
      b.setAttribute("aria-pressed", String(on));
      b.addEventListener("click", function () { pick(i[0]); });
      strip.appendChild(b);
      if (on) setTimeout(function () { try { b.scrollIntoView({ block: "nearest", inline: "center" }); } catch (e) {} }, 0);
    });
    return strip;
  }
  /* The name of what is open: above the list (on a phone the strip shows it instead), and marked in the menu. */
  function title(id, text, part) {
    document.getElementById("list-title").textContent = text;
    document.getElementById("list-sub").textContent = part;
    Array.prototype.forEach.call(document.querySelectorAll("#feed-cats .cat"), function (b) { b.classList.toggle("active", b.dataset.feed === id); });
  }
  function radioButton(text, cat) {
    var b = el("button", "feed-radio focusable", text);
    b.addEventListener("click", function () { openCat(cat); });
    return b;
  }
  function message(text, retry) {
    var m = el("div", "feed-msg", text);
    m.setAttribute("role", "status");
    if (retry) {
      var b = el("button", "chip focusable", T("حاول مرة أخرى", "Try again"));
      b.addEventListener("click", retry);
      m.appendChild(el("br")); m.appendChild(b);
    }
    return m;
  }
  function fill(parts) {
    box.textContent = "";
    parts.forEach(function (p) { if (p) box.appendChild(p); });
  }

  /* Loads a file and draws it, unless another section was opened meanwhile. */
  function draw(name, render) {
    var my = ++token;
    if (!files[name]) fill([message(T("جارِ التحميل…", "Loading…"))]);
    load(name).then(function (d) { if (my === token) render(d); }, function () {
      if (my === token) fill([message(T("تعذّر التحميل الآن. تأكد من الإنترنت.", "Could not load this. Check your internet connection."), function () { draw(name, render); })]);
    });
  }

  /* ---------- search: every section, every league ---------- */
  var query = "";
  function finds(text) { var t = Lang.plain(text); return Lang.plain(query).split(/\s+/).every(function (w) { return t.indexOf(w) >= 0; }); }
  function results(list, n) {
    if (!n) list.appendChild(message(T("لا توجد نتائج لـ «" + query + "».", "No results for “" + query + "”.")));
    fill([list]); list.scrollTop = 0;
  }

  /* ---------- headlines ---------- */
  function headlines(d) {
    var all = {};
    [d.sections, d.local || {}].forEach(function (g) { Object.keys(g).forEach(function (k) { g[k].forEach(function (i) { all[i.u] = 1; }); }); });
    RadioMode.count("headlines", Lang.count(Object.keys(all).length, "خبر", "story", "stories"));
    var chosen = Store.get("news_tab", "top"), list = el("div", "feed-list"), seen = {};
    if (query) {
      title("", T("بحث: ", "Search: ") + query, "");
      var found = [];
      [d.local || {}, d.sections].forEach(function (g) { Object.keys(g).forEach(function (k) { found = found.concat(g[k].filter(function (i) { return finds(i.h + " " + i.s); })); }); });
      found.sort(function (a, b) { return b.t - a.t; }).forEach(story);
      results(list, found.length);
      return;
    }
    if (!d.sections[chosen]) chosen = "top";
    title(chosen, SECTIONS.filter(function (s) { return s[0] === chosen; })[0][1], T("آخر الأخبار", "Headlines"));
    list.appendChild(chosen === "sport" ? radioButton(T("▶ استمع إلى إذاعات الرياضة", "▶ Listen to sports radio"), "sport")
                                        : radioButton(T("▶ استمع إلى إذاعات الأخبار", "▶ Listen to news radio"), "news"));
    /* The visitor's own country comes first. */
    var cc = chosen === "top" ? Prayer.country() : "", local = d.local && d.local[cc] || [];
    if (local.length) {
      list.appendChild(el("div", "feed-day", T("أخبار " + (window.RAFEEQ_COUNTRIES_AR || {})[cc], "News: " + (window.RAFEEQ_COUNTRIES_EN || {})[cc])));
      local.forEach(story);
      list.appendChild(el("div", "feed-day", T("أهم الأخبار", "Top stories")));
    }
    d.sections[chosen].forEach(story);
    function story(i) {
      if (!/^https?:\/\//.test(i.u) || seen[i.u] || seen[i.h]) return; // some publishers send a story twice
      seen[i.u] = seen[i.h] = 1;
      var a = el("a", "feed-item focusable");
      a.href = i.u; a.target = "_blank"; a.rel = "noopener noreferrer";
      var h = el("b", "", i.h); h.dir = "auto";
      a.appendChild(h);
      a.appendChild(el("span", "", Lang.digits(i.s) + " · " + ago(i.t)));
      list.appendChild(a);
    }
    if (!d.sections[chosen].length) list.appendChild(message(T("لا توجد أخبار الآن.", "No stories right now.")));
    list.appendChild(el("p", "feed-note", T("العناوين من مواقع ناشريها، وتُفتح القصة في موقع الناشر.", "Headlines come from their publishers. Stories open on the publisher’s site.")));
    fill([tabs(SECTIONS, chosen, function (t) { Store.set("news_tab", t); headlines(d); }, true), list]);
  }

  /* ---------- football ---------- */
  function side(tag, cls, team, name, logo) {
    var n = el(tag, cls), box = el("span", "crest");
    if (logo(team)) {
      var i = el("img");
      i.alt = ""; i.loading = "lazy";
      i.addEventListener("error", function () { box.textContent = ""; });
      i.src = logo(team);
      box.appendChild(i);
    }
    n.appendChild(box); n.appendChild(el("span", "", name(team)));
    return n;
  }
  function matches(league, name, logo, list) {
    var last = "", target = null, now = Date.now() / 1000;
    league.matches.forEach(function (m) {
      var when = new Date(m.t * 1000), day = dayName(when);
      if (day !== last) {
        var head = el("div", "feed-day", day);
        if (!target && m.t > now - 12 * 3600) target = head;
        list.appendChild(head); last = day;
      }
      var row = el("div", "match"), mid = el("span", "mid");
      var time = ScreenUI.formatTime(("0" + when.getHours()).slice(-2) + ":" + ("0" + when.getMinutes()).slice(-2));
      if (m.st === "ft") { mid.textContent = Lang.digits(m.hs) + " - " + Lang.digits(m.as); mid.appendChild(el("small", "", T("انتهت", "Full time"))); }
      else if (m.st === "off") mid.textContent = T("مؤجلة", "Postponed");
      else { mid.textContent = time; if (m.t < now) mid.appendChild(el("small", "", T("بانتظار النتيجة", "Result to come"))); }
      row.appendChild(side("span", "team", m.h, name, logo)); row.appendChild(mid); row.appendChild(side("span", "team", m.a, name, logo));
      list.appendChild(row);
    });
    if (!last) list.appendChild(message(T("لا توجد مباريات قريبة.", "No matches around this date.")));
    return target;
  }
  function standings(rows, name, logo) { // rows: [team with its numbers, place from 0]
    var t = el("table", "standings"), head = el("tr");
    function cell(row, tag, cls, text) { row.appendChild(el(tag, cls, text)); }
    [["", "#"], ["side", T("الفريق", "Team")], ["", T("لعب", "P")], ["wide", T("فاز", "W")], ["wide", T("تعادل", "D")], ["wide", T("خسر", "L")],
     ["", T("فارق", "GD")], ["pts", T("نقاط", "Pts")]].forEach(function (c) { cell(head, "th", c[0], c[1]); });
    t.appendChild(head);
    rows.forEach(function (x) {
      var r = x[0], i = x[1], row = el("tr"), gd = r[5] - r[6];
      cell(row, "td", "", Lang.digits(i + 1)); row.appendChild(side("td", "side", r[0], name, logo)); cell(row, "td", "", Lang.digits(r[1]));
      [2, 3, 4].forEach(function (k) { cell(row, "td", "wide", Lang.digits(r[k])); });
      cell(row, "td", "", (gd > 0 ? "+" : gd < 0 ? "−" : "") + Lang.digits(Math.abs(gd))); row.lastChild.dir = "ltr"; cell(row, "td", "pts", Lang.digits(r[7]));
      t.appendChild(row);
    });
    return t;
  }
  function football(d) {
    d.leagues = homeFirst(d.leagues, function (l) { return l.id; });
    RadioMode.count("football", Lang.count(d.leagues.length, "بطولات", "competition"));
    var id = Store.get("fb_league", ""), view = Store.get("fb_view", "matches"), list = el("div", "feed-list"), target = null;
    var league = d.leagues.filter(function (l) { return l.id === id; })[0] || d.leagues[0];
    function name(team) { return Lang.en ? team : d.ar[team] || team; }
    function logo(team) { var f = d.logo && d.logo[team]; return /^[\w-]+\.png$/.test(f || "") ? BASE + "logos/" + f : ""; }
    if (query) {
      title("", T("بحث: ", "Search: ") + query, "");
      var n = 0, hit = function (team) { return finds(team + " " + (d.ar[team] || "")); };
      d.leagues.forEach(function (l) {
        var games = l.matches.filter(function (m) { return hit(m.h) || hit(m.a); }), rows = l.table.map(function (r, i) { return [r, i]; }).filter(function (r) { return hit(r[0][0]); });
        if (!games.length && !rows.length) return;
        n++;
        list.appendChild(el("h2", "feed-league", T(l.ar, l.en)));
        if (rows.length) list.appendChild(standings(rows, name, logo));
        if (games.length) matches({ matches: games }, name, logo, list);
      });
      results(list, n);
      return;
    }
    title(league.id, T(league.ar, league.en), T("كرة القدم", "Football"));
    if (view === "table" && league.table.length) {
      list.appendChild(standings(league.table.map(function (r, i) { return [r, i]; }), name, logo));
      list.appendChild(el("p", "feed-note", T("الترتيب محسوب من النتائج: النقاط ثم فارق الأهداف. قد يختلف قليلاً عن الترتيب الرسمي عند التساوي.", "Worked out from the results: points, then goal difference. Teams level on points may be ordered differently in the official table.")));
    } else {
      list.appendChild(radioButton(T("▶ استمع إلى إذاعات الرياضة", "▶ Listen to sports radio"), "sport"));
      target = matches(league, name, logo, list);
    }
    var note = el("p", "feed-note", T("النتائج ليست مباشرة وقد تتأخر · البيانات من ", "Scores are not live and may be late · Data: ")), link = el("a", "", "TheSportsDB");
    link.href = "https://www.thesportsdb.com/"; link.target = "_blank"; link.rel = "noopener noreferrer";
    note.appendChild(link);
    list.appendChild(note);
    fill([tabs(d.leagues.map(function (l) { return [l.id, T(l.ar, l.en)]; }), league.id, function (t) { Store.set("fb_league", t); football(d); }, true),
          tabs([["matches", T("المباريات", "Matches")], ["table", T("الترتيب", "Table")]], view, function (t) { Store.set("fb_view", t); football(d); }), list]);
    if (target) list.scrollTop = target.offsetTop - list.offsetTop; // start at today, results are above
  }

  window.FeedView = {
    /* The side menus: news sections and leagues. */
    menu: function (into, open) {
      function part(items, key, what) {
        var box = into.appendChild(el("div"));
        box.dataset.part = what; box.hidden = true;
        items.forEach(function (i) {
          var b = el("button", "cat"), ico = el("span", "ico", ICONS[i[0]] || "⚽︎");
          ico.setAttribute("aria-hidden", "true");
          b.dataset.feed = i[0];
          b.appendChild(ico); b.appendChild(el("span", "", i[1]));
          b.addEventListener("click", function () { Store.set(key, i[0]); open(what); });
          box.appendChild(b);
        });
      }
      part(SECTIONS, "news_tab", "headlines");
      part(homeFirst(LEAGUES, function (l) { return l[0]; }), "fb_league", "football");
    },
    show: function (what, open) {
      kind = what; openCat = open; query = "";
      box.hidden = false;
      document.querySelector(".content").classList.add("feed-on");
      this.redraw();
    },
    redraw: function () {
      if (kind === "football") draw("football.json", football);
      else draw(T("news-ar.json", "news-en.json"), headlines);
    },
    /* Shows what matches the text, or everything again when it is empty. */
    filter: function (text) {
      text = text.trim();
      if (box.hidden || text === query) return;
      query = text;
      this.redraw();
    },
    hide: function () {
      token++;
      box.hidden = true;
      document.querySelector(".content").classList.remove("feed-on");
    }
  };
})();
