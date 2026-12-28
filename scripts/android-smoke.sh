#!/usr/bin/env bash
# Runs on the CI emulator: installs the APK over fake version 1 data, uses the main screens,
# checks that audio plays in the background, and saves screenshots to shots/.
set -uo pipefail
APK="$1"; PKG=uk.elgarhy.rafeeq.radio; mkdir -p shots; FAILED=0
ok()   { echo "ok   $1" | tee -a shots/result.txt; }
bad()  { echo "FAIL $1" | tee -a shots/result.txt; FAILED=1; }
shot() { adb exec-out screencap -p > "shots/$1.png"; }
# tap "text": finds text on the page (WebView content is in the accessibility tree) and taps it
tap() {
  for _ in 1 2 3 4; do
    adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1
    xy=$(adb shell cat /sdcard/ui.xml | python3 -c '
import re,sys
want=sys.argv[1]
for n in re.findall(r"<node [^>]*>",sys.stdin.read()):
  g=lambda k:(re.search(k+r"=\"([^\"]*)\"",n) or [0,""])[1]
  if any(w in g("text") or w in g("content-desc") for w in want.split("|")):
    a=list(map(int,re.findall(r"\d+",g("bounds"))))
    if a[2]>a[0] and a[3]>a[1]: print((a[0]+a[2])//2,(a[1]+a[3])//2); break' "$1")
    [ -n "$xy" ] && { adb shell input tap $xy; return 0; }
    sleep 2
  done
  bad "could not find: $1"; return 1
}
title() { adb shell dumpsys media_session | grep -A30 "$PKG" | grep -m1 -o "description=[^,]*"; }
playing() { adb shell dumpsys media_session | grep -A25 "$PKG" | grep -qE "state=(PLAYING|3)|PlaybackState \{state=(PLAYING\(3\)|3)"; }
wait_playing() { for _ in $(seq 1 15); do playing && return 0; sleep 2; done; return 1; }

adb root >/dev/null; sleep 3; adb wait-for-device
adb install -r "$APK" && ok "installs" || bad "install"
U=$(adb shell stat -c %U /data/data/$PKG | tr -d '\r')
cat > /tmp/p.xml <<'XML'
<?xml version='1.0' encoding='utf-8' standalone='yes' ?>
<map><string name="flutter.rafeeq.favorites">VGhpcyBpcyB0aGUgcHJlZml4IGZvciBhIGxpc3Qu![&quot;{\&quot;id\&quot;:\&quot;rb-old1\&quot;,\&quot;name\&quot;:\&quot;Old Favorite\&quot;,\&quot;streamUrls\&quot;:[\&quot;http://icecast.omroep.nl/radio2-sb-aac\&quot;],\&quot;tags\&quot;:\&quot;pop,dutch\&quot;,\&quot;countryCode\&quot;:\&quot;NL\&quot;,\&quot;isHls\&quot;:false}&quot;]</string></map>
XML
adb shell mkdir -p /data/data/$PKG/shared_prefs; adb push /tmp/p.xml /data/data/$PKG/shared_prefs/FlutterSharedPreferences.xml >/dev/null
adb shell "chown -R $U:$U /data/data/$PKG/shared_prefs; restorecon -R /data/data/$PKG"
adb logcat -c
adb shell am start -W -n $PKG/.MainActivity; sleep 12; shot 01-start
tap "Old Favorite" && ok "version 1 favorite carried over"
wait_playing && ok "http station plays" || bad "http station does not play"; shot 02-playing
sleep 8; shot 02b-song-title
adb shell input keyevent HOME; sleep 6; playing && ok "plays in background" || bad "stops in background"
adb shell cmd statusbar expand-notifications; sleep 3; shot 03-notification; adb shell cmd statusbar collapse
adb shell am start -n $PKG/.MainActivity; sleep 3
tap "القائمة"; sleep 2; shot 04-menu
tap "القرآن الكريم"; sleep 6; shot 05-quran
tap "القائمة"; sleep 1; tap "الكرة الأرضية"; sleep 25; shot 06-globe
adb shell input tap 540 900; sleep 8; shot 07-globe-tap
wait_playing && ok "globe tap plays" || bad "globe tap does not play"
A=$(title); adb shell input keyevent KEYCODE_MEDIA_NEXT; sleep 6; B=$(title); echo "next: $A -> $B"
[ -n "$B" ] && [ "$A" != "$B" ] && ok "next key" || bad "next key"
tap "القائمة"; sleep 1; tap "مدينة الصلاة"; sleep 2; shot 08-prayer-city
tap "حسناً"; sleep 3; tap "الفجر|الشروق|الظهر|العصر|المغرب|العشاء"; sleep 2; shot 09-prayer-list
adb shell input keyevent BACK; sleep 1; tap "القائمة"; sleep 1; tap "إضافة محطة"; sleep 3; shot 10-add-station; adb shell input keyevent BACK; sleep 1; adb shell input keyevent BACK; sleep 1
adb shell am start -n $PKG/.MainActivity >/dev/null; wait_playing
adb shell input keyevent KEYCODE_MEDIA_PAUSE; sleep 2; { adb shell pidof $PKG >/dev/null && ! playing; } && ok "pause key" || bad "pause key"
adb shell input keyevent KEYCODE_MEDIA_PLAY; wait_playing && ok "play key" || bad "play key"
adb shell dumpsys media_session | grep -A40 "$PKG" > shots/session.txt
adb logcat -d > shots/logcat.txt; grep -E "FATAL EXCEPTION|chromium.*(Uncaught|SyntaxError)" shots/logcat.txt && bad "crash or script error" || ok "no crashes or script errors"
exit $FAILED
