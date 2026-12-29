/* رفيق · راديو — Alarm. Exposes window.Alarm. Depends on window.Store, window.Sources and window.ScreenUI.
   An alarm is { time: "07:00", days: [0…6] (0 = Sunday, empty = once), station: {…} }.
   In the Android app the phone's own alarm clock rings (see Alarms.kt), even with the app closed.
   In a browser or on a TV this page has to be open, and check() rings. */
(function () {
  "use strict";
  var native = window.RafeeqNative && RafeeqNative.setAlarm ? RafeeqNative : null;
  var LATE_MS = 10 * 60000; // a page that was asleep still rings if it wakes within this time
  var checked = Date.now() - 60000;

  function saved() {
    var a = Store.get("alarm", null);
    if (!a || !a.time || a.enabled === false) return null;
    if (!a.station) { // saved before the repeat days existed
      a = { time: a.time, days: [], station: a.stationId === "quran" ? (window.RAFEEQ_SEED || [])[0] : Store.lastStation() };
    }
    return a;
  }
  function at(alarm, day) {
    var p = alarm.time.split(":"), d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), d.getDate() + day, +p[0], +p[1]);
  }
  function rings(alarm, date) { return !alarm.days.length || alarm.days.indexOf(date.getDay()) >= 0; }

  window.Alarm = {
    native: !!native,

    get: function () {
      if (!native) return saved();
      try { return JSON.parse(native.getAlarm() || "null"); } catch (e) { return null; }
    },

    /* Returns { silent: true } when the phone's alarm volume is at zero. */
    set: function (alarm) {
      if (native) { try { return JSON.parse(native.setAlarm(JSON.stringify(alarm))); } catch (e) { return {}; } }
      Store.set("alarm", alarm);
      checked = Date.now();
      return {};
    },

    cancel: function () {
      if (native) native.cancelAlarm();
      Store.set("alarm", null);
    },

    /* When it rings next. */
    next: function (alarm) {
      for (var i = 0; i < 8; i++) { var d = at(alarm, i); if (d > new Date() && rings(alarm, d)) return d; }
      return null;
    },

    /* Called every minute. Rings if the time has come since the last call. */
    check: function (playFn) {
      var from = checked, now = checked = Date.now(), alarm = native ? null : saved();
      if (!alarm) return;
      var due = at(alarm, 0);
      if (due.getTime() <= from || due.getTime() > now || now - due > LATE_MS || !rings(alarm, due)) return;
      if (!alarm.days.length) Store.set("alarm", null);
      if (alarm.station) playFn(alarm.station);
    },

    /* "⏰ ٧:٠٠", or "" if no alarm is set. */
    badge: function () {
      var alarm = this.get();
      return alarm ? "⏰ " + Lang.digits(ScreenUI.formatTime(alarm.time)) : "";
    }
  };

  /* An alarm set in an older version of the app moves to the phone's alarm clock. */
  if (native && saved()) { Alarm.set(saved()); Store.set("alarm", null); }
})();
