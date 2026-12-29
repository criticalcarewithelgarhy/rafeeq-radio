#!/usr/bin/env python3
"""Makes the website: the radio only. Leaves out the TV screens and the native player, which belong to
the Android app. With --app: the screens of the store app, which keeps the native player.
Usage: scripts/build-site.py [--app] <empty output folder>"""
import pathlib, re, shutil, sys

root, out = pathlib.Path(__file__).resolve().parent.parent, pathlib.Path(sys.argv[-1])
app = sys.argv[1] == "--app"
if out.exists() and any(out.iterdir()): sys.exit(f"{out} is not empty")
out.mkdir(parents=True, exist_ok=True)
for folder in ("assets", "css", "data", "js"):
    shutil.copytree(root / folder, out / folder, ignore=shutil.ignore_patterns("tv.js", *(["news.js"] if app else ["player-native.js"])))
for name in ("manifest.json", "config.xml"): shutil.copy2(root / name, out / name)


def cut(text, pattern, what):
    text, n = re.subn(pattern, "", text, flags=re.S | re.M)
    if n != 1: sys.exit(f"{what}: found {n} times, expected once")
    return text


html = (root / "index.html").read_text()
html = cut(html, r"^ *<button id=\"mode-tv\"[^\n]*\n", "TV button")
html = cut(html, r"^ *<div id=\"tv-cats\"[^\n]*\n", "TV menu")
html = cut(html, r"^ *<!-- TV channels: Android app only.*?</section>\n", "TV screen")
html = cut(html, r"^  <div id=\"tv-form\".*?^  </div>\n", "TV source form")
html = cut(html, r"^ *<script src=\"js/tv\.js\"></script>\n", "tv.js")
if app:  # Google Play has extra rules for apps with news
    html = cut(html, r"^ *<!-- Parts of the app -->\n.*?<div id=\"feed-cats\"[^\n]*\n", "radio/news switch")
    html = cut(html, r"^ *<!-- Headlines and football.*?<div id=\"feed-view\"[^\n]*\n", "news screen")
    html = cut(html, r"^ *<script src=\"js/news\.js\"></script>\n", "news.js")
else: html = cut(html, r"^ *<script src=\"js/player-native\.js\"></script>\n", "player-native.js")
if re.search(r'id="(tv-|mode-tv)|js/tv\.js', html) or app and re.search(r'id="(mode|feed)-|js/news\.js', html): sys.exit("parts left in index.html that do not belong there")
if app:
    (out / "index.html").write_text(html)
    sys.exit()  # no caches in the app, so no versions and no service worker
sw = cut((root / "sw.js").read_text(), r"^ *'/js/tv\.js',\n", "tv.js in sw.js")
sw = re.sub(r"^ *'/js/player-native\.js',\n", "", sw, flags=re.M)
# Cloudflare keeps styles and scripts for hours. The version in each address makes sure that a new page
# never gets old ones; it is the number of the cache in sw.js, so raise that for every release.
version = re.search(r"rafeeq-v(\d+)", sw).group(1)
i18n = (out / "js/i18n.js").read_text()
html, a = re.subn(r'(<script src="js/[\w-]+\.js)"', rf'\1?v={version}"', html)
sw, b = re.subn(r"('/(?:js|css)/[\w-]+\.(?:js|css))'", rf"\1?v={version}'", sw)
i18n, c = re.subn(r'("css/[\w-]+\.css)"', rf'\1?v={version}"', i18n)
if c != 2 or a + c != b: sys.exit(f"versions: {a} scripts and {c} styles in the page, {b} in sw.js")
(out / "index.html").write_text(html)
(out / "sw.js").write_text(sw)
(out / "js/i18n.js").write_text(i18n)
missing = [p for p in re.findall(r"'/([^'?]+)'", sw) if not (out / p).exists()]
if missing: sys.exit(f"sw.js lists missing files: {missing}")
print("site ready:", out)
