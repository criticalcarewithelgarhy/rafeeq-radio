#!/usr/bin/env python3
"""Mirrors css/app.css (right to left) into css/app-ltr.css for English. Run after changing app.css:
   python3 scripts/make-ltr.py            writes the file
   python3 scripts/make-ltr.py --check    fails if it is out of date"""
import pathlib, re, sys

root = pathlib.Path(__file__).resolve().parent.parent / "css"
SPLIT = re.compile(r"\s+(?![^(]*\))")  # spaces that are not inside calc(), max()…


def value(prop, v):
    v = re.sub(r"\b(left|right)\b", lambda m: "right" if m[1] == "left" else "left", v)
    parts = SPLIT.split(v.strip())
    if prop in ("margin", "padding") and len(parts) == 4: v = " ".join([parts[0], parts[3], parts[2], parts[1]])
    if prop == "border-radius" and len(parts) == 4: v = " ".join([parts[1], parts[0], parts[3], parts[2]])
    if prop == "direction" and parts[0] == "rtl": v = "ltr"
    return v.replace("translateX(100%)", "translateX(-100%)")


def body(m):
    selector, inside = m[1], m[2]
    # Centred boxes, the drifting clock (moved by code) and the globe's own labels are the same both ways.
    if "left: 50%" in inside or ".so-clock" in selector or ".globe-country" in selector:
        return m[0].replace("direction: rtl", "direction: ltr")
    def rule(d):
        prop = re.sub(r"(^|-)(left|right)(?=-|$)", lambda x: x[1] + ("right" if x[2] == "left" else "left"), d[2])
        return d[1] + prop + d[3] + value(d[2], d[4]) + d[5]
    return selector + "{" + re.sub(r"(^|[;\s])([a-z-]+)(:\s*)([^;{}]+?)(\s*(?:;|$))", rule, inside) + "}"


css = (root / "app.css").read_text()
css = re.sub(r"/\*.*?\*/", "", css, flags=re.S)
css = re.sub(r"\n\s*\n+", "\n", css)
out = "/* Made by scripts/make-ltr.py from app.css. Do not edit. */\n" + re.sub(r"([^{}]*)\{([^{}]*)\}", body, css).lstrip()
target = root / "app-ltr.css"
if "--check" in sys.argv:
    sys.exit(0 if target.exists() and target.read_text() == out else "css/app-ltr.css is out of date: run scripts/make-ltr.py")
target.write_text(out)
