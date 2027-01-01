#!/usr/bin/env python3
"""Makes js/zones.js: the country of every time zone, also under its older names. From the IANA time zone data.
Usage: scripts/build-zones.py <zone.tab> <backward>   (both from data.iana.org/time-zones/data)"""
import pathlib, sys

zones = {}
for line in open(sys.argv[1], encoding="utf-8"):
    if line[0] != "#": cc, _, zone = line.split("\t")[:3]; zones[zone.strip()] = cc
for line in open(sys.argv[2], encoding="utf-8"):
    part = line.split("#")[0].split()
    if len(part) >= 3 and part[0] == "Link" and part[1] in zones and "/" in part[2] and not part[2].startswith("Etc/"): zones.setdefault(part[2], zones[part[1]])
by = {}
for zone, cc in zones.items(): by.setdefault(cc, []).append(zone)
text = ",".join(f'{cc}:"{" ".join(sorted(by[cc]))}"' for cc in sorted(by))
out = pathlib.Path(__file__).resolve().parent.parent / "js/zones.js"
out.write_text("/* The country of every time zone, made by scripts/build-zones.py from the IANA time zone data (public domain). */\nwindow.RAFEEQ_ZONES = {" + text + "};\n")
print(len(zones), "zones,", len(by), "countries,", out.stat().st_size, "bytes")
