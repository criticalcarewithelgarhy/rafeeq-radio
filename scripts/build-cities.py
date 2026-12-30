#!/usr/bin/env python3
"""Builds data/cities.json: the towns that name the user's position, so that it never leaves the device.
Usage: scripts/build-cities.py <folder> with cities15000.txt and alt/<CC>.zip for the Arab countries,
both from https://download.geonames.org/export/dump/ (alt = its alternatenames folder). GeoNames, CC BY 4.0.
Output: [[lat, lng, country code, English name, Arabic name], ...]"""
import json, pathlib, re, sys, unicodedata, zipfile

src, out = pathlib.Path(sys.argv[1]), pathlib.Path(__file__).resolve().parent.parent / "data/cities.json"
MARKS = re.compile("[\u064b-\u0652\u0670\u0640]")
ARABIC = re.compile("^[\u0621-\u064a ]+$")  # leaves out Persian and Urdu letters
names, arab = {}, set()
for z in sorted((src / "alt").glob("*.zip")):
    arab.add(z.stem)
    best = {}
    for line in zipfile.ZipFile(z).read(z.stem + ".txt").decode().splitlines():
        f = (line.split("\t") + [""] * 8)[:8]
        if f[2] != "ar" or f[6] or f[7]: continue  # slang and old names
        name = re.sub("^مدينة ", "", MARKS.sub("", f[3]).strip())
        if ARABIC.match(name): best.setdefault(f[1], []).append((f[4] != "1", re.match("(محافظة|إمارة|بلدية) ", name) is not None, name))
    names.update({k: min(v, key=lambda x: x[:2])[2] for k, v in best.items()})
rows = []
for line in (src / "cities15000.txt").read_text().splitlines():
    f = line.split("\t")
    people, code, cc = int(f[14] or 0), f[7], f[8]
    if code in ("PPLX", "PPLH", "PPLQ", "PPLW") or people < (15000 if cc in arab else 100000) and not code.startswith("PPLC"): continue
    en = "".join(c for c in unicodedata.normalize("NFD", f[1]) if not unicodedata.combining(c)).replace("‘", "").replace("’", "").replace("`", "")
    ar = names.get(f[0]) or next((n for n in map(lambda n: MARKS.sub("", n).strip(), f[3].split(",")) if ARABIC.match(n)), "")
    rows.append([round(float(f[4]), 2), round(float(f[5]), 2), cc, en, ar])
rows.sort(key=lambda r: (r[2], r[3]))
out.write_text(json.dumps(rows, ensure_ascii=False, separators=(",", ":")))
print(len(rows), "towns,", out.stat().st_size // 1000, "kB, without an Arabic name:", sum(not r[4] for r in rows), "of which Arab:", [r[3] for r in rows if not r[4] and r[2] in arab][:20])
