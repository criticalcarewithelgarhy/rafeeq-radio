/* رفيق · راديو — Alarms. Exposes window.Alarm. Depends on window.Store, window.Sources and window.ScreenUI.
   An alarm is { id, time: "07:00", days: [0…6] (0 = Sunday, empty = once), station: {…}, gentle: true = starts quietly }.
   One before Fajr also has { fajr: minutes before it, ramadan: true = only then, times: [its coming moments in ms] }; those are
   worked out again at every start, see Ramadan.sync().
   The station may be a sound from the phone's files, see picked().
   In the Android app the phone's own alarm clock rings (see Alarms.kt), even with the app closed.
   In a browser or on a TV this page has to be open, and check() rings. */
(function () {
  "use strict";
  var native = window.RafeeqNative && RafeeqNative.setAlarms ? RafeeqNative : null;
  var LATE_MS = 10 * 60000; // a page that was asleep still rings if it wakes within this time
  var checked = Date.now() - 60000;

  function read() {
    if (!native) return Store.get("alarms", null) || [];
    try { return JSON.parse(native.getAlarms() || "[]"); } catch (e) { return []; }
  }
  function write(list) {
    if (!native) { Store.set("alarms", list); return {}; }
    try { return JSON.parse(native.setAlarms(JSON.stringify(list))) || {}; } catch (e) { return {}; }
  }
  function at(alarm, day) {
    var p = alarm.time.split(":"), d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), d.getDate() + day, +p[0], +p[1]);
  }
  function rings(alarm, date) { return !alarm.days.length || alarm.days.indexOf(date.getDay()) >= 0; }
  /* The moments of an alarm before Fajr; its days say only whether it stays after ringing. */
  function timed(alarm) {
    if (!alarm.fajr) { delete alarm.times; return alarm; }
    alarm.times = Ramadan.beforeFajr(Prayer.currentCityId(), alarm.fajr, alarm.ramadan, alarm.days);
    var d = new Date(alarm.times[0] || 0);
    if (alarm.times.length) alarm.time = ("0" + d.getHours()).slice(-2) + ":" + ("0" + d.getMinutes()).slice(-2);
    return alarm;
  }
  function without(list, id) { return list.filter(function (a) { return a.id !== id; }); }

  window.Alarm = {
    native: !!native,
    MAX: 10,

    /* All alarms, the next one to ring first. */
    list: function () {
      var self = this;
      return read().sort(function (a, b) { return (self.next(a) || 1e15) - (self.next(b) || 1e15); });
    },
    get: function (id) { return read().filter(function (a) { return a.id === id; })[0] || null; },

    /* Adds the alarm, or replaces the one with the same id. Returns { silent: true } when the phone's alarm volume is at zero. */
    set: function (alarm) {
      alarm.id = alarm.id || "a" + Date.now().toString(36) + Math.floor(Math.random() * 1000);
      if (!native) checked = Date.now();
      return write(without(read(), alarm.id).concat(timed(alarm)));
    },
    /* Alarms before Fajr move with it. */
    refresh: function () {
      var list = read(), old = JSON.stringify(list.map(function (a) { return a.times; }));
      if (!list.some(function (a) { return a.fajr; })) return;
      list.forEach(function (a) { var last = a.times; timed(a); if (!a.times || !a.times.length && !a.ramadan) a.times = last; }); // without a city the last ones stay
      if (JSON.stringify(list.map(function (a) { return a.times; })) === old) return;
      if (native) native.refreshAlarms(JSON.stringify(list)); else write(list);
    },
    /* Sounds from the phone's files, in the Android app: { id, name, file, urls: [] }, used like a station. */
    canPick: !!(native && native.pickAlarm),
    pick: function () { native.pickAlarm(); },
    picked: function (file, name) {
      var sound = { id: file, name: name || T("ملف صوتي", "Sound file"), file: file, urls: [] };
      Store.set("alarm_sounds", [sound].concat(Store.get("alarm_sounds", null) || []));
      return sound;
    },
    sounds: function () {
      if (!this.canPick) return [];
      var there = [];
      try { there = JSON.parse(native.alarmSounds()); } catch (e) {}
      var list = (Store.get("alarm_sounds", null) || []).filter(function (s) { return there.indexOf(s.file) >= 0; });
      Store.set("alarm_sounds", list);
      return list;
    },
    once: function (a) { return !a.days.length && !a.ramadan; },
    cancel: function (id) { write(without(read(), id)); },

    /* When it rings next. */
    next: function (alarm) {
      if (alarm.fajr) { var t = (alarm.times || []).filter(function (t) { return t > Date.now(); })[0]; return t ? new Date(t) : null; }
      for (var i = 0; i < 8; i++) { var d = at(alarm, i); if (d > new Date() && rings(alarm, d)) return d; }
      return null;
    },

    /* Called every minute. Rings if the time has come since the last call. */
    check: function (playFn) {
      var from = checked, now = checked = Date.now();
      if (native) return;
      var list = read(), due = list.filter(function (a) {
        if (a.fajr) return (a.times || []).some(function (t) { return t > from && t <= now && now - t <= LATE_MS; });
        var t = at(a, 0).getTime();
        return t > from && t <= now && now - t <= LATE_MS && rings(a, new Date(t));
      });
      if (!due.length) return;
      write(list.filter(function (a) { return a.days.length || a.ramadan || due.indexOf(a) < 0; }));
      if (due[0].station) playFn(due[0].station, due[0].gentle);
    }
  };

  /* Older versions had one alarm. In the app it is already with the phone, see Alarms.kt. */
  var old = Store.get("alarm", null);
  if (old) {
    Store.set("alarm", null);
    if (old.time && old.enabled !== false) {
      if (!old.station) old = { time: old.time, station: old.stationId === "quran" ? (window.RAFEEQ_SEED || [])[0] : Store.lastStation() }; // before the repeat days existed
      write(read().concat({ id: "first", time: old.time, days: old.days || [], station: old.station })); // it may be due this very minute
    }
  }
})();
