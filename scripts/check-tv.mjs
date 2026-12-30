/* For CI: plays free channels on the built website in real Chrome, and takes pictures of the new screens.
   Usage: node scripts/check-tv.mjs <address> <folder for pictures>   (needs puppeteer-core) */
import puppeteer from "puppeteer-core";
const [base, out] = process.argv.slice(2), sleep = ms => new Promise(r => setTimeout(r, ms));
const browser = await puppeteer.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox", "--autoplay-policy=no-user-gesture-required"] });
let failed = 0;
async function page(w, h, ls = {}, hash = "") {
  const c = await browser.createBrowserContext(), p = await c.newPage();
  await p.setViewport({ width: w, height: h, hasTouch: w < 900 });
  p.on("pageerror", e => { failed = 1; console.log("FAIL script error:", e.message); });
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
const [a, b, c, d, ...w] = await Promise.all([play("main", 0, 7, 1), play("main", 7, 7, 1), play("more", 0, 7, 4), play("more", 7, 7, 4), ...WORLD.map(n => play("main", 0, 5, 9, n)),
  (async () => { const p = await page(500, 900, cairo, "#tv"); await p.evaluate(() => document.querySelector('#tv-cats [data-tab="world"]').click()); await sleep(3000); await shot(p, "tv-world"); await p.evaluate(() => document.querySelector("#tv-grid .st").click()); await sleep(3000); await shot(p, "tv-country"); })(),
  (async () => { const p = await page(500, 900, {}, "#tv"); await shot(p, "tv-phone"); await p.click("#btn-menu"); await sleep(500); await shot(p, "tv-menu"); })(),
  (async () => { const p = await page(1366, 768, { lang: "en" }, "#tv"); await shot(p, "tv-desktop-en"); })(),
  ...[[360, "alarm-row-small", 1], [500, "alarm-row", 1], [360, "alarm-row-big", 1.22]].map(async ([w, name, scale]) => {
    const p = await page(w, 640, { ...cairo, scale, alarm: { time: "06:30", days: [], station: { id: "x", name: "X", urls: ["https://x/1"] } } });
    const box = () => p.evaluate(() => { const r = document.getElementById("prayer-next").getBoundingClientRect(), t = document.querySelector(".pn-time"); return { right: Math.round(r.right), top: Math.round(r.top), cut: t.scrollWidth > t.clientWidth + 1, wide: document.documentElement.scrollWidth > innerWidth }; });
    await p.evaluate(() => document.querySelector('[data-action="sleep"]').click());
    await shot(p, name); const full = await box();
    if (name === "alarm-row-small") { // the longest time still leaves room for the alarm beside it
      const row = await p.evaluate(() => { const t = document.querySelector(".pn-time"), old = t.textContent, s = document.getElementById("sleep-badge"), top = id => Math.round(document.getElementById(id).getBoundingClientRect().top); const now = [top("prayer-next"), top("sleep-badge"), top("alarm-badge")]; t.textContent = " · المغرب ١١:٥٧ م · ١٢ س ٤٣ د"; s.hidden = true; const long = [top("prayer-next"), top("alarm-badge")]; return { now, long }; });
      await shot(p, "alarm-row-long"); await p.evaluate(() => { document.getElementById("sleep-badge").hidden = false; });
      console.log("alarm beside the prayer time:", JSON.stringify(row), row.long[0] === row.long[1] ? "ok" : (failed = 1, "FAIL second line"));
    }
    await p.evaluate(() => { document.getElementById("alarm-badge").hidden = document.getElementById("sleep-badge").hidden = true; });
    const alone = await box(); console.log(name, JSON.stringify(full), full.right === alone.right && full.top === alone.top && !full.wide && !full.cut ? "ok does not move" : (failed = 1, "FAIL moved"));
  }),
  (async () => { const p = await page(500, 900, cairo, "#headlines"); await shot(p, "news-cairo"); await p.click("#prayer-next"); await sleep(400); await shot(p, "prayer-list"); await p.click('#prayer-times [data-action="qibla"]'); await sleep(2500); await shot(p, "qibla"); })()]);
for (const [name, list] of [["main", [...a, ...b]], ["more", [...c, ...d]], ...WORLD.map((n, i) => [n, w[i]])]) console.log(name, "plays", list.filter(r => r[1]).length, "of", list.length, "| not:", list.filter(r => !r[1]).map(r => r[0]).join(", "));
if (![...a, ...b].filter(r => r[1]).length || !WORLD.some((n, i) => w[i].some(r => r[1]))) { failed = 1; console.log("FAIL no channel plays"); }
await browser.close();
process.exit(failed);
