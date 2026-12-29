/* رفيق · راديو — now-playing titles (ICY poll) and lock-screen controls.
   Exposes window.NowPlaying. Depends on window.Player. */
(function () {
  "use strict";

  var API = "https://radioproxy.elgarhy.uk/nowplaying?url=";
  var icyTimer = null, icyTitle = "", icyArtist = "";

  /* ---------- ICY now-playing poll ---------- */
  function poll(station) {
    if (window.RafeeqNative) return; // the Android player reads titles from the stream
    var url = station.urls && station.urls[0];
    if (!url) return;
    var s = Player.current();
    if (!s || s.id !== station.id) return;
    fetch(API + encodeURIComponent(url)).then(function (r) { return r.json(); }).then(function (d) {
      var cur = Player.current();
      if (!cur || cur.id !== station.id) return;
      show(d.title, d.artist);
    }).catch(function () {});
  }

  function show(title, artist) {
    icyTitle = title || "";
    icyArtist = artist || "";
    if (!icyTitle) return;
    var status = document.getElementById("now-status");
    status.textContent = "♪ " + (icyArtist ? icyArtist + " — " + icyTitle : icyTitle);
    status.classList.remove("err");
    if (Player.current()) updateSession(Player.current());
  }

  function stop() {
    clearInterval(icyTimer);
    icyTimer = null;
    icyTitle = ""; icyArtist = "";
  }

  /* ---------- Media Session (lock-screen controls) ---------- */
  function updateSession(station) {
    if (!navigator.mediaSession) return;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: icyTitle  || station.name,
        artist: icyArtist || station.tags || T("بث مباشر", "Live"),
        album: station.name,
        artwork: station.logo
          ? [{ src: station.logo, sizes: "512x512" }]
          : [{ src: "/assets/icon.png", sizes: "192x192", type: "image/png" }]
      });
      navigator.mediaSession.playbackState = "playing";
    } catch (e) {}
  }

  window.NowPlaying = {
    /* Station started: poll its title and show it on the lock screen. */
    start: function (station) {
      stop();
      poll(station);
      icyTimer = setInterval(function () { poll(station); }, 30000);
      updateSession(station);
    },
    /* Stop polling (also used while connecting to another station). */
    stop: stop,
    show: show,
    setPaused: function () {
      if (!navigator.mediaSession) return;
      try { navigator.mediaSession.playbackState = "paused"; } catch (e) {}
    },
    /* stepFn(delta) moves to the previous (-1) or next (1) station. */
    setupControls: function (stepFn) {
      if (!navigator.mediaSession) return;
      try {
        navigator.mediaSession.setActionHandler("play", function () { Player.resume(); });
        navigator.mediaSession.setActionHandler("pause", function () { Player.pause(); });
        navigator.mediaSession.setActionHandler("stop", function () { Player.stop(); });
        navigator.mediaSession.setActionHandler("previoustrack", function () { stepFn(-1); });
        navigator.mediaSession.setActionHandler("nexttrack", function () { stepFn(1); });
      } catch (e) {}
    }
  };
})();
