/* رفيق — Ramadan: the countdown to iftar and imsak, the times of an alarm before Fajr, and what the widget of the
   Android app shows. Depends on Store, Prayer, Alarm and ScreenUI. Exposes window.Ramadan.
   Mode: "auto" (by the Hijri date, with the listener's correction), "on" for another fast, or "off". */
(function () {
  "use strict";
  var native = window.RafeeqNative, FAR = 400, MOST = 120, WIDGET_DAYS = 90;

  function mode() { return Store.get("ramadan", "auto"); }
  function imsak() { return Store.get("imsak", 10); }
  function month(date) { var h = Prayer.hijriParts(date, Store.get("hijri_shift", 0)); return h ? h.month : 0; }
  /* Is this day a fast? (The night before belongs to it.) */
  function fasting(date) { var m = mode(); return m === "on" || m === "auto" && month(date) === 9; }

  /* "04:49" ten minutes earlier: "04:39" */
  function earlier(time, minutes) {
    var p = time.split(":"), n = (+p[0] * 60 + +p[1] - minutes + 1440) % 1440;
    return ("0" + Math.floor(n / 60)).slice(-2) + ":" + ("0" + n % 60).slice(-2);
  }

  /* [{ key, at, time in that city, fast }] of a day; imsak only before a fast. */
  function events(id, day) {
    var fast = fasting(Prayer.dateOf(id, day)), out = [];
    Prayer.moments(id, day).forEach(function (m) {
      if (fast && m.key === "fajr") out.push({ key: "imsak", at: m.at - imsak() * 60000, time: earlier(m.time, imsak()), fast: true });
      out.push({ key: m.key, at: m.at, time: m.time, fast: fast && m.key === "maghrib" });
    });
    return out;
  }

  window.Ramadan = {
    IMSAK: [0, 5, 10, 15, 20, 30],
    mode: mode,
    imsak: imsak,
    setMode: function (m) { Store.set("ramadan", m); this.sync(); },
    setImsak: function (n) { Store.set("imsak", n); this.sync(); },
    fasting: fasting,
    /* The imsak to show above a Fajr at this time, or "". */
    imsakFor: function (date, fajr) { return fasting(date) && imsak() ? earlier(fajr, imsak()) : ""; },

    /* What the faster waits for: { key: "imsak" or "maghrib", at, minutes }. null outside Ramadan, and in the daytime before its first night. */
    next: function (id) {
      if (!id || mode() === "off") return null;
      var now = Date.now(), e = events(id, 0).concat(events(id, 1)).filter(function (e) { return e.at > now && (e.key === "imsak" || e.key === "maghrib"); })[0];
      return e && e.fast ? { key: e.key, at: e.at, time: e.time, minutes: Math.ceil((e.at - now) / 60000) } : null;
    },

    /* The coming moments so many minutes before Fajr: in Ramadan only, or on the given days of the week (none = the next one). */
    beforeFajr: function (id, minutes, only, days) {
      var out = [], now = Date.now();
      for (var i = 0; id && i < (only ? FAR : MOST + 2) && out.length < MOST; i++) {
        var date = Prayer.dateOf(id, i);
        if (only ? !fasting(date) : days.length && days.indexOf(date.getDay()) < 0) continue;
        Prayer.moments(id, i).slice(0, 1).forEach(function (m) { if (m.key === "fajr" && m.at - minutes * 60000 > now) out.push(m.at - minutes * 60000); });
        if (!only && !days.length && out.length) break;
      }
      return out;
    },

    /* After every start and every change of city, date or mode: alarms before Fajr move with it, and the widget gets its times. */
    sync: function () {
      var id = Prayer.currentCityId();
      Alarm.refresh();
      if (!native || !native.setTimes) return;
      var list = [], dates = [];
      for (var i = 0; id && i < WIDGET_DAYS; i++) {
        dates.push(Prayer.hijri(Prayer.dateOf(id, i), Store.get("hijri_shift", 0)));
        events(id, i).forEach(function (e) { list.push([e.at, e.key, e.fast ? 1 : 0, ScreenUI.formatTime(e.time), i]); });
      }
      native.setTimes(JSON.stringify({ city: id ? Prayer.getCityName(id) : "", list: list, dates: dates }));
    },

    canWidget: !!(native && native.canAddWidget && native.canAddWidget()),
    addWidget: function () { native.addWidget(); }
  };
})();
