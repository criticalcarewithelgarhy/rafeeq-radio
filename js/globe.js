/* رفيق · راديو — the 3D globe. Exposes window.GlobeView. Knows nothing about stations:
   it reports the chosen place and app.js lists what plays there.
   The 3D library (globe.gl, 1.9 MB) loads only when the globe is first opened. */
(function () {
  "use strict";

  var LIB = "https://cdn.jsdelivr.net/npm/globe.gl@2.46.2/dist/globe.gl.min.js";
  var LIB_HASH = "sha384-1uolMBZ25k3zJcNwCLEv49+L+m2dZudqAzsoSAJfQTzDCSBxJzrMuZ2dkp/5JKiT";
  /* NASA Blue Marble satellite tiles: free, no key, up to zoom level 8. */
  var TILES = "https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/BlueMarble_ShadedRelief_Bathymetry/default/GoogleMapsCompatible_Level8/";
  var MAX_LEVEL = 8, MIN_ALT = 0.04, MAX_ALT = 3.5, LABEL_ALT = 0.7;
  var START = { lat: 26, lng: 36, altitude: 2 };
  var SETTLE_MS = 600;

  var $ = function (id) { return document.getElementById(id); };
  var rad = Math.PI / 180;
  var globe = null, starting = null, visible = false, onPick = null;
  var places = [], selected = null, ringSize = 1, dragging = false, moved = false, settleTimer = null;

  function supported() {
    try {
      var gl = document.createElement("canvas").getContext("webgl2");
      if (!gl) return false;
      var lose = gl.getExtension("WEBGL_lose_context");
      if (lose) lose.loseContext(); // only a test: free it
      return true;
    } catch (e) { return false; }
  }

  function loadLib() {
    if (window.Globe) return Promise.resolve();
    return new Promise(function (resolve, reject) {
      var s = document.createElement("script");
      s.src = LIB; s.integrity = LIB_HASH; s.crossOrigin = "anonymous";
      s.onload = function () { window.Globe ? resolve() : reject(new Error("globe_missing")); };
      s.onerror = function () { s.remove(); reject(new Error("globe_load_failed")); };
      document.head.appendChild(s);
    });
  }

  function loadPlaces() {
    return fetch("data/places.json").then(function (r) {
      if (!r.ok) throw new Error("places_" + r.status);
      return r.json();
    });
  }

  function countryName(code) { return (T(window.RAFEEQ_COUNTRIES_AR, window.RAFEEQ_COUNTRIES_EN) || {})[code] || code; }

  function vector(lat, lng) {
    var c = Math.cos(lat * rad);
    return [c * Math.cos(lng * rad), c * Math.sin(lng * rad), Math.sin(lat * rad)];
  }

  /* Closest dot within maxDeg degrees of a point, or null. */
  function nearest(lat, lng, maxDeg) {
    var v = vector(lat, lng), best = null, bestDot = Math.cos(maxDeg * rad);
    for (var i = 0; i < places.length; i++) {
      var p = places[i].v, dot = p[0] * v[0] + p[1] * v[1] + p[2] * v[2];
      if (dot > bestDot) { bestDot = dot; best = places[i]; }
    }
    return best;
  }
  /* The search circle shrinks as you zoom in, so a tap feels the same size on screen. */
  function reach(altitude) { return Math.max(0.15, Math.min(8, altitude * 4)); }

  function showLabel(place) {
    $("globe-label").textContent = place ? place.label : T("حرّك الكرة أو اضغط على نقطة", "Move the globe or tap a dot");
  }

  /* tap = chosen on purpose (fly there and play); otherwise the globe just came to rest on it. */
  function select(place, tap) {
    if (!place) return;
    var same = selected === place;
    selected = place;
    showLabel(place);
    var alt = globe.pointOfView().altitude;
    if (tap) {
      alt = Math.min(alt, 1.2);
      globe.pointOfView({ lat: place.lat, lng: place.lng, altitude: alt }, 700);
    }
    ringSize = Math.max(0.1, alt * 2); // degrees: looks the same size at any zoom
    globe.ringsData([{ lat: place.lat, lng: place.lng }]);
    if (tap || !same) onPick(place, tap);
  }

  function tapped(coords) {
    clearTimeout(settleTimer); moved = false;
    select(nearest(coords.lat, coords.lng, reach(globe.pointOfView().altitude)), true);
  }

  /* After a drag comes to rest, tune in to the dot under the ring in the middle. */
  function settle() {
    clearTimeout(settleTimer);
    settleTimer = setTimeout(function () {
      if (!visible || dragging || !moved) return;
      moved = false;
      var pov = globe.pointOfView();
      var p = nearest(pov.lat, pov.lng, reach(pov.altitude));
      if (p) select(p, false); else showLabel(selected);
    }, SETTLE_MS);
  }

  function countryMarker(c) {
    var b = document.createElement("button");
    b.type = "button";
    b.className = "globe-country";
    b.appendChild(document.createElement("i"));
    var name = document.createElement("span");
    name.textContent = c.name;
    b.appendChild(name);
    b.setAttribute("aria-label", c.label);
    b.addEventListener("click", function (e) {
      e.stopPropagation();
      clearTimeout(settleTimer); moved = false;
      select(c, true);
    });
    return b;
  }

  function resize() {
    var box = $("globe-canvas");
    if (globe && box.clientWidth && box.clientHeight) globe.width(box.clientWidth).height(box.clientHeight);
  }

  function build(data) {
    places = data.places.map(function (p) {
      var country = countryName(p[3]);
      return { kind: "place", lat: p[0], lng: p[1], v: vector(p[0], p[1]), count: p[2], radius: data.radius,
               label: p[4] ? p[4] + " · " + country : country };
    });
    var countries = data.countries.map(function (c) {
      var name = countryName(c[0]);
      return { kind: "country", code: c[0], lat: c[1], lng: c[2], count: c[3], name: name, label: name + T(" · كل المحطات", " · all stations") };
    });
    /* Three dot sizes: villages, towns, big cities. */
    var sizes = [[], [], []];
    places.forEach(function (p) { sizes[p.count >= 25 ? 2 : p.count >= 5 ? 1 : 0].push(p); });

    var box = $("globe-canvas");
    globe = new window.Globe(box, { animateIn: false, waitForGlobeReady: false })
      .backgroundColor("rgba(0,0,0,0)")
      .atmosphereColor("#e6b65c").atmosphereAltitude(0.12)
      .globeTileEngineMaxLevel(MAX_LEVEL)
      .globeTileEngineUrl(function (x, y, l) { return TILES + l + "/" + y + "/" + x + ".jpeg"; })
      .particlesData(sizes)
      .particleLabel(function () { return ""; }) // labels are rendered as HTML, and names come from a public directory
      .particleAltitude(0.003)
      .particlesSizeAttenuation(false)
      .particlesSize(function (set) { return [2.5, 4, 6.5][sizes.indexOf(set)]; })
      .particlesColor(function () { return "#f4d394"; })
      .ringColor(function () { return ["rgba(79,183,168,1)", "rgba(79,183,168,0)"]; })
      .ringAltitude(0.004).ringMaxRadius(function () { return ringSize; }).ringPropagationSpeed(function () { return ringSize; }).ringRepeatPeriod(900)
      .htmlElementsData(countries).htmlElement(countryMarker).htmlAltitude(0.005)
      .htmlElementVisibilityModifier(function (node, front) { node.classList.toggle("behind", !front); })
      .onGlobeClick(tapped)
      .onParticleClick(function (p, e, coords) { tapped(coords || p); })
      .onZoom(function (pov) {
        box.classList.toggle("near", pov.altitude < LABEL_ALT);
        if (!moved) return;
        showLabel(nearest(pov.lat, pov.lng, reach(pov.altitude)));
        if (!dragging) settle();
      });

    var controls = globe.controls(), r = globe.getGlobeRadius();
    controls.minDistance = r * (1 + MIN_ALT);
    controls.maxDistance = r * (1 + MAX_ALT);
    controls.enablePan = false;
    controls.addEventListener("start", function () { dragging = true; moved = true; });
    controls.addEventListener("end", function () { dragging = false; settle(); });

    globe.pointOfView(START);
    resize();
    if (window.ResizeObserver) new ResizeObserver(resize).observe(box);
    else window.addEventListener("resize", resize);
    showLabel(null);
    if (!visible) globe.pauseAnimation();
  }

  window.GlobeView = {
    supported: supported,
    /* Shows the globe. pickFn(place, tapped) runs when a place is chosen. Rejects if it cannot load. */
    show: function (pickFn) {
      visible = true;
      onPick = pickFn;
      $("globe-view").hidden = false;
      if (globe) { globe.resumeAnimation(); resize(); return Promise.resolve(); }
      if (!starting) {
        $("globe-label").textContent = T("جارِ تحميل الكرة الأرضية…", "Loading the globe…");
        starting = Promise.all([loadPlaces(), loadLib()]).then(function (r) { build(r[0]); });
        starting.then(null, function () { starting = null; $("globe-label").textContent = T("تعذّر التحميل", "Could not load"); });
      }
      return starting;
    },
    hide: function () {
      visible = false; moved = false;
      clearTimeout(settleTimer);
      $("globe-view").hidden = true;
      if (globe) globe.pauseAnimation();
    },
    selected: function () { return selected; }
  };
})();
