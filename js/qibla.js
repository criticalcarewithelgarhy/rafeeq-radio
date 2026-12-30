/* رفيق — Qibla finder: the direction of the Kaaba from the prayer city, with a compass on phones that
   have one. Exposes window.Qibla. Depends on window.Prayer. */
(function () {
  "use strict";
  var RAD = Math.PI / 180, KAABA = { lat: 21.4225, lng: 39.8262 };
  var WINDS = T(["الشمال", "الشمال الشرقي", "الشرق", "الجنوب الشرقي", "الجنوب", "الجنوب الغربي", "الغرب", "الشمال الغربي"],
                ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"]);
  var panel = null, parts = {}, angle = null, shown = 0, heading = null, timer = null, right = false;

  /* Degrees clockwise from true north, along the shortest way. */
  function bearing(p) {
    var a = p.lat * RAD, b = KAABA.lat * RAD, d = (KAABA.lng - p.lng) * RAD;
    return (Math.atan2(Math.sin(d) * Math.cos(b), Math.cos(a) * Math.sin(b) - Math.sin(a) * Math.cos(b) * Math.cos(d)) / RAD + 360) % 360;
  }
  function distance(p) {
    var h = Math.pow(Math.sin((KAABA.lat - p.lat) * RAD / 2), 2) + Math.cos(p.lat * RAD) * Math.cos(KAABA.lat * RAD) * Math.pow(Math.sin((KAABA.lng - p.lng) * RAD / 2), 2);
    return Math.round(12742 * Math.asin(Math.min(1, Math.sqrt(h))));
  }

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function chip(text, fn) {
    var b = el("button", "chip focusable", text);
    b.addEventListener("click", fn);
    return b;
  }
  function build() {
    panel = el("div", "add-panel qibla"); panel.hidden = true;
    var box = el("div", "add-box"), dial = parts.dial = el("div", "qibla-dial");
    box.setAttribute("role", "dialog"); box.setAttribute("aria-modal", "true"); box.setAttribute("aria-label", T("اتجاه القبلة", "Qibla direction"));
    box.appendChild(el("b", "", T("اتجاه القبلة", "Qibla direction")));
    parts.city = box.appendChild(el("p", "qibla-city"));
    var wrap = box.appendChild(el("div", "qibla-wrap"));
    parts.wrap = wrap;
    wrap.appendChild(el("span", "qibla-top", "▼"));
    [T("ش", "N"), T("ق", "E"), T("ج", "S"), T("غ", "W")].forEach(function (w, i) {
      var s = el("span", "qibla-wind" + (i ? "" : " north")), t = el("i", "", w);
      s.style.transform = "rotate(" + i * 90 + "deg)";
      s.appendChild(t); dial.appendChild(s);
    });
    parts.needle = dial.appendChild(el("span", "qibla-needle"));
    parts.needle.appendChild(el("i", "", "🕋"));
    wrap.appendChild(dial);
    parts.text = box.appendChild(el("p", "qibla-text"));
    parts.note = box.appendChild(el("p", "add-note"));
    parts.note.setAttribute("role", "status");
    var row = box.appendChild(el("div", "tv-tools qibla-tools"));
    if (Prayer.canLocate()) parts.locate = row.appendChild(chip(T("📍 حدّد موقعي", "📍 Find my location"), locate));
    row.appendChild(chip(T("إغلاق", "Close"), function () { Qibla.close(); }));
    panel.appendChild(box);
    panel.addEventListener("click", function (e) { if (e.target === panel) Qibla.close(); });
    document.body.appendChild(panel);
  }
  function locate() {
    parts.note.textContent = T("جارِ تحديد موقعك…", "Finding your location…");
    Prayer.locate().then(function () { paint(); window.dispatchEvent(new Event("rafeeq-city")); }, function () {
      parts.note.textContent = T("تعذّر تحديد الموقع. اسمح بالموقع أو اختر مدينتك من «مدينة الصلاة».", "Could not find your location. Allow location, or choose your city under “Prayer city”.");
    });
  }

  function paint() {
    var p = Prayer.place();
    parts.wrap.hidden = parts.text.hidden = !p;
    parts.city.textContent = p ? T("من ", "From ") + Prayer.getCityName(p.id) : "";
    if (!p) { angle = null; parts.note.textContent = T("حدّد موقعك أولاً، أو اختر مدينتك من «مدينة الصلاة».", "Find your location first, or choose your city under “Prayer city”."); return; }
    angle = bearing(p);
    parts.needle.style.transform = "rotate(" + angle + "deg)";
    parts.text.textContent = Lang.digits(Math.round(angle)) + "° " + T("من الشمال، نحو ", "from north, towards the ") + WINDS[Math.round(angle / 45) % 8] + T(" · مكة على بعد ", " · Makkah is ") + Lang.digits(distance(p)) + T(" كم", " km away");
    turn();
  }
  function turn() {
    if (angle == null) return;
    var to = heading == null ? 0 : -heading;
    shown += ((to - shown) % 360 + 540) % 360 - 180; // the short way round
    parts.dial.style.transform = "rotate(" + shown + "deg)";
    var off = heading == null ? 180 : Math.abs((angle - heading + 540) % 360 - 180), hit = off <= (right ? 7 : 4);
    if (hit && !right && navigator.vibrate) try { navigator.vibrate(60); } catch (e) {}
    right = hit;
    parts.wrap.classList.toggle("right", hit);
    parts.note.textContent = heading == null ? T("هذا الجهاز لا يعطي اتجاه البوصلة. وجّه أعلى الشاشة نحو الشمال، ثم اتبع السهم.", "This device gives no compass direction. Point the top of the screen north, then follow the arrow.")
      : hit ? T("أنت في اتجاه القبلة ✓", "You are facing the Qibla ✓")
      : T("ضع الهاتف أفقياً ودُر حتى يصير السهم في الأعلى. ابتعد عن المعادن؛ البوصلة تقريبية.", "Hold the phone flat and turn until the arrow is at the top. Keep away from metal; the compass is approximate.");
  }
  function onTurn(e) {
    var h = null;
    if (typeof e.webkitCompassHeading === "number") h = e.webkitCompassHeading;
    else if (e.absolute && typeof e.alpha === "number") h = 360 - e.alpha;
    if (h == null) return;
    var side = screen.orientation && typeof screen.orientation.angle === "number" ? screen.orientation.angle : +window.orientation || 0;
    heading = (h + side + 360) % 360;
    turn();
  }
  var EVENTS = ["deviceorientationabsolute", "deviceorientation"];

  window.Qibla = {
    bearing: bearing,
    open: function () {
      if (!panel) build();
      panel.hidden = false; heading = null; right = false;
      paint();
      if (angle != null) parts.note.textContent = "";
      EVENTS.forEach(function (n) { window.addEventListener(n, onTurn); });
      clearTimeout(timer); timer = setTimeout(turn, 1500); // says so when no compass has answered
      var D = window.DeviceOrientationEvent; // an iPhone asks first
      if (D && D.requestPermission) D.requestPermission().catch(function () {});
    },
    /* Returns false when it was not open. */
    close: function () {
      if (!panel || panel.hidden) return false;
      panel.hidden = true; clearTimeout(timer);
      EVENTS.forEach(function (n) { window.removeEventListener(n, onTurn); });
      return true;
    }
  };
})();
