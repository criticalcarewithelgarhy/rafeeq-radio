/* رفيق · راديو — Prayer Times. Exposes window.Prayer. Depends on window.Store.
   Pure JS implementation of the standard prayer time algorithm (no external library).
   ES5 only: var, function, no arrow functions, no const/let, no template literals. */
(function () {
  "use strict";

  var DEG = Math.PI / 180;

  /* ---------- Astronomical helpers ---------- */

  function julianDate(y, m, d) {
    if (m <= 2) { y -= 1; m += 12; }
    var A = Math.floor(y / 100);
    var B = 2 - A + Math.floor(A / 4);
    return Math.floor(365.25 * (y + 4716)) + Math.floor(30.6001 * (m + 1)) + d + B - 1524.5;
  }

  function mod(x, n) { return x - Math.floor(x / n) * n; }

  function sunPosition(jd) {
    var D = jd - 2451545.0;
    var g = mod(357.529 + 0.98560028 * D, 360);
    var q = mod(280.459 + 0.98564736 * D, 360);
    var L = q + 1.915 * Math.sin(g * DEG) + 0.020 * Math.sin(2 * g * DEG);
    var e = 23.439 - 0.0000004 * D;
    var RA = Math.atan2(Math.cos(e * DEG) * Math.sin(L * DEG), Math.cos(L * DEG)) / DEG / 15;
    var decl = Math.asin(Math.sin(e * DEG) * Math.sin(L * DEG)) / DEG;
    var EqT = q / 15 - RA;
    return { decl: decl, eqT: EqT };
  }

  function hourAngle(lat, decl, angle) {
    var num = -Math.sin(angle * DEG) - Math.sin(lat * DEG) * Math.sin(decl * DEG);
    var den = Math.cos(lat * DEG) * Math.cos(decl * DEG);
    if (den === 0) return NaN;
    var cos = num / den;
    if (cos < -1) cos = -1;
    if (cos > 1) cos = 1;
    return Math.acos(cos) / DEG / 15;
  }

  /* Shafi method: shadow factor = 1 */
  function asrHourAngle(lat, decl) {
    var target = Math.atan(1 / (1 + Math.tan(Math.abs(lat - decl) * DEG))) / DEG;
    return hourAngle(lat, decl, -target);
  }

  /* Convert decimal hours (relative to midnight local time) to "HH:MM" string */
  function hoursToHHMM(h) {
    if (isNaN(h)) return "--:--";
    h = mod(h, 24);
    var hh = Math.floor(h);
    var mm = Math.round((h - hh) * 60);
    if (mm >= 60) { hh += 1; mm = 0; }
    hh = mod(hh, 24);
    return (hh < 10 ? "0" : "") + hh + ":" + (mm < 10 ? "0" : "") + mm;
  }

  /* Methods: fajrAngle, ishaAngle (degrees), ishaMinutes (minutes after Maghrib, 0 = use angle) */
  var METHODS = {
    egypt:      { fajrAngle: 19.5, ishaAngle: 17.5, ishaMinutes: 0 },
    mwl:        { fajrAngle: 18,   ishaAngle: 17,   ishaMinutes: 0 },
    umm_alqura: { fajrAngle: 18.5, ishaAngle: 0,    ishaMinutes: 90 }
  };

  function calcTimes(date, lat, lng, tz, method) {
    var jd = julianDate(date.getFullYear(), date.getMonth() + 1, date.getDate());
    var sp = sunPosition(jd);
    var decl = sp.decl, eqT = sp.eqT;
    var m = METHODS[method] || METHODS.mwl;

    var duhr = 12 + tz - lng / 15 - eqT;
    var sunrise = duhr - hourAngle(lat, decl, 0.8333);
    var maghrib = duhr + hourAngle(lat, decl, 0.8333);
    var fajr    = duhr - hourAngle(lat, decl, m.fajrAngle);
    var asr     = duhr + asrHourAngle(lat, decl);
    var isha;
    if (m.ishaMinutes) {
      isha = maghrib + m.ishaMinutes / 60;
    } else {
      isha = duhr + hourAngle(lat, decl, m.ishaAngle);
    }

    return {
      fajr:    hoursToHHMM(fajr),
      sunrise: hoursToHHMM(sunrise),
      duhr:    hoursToHHMM(duhr),
      asr:     hoursToHHMM(asr),
      maghrib: hoursToHHMM(maghrib),
      isha:    hoursToHHMM(isha)
    };
  }

  /* ---------- City list ---------- */
  /* zone gives the real UTC offset, summer time included. tz is only a fallback for
     browsers that do not know the zone. Casablanca has no zone on purpose: Morocco moved to
     permanent UTC+0 on 2026-09-20 and many devices still have the old rule. */

  var CITIES = [
    { id: "cairo",      name: "القاهرة", en: "Cairo",       lat: 30.0444,  lng: 31.2357,  tz: 2, zone: "Africa/Cairo",  method: "egypt" },
    { id: "riyadh",     name: "الرياض", en: "Riyadh",         lat: 24.6877,  lng: 46.7219,  tz: 3, zone: "Asia/Riyadh",  method: "umm_alqura" },
    { id: "dubai",      name: "دبي", en: "Dubai",            lat: 25.2048,  lng: 55.2708,  tz: 4, zone: "Asia/Dubai",  method: "mwl" },
    { id: "abudhabi",   name: "أبوظبي", en: "Abu Dhabi",         lat: 24.4539,  lng: 54.3773,  tz: 4, zone: "Asia/Dubai",  method: "mwl" },
    { id: "kuwait",     name: "الكويت", en: "Kuwait City",          lat: 29.3759,  lng: 47.9774,  tz: 3, zone: "Asia/Kuwait",  method: "mwl" },
    { id: "amman",      name: "عمّان", en: "Amman",           lat: 31.9539,  lng: 35.9106,  tz: 3, zone: "Asia/Amman",  method: "mwl" },
    { id: "beirut",     name: "بيروت", en: "Beirut",           lat: 33.8938,  lng: 35.5018,  tz: 2, zone: "Asia/Beirut",  method: "mwl" },
    { id: "damascus",   name: "دمشق", en: "Damascus",            lat: 33.5138,  lng: 36.2765,  tz: 3, zone: "Asia/Damascus",  method: "mwl" },
    { id: "baghdad",    name: "بغداد", en: "Baghdad",           lat: 33.3406,  lng: 44.4009,  tz: 3, zone: "Asia/Baghdad",  method: "mwl" },
    { id: "doha",       name: "الدوحة", en: "Doha",          lat: 25.2854,  lng: 51.5310,  tz: 3, zone: "Asia/Qatar",  method: "mwl" },
    { id: "manama",     name: "المنامة", en: "Manama",          lat: 26.2235,  lng: 50.5876,  tz: 3, zone: "Asia/Bahrain",  method: "mwl" },
    { id: "muscat",     name: "مسقط", en: "Muscat",            lat: 23.5880,  lng: 58.3829,  tz: 4, zone: "Asia/Muscat",  method: "mwl" },
    { id: "sanaa",      name: "صنعاء", en: "Sanaa",           lat: 15.3694,  lng: 44.1910,  tz: 3, zone: "Asia/Aden",  method: "mwl" },
    { id: "tripoli",    name: "طرابلس", en: "Tripoli",          lat: 32.8872,  lng: 13.1913,  tz: 2, zone: "Africa/Tripoli",  method: "mwl" },
    { id: "tunis",      name: "تونس", en: "Tunis",            lat: 36.8065,  lng: 10.1815,  tz: 1, zone: "Africa/Tunis",  method: "mwl" },
    { id: "algiers",    name: "الجزائر", en: "Algiers",          lat: 36.7372,  lng: 3.0865,   tz: 1, zone: "Africa/Algiers",  method: "mwl" },
    { id: "casablanca", name: "الدار البيضاء", en: "Casablanca",   lat: 33.5731,  lng: -7.5898,  tz: 0,  method: "mwl" },
    { id: "khartoum",   name: "الخرطوم", en: "Khartoum",          lat: 15.5007,  lng: 32.5599,  tz: 2, zone: "Africa/Khartoum",  method: "mwl" },
    { id: "mogadishu",  name: "مقديشو", en: "Mogadishu",           lat: 2.0469,   lng: 45.3182,  tz: 3, zone: "Africa/Mogadishu",  method: "mwl" }
  ];

  var NAMES = {
    fajr:    T("الفجر", "Fajr"),
    sunrise: T("الشروق", "Sunrise"),
    duhr:    T("الظهر", "Dhuhr"),
    asr:     T("العصر", "Asr"),
    maghrib: T("المغرب", "Maghrib"),
    isha:    T("العشاء", "Isha")
  };

  /* UTC offset of a time zone, in hours, at a given moment. */
  function zoneOffset(city, date) {
    if (!city.zone && typeof city.tz === "number") return city.tz;
    try {
      var p = {};
      new Intl.DateTimeFormat("en-US", { timeZone: city.zone, hour12: false, year: "numeric", month: "numeric",
        day: "numeric", hour: "numeric", minute: "numeric" }).formatToParts(date)
        .forEach(function (x) { p[x.type] = parseInt(x.value, 10); });
      var there = Date.UTC(p.year, p.month - 1, p.day, p.hour % 24, p.minute);
      var offset = Math.round((there - date.getTime()) / 60000) / 60;
      return Math.round(offset * 4) / 4; // zones are whole quarter hours
    } catch (e) {
      return typeof city.tz === "number" ? city.tz : -date.getTimezoneOffset() / 60;
    }
  }

  function timesFor(city, date) {
    var noon = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12);
    return calcTimes(date, city.lat, city.lng, zoneOffset(city, noon), city.method);
  }

  /* The clock in the city, as a Date whose local fields (hours, day…) are the city's. */
  function nowIn(city) {
    var now = new Date();
    return new Date(now.getTime() + (zoneOffset(city, now) * 60 + now.getTimezoneOffset()) * 60000);
  }

  function distanceKm(a, b) {
    var h = Math.pow(Math.sin((b.lat - a.lat) * DEG / 2), 2) +
            Math.cos(a.lat * DEG) * Math.cos(b.lat * DEG) * Math.pow(Math.sin((b.lng - a.lng) * DEG / 2), 2);
    return 12742 * Math.asin(Math.min(1, Math.sqrt(h)));
  }

  /* A place built from the device's position. The country (and so the official method)
     is taken from the device's time zone: nothing is sent anywhere. */
  function placeFromPosition(lat, lng) {
    var zone = "";
    try { zone = Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch (e) {}
    var place = { id: "geo", lat: Math.round(lat * 100) / 100, lng: Math.round(lng * 100) / 100, // about 1 km
                  tz: -new Date().getTimezoneOffset() / 60, zone: zone,
                  method: zone === "Africa/Cairo" ? "egypt" : zone === "Asia/Riyadh" ? "umm_alqura" : "mwl" };
    var near = null, best = 60;
    CITIES.forEach(function (c) { var d = distanceKm(place, c); if (d < best) { best = d; near = c; } });
    place.near = near ? near.id : "";
    return place;
  }

  /* Names the place after the nearest town in data/cities.json. The position is not sent anywhere. */
  function nameTown(place) {
    return fetch("data/cities.json").then(function (r) { return r.json(); }).then(function (towns) {
      var best = 80, at = null;
      towns.forEach(function (t) {
        if (Math.abs(t[0] - place.lat) > 1) return;
        var d = distanceKm(place, { lat: t[0], lng: t[1] });
        if (d < best) { best = d; at = t; }
      });
      place.town = at ? at[4] || at[3] : ""; place.townEn = at ? at[3] : ""; place.cc = at ? at[2] : "";
      return place;
    }).catch(function () { return place; });
  }

  function zoneCountry(zone) {
    var all = window.RAFEEQ_ZONES || {};
    return Object.keys(all).filter(function (cc) { return zone && (" " + all[cc] + " ").indexOf(" " + zone + " ") >= 0; })[0] || "";
  }

  function findCity(id) {
    if (id === "geo") return Store.get("prayer_geo", null);
    for (var i = 0; i < CITIES.length; i++) {
      if (CITIES[i].id === id) return CITIES[i];
    }
    return null;
  }

  function cityName(city) {
    if (city.id !== "geo") return T(city.name, city.en);
    if (city.town) return T(city.town, city.townEn);
    var near = city.near && findCity(city.near);
    return near ? T(near.name, near.en) : T("موقعي", "My location");
  }

  /* HH:MM string to total minutes */
  function hhmmToMinutes(hhmm) {
    var parts = hhmm.split(":");
    return parseInt(parts[0], 10) * 60 + parseInt(parts[1], 10);
  }

  var hijriFormat = null, HIJRI = [T("المحرم", "Muharram"), T("صفر", "Safar"), T("ربيع الأول", "Rabi I"), T("ربيع الآخر", "Rabi II"), T("جمادى الأولى", "Jumada I"), T("جمادى الآخرة", "Jumada II"),
    T("رجب", "Rajab"), T("شعبان", "Shaban"), T("رمضان", "Ramadan"), T("شوال", "Shawwal"), T("ذو القعدة", "Dhul Qadah"), T("ذو الحجة", "Dhul Hijjah")];

  window.Prayer = {
    CITIES: CITIES,
    NAMES: NAMES,

    getTimes: function (cityId, date) {
      var city = findCity(cityId);
      if (!city) return null;
      return timesFor(city, date || nowIn(city));
    },

    /* The five prayers of a day (0 = today in that city) as real moments: [{ key, at in ms }]. */
    moments: function (cityId, day) {
      var city = findCity(cityId);
      if (!city) return [];
      var d = nowIn(city), times = timesFor(city, d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + day));
      return ["fajr", "duhr", "asr", "maghrib", "isha"].filter(function (k) { return times[k] !== "--:--"; }).map(function (k) {
        var utc = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) + hhmmToMinutes(times[k]) * 60000;
        return { key: k, time: times[k], at: utc - zoneOffset(city, new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12)) * 3600000 };
      });
    },

    /* The prayer whose time came last today, or "". */
    lastCalled: function () {
      var now = Date.now(), past = this.moments(this.currentCityId(), 0).filter(function (m) { return m.at <= now; });
      return past.length ? past[past.length - 1].key : "";
    },

    /* "١٠ رجب ١٤٤٨ هـ", by the Umm al-Qura calendar; shift = days for countries that began the month earlier or later. */
    hijri: function (date, shift) {
      var p = this.hijriParts(date, shift);
      return p ? Lang.digits(p.day) + " " + HIJRI[p.month - 1] + " " + Lang.digits(p.year) + T(" هـ", " AH") : "";
    },
    /* { day, month: 1…12, year }, or null where the browser does not know this calendar. */
    hijriParts: function (date, shift) {
      try {
        var f = hijriFormat = hijriFormat || new Intl.DateTimeFormat("en-u-ca-islamic-umalqura-nu-latn", { day: "numeric", month: "numeric", year: "numeric" }), p = {};
        if (f.resolvedOptions().calendar.indexOf("islamic") !== 0) return null;
        f.formatToParts(new Date(date.getFullYear(), date.getMonth(), date.getDate() + (shift || 0), 12)).forEach(function (x) { p[x.type] = parseInt(x.value, 10); });
        // Only numbers from the browser: Android's has no names for these months and writes "July 1448 BC".
        return p.day && HIJRI[p.month - 1] && p.year ? p : null;
      } catch (e) { return null; }
    },
    /* The date in that city, so many days from today. */
    dateOf: function (cityId, day) {
      var d = nowIn(findCity(cityId));
      return new Date(d.getFullYear(), d.getMonth(), d.getDate() + day);
    },

    getNext: function (cityId) {
      var city = findCity(cityId);
      if (!city) return null;
      var now = nowIn(city);
      var times = timesFor(city, now);
      var nowMinutes = now.getHours() * 60 + now.getMinutes();
      var keys = ["fajr", "sunrise", "duhr", "asr", "maghrib", "isha"];
      for (var i = 0; i < keys.length; i++) {
        var key = keys[i];
        var t = times[key];
        var tMin = hhmmToMinutes(t);
        if (tMin > nowMinutes) {
          return { key: key, name: NAMES[key], time: t, minutes: tMin - nowMinutes };
        }
      }
      /* Past Isha: return tomorrow's Fajr */
      var tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
      var tomorrowTimes = timesFor(city, tomorrow);
      var fajrMin = hhmmToMinutes(tomorrowTimes.fajr);
      var minutesUntilMidnight = 24 * 60 - nowMinutes;
      return { key: "fajr", name: NAMES.fajr, time: tomorrowTimes.fajr, minutes: minutesUntilMidnight + fajrMin };
    },

    /* Today's six times in order, with the next one marked. After Isha that is tomorrow's Fajr. */
    getDay: function (cityId) {
      var city = findCity(cityId);
      if (!city) return null;
      var today = nowIn(city), times = timesFor(city, today), next = this.getNext(cityId);
      var late = next.key === "fajr" && times.isha <= hoursToHHMM(today.getHours() + today.getMinutes() / 60);
      return { city: cityName(city), date: today, items: ["fajr", "sunrise", "duhr", "asr", "maghrib", "isha"].map(function (k) {
        var isNext = k === next.key;
        return { key: k, name: NAMES[k] + (isNext && late ? T(" (غداً)", " (tomorrow)") : ""), time: isNext ? next.time : times[k],
                 next: isNext, tomorrow: isNext && late, minutes: isNext ? next.minutes : null };
      }) };
    },

    getCityName: function (id) {
      var city = findCity(id);
      return city ? cityName(city) : "";
    },

    currentCityId: function () {
      return Store.get("prayer_city", null);
    },

    setCity: function (id) {
      Store.set("prayer_city", id);
    },

    place: function () { return findCity(this.currentCityId()); },

    /* The listener's country: the one they chose, else that of the prayer city, else of the device's time zone. "" when unknown. */
    country: function () { return Store.get("country", "") || this.autoCountry(); },
    autoCountry: function () {
      var city = this.place(), zone = "";
      if (city && city.cc) return city.cc;
      if (city && city.id === "casablanca") return "MA";
      if (city) zone = city.zone;
      else try { zone = Intl.DateTimeFormat().resolvedOptions().timeZone; } catch (e) {}
      return zoneCountry(zone);
    },

    /* A position saved by an older version has no town yet. */
    refreshTown: function () {
      var p = this.place();
      if (!p || p.id !== "geo" || p.cc != null) return Promise.resolve(false);
      return nameTown(p).then(function () { if (p.cc == null) return false; Store.set("prayer_geo", p); return true; });
    },

    canLocate: function () { return !!navigator.geolocation && window.isSecureContext !== false; },

    /* Asks for the device's position (the browser shows its permission prompt) and uses it. */
    locate: function () {
      return new Promise(function (resolve, reject) {
        navigator.geolocation.getCurrentPosition(function (pos) {
          nameTown(placeFromPosition(pos.coords.latitude, pos.coords.longitude)).then(function (place) {
            Store.set("prayer_geo", place);
            Store.set("prayer_city", "geo");
            resolve(place);
          });
        }, reject, { enableHighAccuracy: false, timeout: 15000, maximumAge: 3600000 });
      });
    }
  };
})();
