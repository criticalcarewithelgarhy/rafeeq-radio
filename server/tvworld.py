#!/usr/bin/env python3
"""Collects free TV channels of the whole world from iptv-org into small files that the app reads (js/tv.js):
tv/index.json ({t, total, countries: {code: channels}, kinds: {type: channels}}), tv/<code>.json, tv/kind-<type>.json
without the dead ones, and tv/all.json for searching.
Usage: server/tvworld.py <output folder> [--quick]      (--quick: does not test the channels)
       server/tvworld.py <output folder> --arabic       every four hours: only tv-main.json (the channels of server/tv-main.json)
                                                        and tv-arabic.json (iptv-org's Arabic list), tested down to the video

Once a day. A channel is {id, name, logo, cat, cc, urls, health}: "ok" answered from the server, "dead" did not,
"unknown" may be closed only to the server's country. The ids are the same as in Rafeeq TV's Arabic list."""
import collections, hashlib, http.client, json, os, pathlib, random, re, sys, time, urllib.error, urllib.parse, urllib.request, zlib
from concurrent.futures import ThreadPoolExecutor

LIST = "https://iptv-org.github.io/"
AGENT = {"User-Agent": "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/140 Safari/537.36", "Origin": "https://rafeeq.elgarhy.uk"}
INTERNATIONAL = "INT"
THREADS, WAIT = 32, 7
# The types of js/tv.js (TYPES) and the categories in each.
KINDS = {"news": "News", "religion": "Religious", "movies": "Movies Classic", "series": "Series Comedy", "kids": "Kids Animation", "sports": "Sports",
         "docs": "Documentary Education Science Outdoor Travel", "music": "Music", "variety": "Entertainment Culture Lifestyle Family Cooking Auto Relax Public",
         "business": "Business", "parliament": "Legislative"}


def fetch(url, size, wait=WAIT):
    with urllib.request.urlopen(urllib.request.Request(url, headers=AGENT), timeout=wait) as r:
        data = r.read(size)
        if data[:2] == b"\x1f\x8b": data = zlib.decompressobj(31).decompress(data, size)
        return data, r.geturl(), r.headers.get("Access-Control-Allow-Origin")


def parse(text):
    """(info line, link) pairs. Links that need special headers are left out: a browser cannot send them."""
    info, special = "", False
    for line in map(str.strip, text.splitlines()):
        if line.startswith("#EXTINF"): info, special = line, False
        elif line.startswith("#"): special = special or line.startswith("#EXTVLCOPT")
        elif line and info:
            if line.startswith("https://") and ".mpd" not in line and not special: yield info, line
            info = ""


def attr(info, name):
    m = re.search(name + r'="([^"]*)"', info)
    return m[1].strip() if m else ""


def channels(by_country, by_category, codes, homes):
    """One entry for each channel, with all its links and countries, its own country first. iptv-org lists a channel
    that is seen everywhere as "International", without its country: that comes from homes, {channel: code}."""
    cats, out = {}, {}
    for info, url in parse(by_category): cats.setdefault(url, attr(info, "group-title"))
    for info, url in parse(by_country):
        if cats.get(url) == "XXX": continue
        group = attr(info, "group-title")
        home = homes.get(attr(info, "tvg-id").split("@")[0])
        code = home or INTERNATIONAL if group == "International" else codes.get(group)
        if not code: continue
        name = info[info.rfind('",') + 2:] if '",' in info else info.rsplit(",", 1)[-1]
        name = re.sub(r"\s*(\(\d+[pi]\)|\[[^\]]*\])", "", name).strip()
        key = "iptv_" + (attr(info, "tvg-id") or f"{zlib.crc32(url.encode()):08x}")
        if not name: continue
        cat = cats.get(url, "")
        logo = attr(info, "tvg-logo")
        c = out.setdefault(key, {"id": key, "name": name[:80], "logo": logo if logo.startswith("https://") else "", "cat": "" if cat in ("General", "Undefined") else cat, "cc": [home] if home else [], "urls": []})
        if code not in c["cc"]: c["cc"].append(code)
        if url not in c["urls"] and len(c["urls"]) < 4: c["urls"].append(url)
    return list(out.values())


def probe(url):
    """Follows a playlist one step down, without taking video."""
    try:
        for step in range(2):
            data, base, cors = fetch(url, 200_000)
            if b"#EXTM3U" not in data[:2000]: return "dead"
            if not base.startswith("https://") or cors not in ("*", AGENT["Origin"]): return "unknown"  # the app may still play it
            lines = [x.strip() for x in data.decode("utf-8", "replace").splitlines() if x.strip() and not x.startswith("#")]
            if not lines: return "dead"
            if b"#EXT-X-STREAM-INF" not in data: return "ok"
            url = urllib.parse.urljoin(base, lines[0])
        return "ok"
    except urllib.error.HTTPError as e: return "dead" if e.code in (404, 410) or e.code >= 500 else "unknown"
    except (OSError, ValueError, zlib.error, http.client.HTTPException): return "dead"


def health(c):
    found = "dead"
    for u in c["urls"]:
        h = probe(u)
        if h == "ok": return h
        if h == "unknown": found = h
    return found


def probe_video(url):
    """Down to the video itself: some broadcasters give everyone the playlist and refuse the video."""
    try:
        for step in range(3):
            data, base, cors = fetch(url, 300_000, 8)
            if cors not in ("*", AGENT["Origin"]): return "dead"  # browsers refuse it
            if b"#EXTM3U" not in data[:2000]: return "ok" if len(data) > 500 and b"<html" not in data[:500].lower() else "dead"
            lines = [x.strip() for x in data.decode("utf-8", "replace").splitlines() if x.strip() and not x.startswith("#")]
            if not lines: return "dead"
            url = urllib.parse.urljoin(base, lines[0] if b"#EXT-X-STREAM-INF" in data else lines[-1])
    except urllib.error.HTTPError as e: return "geo-blocked" if e.code in (403, 451) else "dead"
    except (OSError, ValueError, zlib.error, http.client.HTTPException): pass
    return "dead"


def health_video(c):
    found = "dead"
    for u in c["urls"]:
        h = probe_video(u)
        if h == "ok": return h
        if h == "geo-blocked": found = h
    return found


def arabic(out):
    main = json.loads(pathlib.Path(__file__).with_name("tv-main.json").read_text())
    more, seen = [], set()
    for info, url in parse(fetch(LIST + "iptv/languages/ara.m3u", 20_000_000, 60)[0].decode("utf-8", "replace")):
        key = "iptv_" + (attr(info, "tvg-id") or hashlib.sha1(url.encode()).hexdigest()[:12])  # favorites are saved by it
        if key in seen: continue
        seen.add(key)
        name = attr(info, "tvg-name") or info.rsplit(",", 1)[-1].strip()
        more.append({"id": key, "name": re.sub(r"\s*(\(\d+[pi]\)|\[[^\]]*\])", "", name).strip() or name, "logo": attr(info, "tvg-logo"), "category": attr(info, "group-title"), "urls": [url]})
    if len(more) < 100: sys.exit(f"only {len(more)} Arabic channels: keeping the old lists")
    with ThreadPoolExecutor(12) as pool:
        for c, h in zip(main + more, pool.map(health_video, main + more)): c["health"] = h
    good = sum(c["health"] == "ok" for c in main + more)
    if good < len(more) // 5: sys.exit(f"only {good} answered: the network here is down")
    more.sort(key=lambda c: {"ok": 0, "geo-blocked": 1}.get(c["health"], 2))
    write(out / "tv-main.json", main)
    write(out / "tv-arabic.json", {"enabled": True, "channels": more})
    print(len(main), "+", len(more), "Arabic channels,", dict(collections.Counter(c["health"] for c in main + more)))


def write(path, data):
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")))
    os.replace(tmp, path)


def publish(folder, found):
    order = {"ok": 0, "unknown": 1, "dead": 2}
    found.sort(key=lambda c: (order[c["health"]], c["name"].lower()))
    by = collections.defaultdict(list)
    for c in found:
        for code in c["cc"]: by[code].append({k: v for k, v in c.items() if k != "cc"})
    for code, mine in by.items(): write(folder / f"{code.lower()}.json", mine)
    write(folder / "all.json", [{**c, "cc": c["cc"][0]} for c in found if c["health"] != "dead"])
    kinds = {}
    for kind, cats in KINDS.items():
        mine = [{**c, "cc": c["cc"][0]} for c in found if c["health"] != "dead" and c["cat"] in cats.split()]
        if mine: write(folder / f"kind-{kind}.json", mine); kinds[kind] = len(mine)
    write(folder / "index.json", {"t": int(time.time()), "total": len(found), "kinds": kinds, "countries": {k: len(v) for k, v in sorted(by.items())}})
    for old in folder.glob("*.json"):
        if old.stem not in ("index", "all") and old.stem.upper() not in by and old.stem.removeprefix("kind-") not in kinds: old.unlink()


def main(out, quick):
    folder = out / "tv"
    folder.mkdir(parents=True, exist_ok=True)
    text = lambda path: fetch(LIST + path, 20_000_000, 60)[0].decode("utf-8", "replace")
    codes = {c["name"]: {"UK": "GB"}.get(c["code"], c["code"]) for c in json.loads(text("api/countries.json"))}
    homes = {c["id"]: {"UK": "GB"}.get(c["country"], c["country"]) for c in json.loads(text("api/channels.json"))}
    found = channels(text("iptv/index.country.m3u"), text("iptv/index.category.m3u"), codes, homes)
    if len(found) < 1000: sys.exit(f"only {len(found)} channels: keeping the old lists")
    if quick:
        for c in found: c["health"] = "unknown"
    else:
        mixed = random.sample(found, len(found))  # spreads the work over many servers
        with ThreadPoolExecutor(THREADS) as pool:
            for c, h in zip(mixed, pool.map(health, mixed)): c["health"] = h
        good = sum(c["health"] == "ok" for c in found)
        if good < len(found) // 10: sys.exit(f"only {good} answered: the network here is down")
    publish(folder, found)
    print(len(found), "channels,", len({x for c in found for x in c["cc"]}), "countries,", dict(collections.Counter(c["health"] for c in found)))


if __name__ == "__main__":
    if len(sys.argv) < 2: sys.exit(__doc__)
    if "--arabic" in sys.argv: arabic(pathlib.Path(sys.argv[1]))
    else: main(pathlib.Path(sys.argv[1]), "--quick" in sys.argv)
