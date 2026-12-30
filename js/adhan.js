/* رفيق — the adhan at prayer time. Exposes window.Adhan. Depends on Store, Prayer and Player.
   Each prayer is off, "sound" (the adhan) or, in the Android app, "note" (a notification only).
   The Android app gets the times of the coming weeks and calls the adhan itself, even when closed (see Adhan.kt).
   In a browser or on a TV this page has to be open. */
(function () {
  "use strict";
  var KEYS = ["fajr", "duhr", "asr", "maghrib", "isha"], DAYS = 90, LATE_MS = 3 * 60000;
  var native = window.RafeeqNative && RafeeqNative.setAdhan ? RafeeqNative : null;
  var checked = Date.now(), audio = null, after = null, listeners = null;

  function modes() { return Store.get("adhan", null) || {}; }

  /* [time in ms, prayer, 1 = with sound] for each call after now. */
  function plan(days) {
    var id = Prayer.currentCityId(), on = modes(), out = [], now = Date.now();
    if (id) for (var i = 0; i < days; i++) {
      Prayer.moments(id, i).forEach(function (m) { if (on[m.key] && m.at > now) out.push([m.at, m.key, on[m.key] === "sound" ? 1 : 0]); });
    }
    return out;
  }

  function stop() {
    if (native && native.adhanPlaying()) native.stopAdhan();
    if (audio) { audio.onended = audio.onerror = null; audio.pause(); audio.removeAttribute("src"); audio = null; }
    if (after) { var go = after; after = null; go(); }
    if (listeners) listeners(null);
  }

  /* Plays on this page. What was playing waits, and goes on afterwards. */
  function play(key, resume) {
    stop();
    var film = document.querySelector(".tvp video"), radio = Player.isPlaying(), tv = film && !film.paused;
    if (radio) Player.pause();
    if (tv) film.pause();
    after = function () { if (resume && radio) Player.resume(); if (resume && tv && document.contains(film)) film.play(); };
    audio = new Audio(key === "fajr" ? "data/adhan-fajr.mp3" : "data/adhan.mp3");
    audio.onended = audio.onerror = stop;
    var p = audio.play();
    if (p && p.catch) p.catch(stop); // the browser wants a touch on the page first
    if (listeners) listeners(key);
  }

  window.Adhan = {
    KEYS: KEYS,
    native: !!native,
    onChange: function (fn) { listeners = fn; }, // the prayer that is being called, or null
    mode: function (key) { return modes()[key] || ""; },
    any: function () { var m = modes(); return KEYS.some(function (k) { return m[k]; }); },

    /* Sets one prayer, or all of them. Returns what the phone says: { exact, silent }. */
    set: function (key, mode) {
      var m = modes();
      (key ? [key] : KEYS).forEach(function (k) { if (mode) m[k] = mode; else delete m[k]; });
      Store.set("adhan", m);
      return this.sync(!!mode);
    },
    /* off, adhan, notification, off … */
    turn: function (key) { return this.set(key, { "": "sound", sound: native ? "note" : "", note: "" }[this.mode(key)]); },

    /* Hands the times to the phone: at every start and after every change. ask = may open permission pages. */
    sync: function (ask) {
      if (!native) return {};
      try { return JSON.parse(native.setAdhan(JSON.stringify({ city: Prayer.getCityName(Prayer.currentCityId()), calls: plan(DAYS) }), !!ask)) || {}; } catch (e) { return {}; }
    },

    play: play,
    stop: stop,
    playing: function () { return !!audio || !!(native && native.adhanPlaying()); },

    /* Called every minute: the adhan here, and the pause of the radio for those who chose it. */
    check: function (paused) {
      var from = checked, now = checked = Date.now(), id = Prayer.currentCityId(), due = null;
      if (!id) return;
      Prayer.moments(id, 0).forEach(function (m) { if (m.at > from && m.at <= now && now - m.at < LATE_MS) due = m.key; });
      if (!due) return;
      var pause = Store.get("prayer_pause", false);
      if (!native && modes()[due]) play(due, !pause);
      else if (pause && Player.isPlaying()) { Player.pause(); paused(due); }
    }
  };
})();
