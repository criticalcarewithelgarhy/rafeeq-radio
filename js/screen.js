/* رفيق · راديو — sleep timer display, screen-off mode, clock and text size.
   Exposes window.ScreenUI (window.Screen is a browser built-in). Depends on window.Player. */
(function () {
  "use strict";

  var $ = function (id) { return document.getElementById(id); };
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function hhmm(d) { return pad(d.getHours()) + ":" + pad(d.getMinutes()); }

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
      badge.hidden = true; btn.textContent = "مؤقت النوم"; btn.classList.remove("on"); sleepStep = 0;
      return;
    }
    btn.classList.add("on");
    function tick() {
      var mins = Math.ceil(Player.sleepRemaining() / 60e3);
      badge.hidden = false; badge.textContent = "⏾ " + mins + " د";
      btn.textContent = "مؤقت النوم · " + mins + " د";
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
      c.textContent = hhmm(new Date());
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
      $("clock").textContent = hhmm(d);
      if (minute !== lastMinute) { lastMinute = minute; onMinute(); }
    }
    clock(); setInterval(clock, 10000);
  }
  function applyTextSize(big) {
    document.documentElement.classList.toggle("big", big);
    $("btn-textsize").textContent = big ? "خط عادي" : "تكبير الخط";
  }

  window.ScreenUI = {
    cycleSleep: cycleSleep, updateSleep: updateSleep, screenOff: screenOff,
    startClock: startClock, applyTextSize: applyTextSize
  };
})();
