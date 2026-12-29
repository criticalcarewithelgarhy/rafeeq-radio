/* رفيق · راديو — sleep timer display, screen-off mode, clock and text size.
   Exposes window.ScreenUI (window.Screen is a browser built-in). Depends on window.Player and window.Store. */
(function () {
  "use strict";

  var $ = function (id) { return document.getElementById(id); };
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function hhmm(d) { return pad(d.getHours()) + ":" + pad(d.getMinutes()); }

  /* ---------- 12 or 24 hours ---------- */
  /* The listener's choice; until there is one, whatever the device uses. */
  function is12h() {
    var chosen = Store.get("clock12", null);
    if (chosen !== null) return chosen;
    try {
      if (window.RafeeqNative && RafeeqNative.clock24) return !RafeeqNative.clock24();
      return !!new Intl.DateTimeFormat(undefined, { hour: "numeric" }).resolvedOptions().hour12;
    } catch (e) { return false; }
  }
  /* "15:05" becomes "٣:٠٥ م" or "١٥:٠٥"; in English "3:05 PM" or "15:05". */
  function formatTime(time) {
    if (!is12h()) return Lang.digits(time);
    var p = time.split(":"), h = parseInt(p[0], 10);
    return Lang.digits((h % 12 || 12) + ":" + p[1]) + (h < 12 ? T(" ص", " AM") : T(" م", " PM"));
  }
  function showClock() {
    var twelve = is12h();
    $("clock").textContent = formatTime(hhmm(new Date()));
    ["12", "24"].forEach(function (n) {
      var b = $("clock-" + n), on = (n === "12") === twelve;
      if (b) { b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on)); }
    });
  }
  function setClock12(on) { Store.set("clock12", on); showClock(); }

  /* ---------- sleep timer ---------- */
  var SLEEP_STEPS = [0, 15, 30, 60, 90, 120, 180], sleepStep = 0, sleepTick;
  /* Moves to the next step and returns its minutes (0 = cancelled). */
  function cycleSleep() {
    sleepStep = (sleepStep + 1) % SLEEP_STEPS.length;
    var m = SLEEP_STEPS[sleepStep];
    Player.setSleep(m);
    return m;
  }
  function updateSleep(info) {
    var badge = $("sleep-badge"), btn = $("btn-sleep");
    clearInterval(sleepTick);
    if (!info.minutes) {
      badge.hidden = true; btn.textContent = T("مؤقت النوم", "Sleep timer"); btn.classList.remove("on"); sleepStep = 0;
      return;
    }
    btn.classList.add("on");
    function tick() {
      var mins = Lang.digits(Math.ceil(Player.sleepRemaining() / 60e3));
      badge.hidden = false; badge.textContent = "⏾ " + mins + T(" د", " min");
      btn.textContent = T("مؤقت النوم · ", "Sleep timer · ") + mins + T(" د", " min");
    }
    tick(); sleepTick = setInterval(tick, 15000);
  }

  /* ---------- screen off (protects OLED, keeps audio) ---------- */
  var soTimer;
  function screenOff(on) {
    $("screen-off").hidden = !on;
    clearInterval(soTimer);
    if (!on) return;
    function drift() {
      var c = $("so-clock");
      c.textContent = formatTime(hhmm(new Date()));
      c.style.top = (10 + Math.random() * 70) + "%";
      c.style.left = (10 + Math.random() * 70) + "%";
    }
    drift(); soTimer = setInterval(drift, 60000);
  }

  /* ---------- clock & text size ---------- */
  /* onMinute runs right away, then once each time the minute changes. */
  function startClock(onMinute) {
    var lastMinute = -1;
    function clock() {
      var d = new Date(), minute = d.getHours() * 60 + d.getMinutes();
      showClock();
      if (minute !== lastMinute) { lastMinute = minute; onMinute(); }
    }
    clock(); setInterval(clock, 10000);
  }
  var SCALES = [0.8, 0.9, 1, 1.1, 1.22, 1.35], scale = 1;
  function setTextScale(s) {
    scale = SCALES.indexOf(s) >= 0 ? s : 1;
    document.documentElement.style.setProperty("--scale", scale);
    $("btn-textsize").textContent = scale > 1 ? T("خط عادي", "Normal text") : T("تكبير الخط", "Bigger text"); // the TV's single button
    var pct = $("font-pct");
    if (pct) pct.textContent = Lang.digits(Math.round(scale * 100)) + T("٪", "%");
    return scale;
  }
  /* dir = -1 smaller, 1 bigger, 0 switches between normal and big. Returns the new scale. */
  function stepTextScale(dir) {
    if (!dir) return setTextScale(scale > 1 ? 1 : 1.22);
    var i = Math.max(0, Math.min(SCALES.length - 1, SCALES.indexOf(scale) + dir));
    return setTextScale(SCALES[i]);
  }

  window.ScreenUI = {
    cycleSleep: cycleSleep, updateSleep: updateSleep, screenOff: screenOff,
    is12h: is12h, setClock12: setClock12, formatTime: formatTime,
    startClock: startClock, setTextScale: setTextScale, stepTextScale: stepTextScale
  };
})();
