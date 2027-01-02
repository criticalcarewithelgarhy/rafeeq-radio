/* رفيق — putting the website on the home screen. Chrome and Edge ask by themselves when told to; an iPhone only has its share menu, so it gets the steps. */
(function () {
  var asked = null, done = false, nav = navigator, heard = [];
  var ios = /iPhone|iPad|iPod/.test(nav.userAgent) || /Mac/.test(nav.platform || "") && nav.maxTouchPoints > 1;
  var off = !!window.RafeeqNative || document.documentElement.classList.contains("tv");
  function installed() { return done || nav.standalone === true || !!window.matchMedia && matchMedia("(display-mode: standalone)").matches; }
  function tell() { heard.forEach(function (f) { f(); }); }
  window.Install = {
    /* "ask" = the browser can ask now, "steps" = an iPhone, "" = nothing to offer */
    way: function () { return off || installed() ? "" : asked ? "ask" : ios ? "steps" : ""; },
    changed: function (f) { heard.push(f); },
    ask: function () {
      var e = asked;
      if (!e) return Promise.resolve(false);
      asked = null; // a browser lets each of these be used once
      e.prompt();
      return Promise.resolve(e.userChoice).then(function (c) { tell(); return !!c && c.outcome === "accepted"; });
    }
  };
  window.addEventListener("beforeinstallprompt", function (e) { if (off) return; e.preventDefault(); asked = e; tell(); });
  window.addEventListener("appinstalled", function () { done = true; asked = null; tell(); });
})();
