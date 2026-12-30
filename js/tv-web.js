/* رفيق · تلفزيون — the website's side of js/tv.js: the free channels and a full-page video player.
   Exposes window.TvWeb with the same two calls as the Android app. Not in the app, and not on TVs. */
(function () {
  "use strict";
  if (window.RafeeqNative || document.documentElement.classList.contains("tv")) return;
  var CONNECT_MS = 15000, HIDE_MS = 4000;

  /* ---------- lists ---------- */
  function get(path) { return fetch("/api/" + path).then(function (r) { if (!r.ok) throw new Error("http_" + r.status); return r.json(); }); }
  function free() {
    return Promise.all([get("free/channels"), get("iptv-org?lang=ara")]).then(function (r) { return { main: r[0], more: r[1].channels }; },
      function () { throw new Error(T("تعذّر تحميل القنوات الآن. تأكد من الإنترنت.", "Could not load the channels. Check your internet connection.")); });
  }

  /* ---------- player ---------- */
  var box = null, ui = {}, video, hls = null, list = [], at = 0, link = 0, turn = 0, wait = null, hide = null, fixed = false, played = false;

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function button(into, text, label, fn) {
    var b = el("button", "tvp-btn", text);
    b.setAttribute("aria-label", label); b.title = label;
    b.addEventListener("click", function (e) { e.stopPropagation(); fn(); });
    into.appendChild(b);
    return b;
  }
  function build() {
    box = el("div", "tvp"); box.hidden = true;
    box.setAttribute("role", "dialog"); box.setAttribute("aria-modal", "true"); box.setAttribute("aria-label", T("مشغل التلفزيون", "TV player"));
    video = el("video"); video.playsInline = true; video.setAttribute("playsinline", "");
    var top = el("div", "tvp-bar tvp-top"), low = el("div", "tvp-bar tvp-low");
    button(top, "✕", T("إغلاق", "Close"), close);
    ui.name = top.appendChild(el("div", "tvp-name")); ui.name.dir = "auto";
    ui.msg = el("div", "tvp-msg"); ui.msg.setAttribute("role", "status");
    button(low, T("⏭", "⏮"), T("القناة السابقة", "Previous channel"), function () { step(-1); });
    ui.play = button(low, "⏸", T("إيقاف", "Pause"), toggle);
    button(low, T("⏮", "⏭"), T("القناة التالية", "Next channel"), function () { step(1); });
    ui.sound = button(low, "🔊", T("كتم الصوت", "Mute"), function () { video.muted = !video.muted; });
    button(low, "⤢", T("تكبير الصورة", "Zoom"), function () { video.classList.toggle("zoom"); });
    button(low, "", T("ملء الشاشة", "Full screen"), fullScreen).innerHTML = '<svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M2 7V2h5M13 2h5v5M18 13v5h-5M7 18H2v-5"/></svg>'; // many fonts lack the sign
    [video, ui.msg, top, low].forEach(function (n) { box.appendChild(n); });
    box.addEventListener("click", function () { if (box.classList.contains("quiet")) show(); else if (!video.paused) box.classList.add("quiet"); });
    box.addEventListener("mousemove", show);
    video.addEventListener("playing", function () { clearTimeout(wait); played = true; say(""); paint(); show(); });
    video.addEventListener("waiting", function () { if (played) say(T("جارِ التحميل…", "Loading…")); });
    video.addEventListener("pause", paint); video.addEventListener("play", paint); video.addEventListener("volumechange", paint);
    video.addEventListener("error", function () { if (!hls && video.getAttribute("src")) next(); });
    video.addEventListener("ended", function () { if (video.getAttribute("src") || hls) next(); });
    window.addEventListener("popstate", function () { if (!box.hidden) shut(); });
    document.getElementById("audio").addEventListener("play", function () { if (!box.hidden) close(); }); // the alarm, or the phone's play key
    window.addEventListener("keydown", key, true);
    document.body.appendChild(box);
  }
  function say(text, retry) {
    ui.msg.textContent = text; ui.msg.hidden = !text;
    if (!retry) return;
    var row = el("div");
    button(row, T("حاول مرة أخرى", "Try again"), T("حاول مرة أخرى", "Try again"), function () { start(at); });
    if (list.length > 1) button(row, T("القناة التالية", "Next channel"), T("القناة التالية", "Next channel"), function () { step(1); });
    ui.msg.appendChild(row);
  }
  function paint() {
    ui.play.textContent = video.paused ? "▶" : "⏸"; ui.play.setAttribute("aria-label", video.paused ? T("تشغيل", "Play") : T("إيقاف", "Pause"));
    ui.sound.textContent = video.muted ? "🔇" : "🔊"; ui.sound.setAttribute("aria-pressed", String(video.muted));
  }
  function show() {
    box.classList.remove("quiet");
    clearTimeout(hide);
    hide = setTimeout(function () { if (played && !video.paused && ui.msg.hidden) box.classList.add("quiet"); }, HIDE_MS);
  }

  function drop() {
    clearTimeout(wait);
    if (hls) { try { hls.destroy(); } catch (e) {} hls = null; }
    video.removeAttribute("src");
    try { video.load(); } catch (e) {}
  }
  function start(i) {
    at = i; link = 0;
    ui.name.textContent = list[at].name;
    if (navigator.mediaSession && window.MediaMetadata) try { navigator.mediaSession.metadata = new MediaMetadata({ title: list[at].name }); } catch (e) {}
    show(); open();
  }
  /* Tries the links of a channel in turn. */
  function open() {
    var my = ++turn, urls = (list[at].urls || []).filter(function (u) { return /^https:/.test(u); }), url = urls[link];
    drop(); played = fixed = false;
    if (!url) { say(T("هذه القناة لا تعمل الآن.", "This channel is not working right now."), true); show(); return; }
    say(T("جارِ الاتصال…", "Connecting…"));
    function live() { return my === turn && !box.hidden; }
    function play() {
      var p = video.play();
      if (p && p.catch) p.catch(function (e) {
        if (live() && e && e.name === "NotAllowedError") { clearTimeout(wait); say(T("اضغط ▶ للتشغيل", "Press ▶ to play")); paint(); }
      });
    }
    wait = setTimeout(function () { if (live()) next(); }, CONNECT_MS);
    Player.hls().catch(function () { return null; }).then(function (Hls) {
      if (!live()) return;
      if (!Hls || !Hls.isSupported()) { video.src = url; play(); return; } // Safari plays these itself
      hls = new Hls({ capLevelToPlayerSize: true });
      hls.on(Hls.Events.MANIFEST_PARSED, function () { if (live()) play(); });
      hls.on(Hls.Events.ERROR, function (_, d) {
        if (!d.fatal || !live()) return;
        if (d.type === Hls.ErrorTypes.MEDIA_ERROR && !fixed) { fixed = true; hls.recoverMediaError(); } else next();
      });
      hls.loadSource(url);
      hls.attachMedia(video);
    });
  }
  function next() { link++; open(); }
  function step(by) { if (list.length > 1) start((at + by + list.length) % list.length); }
  function toggle() {
    if (!video.paused) video.pause();
    else if (played || !ui.msg.querySelector("button")) { if (played) open(); else video.play().catch(function () {}); } // live: go to now, not to where it stopped
    else start(at);
  }
  function fullScreen() {
    if (document.fullscreenElement) { document.exitFullscreen(); return; }
    if (box.requestFullscreen) box.requestFullscreen().then(function () { return screen.orientation.lock("landscape"); }).catch(function () {});
    else if (video.webkitEnterFullscreen) video.webkitEnterFullscreen(); // iPhone
  }
  function shut() {
    turn++;
    drop();
    if (document.fullscreenElement) document.exitFullscreen().catch(function () {});
    clearTimeout(hide);
    box.hidden = true;
    document.body.classList.remove("tvp-open");
  }
  /* Opening adds a step to the browser's history, so that its back button closes the player. */
  function close() {
    if (box.hidden) return;
    shut();
    if (history.state && history.state.tv) history.back();
  }
  function key(e) {
    if (box.hidden) return;
    var k = e.key;
    if (k === "Tab" || (k === "Enter" || k === " ") && document.activeElement && box.contains(document.activeElement) && document.activeElement.tagName === "BUTTON") { e.stopImmediatePropagation(); show(); return; }
    e.stopImmediatePropagation();
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (k === "Escape" || k === "Backspace") close();
    else if (k === " " || k === "Enter" || k === "k") toggle();
    else if (k === "ArrowUp" || k === "PageUp") step(-1);
    else if (k === "ArrowDown" || k === "PageDown") step(1);
    else if (k === "f") fullScreen();
    else if (k === "m") video.muted = !video.muted;
    else return;
    e.preventDefault(); show();
  }

  window.TvWeb = {
    tv: function (id, action) {
      (action === "free" ? free() : Promise.resolve({ has: false })).then(function (d) { RafeeqTvReply(id, true, d); }, function (e) { RafeeqTvReply(id, false, e.message); });
    },
    playTv: function (json, i) {
      if (!box) build();
      list = JSON.parse(json);
      if (Player.isPlaying()) Player.pause();
      if (box.hidden) { box.hidden = false; document.body.classList.add("tvp-open"); history.pushState({ tv: 1 }, ""); }
      start(i);
    }
  };
})();
