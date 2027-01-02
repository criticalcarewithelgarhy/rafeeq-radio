#!/usr/bin/env bash
# Runs on the CI emulator: installs the APK over fake version 1 data, uses the main screens,
# checks that audio plays in the background, and saves screenshots to shots/.
set -uo pipefail
source "$(dirname "$0")/android-lib.sh"
title() { adb shell dumpsys media_session | grep -A30 "$PKG" | grep -m1 -o "description=[^,]*"; }
playing() { adb shell dumpsys media_session | grep -A25 "$PKG" | grep -qE "state=(PLAYING|3)|PlaybackState \{state=(PLAYING\(3\)|3)"; }
wait_playing() { for _ in $(seq 1 15); do playing && return 0; sleep 2; done; return 1; }

adb root >/dev/null; sleep 3; adb wait-for-device
adb shell settings put secure immersive_mode_confirmations confirmed # its "Viewing full screen" box takes the first taps
adb shell settings put global hide_error_dialogs 1 # the emulator's own launcher sometimes freezes and covers the app
adb install -r "$APK" && ok "installs" || bad "install"
U=$(adb shell stat -c %U /data/data/$PKG | tr -d '\r')
cat > /tmp/p.xml <<'XML'
<?xml version='1.0' encoding='utf-8' standalone='yes' ?>
<map><string name="flutter.rafeeq.favorites">VGhpcyBpcyB0aGUgcHJlZml4IGZvciBhIGxpc3Qu![&quot;{\&quot;id\&quot;:\&quot;rb-old1\&quot;,\&quot;name\&quot;:\&quot;Old Favorite\&quot;,\&quot;streamUrls\&quot;:[\&quot;http://icecast.omroep.nl/radio2-sb-aac\&quot;],\&quot;tags\&quot;:\&quot;pop,dutch\&quot;,\&quot;countryCode\&quot;:\&quot;NL\&quot;,\&quot;isHls\&quot;:false}&quot;]</string></map>
XML
adb shell mkdir -p /data/data/$PKG/shared_prefs; adb push /tmp/p.xml /data/data/$PKG/shared_prefs/FlutterSharedPreferences.xml >/dev/null
adb shell "chown -R $U:$U /data/data/$PKG/shared_prefs; restorecon -R /data/data/$PKG"
adb logcat -c
adb shell am start -W -n $MAIN; sleep 12; launcher_dialog; shot 01-start
tap "Old Favorite" && ok "version 1 favorite carried over"
wait_playing && ok "http station plays" || bad "http station does not play"; shot 02-playing
sleep 8; shot 02b-song-title
adb shell input keyevent HOME; sleep 6; playing && ok "plays in background" || bad "stops in background"
adb shell cmd statusbar expand-notifications; sleep 3; shot 03-notification; adb shell cmd statusbar collapse
adb shell am start -n $MAIN; sleep 3
open_menu; shot 04-menu; adb shell input keyevent BACK; sleep 1; open_settings; tap "=12 ساعة"; sleep 1; shot 04b-clock12; adb shell input keyevent BACK; sleep 1; open_menu
tap "القرآن الكريم"; sleep 6; adb shell input tap 300 224; sleep 1; adb shell input text "a"; sleep 2; shot 04c-search-typing # one search box: filters this list
adb shell input text "zzzq"; sleep 2; shot 04d-search-none; adb shell input keyevent BACK; sleep 1; adb shell input keyevent BACK; sleep 1; shot 04e-search-closed
open_menu
tap "القرآن الكريم"; sleep 6; shot 05-quran
open_menu; tap "الكرة الأرضية"; sleep 25; shot 06-globe
adb shell input tap 540 900; sleep 8; shot 07-globe-tap
wait_playing && ok "globe tap plays" || bad "globe tap does not play"
A=$(title); adb shell input keyevent KEYCODE_MEDIA_NEXT; sleep 6; B=$(title); echo "next: $A -> $B"
[ -n "$B" ] && [ "$A" != "$B" ] && ok "next key" || bad "next key"
open_settings; settings_prayer; tap "اختر مدينتك|القاهرة"; sleep 2; shot 08-prayer-city
tap "=حسناً"; sleep 2; shot 08b-settings; adb shell input keyevent BACK; sleep 2; tap "الفجر|الشروق|الظهر|العصر|المغرب|العشاء"; sleep 2; shot 09-prayer-list; tap "=القبلة"; sleep 3; adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1; adb shell cat /sdcard/ui.xml | grep -q "مكة" && ok "Qibla finder" || bad "no Qibla finder"; shot 09b-qibla
adb shell input keyevent BACK; sleep 1; open_menu; tap "إضافة محطة"; sleep 3; shot 10-add-station; adb shell input keyevent BACK; sleep 1; adb shell input keyevent BACK; sleep 1
adb shell am start -n $MAIN >/dev/null; wait_playing
adb shell input keyevent KEYCODE_MEDIA_PAUSE; sleep 2; { adb shell pidof $PKG >/dev/null && ! playing; } && ok "pause key" || bad "pause key"
adb shell input keyevent KEYCODE_MEDIA_PLAY; wait_playing && ok "play key" || bad "play key"
adb shell dumpsys media_session | grep -A40 "$PKG" > shots/session.txt
# Full screen: the page gets taller, also after a restart, and goes back.
tall() { adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1; adb shell cat /sdcard/ui.xml | python3 -c 'import re,sys; b=[list(map(int,m)) for m in re.findall(r"class=\"android.webkit.WebView\"[^>]*bounds=\"\[(\d+),(\d+)\]\[(\d+),(\d+)\]", sys.stdin.read())]; print(max([y2-y1 for _,y1,_,y2 in b] or [0]))'; }
H1=$(tall); open_settings; tap "=ملء الشاشة"; sleep 2; adb shell input keyevent BACK; sleep 1; H2=$(tall); shot 11-full-screen
adb shell am force-stop $PKG; adb shell am start -W -n $MAIN >/dev/null; sleep 10; H3=$(tall)
open_settings; tap "=ملء الشاشة"; sleep 2; adb shell input keyevent BACK; sleep 1; H4=$(tall); echo "heights: $H1 $H2 $H3 $H4"
[ "$H2" -gt "$H1" ] && [ "$H3" = "$H2" ] && [ "$H4" = "$H1" ] && ok "full screen on, kept after a restart, off" || bad "full screen"
if [ "$PKG" != uk.elgarhy.rafeeq ]; then
  sees() { for _ in 1 2 3 4 5; do adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1; adb shell cat /sdcard/ui.xml | grep -q "$1" && return 0; sleep 2; done; return 1; }
  open_menu; tap "=أخبار"; sleep 1; tap "=أهم الأخبار"; sees "BBC\|فرانس\|سكاي\|DW" && ok "headlines load" || bad "no headlines"; shot 12-news
  open_menu; tap "=كرة القدم"; sleep 1; tap "=دوري أبطال أوروبا"; sleep 3; shot 12b-strip; tap "=الدوري المصري"; sleep 3; tap "=الترتيب"; sees "الأهلي" && ok "football table loads" || bad "no football table"; sleep 3; shot 13-football
fi
adb logcat -d > shots/logcat.txt; grep -E "FATAL EXCEPTION|chromium.*(Uncaught|SyntaxError)" shots/logcat.txt | grep -v "UiAutomation" && bad "crash or script error" || ok "no crashes or script errors"
exit $FAILED
