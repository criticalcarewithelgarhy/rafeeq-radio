/* For CI: opens the old address in real Chrome with saved favorites and checks that they arrive at the new one. */
import puppeteer from "puppeteer-core";
const OLD = "https://radio.elgarhy.uk/", NEW = "https://rafeeq.elgarhy.uk/", sleep = ms => new Promise(r => setTimeout(r, ms));
const browser = await puppeteer.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
let failed = 0;
const say = (ok, text) => { console.log("move:", ok ? "ok  " : "FAIL", text); if (!ok) failed = 1; };
const p = await browser.newPage(), get = k => p.evaluate(k => JSON.parse(localStorage.getItem("rafeeq.radio." + k)), k);
await p.goto(OLD + "sw.js"); // same storage, no scripts
await p.evaluate(() => {
  const s = { id: "my-test", name: "تجربة", urls: ["https://example.com/live"] };
  for (const [k, v] of Object.entries({ favorites: [s], alarm: { time: "05:10", days: [5], station: s }, prayer_city: "cairo", lang: "ar" })) localStorage.setItem("rafeeq.radio." + k, JSON.stringify(v));
});
await p.goto(OLD, { waitUntil: "domcontentloaded" }).catch(() => {}); await sleep(5000);
say(p.url() === NEW, "address is " + p.url());
const favs = await get("favorites"), alarm = (await get("alarms") || [])[0];
say(favs && favs[0].name === "تجربة", "favorites"); say(alarm && alarm.time === "05:10" && alarm.days[0] === 5, "alarm"); say(await get("prayer_city") === "cairo", "city");
say(await p.evaluate(() => /تجربة/.test(document.getElementById("grid").textContent) && !!document.querySelector(".badge-alarm")), "shown on the page");
await p.evaluate(() => localStorage.setItem("rafeeq.radio.favorites", "[]"));
await p.goto(OLD + "#football", { waitUntil: "domcontentloaded" }).catch(() => {}); await sleep(5000);
say(p.url() === NEW + "#football" && await p.evaluate(() => document.body.classList.contains("feed-mode")), "direct link: " + p.url());
say((await get("favorites")).length === 0, "a second visit does not bring back what was removed");
// Installed apps up to 3.13 read these at the old address, from a page of their own.
await p.goto("http://localhost:8123/manifest.json");
for (const f of ["news-ar.json", "football.json", "tv/index.json", "tv/eg.json"]) say(await p.evaluate(u => fetch(u).then(r => r.ok && r.json()).then(j => !!j, () => false), OLD + "feeds/" + f), "old apps get " + f);
await browser.close();
process.exit(failed);
