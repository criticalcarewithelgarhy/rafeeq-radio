#!/usr/bin/env python3
"""Writes about.html and sources.html, and gives privacy.html the same look. The words of the first two are here, those of the privacy policy are in privacy.html itself.
Usage: scripts/make-pages.py"""
import pathlib, re
root = pathlib.Path(__file__).resolve().parent.parent
STYLE = """<style>
  body { margin: 0; background: #0d1220; color: #f3efe4; font: 1.05rem/1.9 "Noto Kufi Arabic", "Segoe UI", Tahoma, sans-serif; }
  main { max-width: 44rem; margin: auto; padding: 1.5rem 1.25rem 4rem; }
  section[lang=en] { line-height: 1.65; border-top: 1px solid #2b3656; margin-top: 3rem; padding-top: 1rem; }
  h1 { font-size: 1.6rem; line-height: 1.5; margin: 1rem 0 .25rem; }
  h2 { font-size: 1.15rem; color: #e6b65c; margin: 2rem 0 .5rem; }
  .date { color: #b9b4a6; margin: 0; }
  ul { padding-inline-start: 1.3rem; } li { margin: .5rem 0; }
  a { color: #f4d394; overflow-wrap: anywhere; }
  nav a { display: inline-block; padding: .5rem 0; margin-inline-end: 1.2rem; }
  @media (prefers-color-scheme: light) {
    body { background: #f6f2ea; color: #1d2433; } section[lang=en] { border-color: #d9d2c3; }
    h2, a { color: #8a5a0b; } .date { color: #5f6472; }
  }
</style>"""
NAV = '<nav><a href="/">رفيق</a><a href="about.html">ما هو رفيق</a><a href="sources.html">المصادر</a><a href="privacy.html">الخصوصية</a><a href="#en" lang="en" dir="ltr">English</a></nav>'

def page(name, title, desc, ar, en):
    (root / name).write_text(f"""<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>{title}</title>
<meta name="description" content="{desc}">
<link rel="canonical" href="https://rafeeq.elgarhy.uk/{name}">
<meta name="theme-color" content="#0d1220">
<link rel="icon" type="image/png" href="assets/icon.png">
{STYLE}
</head>
<body>
<main>
{NAV}
<section>
{ar.strip()}
</section>

<section lang="en" dir="ltr" id="en">
{en.strip()}
</section>
</main>
</body>
</html>
""")

page("about.html", "ما هو رفيق · About Rafeeq", "رفيق: راديو وقرآن وقنوات وأخبار ومواقيت صلاة في مكان واحد، مجاناً وبدون حساب.", """
<h1>ما هو رفيق</h1>
<p>رفيق يجمع في مكان واحد ما تفتحه كل يوم: إذاعات القرآن الكريم، وراديو بلدك والعالم، والأخبار، وكرة القدم، ومواقيت الصلاة. مجاني، وبدون حساب.</p>
<h2>ماذا تجد فيه</h2>
<ul>
<li><b>الراديو:</b> إذاعات القرآن والقراء، ومحطات الدول العربية والعالم حسب الدولة أو النوع أو من الكرة الأرضية.</li>
<li><b>التلفزيون:</b> قنوات متاحة مجاناً على الإنترنت.</li>
<li><b>الأخبار وكرة القدم:</b> عناوين تفتح عند ناشريها، ومواعيد المباريات ونتائجها وجداولها.</li>
<li><b>الصلاة:</b> المواقيت والأذان والقبلة والتاريخ الهجري، وفي رمضان عدّاد الإفطار والإمساك.</li>
<li><b>المنبه:</b> يوقظك على محطتك، وللسحور قبل الفجر.</li>
</ul>
<h2>حدود يجب أن تعرفها</h2>
<ul>
<li>رفيق لا يبث شيئاً من عنده. المحطات والقنوات يبثها أصحابها، وقد تتوقف أو تتغير دون علمنا.</li>
<li>مواقيت الصلاة محسوبة، وقد تختلف دقائق عن مسجدك. الأذان والإمساك المعتمدان هما ما تعلنه الجهة الرسمية في بلدك.</li>
<li>المنبه في الموقع يعمل فقط والصفحة مفتوحة والجهاز غير نائم.</li>
</ul>
<h2>من وراءه</h2>
<p>مشروع مستقل يديره صاحب موقع elgarhy.uk، ولا يتبع أي محطة أو قناة أو جهة مذكورة فيه.</p>
<p><a href="sources.html">من أين يأتي المحتوى</a> · <a href="privacy.html">الخصوصية</a></p>
""", """
<h1>About Rafeeq</h1>
<p>Rafeeq (رفيق, “companion”) keeps the things you open every day in one place: Quran radio, stations from your country and the world, news, football and prayer times. It is free and needs no account.</p>
<h2>What is in it</h2>
<ul>
<li><b>Radio:</b> Quran stations and reciters, and stations from Arab countries and the world by country, by type or from a globe.</li>
<li><b>TV:</b> channels that are freely available on the internet.</li>
<li><b>News and football:</b> headlines that open at their publishers, and fixtures, results and tables.</li>
<li><b>Prayer:</b> times, adhan, qibla and the Hijri date, with an iftar and imsak countdown in Ramadan.</li>
<li><b>Alarm:</b> wakes you with your station, also before Fajr for suhoor.</li>
</ul>
<h2>Limits worth knowing</h2>
<ul>
<li>Rafeeq does not broadcast anything of its own. Stations and channels are broadcast by others, and may stop or change without our knowing.</li>
<li>Prayer times are calculated and can differ by some minutes from your mosque. Follow the official times of your country.</li>
<li>On the website, the alarm works only while the page is open and the device is awake.</li>
</ul>
<h2>Who runs it</h2>
<p>An independent project run by the owner of elgarhy.uk. It is not connected with any station, channel or organisation named in it.</p>
<p><a href="sources.html#en">Where the content comes from</a> · <a href="privacy.html#en">Privacy</a></p>
""")

def adhan():
    out = []
    for line in (root / "data/adhan-credits.txt").read_text().splitlines():
        m = re.match(r"(adhan[\w-]*\.mp3): (.*)", line)
        if m: out.append("<li>" + re.sub(r"(https://\S+)", r'<a href="\1" rel="noopener">\1</a>', m[2].replace("&", "&amp;")) + "</li>")
    if len(out) != len(list((root / "data").glob("adhan*.mp3"))): raise SystemExit("an adhan has no credit")
    return "\n".join(out)
L = lambda url, text: f'<a href="{url}" rel="noopener">{text}</a>'
CC = L("https://creativecommons.org/licenses/by/4.0/", "CC BY 4.0")
page("sources.html", "المصادر والتراخيص · Sources and licences", "من أين تأتي محطات رفيق وقنواته وأخباره ومواقيت الصلاة وأصوات الأذان، وتراخيصها.", f"""
<h1>المصادر والتراخيص</h1>
<p>رفيق لا يملك هذا المحتوى ولا يستضيفه. كل محطة أو قناة أو عنوان ملك لصاحبه.</p>
<h2>الراديو</h2>
<ul>
<li>{L("https://www.radio-browser.info/", "Radio Browser")}: دليل مفتوح يضيف إليه الناس المحطات.</li>
<li>{L("https://mp3quran.net/", "mp3quran.net")}: إذاعات القراء.</li>
<li>الصوت يأتي من خادم المحطة نفسها. وفي الموقع تمر المحطات غير المشفّرة عبر خادمنا وقت الاستماع فقط، دون تسجيل الصوت.</li>
</ul>
<h2>التلفزيون</h2>
<ul>
<li>قائمة صغيرة جمعناها من بث القنوات المتاح على الإنترنت، مثل الجزيرة وفرانس 24 ودويتشه فيله.</li>
<li>{L("https://github.com/iptv-org/iptv", "iptv-org")}: قائمة عامة يجمعها متطوعون لروابط متاحة على الإنترنت. لم نتحقق من حقوق كل قناة فيها.</li>
<li>الصورة تأتي من خادم القناة إلى جهازك مباشرة، ولا تمر بخادمنا ولا نحفظها.</li>
</ul>
<h2>الأخبار وكرة القدم</h2>
<ul>
<li>العناوين من BBC وسكاي نيوز عربية وفرانس 24 ودويتشه فيله وأخبار الأمم المتحدة. نعرض العنوان والمصدر والوقت فقط، وتُفتح القصة عند ناشرها.</li>
<li>المباريات والجداول وشعارات الفرق من {L("https://www.thesportsdb.com/", "TheSportsDB")}.</li>
</ul>
<h2>الصلاة والأماكن</h2>
<ul>
<li>المواقيت والقبلة تُحسب على جهازك، بطريقة الحساب المعتادة في بلد المدينة.</li>
<li>أسماء المدن ومواقعها من {L("https://www.geonames.org/", "GeoNames")}، برخصة {CC}، بعد اختيار المدن وتقريب مواقعها.</li>
<li>صور الكرة الأرضية من {L("https://earthdata.nasa.gov/gibs", "NASA GIBS")}، وأعلام الدول من {L("https://flagcdn.com/", "flagcdn.com")}.</li>
</ul>
<h2>أصوات الأذان</h2>
<p>التفاصيل والتراخيص لكل تسجيل:</p>
<ul dir="ltr" lang="en">
{adhan()}
</ul>
<h2>أدوات مفتوحة المصدر</h2>
<p>{L("https://github.com/video-dev/hls.js", "hls.js")} و{L("https://github.com/vasturiano/globe.gl", "globe.gl")} وخط {L("https://fonts.google.com/noto/specimen/Noto+Kufi+Arabic", "Noto Kufi Arabic")}.</p>
""", f"""
<h1>Sources and licences</h1>
<p>Rafeeq does not own or host this content. Every station, channel and headline belongs to its owner.</p>
<h2>Radio</h2>
<ul>
<li>{L("https://www.radio-browser.info/", "Radio Browser")}: an open directory to which people add stations.</li>
<li>{L("https://mp3quran.net/", "mp3quran.net")}: the radios of the reciters.</li>
<li>The sound comes from the station's own server. On the website, unencrypted stations pass through our server while you listen; the sound is not recorded.</li>
</ul>
<h2>TV</h2>
<ul>
<li>A short list we put together of channel streams available on the internet, such as Al Jazeera, France 24 and DW.</li>
<li>{L("https://github.com/iptv-org/iptv", "iptv-org")}: a public list, collected by volunteers, of links available on the internet. We have not checked the rights of every channel in it.</li>
<li>The picture goes from the channel's server straight to your device. It does not pass through our server and we do not store it.</li>
</ul>
<h2>News and football</h2>
<ul>
<li>Headlines from the BBC, Sky News Arabia, France 24, DW and UN News. We show only the headline, its source and the time; the story opens at its publisher.</li>
<li>Fixtures, tables and team badges from {L("https://www.thesportsdb.com/", "TheSportsDB")}.</li>
</ul>
<h2>Prayer and places</h2>
<ul>
<li>Prayer times and qibla are calculated on your device, by the method usual in the city's country.</li>
<li>City names and positions from {L("https://www.geonames.org/", "GeoNames")}, licensed {CC}; we selected the cities and rounded the positions.</li>
<li>Globe pictures from {L("https://earthdata.nasa.gov/gibs", "NASA GIBS")}, and flags from {L("https://flagcdn.com/", "flagcdn.com")}.</li>
</ul>
<h2>Adhan recordings</h2>
<p>The list above names the source and licence of every recording.</p>
<h2>Open source tools</h2>
<p>{L("https://github.com/video-dev/hls.js", "hls.js")}, {L("https://github.com/vasturiano/globe.gl", "globe.gl")} and the typeface {L("https://fonts.google.com/noto/specimen/Noto+Kufi+Arabic", "Noto Kufi Arabic")}.</p>
""")

p = (root / "privacy.html").read_text()
p = re.sub(r"<style>.*?</style>", lambda m: STYLE, p, count=1, flags=re.S)
p = re.sub(r"<main>\n.*?\n(?=\n?<section>)", lambda m: "<main>\n" + NAV + "\n", p, count=1, flags=re.S)
(root / "privacy.html").write_text(p)
if "[[" in p: print("privacy.html still has gaps:", re.findall(r"\[\[\w+\]\]", p))
