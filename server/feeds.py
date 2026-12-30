#!/usr/bin/env python3
"""Collects headlines and football results into small files that the app reads (js/news.js):
news-ar.json, news-en.json and football.json.
Usage: server/feeds.py <output folder> [news] [football]      (both when none is named)

News: headline, source, time and link only. No article text and no pictures.
Football: TheSportsDB. The free key is for development; publishing needs a paid one, in SPORTSDB_KEY."""
import calendar, email.utils, html, json, os, pathlib, re, sys, time, urllib.error, urllib.request, zlib
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor

NOW = int(time.time())
MAX_BYTES = 4_000_000

# ---------- news ----------
BBC, F24, DW, UN, SKY = "https://feeds.bbci.co.uk/", "https://www.france24.com/", "https://rss.dw.com/rdf/rss-", "https://news.un.org/feed/subscribe/", "https://www.skynewsarabia.com/rss"
NAMES = {"bbc": ("BBC عربي", "BBC News"), "f24": ("فرانس 24", "France 24"), "dw": ("DW عربية", "DW"),
         "un": ("أخبار الأمم المتحدة", "UN News"), "sky": ("سكاي نيوز عربية", "Sky News Arabia")}
# BBC Arabic answers every section with the same stories, so it is used once.
NEWS = {
    "ar": {
        "top": [("bbc", BBC + "arabic/rss.xml"), ("sky", SKY + ".xml"), ("f24", F24 + "ar/rss"), ("dw", DW + "ar-news")],
        "mideast": [("f24", F24 + "ar/%D8%A7%D9%84%D8%B4%D8%B1%D9%82-%D8%A7%D9%84%D8%A3%D9%88%D8%B3%D8%B7/rss"), ("un", UN + "ar/news/region/middle-east/feed/rss.xml")],
        "business": [("sky", SKY + "/business.xml"), ("f24", F24 + "ar/%D8%A7%D9%82%D8%AA%D8%B5%D8%A7%D8%AF/rss")],
        "science": [("sky", SKY + "/technology.xml"), ("dw", DW + "ar-sci"), ("un", UN + "ar/news/topic/health/feed/rss.xml")],
        "sport": [("sky", SKY + "/sport.xml"), ("f24", F24 + "ar/%D8%B1%D9%8A%D8%A7%D8%B6%D8%A9/rss")],
    },
    "en": {
        "top": [("bbc", BBC + "news/rss.xml"), ("f24", F24 + "en/rss"), ("dw", DW + "en-top")],
        "mideast": [("bbc", BBC + "news/world/middle_east/rss.xml"), ("f24", F24 + "en/middle-east/rss"), ("un", UN + "en/news/region/middle-east/feed/rss.xml")],
        "business": [("bbc", BBC + "news/business/rss.xml"), ("f24", F24 + "en/business-tech/rss"), ("dw", DW + "en-bus")],
        "science": [("bbc", BBC + "news/technology/rss.xml"), ("bbc", BBC + "news/health/rss.xml"), ("dw", DW + "en-science"), ("un", UN + "en/news/topic/health/feed/rss.xml")],
        "sport": [("bbc", BBC + "sport/football/rss.xml"), ("f24", F24 + "en/sport/rss")],
    },
}
PER_FEED, PER_SECTION, MAX_DAYS = 20, 40, 14
# News of the reader's own country: stories from every feed above and these, told by the words in the headline.
WIDE = {"ar": [("sky", SKY + "/middle-east.xml"), ("un", UN + "ar/news/region/africa/feed/rss.xml")], "en": [("bbc", BBC + "news/world/africa/rss.xml"), ("bbc", BBC + "news/world/europe/rss.xml")]}
WHOLE = {"en": {"GB": [("bbc", BBC + "news/uk/rss.xml")], "US": [("bbc", BBC + "news/world/us_and_canada/rss.xml")]}}  # all of it is about that country
PER_COUNTRY, COUNTRY_DAYS = 8, 4
COUNTRIES = {  # Arabic, English. Arabic words are written without "the" and their endings, see about()
    "EG": ("مصر,قاهرة,إسكندرية,السيسي,سيناء", "Egypt,Egyptian,Egyptians,Cairo,Alexandria,Sisi"), "SA": ("سعودي,الرياض,جدة", "Saudi,Riyadh,Jeddah"),
    "AE": ("إمارات,دبي,أبوظبي,أبو ظبي,شارقة,عبدالله بن زايد,محمد بن زايد", "UAE,Emirates,Emirati,Dubai,Abu Dhabi"), "KW": ("كويت", "Kuwait,Kuwaiti"), "QA": ("قطر,دوحة", "Qatar,Qatari,Doha"),
    "BH": ("بحرين,منامة", "Bahrain,Bahraini,Manama"), "OM": ("سلطنة عمان,سلطنة عُمان,عُمان,مسقط", "Oman,Omani,Muscat"), "JO": ("أردن,عمّان", "Jordan,Jordanian,Amman"),
    "LB": ("لبنان,بيروت", "Lebanon,Lebanese,Beirut"), "SY": ("سوري,سوريا,دمشق,حلب", "Syria,Syrian,Syrians,Damascus,Aleppo"),
    "IQ": ("عراق,بغداد,كردستان العراق", "Iraq,Iraqi,Baghdad"), "PS": ("فلسطين,غزة,القدس,الضفة الغربية", "Palestine,Palestinian,Palestinians,Gaza,West Bank"),
    "YE": ("يمن,صنعاء,حوثي", "Yemen,Yemeni,Sanaa,Houthi,Houthis"), "LY": ("ليبيا,ليبي,بنغازي", "Libya,Libyan,Benghazi"), "TN": ("تونس", "Tunisia,Tunisian,Tunis"),
    "DZ": ("الجزائر,جزائري", "Algeria,Algerian,Algiers"), "MA": ("المغرب,مغربي,الرباط", "Morocco,Moroccan,Rabat,Casablanca"), "SD": ("سودان,خرطوم,دارفور", "Sudan,Sudanese,Khartoum,Darfur"),
    "MR": ("موريتانيا,موريتاني,نواكشوط", "Mauritania,Mauritanian,Nouakchott"), "SO": ("صومال,مقديشو", "Somalia,Somali,Mogadishu"), "GB": ("بريطانيا,بريطاني,لندن", "UK,Britain,British,England,London,Scotland,Wales"),
    "US": ("ترامب,الولايات المتحدة,نيويورك", "Trump,New York,White House"), "FR": ("فرنسا,فرنسي,باريس,ماكرون", "France,French,Paris,Macron"), "DE": ("ألمانيا,ألماني,برلين", "Germany,German,Germans,Berlin"),
    "TR": ("تركيا,تركي,أنقرة,إسطنبول,أردوغان", "Turkey,Turkish,Ankara,Istanbul,Erdogan")}
NOT = {"SD": "جنوب السودان|South Sudan", "MA": "صلاة المغرب|أذان المغرب", "JO": "Michael Jordan|Jordan Henderson"}


def download(url):
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (compatible; RafeeqRadio)"})
    with urllib.request.urlopen(req, timeout=20) as r:
        data = r.read(MAX_BYTES + 1)
    if data[:2] == b"\x1f\x8b":  # some send it packed without being asked
        data = zlib.decompressobj(31).decompress(data, MAX_BYTES + 1)
    if len(data) > MAX_BYTES: raise ValueError("too big")
    return data


def when(text):
    text = (text or "").strip()
    try: return int(email.utils.parsedate_to_datetime(text).timestamp())
    except (ValueError, TypeError): pass
    m = re.match(r"(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.\d+)?Z$", text)
    return calendar.timegm(time.strptime(m[1], "%Y-%m-%dT%H:%M:%S")) if m else 0


def parse_feed(data, source):
    """RSS 2.0 or RDF. Headlines without a time or a web link are left out."""
    if b"<!ENTITY" in data: raise ValueError("entities are not accepted")
    out = []
    for item in ET.fromstring(data).iter():
        if item.tag.rsplit("}", 1)[-1] != "item": continue
        f = {}
        for c in item: f.setdefault(c.tag.rsplit("}", 1)[-1], (c.text or "").strip())
        title = re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", "", f.get("title", "")))).strip()
        t = min(when(f.get("pubDate") or f.get("date")), NOW)
        if title and re.match(r"https?://", f.get("link", "")) and t: out.append({"h": title[:220], "u": f["link"], "s": source, "t": t})
    return out


def merge(items):
    """Newest first, each story once."""
    seen, out = set(), []
    for i in sorted(items, key=lambda i: -i["t"]):
        keys = {i["h"], i["u"].split("?")[0]}
        if NOW - i["t"] > MAX_DAYS * 86400 or keys & seen: continue
        seen |= keys
        out.append(i)
    return out[:PER_SECTION]


def read(path):
    try: return json.loads(path.read_text())
    except (OSError, ValueError): return {}


def write(path, data):
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")))
    os.replace(tmp, path)  # readers never see half a file


def about(country, lang):
    """A pattern for headlines about a country. Whole words only: مصرع is not مصر."""
    words = "|".join(map(re.escape, COUNTRIES[country][lang == "en"].split(",")))
    if lang == "en": return re.compile(rf"\b(?:{words})\b")
    return re.compile(f"(?<![\u0621-\u0652])[وف]?(?:ال|[بلك]|بال|لل|كال)?(?:{words})(?:ة|ي|ية|ين|يين|يون|يات)?(?![\u0621-\u0652])")


def local(stories, lang, whole):
    """The newest few for each country."""
    out = {}
    for c in COUNTRIES:
        told, skip = about(c, lang), re.compile(NOT.get(c, "(?!)"))
        mine = merge(whole.get(c, []) + [i for i in stories if told.search(i["h"]) and not skip.search(i["h"])])
        mine = [i for i in mine if NOW - i["t"] < COUNTRY_DAYS * 86400][:PER_COUNTRY]
        if mine: out[c] = mine
    return out


def news(out):
    before = {lang: read(out / f"news-{lang}.json") for lang in NEWS}
    def get(job):
        lang, section, key, url = job
        name = NAMES[key][lang == "en"]
        try: return sorted(parse_feed(download(url), name), key=lambda i: -i["t"])
        except Exception as e:
            print("news:", lang, section, name, "failed:", e, file=sys.stderr)
            old = before[lang]
            return [i for i in old.get("sections", {}).get(section, []) + old.get("local", {}).get(section, []) if i["s"] == name]  # keep the last ones
    jobs = [(lang, section, key, url) for lang in NEWS for section in NEWS[lang] for key, url in NEWS[lang][section]]
    jobs += [(lang, "", key, url) for lang in WIDE for key, url in WIDE[lang]] + [(lang, c, key, url) for lang in WHOLE for c in WHOLE[lang] for key, url in WHOLE[lang][c]]
    with ThreadPoolExecutor(8) as pool: results = list(pool.map(get, jobs))
    for lang in NEWS:
        sections = {s: merge([i for job, r in zip(jobs, results) if job[:2] == (lang, s) for i in r[:PER_FEED]]) for s in NEWS[lang]}
        near = local([i for job, r in zip(jobs, results) if job[0] == lang for i in r], lang, {c: [i for job, r in zip(jobs, results) if job[:2] == (lang, c) for i in r] for c in WHOLE.get(lang, {})})
        write(out / f"news-{lang}.json", {"t": NOW, "sections": sections, "local": near})
        print(lang, {s: len(v) for s, v in sections.items()}, {c: len(v) for c, v in near.items()})


# ---------- football ----------
LEAGUES = [("4829", "الدوري المصري", "Egyptian League"), ("4480", "دوري أبطال أوروبا", "Champions League"), ("4328", "الدوري الإنجليزي", "Premier League"),
           ("4335", "الدوري الإسباني", "La Liga"), ("4332", "الدوري الإيطالي", "Serie A"), ("4331", "الدوري الألماني", "Bundesliga"), ("4334", "الدوري الفرنسي", "Ligue 1")]
CUP = "4480"
KEY = os.environ.get("SPORTSDB_KEY", "123")
API = f"https://www.thesportsdb.com/api/v1/json/{KEY}/"
BADGE = "https://r2.thesportsdb.com/images/media/team/badge/"
PAUSE = 3  # the free key allows 30 requests a minute
DONE = {"FT", "AET", "PEN", "Match Finished"}
OFF = {"PST": "off", "CANC": "off", "ABD": "off", "Postponed": "off", "Match Postponed": "off", "Cancelled": "off"}


def season():
    y, m = time.gmtime(NOW)[:2]
    return f"{y}-{y + 1}" if m >= 7 else f"{y - 1}-{y}"


def api(path):
    wait = 0
    for _ in range(5):
        time.sleep(PAUSE + wait)
        try: return json.loads(download(API + path))
        except urllib.error.HTTPError as e:  # 429: it says how long to wait
            error, wait = e, min(int(e.headers.get("Retry-After") or 20), 90)
        except (ValueError, urllib.error.URLError, TimeoutError) as e: error, wait = e, 20
    raise RuntimeError(f"{path}: {error}")


def match(e):
    stamp, status = e.get("strTimestamp") or f"{e['dateEvent']}T{e.get('strTime') or '00:00:00'}", e.get("strStatus") or ""
    score = [None if e.get(k) in (None, "") else int(e[k]) for k in ("intHomeScore", "intAwayScore")]
    state = "off" if status in OFF or e.get("strPostponed") == "yes" else "ft" if status in DONE and None not in score else "ns"
    return {"t": calendar.timegm(time.strptime(stamp[:19], "%Y-%m-%dT%H:%M:%S")), "h": e["strHomeTeam"], "a": e["strAwayTeam"],
            "hs": score[0], "as": score[1], "st": state, "r": int(e.get("intRound") or 0)}


def note_logos(events, logos):
    """Remembers the picture file of each club."""
    for e in events:
        for s in ("Home", "Away"):
            m = re.fullmatch(re.escape(BADGE) + r"([\w-]+\.png)", e.get(f"str{s}TeamBadge") or "")
            if m: logos[e[f"str{s}Team"]] = m[1]


def fetch_logos(files, folder):
    """Keeps small copies here, so that the app asks no other site for them."""
    folder.mkdir(exist_ok=True)
    def get(name):
        try: data = download(BADGE + name + "/tiny")
        except Exception as e: return print("logo:", name, "failed:", e, file=sys.stderr)
        if data[:8] == b"\x89PNG\r\n\x1a\n" and len(data) < 200_000:
            (folder / (name + ".tmp")).write_bytes(data)
            os.replace(folder / (name + ".tmp"), folder / name)
    with ThreadPoolExecutor(4) as pool: list(pool.map(get, [f for f in sorted(files) if not (folder / f).exists()]))


def stale(saved):
    """Finished rounds never change; the rest are asked for again, often only around their matches."""
    if not saved: return True
    waiting = [m for m in saved["m"] if m["st"] == "ns"]
    if any(m["t"] - 1800 < NOW < m["t"] + 5 * 3600 for m in waiting): return True
    return (bool(waiting) or not saved["m"] or any(m["st"] == "off" for m in saved["m"])) and NOW - saved["t"] > 12 * 3600


def table(matches):
    rows = {}
    for m in matches:
        for team, us, them in ((m["h"], m["hs"], m["as"]), (m["a"], m["as"], m["hs"])):
            r = rows.setdefault(team, [team, 0, 0, 0, 0, 0, 0, 0])  # team, played, won, drawn, lost, for, against, points
            if m["st"] != "ft": continue
            won, drew = us > them, us == them
            for i, n in enumerate((1, won, drew, us < them, us, them, 3 * won + drew), 1): r[i] += n
    return sorted(rows.values(), key=lambda r: (-r[7], -(r[5] - r[6]), -r[5], r[0]))


def shown(matches):
    """This week's matches; between seasons or in a break, the nearest ones."""
    m = sorted(matches, key=lambda m: (m["t"], m["h"]))
    near = [x for x in m if NOW - 4 * 86400 < x["t"] < NOW + 8 * 86400]
    past, coming = [x for x in m if x["t"] <= NOW][-10:], [x for x in m if x["t"] > NOW][:10]
    ids = {id(x) for x in near} | ({id(x) for x in past} if not any(x["t"] <= NOW for x in near) else set()) | ({id(x) for x in coming} if not any(x["t"] > NOW for x in near) else set())
    return [x for x in m if id(x) in ids]


def football(out):
    store, names, year = out / "football-rounds.json", json.loads((pathlib.Path(__file__).parent / "teams-ar.json").read_text()), season()
    saved = read(store)
    if saved.get("season") != year: saved = {"season": year, "leagues": {}}
    logos = saved.setdefault("logos", {})
    autumn = calendar.timegm((int(year[:4]), 9, 1, 0, 0, 0))  # the summer qualifiers share round numbers with the league phase

    def publish():
        leagues, unknown = [], set()
        for lid, ar, en in LEAGUES:
            rounds = saved["leagues"].get(lid, {}).get("rounds", {}).items()
            everything = [m for _, r in rounds for m in r["m"]]
            if not everything: continue
            counted = [m for n, r in rounds if int(n) < 100 for m in r["m"] if lid != CUP or m["t"] >= autumn]
            leagues.append({"id": lid, "ar": ar, "en": en, "matches": shown(everything), "table": table(counted)})
        used = {t for lg in leagues for t in [x for m in lg["matches"] for x in (m["h"], m["a"])] + [r[0] for r in lg["table"]]}
        fetch_logos({logos[t] for t in used if t in logos}, out / "logos")
        write(out / "football.json", {"t": NOW, "leagues": leagues, "ar": {t: names[t] for t in sorted(used) if t in names},
                                      "logo": {t: logos[t] for t in sorted(used) if t in logos and (out / "logos" / logos[t]).exists()}})
        return {lg["en"]: (len(lg["matches"]), len(lg["table"])) for lg in leagues}, sorted(used - names.keys())

    for lid, _, en in LEAGUES:
        mine = saved["leagues"].setdefault(lid, {"rounds": {}, "t": 0})
        try:
            if NOW - mine["t"] > 6 * 3600:
                events = [e for q in ("eventspastleague", "eventsnextleague") for e in (api(f"{q}.php?id={lid}").get("events") or [])]
                note_logos(events, logos)
                near = [int(e.get("intRound") or 0) for e in events]
                mine["last"] = max([r for r in near if 0 < r < 100] + [mine.get("last", 0)])
                mine["extra"] = sorted({r for r in near if r >= 100} | set(mine.get("extra", [])))  # knockout rounds
                mine["t"] = NOW
            for r in [*range(1, mine["last"] + 2), *mine["extra"]]:
                if not stale(mine["rounds"].get(str(r))): continue
                events = api(f"eventsround.php?id={lid}&r={r}&s={year}").get("events") or []
                note_logos(events, logos)
                mine["rounds"][str(r)] = {"t": NOW, "m": [match(e) for e in events]}
                write(store, saved)  # a stopped run goes on from here
            if NOW - mine.get("logos", 0) > 24 * 3600:  # clubs without a logo: ask for a round they play in
                for r in range(1, mine["last"] + 1):
                    teams = {m[k] for m in mine["rounds"][str(r)]["m"] if lid != CUP or m["t"] >= autumn for k in "ha"}
                    if teams - logos.keys(): note_logos(api(f"eventsround.php?id={lid}&r={r}&s={year}").get("events") or [], logos)
                mine["logos"] = NOW
        except Exception as e: print("football:", en, "failed:", e, file=sys.stderr)  # what is saved is still used
        write(store, saved)
        counts, unknown = publish()
    print(counts)
    if unknown: print("no Arabic name:", unknown, file=sys.stderr)


if __name__ == "__main__":
    if len(sys.argv) < 2: sys.exit(__doc__)
    folder, what = pathlib.Path(sys.argv[1]), sys.argv[2:] or ["news", "football"]
    folder.mkdir(parents=True, exist_ok=True)
    if "news" in what: news(folder)
    if "football" in what: football(folder)
