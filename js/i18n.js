/* رفيق · راديو — Arabic or English. Loaded first, in the page head.
   In code: T("عربي", "English"). In index.html: the Arabic is the text itself and the English
   sits next to it in data-en (text), data-en-label, data-en-placeholder or data-en-title.
   The page reloads when the language changes, so every text is chosen only once. */
(function () {
  "use strict";
  var KEY = "rafeeq.radio.lang", en = false, first = false;
  /* The first time, the language of the phone decides: Arabic for Arabic, English for any other. Who used
     Rafeeq before keeps what they had, also those of version 1 of the Android app. */
  try {
    en = localStorage.getItem(KEY) === '"en"';
    first = !Object.keys(localStorage).some(function (k) { return k.indexOf("rafeeq.radio.") === 0; }) && (!(window.RafeeqNative && RafeeqNative.oldData) || RafeeqNative.oldData() === "");
    // Android may close the first screen while it loads and open it again. The app then gives no answer at all: the next load decides.
    if (first) {
      en = !/^ar\b/i.test((navigator.languages || [])[0] || navigator.language || "ar");
      localStorage.setItem(KEY, en ? '"en"' : '"ar"');
    }
  } catch (e) {}
  var root = document.documentElement;
  root.lang = en ? "en" : "ar";
  root.dir = en ? "ltr" : "rtl";

  window.T = function (ar, english) { return en ? english : ar; };
  window.Lang = {
    en: en,
    first: first, // the first visit
    /* css/app-ltr.css is css/app.css mirrored by scripts/make-ltr.py. */
    stylesheet: en ? "css/app-ltr.css" : "css/app.css",
    /* 3 stations, 1 station. shown = the number as it should be written. */
    count: function (shown, ar, one, many) { return this.digits(shown) + " " + (en ? (String(shown) === "1" ? one : many || one + "s") : ar); },
    digits: function (n) { return en ? String(n) : String(n).replace(/\d/g, function (d) { return "٠١٢٣٤٥٦٧٨٩"[d]; }); },
    /* For searching: small letters, no marks, one form for letters that people type in different ways. */
    plain: function (s) {
      s = String(s).toLowerCase();
      if (s.normalize) s = s.normalize("NFD"); // é is e and a mark, أ is ا and a mark
      return s.replace(/[\u0300-\u036f\u064b-\u065f\u0670\u0640]/g, "").replace(/ة/g, "ه").replace(/ى/g, "ي");
    },
    /* Puts the English texts of index.html in place. */
    apply: function () {
      if (!en) return;
      document.title = "Rafeeq";
      [["data-en", null], ["data-en-label", "aria-label"], ["data-en-placeholder", "placeholder"], ["data-en-title", "title"]].forEach(function (p) {
        Array.prototype.forEach.call(document.querySelectorAll("[" + p[0] + "]"), function (n) {
          if (p[1]) n.setAttribute(p[1], n.getAttribute(p[0])); else n.textContent = n.getAttribute(p[0]);
        });
      });
    },
    set: function (lang) {
      try { localStorage.setItem("rafeeq.radio.lang", JSON.stringify(lang)); } catch (e) {}
      if (window.RafeeqNative && RafeeqNative.setLang) RafeeqNative.setLang(lang);
      location.reload();
    }
  };
})();
