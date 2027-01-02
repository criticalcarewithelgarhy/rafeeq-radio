/* رفيق — the adhan at prayer time. Exposes window.Adhan. Depends on Store, Prayer and Player.
   Each prayer is off, "sound" (the adhan) or, in the Android app, "note" (a notification only).
   The Android app gets the times of the coming weeks and calls the adhan itself, even when closed (see Adhan.kt).
   In a browser or on a TV this page has to be open. */
(function () {
  "use strict";
  var KEYS = ["fajr", "duhr", "asr", "maghrib", "isha"], DAYS = 90, LATE_MS = 3 * 60000;
  var native = window.RafeeqNative && RafeeqNative.setAdhan ? RafeeqNative : null;
  var checked = Date.now(), audio = null, after = null, listeners = null;
  /* The recordings, the first of each being the one at the start. Sources and licences: data/adhan-credits.txt. */
  var VOICES = {
    day: [
      { id: "aaqib", file: "data/adhan.mp3", name: T("عاقب عزيز", "Aaqib Azeez"), from: T("قصير، دقيقة ونصف", "Short, a minute and a half"),
        credit: "Aaqib Azeez, uploaded by Atcovi. CC0. commons.wikimedia.org/wiki/File:The_Adhan_-_Muslim_Call_to_Prayer_-_Aaqib_Azeez.mp3" },
      { id: "rifaat", file: "data/adhan-rifaat.mp3", name: T("الشيخ محمد رفعت", "Sheikh Mohamed Rifaat"), from: T("أذان المغرب الشهير", "The famous Maghrib adhan"),
        credit: "Sheikh Mohamed Rifaat (1882–1950), historic recording. archive.org/details/ozkorallh_20180904 Changes: loudness evened." },
      { id: "rifaat2", file: "data/adhan-rifaat2.mp3", name: T("الشيخ محمد رفعت ٢", "Sheikh Mohamed Rifaat 2"), from: T("مسجد فاضل باشا، تسجيل نادر", "Fadel Pasha mosque, a rare recording"),
        credit: "Sheikh Mohamed Rifaat (1882–1950), Fadel Pasha mosque, historic recording. archive.org/details/00-1_20261115 Changes: loudness evened." },
      { id: "makkah", file: "data/adhan-makkah.mp3", name: T("الحرم المكي", "Makkah, the Grand Mosque"), from: T("مكة المكرمة، المغرب، ٢٠١٢", "Maghrib, 2012"),
        credit: "Makkah: recorded by 3omar Faruq, 25 February 2012. CC BY 3.0. commons.wikimedia.org/wiki/File:Maghrib_Adhan_at_the_Masjid_al_Haram,_Mecca_-_25_Feb,_2012.webm Changes: sound only, start and end cut, low noise removed, loudness evened." },
      { id: "madinah", file: "data/adhan-madinah.mp3", name: T("المسجد النبوي", "Madinah, the Prophet’s Mosque"), from: T("المدينة المنورة", "Saudi Arabia"),
        credit: "Madinah: shared by ejaz215 on Freesound. CC BY 3.0. commons.wikimedia.org/wiki/File:33937_ejaz215_call-to-prayer-from-the-prophet-s-mo.ogg Changes: loudness evened." },
      { id: "klcc", file: "data/adhan-klcc.mp3", name: T("كوالالمبور", "Kuala Lumpur"), from: T("مسجد KLCC، ماليزيا", "KLCC mosque, Malaysia"),
        credit: "Kuala Lumpur: recorded by Bryce Fegley. CC0. archive.org/details/AzanZhurMasjidKlcc" },
      { id: "mirza", file: "data/adhan-mirza.mp3", name: T("معظم ميرزا", "Moazzam Mirza"), from: T("أحمد آباد، الهند", "Ahmedabad, India"),
        credit: "Ahmedabad: Moazzambeg Mirza, 7 September 2013. Public domain. archive.org/details/IshaAzanByMoazzambegMirza07092013" },
      { id: "asim", file: "data/adhan-asim.mp3", name: T("عاصم جاويد", "Asim Javed"), from: T("أذان الجمعة، ٢٠٢٤", "Friday prayer, 2024"),
        credit: "Asim Javed, 17 May 2024. CC0. archive.org/details/icr-friday-prayer-1st-adhan-17th-may-2024-9th-dhul-qadah-1445-by-asim-javed" }
    ],
    fajr: [
      { id: "malmo", file: "data/adhan-fajr.mp3", name: T("بسيم عظيمي", "Besim Azemi"), from: T("مالمو، السويد", "Malmö, Sweden"),
        credit: "Fajr: Besim Azemi, Islamic Center Malmö, 19 August 2012. CC BY 3.0. commons.wikimedia.org/wiki/File:Eid_al-Fitr_Fajr_azan_at_Malmö_Mosque_-_19_August_2012.webm Changes: sound only, start and end cut, loudness evened." },
      { id: "fashni", file: "data/adhan-fajr-fashni.mp3", name: T("الشيخ طه الفشني", "Sheikh Taha El-Fashni"), from: T("تسجيل مصري قديم", "An old Egyptian recording"),
        credit: "Fajr: Sheikh Taha El-Fashni (1900–1971), historic recording. archive.org/details/720-p-hd_20260724 Changes: loudness evened." },
      { id: "tobar", file: "data/adhan-fajr-tobar.mp3", name: T("الشيخ نصر الدين طوبار", "Sheikh Nasr El-Din Tobar"), from: T("تسجيل مصري قديم", "An old Egyptian recording"),
        credit: "Fajr: Sheikh Nasr El-Din Tobar (1920–1986), historic recording, date not known. archive.org/details/720-p-hd_20260724 Changes: loudness evened." },
      { id: "murtada", file: "data/adhan-fajr-murtada.mp3", name: T("أحمد بن علي مرتضى", "Ahmed bin Ali Murtada"), from: T("بصوت المؤذن نفسه، قصير", "Shared by the muezzin, short"),
        credit: "Fajr: Ahmed bin Ali Murtada, shared by the muezzin. Public domain. archive.org/details/720-p-hd_20260724 Changes: loudness evened." }
    ]
  };
  var OWN = "own"; // a file from the phone, in the Android app

  function voice(kind) {
    var id = (Store.get("adhan_voice", null) || {})[kind];
    return id === OWN && ownName(kind) || VOICES[kind].some(function (v) { return v.id === id; }) ? id : VOICES[kind][0].id;
  }
  function ownName(kind) { return native && (Store.get("adhan_own", null) || {})[kind] || ""; }
  function file(kind, id) { return id === OWN ? OWN : VOICES[kind].filter(function (v) { return v.id === id; })[0].file; }

  function modes() { return Store.get("adhan", null) || {}; }

  function before() { return Store.get("adhan_before", 0); }

  /* [time in ms, prayer, 1 = with sound] for each call after now, and [time, prayer, 2, minutes] for a reminder before it. */
  function plan(days) {
    var id = Prayer.currentCityId(), on = modes(), early = before(), out = [], now = Date.now();
    if (id) for (var i = 0; i < days; i++) {
      Prayer.moments(id, i).forEach(function (m) {
        if (early && m.at - early * 60000 > now) out.push([m.at - early * 60000, m.key, 2, early]);
        if (on[m.key] && m.at > now) out.push([m.at, m.key, on[m.key] === "sound" ? 1 : 0]);
      });
    }
    return out.sort(function (a, b) { return a[0] - b[0]; });
  }

  function stop() {
    if (native && native.adhanPlaying()) native.stopAdhan();
    if (audio) { audio.onended = audio.onerror = null; audio.pause(); audio.removeAttribute("src"); audio = null; }
    if (after) { var go = after; after = null; go(); }
    if (listeners) listeners(null);
  }

  /* Plays on this page. What was playing waits, and goes on afterwards. */
  function play(key, resume, id) {
    var kind = key === "fajr" ? "fajr" : "day";
    stop();
    var film = document.querySelector(".tvp video"), radio = Player.isPlaying(), tv = film && !film.paused;
    if (radio) Player.pause();
    if (tv) film.pause();
    after = function () { if (resume && radio) Player.resume(); if (resume && tv && document.contains(film)) film.play(); };
    audio = new Audio(file(kind, id || voice(kind)));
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

    /* Minutes before each prayer for a reminder, 0 = none. */
    BEFORE: [0, 5, 10, 15, 20, 30],
    before: before,
    setBefore: function (minutes) { Store.set("adhan_before", minutes); return this.sync(!!minutes); },

    /* Hands the times to the phone: at every start and after every change. ask = may open permission pages. */
    sync: function (ask) {
      Ramadan.sync(); // the same occasions
      if (!native) return {};
      try { return JSON.parse(native.setAdhan(JSON.stringify({ city: Prayer.getCityName(Prayer.currentCityId()), calls: plan(DAYS), voice: { day: file("day", voice("day")), fajr: file("fajr", voice("fajr")) } }), !!ask)) || {}; } catch (e) { return {}; }
    },

    /* kind: "day" or "fajr". */
    voices: function (kind) {
      var own = ownName(kind);
      return VOICES[kind].concat(own ? [{ id: OWN, name: own, from: T("من هاتفك", "From your phone") }] : []);
    },
    voice: voice,
    choose: function (kind, id) {
      var all = Store.get("adhan_voice", null) || {};
      all[kind] = id; Store.set("adhan_voice", all);
      return this.sync(false);
    },
    canPick: !!(native && native.pickAdhan),
    pick: function (kind) { native.pickAdhan(kind); },
    picked: function (kind, name) {
      var all = Store.get("adhan_own", null) || {};
      all[kind] = name || T("ملف صوتي", "Sound file"); Store.set("adhan_own", all);
      this.choose(kind, OWN);
    },
    /* Plays one of them. The phone plays its own files itself. */
    hear: function (kind, id) {
      if (id !== OWN) { play(kind === "fajr" ? "fajr" : "duhr", true, id); return; }
      stop();
      native.hearAdhan(kind, OWN);
    },

    play: play,
    stop: stop,
    playing: function () { return !!audio || !!(native && native.adhanPlaying()); },

    /* Called every minute: the adhan here, and the pause of the radio for those who chose it. */
    check: function (paused, soon) {
      var from = checked, now = checked = Date.now(), id = Prayer.currentCityId(), due = null, early = before();
      if (!id) return;
      if (early && !native) [0, 1].forEach(function (day) { // the reminder for Fajr may fall on the evening before
        Prayer.moments(id, day).forEach(function (m) { var t = m.at - early * 60000; if (t > from && t <= now && now - t < LATE_MS) soon(m.key, early); });
      });
      Prayer.moments(id, 0).forEach(function (m) { if (m.at > from && m.at <= now && now - m.at < LATE_MS) due = m.key; });
      if (!due) return;
      var pause = Store.get("prayer_pause", false);
      if (!native && modes()[due]) play(due, !pause);
      else if (pause && Player.isPlaying()) { Player.pause(); paused(due); }
    }
  };
})();
