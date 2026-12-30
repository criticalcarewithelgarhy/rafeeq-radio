#!/usr/bin/env python3
"""For the screenshots only: made-up matches, and a page that opens a section by itself.
Usage: scripts/shot-feeds.py <site folder>   then open shot.html?open=4829&view=table&lang=ar (add &menu=1 for the open menu)"""
import json, pathlib, shutil, sys, time

site = pathlib.Path(sys.argv[1])
teams = json.loads((pathlib.Path(__file__).resolve().parent.parent / "server/teams-ar.json").read_text())
now, names = int(time.time()) // 3600 * 3600, list(teams)[:20]
match = lambda i: {"t": now + (i - 5) * 9 * 3600, "h": names[2 * i % 20], "a": names[(2 * i + 1) % 20], "hs": i % 4 if i < 5 else None, "as": i % 3 if i < 5 else None, "st": "ft" if i < 5 else "ns", "r": 1}
rows = [[n, 13, 12 - i // 2, 1, i // 2, 40 - i, 5 + i, 37 - i] for i, n in enumerate(names)]
leagues = [{"id": i, "ar": a, "en": e, "matches": [match(k) for k in range(10)], "table": rows} for i, a, e in (("4829", "الدوري المصري", "Egyptian League"), ("4328", "الدوري الإنجليزي", "Premier League"), ("4480", "دوري أبطال أوروبا", "Champions League"))]
(site / "feeds").mkdir(exist_ok=True)
(site / "feeds/football.json").write_text(json.dumps({"t": now, "leagues": leagues, "ar": teams, "logo": {n: "club.png" for n in names[1:]}}))
(site / "feeds/logos").mkdir(exist_ok=True)
shutil.copy(site / "assets/icon.png", site / "feeds/logos/club.png")
(site / "shot.html").write_text("""<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><body style="margin:0"><script>
var q = new URLSearchParams(location.search), P = "rafeeq.radio.";
localStorage.setItem(P + "lang", JSON.stringify(q.get("lang"))); localStorage.setItem(P + "fb_view", JSON.stringify(q.get("view") || "matches"));
var f = document.createElement("iframe"); f.src = "index.html"; f.style.cssText = "border:0;width:100vw;height:100vh;display:block";
f.onload = function () { var d = f.contentDocument; if (q.get("open")) d.querySelector('[data-feed="' + q.get("open") + '"]').click(); if (q.get("menu")) d.getElementById("btn-menu").click(); };
document.body.appendChild(f);
</script>""")
