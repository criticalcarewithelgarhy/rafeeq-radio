/* رفيق · راديو — Android app only: replaces window.Player with the phone's native player,
   so the radio keeps playing in the background with notification and lock-screen controls.
   Same interface and states as js/player.js. Does nothing in a browser or on TV. */
(function () {
  "use strict";
  var native = window.RafeeqNative;
  if (!native) return;

  var current = null, state = "idle", sleepEnds = 0, listeners = [], synced = false;

  function emit(st, info) { listeners.forEach(function (fn) { fn(st, info || {}); }); }

  /* Every change in the native player lands here, including the notification's next button. */
  window.RafeeqPlayerEvent = function (st, info) {
    sleepEnds = info.sleepEnds || 0;
    if (st === "title") { // "Artist - Song", read from the stream itself
      var cut = (info.title || "").indexOf(" - ");
      NowPlaying.show(cut > 0 ? info.title.slice(cut + 3).trim() : (info.title || "").trim(), cut > 0 ? info.title.slice(0, cut).trim() : "");
      return;
    }
    if (st !== "sleep") {
      state = st;
      current = st === "stopped" ? null : info.station || current;
    }
    emit(st, info);
  };

  /* The app was reopened while the radio was already on: catch up. */
  window.RafeeqPlayerState = function (s) {
    if (!s.station || s.state === "idle") return;
    window.RafeeqPlayerEvent(s.state, { station: s.station, sleepEnds: s.sleepEnds, attempt: 1, of: 1 });
    if (s.sleepEnds) emit("sleep", { minutes: Math.ceil((s.sleepEnds - Date.now()) / 60e3), station: s.station });
  };

  window.Player = {
    on: function (fn) {
      listeners.push(fn);
      if (!synced) { synced = true; setTimeout(function () { native.sync(); }, 0); }
    },
    current: function () { return current; },
    isPlaying: function () { return state === "playing" || state === "buffering" || state === "connecting"; },
    /* list = the stations on screen, for the next and previous buttons. */
    play: function (station, list) {
      current = station;
      native.play(JSON.stringify(station), JSON.stringify((list || []).slice(0, 200)));
    },
    prime: function (station) { if (!current) { current = station; native.prime(JSON.stringify(station)); } },
    resume: function () { if (current) native.resume(); },
    pause: function () { native.pause(); },
    stop: function () { native.stop(); },
    toggle: function () { this.isPlaying() ? this.pause() : this.resume(); },
    setSleep: function (minutes) { native.setSleep(minutes || 0); },
    sleepRemaining: function () { return sleepEnds ? Math.max(0, sleepEnds - Date.now()) : 0; }
  };

  /* Once, after updating from version 1: bring over favorites and recent stations. */
  function convert(s) {
    return { id: s.id, name: s.name, country: s.countryCode === "QR" ? "" : s.countryCode || "", logo: s.logoUrl || "",
             tags: (s.tags || "").split(",").filter(Boolean).slice(0, 2).join(" · "),
             urls: s.streamUrls || [], uuid: s.uuid || undefined, hls: !!s.isHls };
  }
  function merge(key, old) {
    var list = Store.get(key, []), seen = {};
    list.forEach(function (s) { seen[s.id] = 1; });
    (old || []).map(convert).forEach(function (s) { if (s.id && s.urls.length && !seen[s.id]) list.push(s); });
    return Store.set(key, list);
  }
  if (!Store.get("imported_v1", false)) {
    try {
      var raw = native.oldData(), old = raw ? JSON.parse(raw) : {};
      if (merge("favorites", old.favorites) && merge("recent", old.recent)) Store.set("imported_v1", true);
    } catch (e) { /* try again next time */ }
  }
})();
