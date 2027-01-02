/* Station sources: the curated seed list, Radio Browser (open directory of tens of
   thousands of stations) and mp3quran.net (one radio per Quran reciter).
   Lists are paged (60 at a time) and cached so the app keeps working when a
   directory is down. */
(function () {
  "use strict";

  var RB_SERVERS = [
    "https://de1.api.radio-browser.info",
    "https://fi1.api.radio-browser.info",
    "https://de2.api.radio-browser.info",
    "https://nl1.api.radio-browser.info"
  ];
  var PAGE = 60;
  var CACHE_MS = 12 * 3600e3, FOLDER_CACHE_MS = 24 * 3600e3;
  var AR = window.RAFEEQ_COUNTRIES_AR || {}, EN = window.RAFEEQ_COUNTRIES_EN || {}, LANG = T("", ".en");

  /* Shown first in the countries view, in this order. */
  var ARAB = ["EG", "SA", "AE", "KW", "QA", "BH", "OM", "JO", "LB", "PS", "SY", "IQ", "YE",
              "SD", "LY", "TN", "DZ", "MA", "MR", "SO", "DJ", "KM"];

  var CATEGORIES = [
    { id: "fav",       name: T("المفضلة", "Favorites"),          ico: "★" },
    { id: "recent",    name: T("سمعتها مؤخراً", "Recently played"),    ico: "↺", sub: T("آخر 30 محطة شغّلتها", "The last 30 stations you played") },
    { id: "mine",      name: T("محطات بلدي", "My country"),        ico: "⌂" },
    { id: "top",       name: T("الأكثر استماعاً", "Most popular"),  ico: "▲", sub: T("حول العالم", "Around the world") },
    { id: "arabic",    name: T("الدول العربية", "Arab countries"),    ico: T("ع", "A"), folder: true, sub: T("محطات كل دولة عربية", "Stations from each Arab country") },
    { id: "countries", name: T("دول العالم", "World countries"),       ico: "◍", folder: true, sub: T("الأكثر محطات أولاً", "Most stations first") },
    { id: "globe",     name: T("الكرة الأرضية", "Globe"),    ico: "⊕", sub: T("اضغط على أي مكان واسمع محطاته", "Tap any place to hear its stations") },
    { id: "genres",    name: T("الأنواع", "Genres"),          ico: "♫", folder: true, sub: T("أنواع المحطات العربية ثم العالمية", "Arabic genres, then worldwide") },
    { id: "headlines", name: T("آخر الأخبار", "Headlines"),    ico: "▤", sub: T("عناوين من مواقع الأخبار", "From news sites") },
    { id: "football",  name: T("كرة القدم", "Football"),       ico: "⚽︎", sub: T("مباريات ونتائج وترتيب", "Matches, results and tables") },
    { id: "quran",     name: T("القرآن الكريم", "Holy Quran"),    ico: "۞" },
    { id: "news",      name: T("إذاعات الأخبار", "News radio"),            ico: "◆", sub: T("إذاعات إخبارية بالعربية", "News stations in Arabic") },
    { id: "sport",     name: T("إذاعات الرياضة", "Sports radio"),            ico: "◆", sub: T("إذاعات رياضية بالعربية", "Sports stations in Arabic") },
    { id: "search",    name: T("بحث", "Search"),              ico: "⌕" }
  ];

  /* Arabic labels for the most common directory tags; others keep their original name. */
  var TAG_AR = {
    "music": "موسيقى", "pop": "بوب", "news": "أخبار", "talk": "برامج حوارية", "rock": "روك", "jazz": "جاز",
    "classical": "موسيقى كلاسيكية", "quran": "قرآن", "islamic": "إسلامية", "islam": "إسلامية", "religion": "دينية",
    "religious": "دينية", "christian": "مسيحية", "sport": "رياضة", "sports": "رياضة", "football": "كرة قدم",
    "arabic": "عربية", "arab": "عربية", "arabic music": "موسيقى عربية", "tarab": "طرب", "khaleeji": "خليجي",
    "oldies": "أغاني قديمة", "hits": "أشهر الأغاني", "top 40": "أعلى 40", "dance": "رقص", "electronic": "إلكترونية",
    "house": "هاوس", "country": "كانتري", "folk": "فولك", "traditional": "تراثية", "kids": "أطفال",
    "children": "أطفال", "80s": "الثمانينات", "90s": "التسعينات", "70s": "السبعينات", "60s": "الستينات",
    "chillout": "هادئة", "ambient": "هادئة", "lounge": "لاونج", "easy listening": "استماع هادئ",
    "hip-hop": "هيب هوب", "hiphop": "هيب هوب", "rap": "راب", "rnb": "آر أند بي", "soul": "سول", "blues": "بلوز",
    "metal": "ميتال", "alternative": "بديلة", "indie": "مستقلة", "reggae": "ريغي", "latin": "لاتينية",
    "culture": "ثقافة", "education": "تعليم", "comedy": "كوميديا", "public radio": "إذاعة عامة",
    "community radio": "إذاعة مجتمعية", "local news": "أخبار محلية", "information": "معلومات",
    "entertainment": "ترفيه", "variety": "منوعات", "world music": "موسيقى العالم", "instrumental": "موسيقى بلا غناء",
    "piano": "بيانو", "soundtrack": "موسيقى أفلام", "student": "طلابية", "regional": "إقليمية", "local": "محلية",
    "adult contemporary": "معاصرة", "charts": "قوائم الأغاني", "eclectic": "متنوعة", "hindi": "هندية",
    "bollywood": "بوليوود", "turkish": "تركية", "persian": "فارسية", "urdu": "أردية", "french": "فرنسية",
    "english": "إنجليزية", "spanish": "إسبانية", "german": "ألمانية", "greek": "يونانية", "deutsch": "ألمانية",
    "techno": "تكنو", "trance": "ترانس", "disco": "ديسكو", "funk": "فانك", "gospel": "إنجيلية", "opera": "أوبرا",
    "nasheed": "أناشيد", "anasheed": "أناشيد", "egypt": "مصر", "lebanon": "لبنان", "morocco": "المغرب",
    "algeria": "الجزائر", "tunisia": "تونس", "iraq": "العراق", "syria": "سوريا", "jordan": "الأردن",
    "palestine": "فلسطين", "saudi arabia": "السعودية", "kuwait": "الكويت", "qatar": "قطر", "dubai": "دبي",
    "rai": "راي", "chaabi": "شعبي", "shaabi": "شعبي", "mahraganat": "مهرجانات", "fm": "إف إم", "am": "إيه إم"
  };

  /* Types of radio: Arabic name, English name, and the names volunteers give it in the directory. One tile for all of them. */
  var MAX_TAGS = 4;
  var TYPES = [
    ["قرآن", "Quran", ["quran", "holy quran", "القرآن الكريم", "القرآن", "quran radio", "راديو القرآن", "coran", "koran", "quran recitation", "recitation", "تلاوات نادرة", "ابتهالات", "adhan", "murattal", "mp3quran"]],
    ["إسلامية", "Islamic", ["islamic", "islam", "islamic religion", "اسلامي", "اسلام", "إسلامي", "sunnah", "muslim", "nasheed", "anasheed"]],
    ["مسيحية", "Christian", ["christian", "gospel", "catholic", "cristiana", "christian preaching", "christian contemporary", "christian teaching", "gospel music", "bible", "worship"]],
    ["أخبار", "News", ["news", "noticias", "local news", "news talk", "actualités", "international news", "world news", "noticias locales", "information"]],
    ["برامج حوارية", "Talk", ["talk", "talk radio", "talk & speech", "radio hablada", "local talk"]],
    ["رياضة", "Sport", ["sports", "sport", "deportes", "football"]],
    ["ثقافة وتعليم", "Culture and education", ["culture", "education", "cultural", "ثقافة"]],
    ["كوميديا", "Comedy", ["comedy", "humor"]],
    ["دراما وقصص", "Drama and stories", ["old time radio", "otr", "radio drama", "audiobook", "storytelling"]],
    ["أطفال", "Children", ["children", "kids", "infantil", "disney"]],
    ["منوعات", "Variety", ["variety", "entertainment", "entretenimiento", "music variety", "música variada", "eclectic", "misc"]],
    ["موسيقى عربية", "Arabic music", ["arabic music", "arabic pop", "arabic songs", "oriental", "عربي"]],
    ["طرب", "Tarab", ["tarab", "tarab music", "fairuz", "umm kulthum", "طرب"]],
    ["شعبي ومهرجانات", "Shaabi and mahraganat", ["mahraganat", "shaabi", "chaabi", "rai"]],
    ["بوب", "Pop", ["pop", "pop music", "pop dance", "поп-музыка"]],
    ["أشهر الأغاني", "Hits", ["hits", "top 40", "top hits", "charts", "contemporary hits", "contemporary hits radio", "top charts", "mainstream"]],
    ["معاصرة", "Adult contemporary", ["adult contemporary", "hot adult contemporary", "adult hits", "contemporary"]],
    ["أغاني قديمة", "Oldies", ["oldies", "classic hits", "retro", "classics", "clásicos", "música del recuerdo", "nostalgie", "1950s", "classic"]],
    ["الستينات", "60s", ["1960s", "60s"]],
    ["السبعينات", "70s", ["1970s", "70s"]],
    ["الثمانينات", "80s", ["1980s", "80s"]],
    ["التسعينات", "90s", ["1990s", "90s"]],
    ["الألفينات", "2000s", ["2000s", "00s", "2010s"]],
    ["رومانسية", "Love songs", ["romantic", "love songs", "ballads", "baladas", "musica romantica", "baladas en español", "romance"]],
    ["روك", "Rock", ["rock", "classic rock", "pop rock", "hard rock", "soft rock", "progressive rock", "indie rock", "rock music"]],
    ["ميتال", "Metal", ["metal", "heavy metal", "hardcore"]],
    ["بديلة ومستقلة", "Alternative and indie", ["alternative", "indie", "alternative rock", "alternative / indie", "punk", "new wave"]],
    ["جاز", "Jazz", ["jazz", "smooth jazz"]],
    ["بلوز", "Blues", ["blues"]],
    ["سول وفانك", "Soul and funk", ["soul", "funk"]],
    ["هيب هوب وراب", "Hip hop and rap", ["hip hop", "rap", "hip-hop", "hiphop", "urban", "french rap"]],
    ["آر أند بي", "R&B", ["rnb", "r&b"]],
    ["ريغي", "Reggae", ["reggae", "dancehall"]],
    ["كلاسيكية", "Classical", ["classical", "classical music", "opera", "baroque"]],
    ["آلات بلا غناء", "Instrumental", ["instrumental", "piano"]],
    ["هادئة", "Calm", ["chillout", "ambient", "easy listening", "lounge", "relax", "chill", "relaxing", "downtempo"]],
    ["رقص", "Dance", ["dance", "club", "party", "eurodance"]],
    ["إلكترونية", "Electronic", ["electronic", "edm", "electro", "electronica", "electronic dance music", "drum and bass"]],
    ["هاوس", "House", ["house", "deep house", "tech house"]],
    ["تكنو", "Techno", ["techno", "hardstyle"]],
    ["ترانس", "Trance", ["trance"]],
    ["ديسكو", "Disco", ["disco"]],
    ["كانتري", "Country", ["country", "classic country", "country music"]],
    ["فولك وتراث", "Folk", ["folk", "traditional", "folk music"]],
    ["لاتينية", "Latin", ["latin", "salsa", "latino", "reggaeton", "tropical", "cumbia", "latin pop", "merengue", "bachata"]],
    ["مكسيكية", "Mexican", ["regional mexican", "música popular mexicana", "mexican music", "grupera", "música mexicana", "banda", "ranchera"]],
    ["هندية", "Indian", ["bollywood", "hindi", "akashvani", "all india radio", "tamil"]],
    ["كورية وأنمي", "K-pop and anime", ["anime", "k-pop", "kpop", "j-pop"]],
    ["موسيقى العالم", "World music", ["world music", "world", "ethnic", "african music"]],
    ["عيد الميلاد", "Christmas", ["christmas music", "christmas"]]
  ];
  TYPES.forEach(function (t) { t[2].forEach(function (k) { if (!TAG_AR[k]) TAG_AR[k] = t[0]; }); });

  function xhrJSON(url, timeoutMs) {
    return new Promise(function (resolve, reject) {
      var x = new XMLHttpRequest();
      x.open("GET", url, true);
      x.timeout = timeoutMs || 9000;
      x.onload = function () {
        if (x.status < 200 || x.status >= 300) return reject(new Error("http_" + x.status));
        try { resolve(JSON.parse(x.responseText)); } catch (e) { reject(e); }
      };
      x.onerror = x.ontimeout = function () { reject(new Error("network")); };
      x.send();
    });
  }

  /* Tries each Radio Browser mirror in turn; remembers the one that answered. */
  var rbFirst = 0;
  function rb(path) {
    var tried = 0;
    function attempt() {
      if (tried >= RB_SERVERS.length) return Promise.reject(new Error("rb_unavailable"));
      var i = (rbFirst + tried++) % RB_SERVERS.length;
      return xhrJSON(RB_SERVERS[i] + path).then(function (d) { rbFirst = i; return d; }, attempt);
    }
    return attempt();
  }

  function unique(list) {
    var seen = {};
    return list.filter(function (u) { if (!u || seen[u]) return false; seen[u] = 1; return true; });
  }
  function once(w, i, all) { return all.indexOf(w) === i; }
  function httpsFirst(urls) {
    return urls.slice().sort(function (a, b) { return (b.indexOf("https:") === 0) - (a.indexOf("https:") === 0); });
  }
  function countryName(code, fallback) { return (Lang.en ? EN : AR)[code] || fallback || code; }
  function tagLabel(t) {
    var k = (t || "").toLowerCase().trim();
    return Lang.en ? k.charAt(0).toUpperCase() + k.slice(1) : TAG_AR[k] || t;
  }

  /* Saved stations keep the words of the language they were saved in: show them in today's. */
  var OTHER = { "تلاوات": "Recitations", "تفسير": "Tafsir", "أغاني": "Songs", "أغاني أجنبية": "International songs", "بالعربية": "In Arabic", "أضفتها بنفسك": "Added by you" };
  var words = null;
  function localTags(tags) {
    if (!words) {
      words = {};
      [[TAG_AR, function (en, ar) { return [ar, tagLabel(en)]; }], [AR, function (code, ar) { return [ar, EN[code]]; }]].forEach(function (t) {
        Object.keys(t[0]).forEach(function (k) {
          var p = t[1](k, t[0][k]);
          if (Lang.en) { if (!words[p[0]]) words[p[0]] = p[1]; }
          else words[(t[0] === AR ? EN[k] || "" : k).toLowerCase()] = p[0];
        });
      });
      Object.keys(OTHER).forEach(function (ar) { words[Lang.en ? ar : OTHER[ar].toLowerCase()] = T(ar, OTHER[ar]); });
    }
    return (tags || "").split(" · ").map(function (w) { return words[Lang.en ? w : w.toLowerCase()] || w; }).filter(once).join(" · ");
  }
  /* A copy of a saved station in today's language. */
  function local(s) {
    if (!s) return s;
    var out = {}, seed = (window.RAFEEQ_SEED || []).filter(function (x) { return x.id === s.id; })[0];
    Object.keys(s).forEach(function (k) { out[k] = s[k]; });
    out.name = seed ? T(seed.name, seed.en) : s.name;
    out.tags = localTags(s.tags);
    return out;
  }

  function fromRB(s) {
    var tags = (s.tags || "").split(",").filter(Boolean).map(tagLabel).filter(once).slice(0, 2).join(" · ");
    var cc = (s.countrycode || "").toUpperCase();
    return {
      id: "rb-" + s.stationuuid, uuid: s.stationuuid,
      name: (s.name || "").trim() || T("محطة بلا اسم", "Unnamed station"),
      tags: [tags, cc ? countryName(cc, s.country) : s.country].filter(Boolean).join(" · "),
      country: cc,
      logo: s.favicon || "",
      hls: s.hls === 1,
      urls: httpsFirst(unique([s.url_resolved, s.url]))
    };
  }

  /* A page of stations. The directory cannot look for one word or another, so a query of
     several parts ("a|b") is asked part by part and the answers are put together. */
  function rbPage(query, offset) {
    var failed = 0, error, parts = (query || "").split("|");
    return Promise.all(parts.map(function (q) {
      return rb("/json/stations/search?hidebroken=true&order=clickcount&reverse=true&limit=" + PAGE +
                "&offset=" + (offset || 0) + (q ? "&" + q : "")).then(null, function (e) { failed++; error = e; return []; });
    })).then(function (pages) {
      if (failed === parts.length) throw error;
      var seen = {}, rows = [], most = Math.max.apply(null, pages.map(function (p) { return p.length; }));
      pages.forEach(function (p) { p.forEach(function (r) { if (!seen[r.stationuuid]) { seen[r.stationuuid] = 1; rows.push(r); } }); });
      if (pages.length > 1) rows.sort(function (a, b) { return (b.clickcount || 0) - (a.clickcount || 0); });
      return { stations: rows.map(fromRB).filter(function (s) { return s.urls.length; }), full: most >= PAGE, rows: most };
    });
  }

  function mp3quran() {
    return xhrJSON("https://mp3quran.net/api/v3/radios?language=" + T("ar", "eng")).then(function (d) {
      return { stations: (d.radios || []).map(function (r) {
        return { id: "mq-" + r.id, name: (r.name || "").trim(), tags: T("قرآن · تلاوات", "Quran · Recitations"), country: "", cat: "quran",
                 urls: unique([r.url]) };
      }).filter(function (s) { return s.name && s.urls.length; }), full: false };
    });
  }

  /* Each station list is described by a Radio Browser query, so it can be paged. */
  var QUERIES = {
    arabic: "language=arabic",
    news:   "tag=news&language=arabic",
    sport:  "tag=sport&language=arabic",
    top:    ""
  };

  function seedFor(cat) {
    return (window.RAFEEQ_SEED || []).filter(function (s) { return s.cat === cat; }).map(local);
  }

  function dedupe(list) {
    var seen = {};
    return list.filter(function (s) {
      var key = (s.urls[0] || "").replace(/^https?:\/\//, "").replace(/\/$/, "");
      var nameKey = s.name.replace(/\s+/g, " ").toLowerCase();
      if (seen[key] || seen[nameKey]) return false;
      seen[key] = 1; seen[nameKey] = 1;
      return true;
    });
  }

  /* A list = { key, query, seed }. Returns { stations, source, full }.
     source is "live", "cache", "seed" or "local"; full=true means more pages may exist. */
  function loadList(list) {
    var seed = list.seed || [];
    var c = Store.cached(list.key, CACHE_MS);
    if (c && c.fresh && c.data.stations) return Promise.resolve({ stations: dedupe(seed.concat(c.data.stations)), source: "cache", full: c.data.full, rows: c.data.rows || 0 });
    var get = list.key.indexOf("quran") === 0 ? mp3quran() : rbPage(list.query, 0);
    return get.then(function (res) {
      Store.cache(list.key, res);
      return { stations: dedupe(seed.concat(res.stations)), source: "live", full: res.full, rows: res.rows || 0 };
    }, function () {
      if (c && c.data.stations) return { stations: dedupe(seed.concat(c.data.stations)), source: "cache", full: c.data.full, rows: c.data.rows || 0 };
      return { stations: seed, source: "seed", full: false };
    });
  }

  function listFor(cat) {
    if (cat === "quran") return { key: "quran" + LANG, seed: seedFor("quran") };
    if (cat === "mine") {
      var cc = Prayer.country();
      return cc ? { key: "list.cc-" + cc + LANG, query: "countrycode=" + cc, seed: seedFor(cc.toLowerCase()) } : null; // the same as its tile in the folders
    }
    if (QUERIES.hasOwnProperty(cat)) return { key: cat + LANG, query: QUERIES[cat], seed: seedFor(cat) };
    return null;
  }

  function load(cat) {
    if (cat === "fav") return Promise.resolve({ stations: Store.favorites().map(local), source: "local", full: false });
    if (cat === "recent") return Promise.resolve({ stations: Store.recent().map(local), source: "local", full: false });
    var list = listFor(cat);
    if (!list) return Promise.resolve({ stations: [], source: "seed", full: false });
    return loadList(list).then(function (r) { r.list = list; return r; });
  }

  /* Next page of a list. Offset counts directory rows already shown. */
  function more(list, offset) {
    return rbPage(list.query, offset);
  }

  /* The stations of a list with this text in the name, also those that are not loaded yet. */
  function within(list, text) {
    return rbPage(list.query.split("|").map(function (q) { return (q ? q + "&" : "") + "name=" + encodeURIComponent(text); }).join("|"), 0);
  }

  /* ---------- folders: countries and genres ---------- */
  function cachedFolder(key, fetcher) {
    var c = Store.cached(key, FOLDER_CACHE_MS);
    if (c && c.fresh) return Promise.resolve({ items: c.data, source: "cache" });
    return fetcher().then(function (items) {
      Store.cache(key, items);
      return { items: items, source: "live" };
    }, function () {
      if (c) return { items: c.data, source: "cache" };
      throw new Error("folder_unavailable");
    });
  }

  function countryItems(rows) {
    var byCode = {};
    rows.forEach(function (r) {
      var code = (r.iso_3166_1 || "").toUpperCase();
      if (!code || !r.stationcount) return;
      if (!byCode[code]) byCode[code] = { code: code, name: r.name, count: 0 };
      byCode[code].count += r.stationcount;
    });
    return byCode;
  }
  function makeCountryItem(c, group) {
    return { id: "cc-" + c.code, kind: "country", code: c.code, group: group,
             label: countryName(c.code, c.name), count: c.count,
             logo: "https://flagcdn.com/w160/" + c.code.toLowerCase() + ".png",
             query: "countrycode=" + c.code };
  }

  function arabicCountries() {
    return cachedFolder("folder.arabic-countries.v2" + LANG, function () {
      return rb("/json/countries?hidebroken=true").then(function (rows) {
        var byCode = countryItems(rows);
        return ARAB.filter(function (code) { return byCode[code]; })
                   .map(function (code) { return makeCountryItem(byCode[code], "arab"); });
      });
    });
  }

  function countries() {
    return cachedFolder("folder.countries.v2" + LANG, function () {
      return rb("/json/countries?hidebroken=true").then(function (rows) {
        var byCode = countryItems(rows);
        return Object.keys(byCode)
          .filter(function (k) { return ARAB.indexOf(k) < 0; })
          .map(function (k) { return byCode[k]; })
          .sort(function (a, b) { return b.count - a.count; })
          .map(function (c) { return makeCountryItem(c, "world"); });
      });
    });
  }

  /* Arabic types are counted from the 500 most-played Arabic stations, so every
     tile leads to real stations. World types come from the directory's tag list. */
  function genres() {
    return cachedFolder("folder.types" + LANG, function () {
      var arabicP = rb("/json/stations/search?hidebroken=true&order=clickcount&reverse=true&limit=500&language=arabic")
        .then(function (rows) {
          var tagged = rows.map(function (r) { return (r.tags || "").toLowerCase().split(",").map(function (t) { return t.trim(); }); });
          return TYPES.map(function (type) {
            /* The names that together find the most stations. */
            var left = tagged.filter(function (tags) { return tags.some(function (t) { return type[2].indexOf(t) >= 0; }); }), total = left.length, use = [];
            while (left.length && use.length < MAX_TAGS) {
              var found = type[2].map(function (t) { return left.filter(function (tags) { return tags.indexOf(t) >= 0; }).length; });
              var best = type[2][found.indexOf(Math.max.apply(null, found))];
              use.push(best);
              left = left.filter(function (tags) { return tags.indexOf(best) < 0; });
            }
            return typeItem("arab", type, use, total, "language=arabic&");
          }).filter(function (it) { return it.count >= 3; });
        }, function () { return []; });
      var worldP = rb("/json/tags?hidebroken=true&order=stationcount&reverse=true&limit=500")
        .then(function (rows) {
          var count = {};
          rows.forEach(function (r) { count[(r.name || "").toLowerCase()] = r.stationcount; });
          return TYPES.map(function (type) {
            var use = type[2].filter(function (t) { return count[t]; }).sort(function (a, b) { return count[b] - count[a]; }).slice(0, MAX_TAGS);
            return typeItem("world", type, use, count[use[0]] || 0, "");
          }).filter(function (it) { return it.count >= 50; });
        }, function () { return []; });
      return Promise.all([arabicP, worldP]).then(function (parts) {
        var items = [];
        parts.forEach(function (p) { items = items.concat(p.sort(function (a, b) { return b.count - a.count; })); });
        if (!items.length) throw new Error("genres_unavailable");
        return items;
      });
    });
  }
  /* The same station may carry several of the names, so with more than one the count is "at least". */
  function typeItem(group, type, use, count, extra) {
    return { id: (group === "arab" ? "ta-" : "tw-") + type[1], kind: "genre", group: group, label: T(type[0], type[1]), count: count, atLeast: use.length > 1,
             query: use.map(function (t) { return extra + "tagExact=true&tag=" + encodeURIComponent(t); }).join("|") };
  }

  /* The listener's own country comes first. */
  function mineFirst(res) {
    var mine = Prayer.country(), own = res.items.filter(function (it) { return it.code === mine; });
    res.items = own.concat(res.items.filter(function (it) { return it.code !== mine; }));
    return res;
  }
  function folder(cat) {
    if (cat === "arabic") return arabicCountries().then(mineFirst);
    if (cat === "countries") return countries().then(mineFirst);
    return genres();
  }

  /* Station list behind a country or genre tile. */
  function openFolderItem(item) {
    return loadList({ key: "list." + item.id + LANG, query: item.query, seed: item.kind === "country" ? seedFor(item.code.toLowerCase()) : [] })
      .then(function (r) { r.list = { key: "list." + item.id + LANG, query: item.query }; return r; });
  }

  /* Stations behind a dot or a country marker on the globe. Kept in memory only:
     thousands of places would fill localStorage. */
  var placeCache = {};
  function atPlace(p) {
    var query = p.kind === "country" ? "countrycode=" + p.code
      : "geo_lat=" + p.lat + "&geo_long=" + p.lng + "&geo_distance=" + p.radius;
    if (placeCache[query]) return Promise.resolve(placeCache[query]);
    return rbPage(query, 0).then(function (res) {
      return placeCache[query] = { stations: dedupe((p.kind === "country" ? seedFor(p.code.toLowerCase()) : []).concat(res.stations)),
                                   source: "live", full: res.full, rows: res.rows,
                                   list: { key: "place", query: query } };
    });
  }

  /* Name search; when the name finds little, stations tagged with the word are added. */
  function search(text) {
    var q = encodeURIComponent(text.trim());
    if (!q) return Promise.resolve({ stations: [], source: "live", full: false });
    var list = { key: "search", query: "name=" + q };
    return rbPage(list.query, 0).then(function (byName) {
      if (byName.stations.length >= 12) return { stations: dedupe(byName.stations), source: "live", full: byName.full, rows: byName.rows, list: list };
      return rbPage("tag=" + q, 0).then(function (byTag) {
        return { stations: dedupe(byName.stations.concat(byTag.stations)), source: "live", full: false, list: list };
      }, function () {
        return { stations: dedupe(byName.stations), source: "live", full: false, list: list };
      });
    });
  }

  /* Resolve a station by its app ID — used for shareable links (#s=<id>).
     Checks seed + favorites + recent first, falls back to Radio Browser by UUID. */
  function resolveById(id) {
    var saved = (window.RAFEEQ_SEED || []).concat(Store.favorites()).concat(Store.recent());
    for (var i = 0; i < saved.length; i++) {
      if (saved[i].id === id) return Promise.resolve(local(saved[i]));
    }
    if (id.indexOf("rb-") === 0) {
      return rb("/json/stations/byuuid/" + id.slice(3)).then(function (rows) {
        if (!rows || !rows.length) return Promise.reject(new Error("not_found"));
        var s = fromRB(rows[0]);
        if (!s.urls.length) return Promise.reject(new Error("no_url"));
        return s;
      });
    }
    return Promise.reject(new Error("not_found"));
  }

  /* Total number of stations in the directory, for the header line. */
  function stats() {
    var c = Store.cached("stats", FOLDER_CACHE_MS);
    if (c && c.fresh) return Promise.resolve(c.data);
    return rb("/json/stats").then(function (s) { Store.cache("stats", s); return s; }, function () { return c ? c.data : null; });
  }

  /* Radio Browser asks clients to report a play, so popular stations rank higher. */
  function reportClick(station) {
    if (!station.uuid) return;
    rb("/json/url/" + station.uuid).catch(function () {});
  }

  window.Sources = {
    arab: ARAB,
    categories: CATEGORIES, load: load, more: more, within: within, folder: folder, openFolderItem: openFolderItem, atPlace: atPlace,
    search: search, stats: stats, reportClick: reportClick, dedupe: dedupe, PAGE: PAGE,
    resolveById: resolveById, local: local
  };
})();
