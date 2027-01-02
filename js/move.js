/* رفيق — takes in what radio.elgarhy.uk hands over (server/radio/index.html). Loaded first of all.
   Browsers keep favorites, the alarm and settings per address; the old address sends them in the part of the
   link after "#", which is never sent to a server. What this address already has is kept.
   Also remembers which direct link opened the page, before other scripts clean the address. */
(function () {
  "use strict";
  var OLD = "radio.elgarhy.uk", P = "rafeeq.radio.";
  var m = /^#move=(.+)$/.exec(location.hash);
  if (m) {
    var link = "";
    try {
      var got = JSON.parse(decodeURIComponent(m[1]));
      if (/^#(s=[\w%.-]+|headlines|football|tv)$/.test(got.link)) link = got.link;
      // Only from the old address: a link made by someone else must not fill in stations.
      if (document.referrer.split("/")[2] === OLD) Object.keys(got.data).forEach(function (k) {
        if (localStorage.getItem(P + k) === null) localStorage.setItem(P + k, String(got.data[k]));
      });
    } catch (e) {}
    history.replaceState(null, "", location.pathname + location.search + link);
  }
  window.RafeeqLink = location.hash;
})();
