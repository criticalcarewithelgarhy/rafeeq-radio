/* For CI: plays free channels on the built website in real Chrome, and takes pictures of the new screens.
   Usage: node scripts/check-tv.mjs <address> <folder for pictures>   (needs puppeteer-core) */
import puppeteer from "puppeteer-core";
const [base, out] = process.argv.slice(2), sleep = ms => new Promise(r => setTimeout(r, ms));
const browser = await puppeteer.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox", "--autoplay-policy=no-user-gesture-required", "--enable-unsafe-swiftshader"] });
let failed = 0;
async function page(w, h, ls = {}, hash = "") {
  const c = await browser.createBrowserContext(), p = await c.newPage();
  await p.setViewport({ width: w, height: h, hasTouch: w < 900 });
  p.on("pageerror", e => { failed = 1; console.log("FAIL script error:", e.message); });
  ls = { lang: "ar", ...ls };
  if (ls.now) await p.evaluateOnNewDocument(now => { const R = Date, off = now - R.now(); window.Date = class extends R { constructor(...a) { a.length ? super(...a) : super(R.now() + off); } static now() { return R.now() + off; } }; }, Date.parse(ls.now));
  await p.evaluateOnNewDocument(ls => { for (const k in ls) if (localStorage.getItem("rafeeq.radio." + k) === null) localStorage.setItem("rafeeq.radio." + k, JSON.stringify(ls[k])); }, ls);
  await p.goto(base + "/" + hash, { waitUntil: "domcontentloaded" });
  await sleep(4000);
  return p;
}
const shot = (p, name) => p.screenshot({ path: `${out}/${name}.png` });
/* Plays every nth channel of an open list; true for the ones with a picture. */
async function play(tab, from, count, every, country) {
  const p = await page(1000, 700, { tv_tab: tab }, "#tv"), res = [];
  if (country) {
    await p.evaluate(() => document.querySelector('#tv-cats [data-tab="world"]').click()); await sleep(2000);
    await p.evaluate(n => { const c = [...document.querySelectorAll("#tv-grid .st")].find(b => b.querySelector(".name").textContent === n); if (c) c.click(); }, country); await sleep(3000);
  }
  for (let i = from; i < from + count; i++) {
    const name = await p.evaluate(n => { const c = document.querySelectorAll("#tv-grid .st:not(.more)")[n]; if (!c) return null; c.click(); return c.getAttribute("aria-label"); }, i * every);
    if (name === null) break;
    let ok = false;
    for (let t = 0; t < 32 && !ok; t++) { await sleep(500); ok = await p.evaluate(() => { const v = document.querySelector(".tvp video"); return v.currentTime > 0.3 && v.videoWidth > 0 || (document.querySelector(".tvp-msg button") ? null : false); }); if (ok === null) break; }
    res.push([name, !!ok]);
    if (ok && res.filter(r => r[1]).length === 1) await shot(p, `tv-playing-${tab}-${from}`);
    await p.evaluate(() => document.querySelector(".tvp-top button").click()); await sleep(200);
  }
  return res;
}
const cairo = { prayer_city: "cairo" };
const WORLD = ["أمريكا", "تركيا", "فرنسا", "الهند"];
const [a, b, c, d, ...w] = await Promise.all([play("arabic", 0, 7, 1), play("arabic", 7, 7, 1), play("arabic", 5, 7, 3), play("arabic", 12, 7, 3), ...WORLD.map(n => play("arabic", 0, 5, 9, n)),
  (async () => { const p = await page(500, 900, cairo, "#tv"); await p.evaluate(() => document.querySelector('#tv-cats [data-tab="world"]').click()); await sleep(3000); await shot(p, "tv-world"); await p.evaluate(() => document.querySelector("#tv-grid .st").click()); await sleep(3000); await shot(p, "tv-country"); })(),
  (async () => { const p = await page(500, 900, {}, "#tv"); await shot(p, "tv-phone"); await p.click("#btn-menu"); await sleep(500); await shot(p, "tv-menu"); })(),
  (async () => { const p = await page(1366, 768, { lang: "en" }, "#tv"); await shot(p, "tv-desktop-en"); })(),
  (async () => { // can it be installed, and the invitation to do so
    const p = await page(500, 900, { ...cairo, visits: 3 }), cdp = await p.createCDPSession(), { installabilityErrors: e } = await cdp.send("Page.getInstallabilityErrors");
    const real = e.filter(x => x.errorId !== "in-incognito"); console.log("installable:", JSON.stringify(e), real.length ? (failed = 1, "FAIL") : "ok");
    const offer = async (p, name) => {
      await p.evaluate(() => { const e = new Event("beforeinstallprompt", { cancelable: true }); e.prompt = () => {}; e.userChoice = new Promise(() => {}); dispatchEvent(e); }); await sleep(300); await shot(p, name);
      const seen = await p.evaluate(() => { const r = document.getElementById("install-card").getBoundingClientRect(); return r.height > 30 && r.right <= innerWidth; }); console.log(name, seen ? "ok" : (failed = 1, "FAIL not shown"));
    };
    await offer(p, "install-card"); await offer(await page(1366, 768, { ...cairo, visits: 3 }), "install-card-desktop");
    await p.evaluate(() => { document.getElementById("install-panel").hidden = false; }); await sleep(300); await shot(p, "install-steps");
    await p.evaluate(() => { document.getElementById("install-panel").hidden = true; document.getElementById("btn-settings").click(); const l = document.getElementById("settings-list"), s = document.getElementById("settings-panel"); s.scrollTop = s.scrollHeight; l.scrollTop = l.scrollHeight; }); await sleep(300); await shot(p, "settings-about");
  })(),
  ...["about", "sources", "privacy"].map(async n => {
    const p = await page(500, 900, {}, n + ".html"), t = await p.evaluate(() => [document.querySelectorAll("h1").length, document.documentElement.scrollWidth <= innerWidth, /\[\[/.test(document.body.textContent), (document.querySelector("link[rel=canonical]") || {}).href]);
    console.log("page", n, JSON.stringify(t), t[0] === 2 && t[1] && !t[2] && t[3].endsWith("/" + n + ".html") ? "ok" : (failed = 1, "FAIL")); await shot(p, "page-" + n);
  }),
  ...[[360, "alarm-row-small", 1], [500, "alarm-row", 1], [360, "alarm-row-big", 1.22]].map(async ([w, name, scale]) => {
    const p = await page(w, 640, { ...cairo, scale, alarm: { time: "06:30", days: [], station: { id: "x", name: "X", urls: ["https://x/1"] } } });
    const box = () => p.evaluate(() => { const r = document.getElementById("prayer-next").getBoundingClientRect(), t = document.querySelector(".pn-time"); return { right: Math.round(r.right), top: Math.round(r.top), cut: t.scrollWidth > t.clientWidth + 1, wide: document.documentElement.scrollWidth > innerWidth }; });
    await p.evaluate(() => document.querySelector('[data-action="sleep"]').click());
    await shot(p, name); const full = await box();
    const row = await p.evaluate(() => {
      const r = id => document.getElementById(id).getBoundingClientRect(), hid = getComputedStyle(document.getElementById("clock")).display === "none";
      document.body.classList.add("full-screen"); const clock = r("clock"), pn = r("prayer-next"), a = document.querySelector(".badge-alarm").getBoundingClientRect(), s = r("sleep-badge");
      return { hid, clock: clock.width > 0 && clock.left >= 0 && clock.bottom <= a.top + 1, own: a.top >= pn.bottom && s.top === a.top };
    });
    await shot(p, name + "-full"); await p.evaluate(() => document.body.classList.remove("full-screen"));
    console.log(name, "lines:", JSON.stringify(row), row.hid && row.clock && row.own ? "ok" : (failed = 1, "FAIL lines"));
    await p.evaluate(() => { document.getElementById("sleep-badge").hidden = true; document.querySelectorAll(".badge-alarm").forEach(b => b.remove()); });
    const alone = await box(); console.log(name, JSON.stringify(full), full.right === alone.right && full.top === alone.top && !full.wide && !full.cut ? "ok does not move" : (failed = 1, "FAIL moved"));
  }),
  (async () => {
    const st = { id: "x", name: "إذاعة القرآن الكريم من القاهرة", urls: ["https://x/1"] }, two = [{ id: "1", time: "05:10", days: [], station: st }, { id: "2", time: "07:00", days: [0, 1, 2, 3, 4], station: st }];
    const p = await page(360, 760, { ...cairo, alarms: two, adhan: { fajr: "sound", maghrib: "sound" } }), tap = s => p.evaluate(s => document.querySelector(s).click(), s);
    await tap('.menu-tools [data-action="alarm-toggle"]'); await sleep(300); await shot(p, "alarms-list"); const rows = await p.evaluate(() => [...document.querySelectorAll(".alarm-row, .alarm-row b")].every(n => { const r = n.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; })); if (!rows) { failed = 1; console.log("FAIL alarm list runs off the screen"); } await tap("[data-action=alarm-new]"); await sleep(300); await shot(p, "alarms-form"); await tap('.menu-tools [data-action="alarm-toggle"]'); await tap(".badge-alarm"); await sleep(300); await shot(p, "alarms-edit"); if (!await p.evaluate(() => document.getElementById("alarm-add").offsetWidth)) { failed = 1; console.log("FAIL no way to add an alarm from the one that is set"); } await tap(".badge-alarm");
    await tap("#prayer-next"); await sleep(300); await shot(p, "adhan-list"); await p.evaluate(() => Adhan.play("asr", true)); await sleep(3000);
    const a = await p.evaluate(() => ({ bar: !document.getElementById("adhan-bar").hidden, playing: Adhan.playing(), wide: document.documentElement.scrollWidth > innerWidth })); await shot(p, "adhan-bar"); await tap("[data-action=adhan-stop]");
    console.log("adhan:", JSON.stringify(a), a.bar && a.playing && !a.wide && await p.evaluate(() => !Adhan.playing()) ? "ok" : (failed = 1, "FAIL adhan"));
  })(),
  (async () => { // the voices: every recording plays, choosing one marks it
    const p = await page(360, 760, cairo); await p.click("#prayer-next"); await sleep(300); await p.click('[data-action="adhan-voices"]'); await sleep(300); await shot(p, "voices");
    const bad = [], n = await p.evaluate(() => document.querySelectorAll(".voice-play").length);
    for (let i = 0; i < n; i++) {
      await p.evaluate(i => document.querySelectorAll(".voice-play")[i].click(), i); await sleep(2500);
      const s = await p.evaluate(() => ({ on: Adhan.playing(), stops: [...document.querySelectorAll(".voice-play")].filter(b => b.textContent === "■").length }));
      if (!s.on || s.stops !== 1) bad.push(i);
    }
    await p.click('[data-action="adhan-choose"][data-id="makkah"]'); await sleep(300); await shot(p, "voices-playing"); await p.click('[data-action="adhan-credits"]'); await sleep(300);
    await p.evaluate(() => { const b = document.getElementById("voice-panel"); b.scrollTop = b.scrollHeight; }); await sleep(200); await shot(p, "voices-credits");
    const wide = await p.evaluate(() => document.querySelector("[data-action=adhan-voices-close]").getBoundingClientRect().top < document.getElementById("voice-panel").getBoundingClientRect().top || document.documentElement.scrollWidth > innerWidth || Adhan.voice("day") !== "makkah");
    console.log("voices:", n, "bad:", bad.join() || "none", n === 12 && !bad.length && !wide ? "ok" : (failed = 1, "FAIL voices"));
  })(),
  (async () => { const p = await page(1366, 768, { ...cairo, lang: "en" }); await p.click("#prayer-next"); await sleep(300); await p.click('[data-action="adhan-voices"]'); await sleep(300); await shot(p, "voices-desktop-en"); })(),
  (async () => { const p = await page(1366, 768, { ...cairo, lang: "en", adhan: { fajr: "sound" } }); await p.evaluate(() => document.querySelector("#prayer-next").click()); await sleep(300); await shot(p, "adhan-desktop-en"); })(),
  (async () => { const p = await page(500, 900, cairo, "#headlines"); await shot(p, "news-cairo"); await p.click("#prayer-next"); await sleep(400); await shot(p, "prayer-list"); await p.click('#prayer-times [data-action="qibla"]'); await sleep(2500); await shot(p, "qibla"); })()]);
/* Only before publishing: the light screens, to look at, and that every text stands out from what is under it. */
if (/localhost/.test(base)) {
  const alarms = [{ id: "s", time: "04:20", days: [], fajr: 45, ramadan: true, station: { id: "q", name: "Q", urls: [] } }, { id: "b", time: "07:30", days: [0, 1, 2, 3, 4], station: { id: "q", name: "Q", urls: [] } }];
  const RAMADAN = { now: "2027-02-10T10:00:00+02:00", alarms }, NIGHT = { now: "2027-02-10T21:00:00+02:00", alarms };
  const todo = [["light-radio", 500, 900, ""], ["light-menu", 500, 900, "menu"], ["light-settings", 500, 900, "settings"], ["light-settings-desktop", 1366, 768, "settings"], ["light-tv-types", 500, 900, "#tv", { tv_tab: "kinds" }], ["light-tv-world", 500, 900, "#tv", { tv_tab: "world" }], ["light-news", 500, 900, "#headlines"], ["light-football", 500, 900, "#football"], ["light-table", 500, 900, "#football", { fb_view: "table" }], ["light-tv", 500, 900, "#tv"],
    ["light-desktop", 1366, 768, ""], ["light-prayer", 500, 900, "prayer"], ["light-voices", 500, 900, "voices"], ["light-alarm", 500, 900, "alarm"], ["light-globe", 500, 900, "globe"], ["light-mine", 500, 900, "mine"], ["light-qibla", 500, 900, "qibla"],
    ["light-country", 500, 900, "country"], ["light-news-search", 500, 900, "#headlines", { q: "مصر" }], ["ramadan", 500, 900, "", RAMADAN], ["ramadan-night", 500, 900, "prayer", NIGHT], ["ramadan-desktop", 1366, 768, "", NIGHT], ["ramadan-desktop-prayer", 1366, 768, "prayer", NIGHT], ["ramadan-settings", 500, 900, "settings-end", RAMADAN], ["ramadan-suhoor", 500, 900, "suhoor", RAMADAN], ["ramadan-suhoor-desktop", 1366, 768, "suhoor", NIGHT],
    ["light-tv-search", 500, 900, "#tv", { q: "الجزيره" }], ["light-tv-country-search", 500, 900, "#tv", { tv_tab: "world", q: "الس" }], ["light-radio-search", 500, 900, "", { q: "احمد" }], ["desktop-radio-search", 1366, 768, "", { q: "احمد" }], ["light-football-search", 500, 900, "#football", { q: "ال" }]], look = async ([name, w, h, what, more]) => {
    const p = await page(w, h, { ...cairo, theme: "light", adhan: { asr: "sound" }, ...more }, what[0] === "#" ? what : "");
    if (what && what[0] !== "#") await p.evaluate(what => { const go = s => document.querySelector(s).click(); if (what === "menu") { go("#btn-menu"); document.getElementById("cats").scrollTop = 1e4; } else if (what === "voices") { go("#prayer-next"); go('[data-action="adhan-voices"]'); }
      else if (what === "settings-end" || what === "suhoor") { go("[data-action=settings]"); if (what === "suhoor") go("#suhoor"); else document.querySelectorAll("#settings-panel, #settings-list").forEach(e => { e.scrollTop = 1e4; }); }
      else go(what === "prayer" ? "#prayer-next" : what === "alarm" ? '[data-action="alarm-toggle"]' : what === "settings" ? "[data-action=settings]" : what === "country" ? "#menu-country" : what === "qibla" ? '[data-action="qibla"]' : `[data-cat=${what}]`); }, what);
    await sleep(what === "globe" ? 9000 : 2500);
    if (more && more.q) { await p.evaluate(q => { const b = document.getElementById("top-search"); b.value = q; b.dispatchEvent(new Event("input")); }, more.q); await sleep(what === "#tv" ? 4000 : 500); }
    await shot(p, name);
    const weak = await p.evaluate(() => {
      const rgb = s => (s.match(/[\d.]+/g) || []).map(Number), lum = c => { const f = v => (v /= 255) <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; return .2126 * f(c[0]) + .7152 * f(c[1]) + .0722 * f(c[2]); };
      const under = e => { const all = []; for (; e; e = e.parentElement) { const s = getComputedStyle(e), c = rgb(s.backgroundColor); if (s.backgroundImage !== "none" && e.tagName !== "BODY" || e.querySelector(":scope > canvas, :scope > img")) return null; if (c.length === 3 || c[3] > 0) { all.push(c); if (c.length === 3 || c[3] === 1) break; } }
        let b = [246, 243, 236]; for (const c of all.reverse()) { const a = c.length === 3 ? 1 : c[3]; b = b.map((v, i) => v * (1 - a) + c[i] * a); } return b; };
      const out = {};
      for (const e of document.querySelectorAll("body *")) {
        if (![...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()) || !e.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
        const r = e.getBoundingClientRect(); if (!r.width || r.bottom < 0 || r.top > innerHeight) continue;
        const b = under(e), c = rgb(getComputedStyle(e).color); if (!b) continue;
        const [x, y] = [lum(b), lum(c)].sort((a, b) => b - a), k = (x + .05) / (y + .05);
        if (k < 3.5) out[e.className + "|" + e.textContent.trim().slice(0, 20)] = k.toFixed(1);
      }
      return out;
    });
    const light = await p.evaluate(() => Theme.isLight()); console.log(name, light ? "" : (failed = 1, "FAIL not light"), "weak text:", Object.keys(weak).length ? (failed = 1, "FAIL " + JSON.stringify(weak).slice(0, 700)) : "none");
  };
  const first = (async () => { const c = await browser.createBrowserContext(), p = await c.newPage(); await p.emulateMediaFeatures([{ name: "prefers-color-scheme", value: "light" }]); await p.emulateTimezone("Europe/London"); await p.goto(base + "/"); await p.waitForSelector("[data-cat=mine]"); await sleep(1500); await p.evaluate(() => document.querySelector("[data-cat=mine]").click()); await sleep(3000); await shot(p, "first-visit");
    const s = await p.evaluate(() => [Lang.en, Theme.isLight(), Prayer.country(), document.getElementById("list-title").textContent, document.querySelectorAll("#grid .st").length]); console.log("first visit:", JSON.stringify(s), s[0] && s[1] && s[2] === "GB" && s[4] > 20 ? "ok" : (failed = 1, "FAIL first visit")); });
  await Promise.all([0, 1, 2, 3].map(async () => { while (todo.length) { const t = todo.shift(); await look(t).catch(e => { failed = 1; console.log("FAIL", t[0], String(e).slice(0, 200)); }); } }).concat(first()));
}
for (const [name, list] of [["arabic, first", [...a, ...b]], ["arabic, others", [...c, ...d]], ...WORLD.map((n, i) => [n, w[i]])]) console.log(name, "plays", list.filter(r => r[1]).length, "of", list.length, "| not:", list.filter(r => !r[1]).map(r => r[0]).join(", "));
if (![...a, ...b].filter(r => r[1]).length || !WORLD.some((n, i) => w[i].some(r => r[1]))) { failed = 1; console.log("FAIL no channel plays"); }
await browser.close();
process.exit(failed);
