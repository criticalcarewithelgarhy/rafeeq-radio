/* رفيق — the move from radio.elgarhy.uk to rafeeq.elgarhy.uk. Loaded first of all.
   Browsers keep favorites, the alarm and settings per address, so the old address hands them over in the
   part of the link after "#", which is never sent to a server. What the new address already has is kept.
   Also remembers which direct link opened the page, before other scripts clean the address. */
(function () {
  "use strict";
  var OLD = "radio.elgarhy.uk", NEW = "https://rafeeq.elgarhy.uk/", P = "rafeeq.radio.";
  if (!window.RafeeqNative && !window.tizen && location.hostname === OLD) {
    var data = {};
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (k.indexOf(P) === 0 && !/^cache/.test(k.slice(P.length))) data[k.slice(P.length)] = localStorage.getItem(k);
      }
    } catch (e) {}
    location.replace(NEW + location.search + "#move=" + encodeURIComponent(JSON.stringify({ link: location.hash, data: data })));
    return;
  }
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
