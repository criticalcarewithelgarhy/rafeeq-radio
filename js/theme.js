/* رفيق — dark or light screens. Loaded in the page head, so the page never starts in the wrong colours.
   Choices: "dark", "light" or "auto" (as the phone is set). Who used Rafeeq before there was a choice stays dark;
   a new visitor starts with "auto". TVs are always dark. The colours themselves are in css/app.css. */
(function () {
  "use strict";
  var KEY = "rafeeq.radio.theme", root = document.documentElement, native = window.RafeeqNative, tv = root.classList.contains("tv");
  var system = window.matchMedia ? matchMedia("(prefers-color-scheme: light)") : null, listeners = [];

  function save(v) { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch (e) {} }
  function choice() { try { return JSON.parse(localStorage.getItem(KEY)) || "dark"; } catch (e) { return "dark"; } }
  function systemLight() { return native && native.darkPhone ? native.darkPhone() === false : !!system && system.matches; } // in the app the page cannot see the phone's setting
  function paint() {
    var c = choice(), light = !tv && (c === "light" || c === "auto" && systemLight()), meta = document.querySelector('meta[name="theme-color"]');
    root.classList.toggle("light", light);
    if (meta) meta.content = light ? "#f6f3ec" : "#0d1220";
    if (native && native.setLook) native.setLook(light);
    listeners.forEach(function (fn) { fn(); });
  }
  if (Lang.first) save("auto");
  window.Theme = {
    choice: choice,
    isLight: function () { return root.classList.contains("light"); },
    set: function (v) { save(v); paint(); },
    onChange: function (fn) { listeners.push(fn); }
  };
  window.RafeeqLook = paint; // the app calls this when the phone changes
  if (system && system.addEventListener) system.addEventListener("change", paint);
  paint();
})();
