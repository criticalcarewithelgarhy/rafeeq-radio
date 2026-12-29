#!/usr/bin/env bash
# Runs on the CI emulator: adds a pretend provider (scripts/fake-iptv.py), watches its channels
# and a free one, and saves screenshots to shots/.
set -uo pipefail
source "$(dirname "$0")/android-lib.sh"
P=shots/provider.txt; : > $P
python3 scripts/fake-iptv.py "$P" 2>shots/provider-errors.txt & FAKE=$!
trap 'kill $FAKE' EXIT
frames() { adb logcat -d -s RafeeqTv:I | grep -c "first frame"; }
wait_frames() { for _ in $(seq 1 20); do [ "$(frames)" -ge "$1" ] && return 0; sleep 2; done; return 1; }
sees() { for _ in 1 2 3 4 5; do adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1; adb shell cat /sdcard/ui.xml | grep -q "$1" && return 0; sleep 2; done; return 1; }
menu() { tap "=القائمة"; sleep 1; tap "$1"; sleep 2; }
enter() { sleep 1; adb shell input keyevent KEYCODE_ENTER; sleep 1; } # the keyboard key: it covers the save button
moves() { # the picture changes once the controls have faded
  sleep 6; local a b; a=$(adb exec-out screencap -p | md5sum); sleep 3; b=$(adb exec-out screencap -p | md5sum); [ "$a" != "$b" ]; }
last() { tail -1 $P; }
clear_field() { adb shell input keyevent KEYCODE_MOVE_END; adb shell input keyevent $(printf 'KEYCODE_DEL %.0s' $(seq 1 40)); }

adb root >/dev/null; sleep 3; adb wait-for-device
adb shell settings put global hide_error_dialogs 1 # the emulator's own launcher sometimes freezes and covers the app
adb shell settings put secure immersive_mode_confirmations confirmed # its "Viewing full screen" box takes the first keys and taps
adb install -r "$APK" && ok "installs" || bad "install"
adb shell wm density 480 # 360dp wide, like most Samsung phones
adb logcat -c
adb shell am start -W -n $PKG/.MainActivity; sleep 10
menu "=تلفزيون"; shot 19-menu; tap "=القنوات الرئيسية"; sees "الجزيرة" && ok "free channels listed" || bad "free channels missing"; sleep 3; shot 20-free
menu "=مباشر"; shot 21-no-source
tap "إضافة مصدر"; sleep 1; sees "عنوان الخادم" || { bad "source form does not open"; shot 21b; adb logcat -d > shots/logcat.txt; exit 1; }; tap "=عنوان الخادم"; sleep 1
adb shell input text "https://10.0.2.2:8099"; adb shell input keyevent KEYCODE_TAB
adb shell input text tester; adb shell input keyevent KEYCODE_TAB; adb shell input text wrong
enter; sees "لا يعمل بـ https" && ok "https mistake explained" || bad "https mistake not explained"; shot 22-https
tap "=عنوان الخادم"; clear_field; adb shell input text "http://10.0.2.2:8099"; adb shell input keyevent BACK; sleep 1; tap "=كلمة المرور"; enter; sees "رفض اسم المستخدم" && ok "wrong password explained" || bad "wrong password not explained"
tap "=كلمة المرور"; clear_field; adb shell input text "s3cret-Pa55"
enter; sees "رياضة" && ok "provider saved, groups listed" || { bad "provider not saved"; shot 23-groups; adb logcat -d > shots/logcat.txt; exit 1; }; shot 23-groups
tap "رياضة"; sees "Sport 1" && ok "channels listed" || bad "channels missing"; sleep 2; shot 24-channels
grep -q logo $P && ok "http logos load" || bad "http logos do not load"
tap "=Sport 1"; wait_frames 1 && ok "private channel shows a picture" || { bad "private channel shows nothing"; shot 25-watching; adb logcat -d > shots/logcat.txt; exit 1; }; shot 25-watching
moves && ok "private channel keeps moving" || bad "private channel picture is frozen"
adb shell input keyevent KEYCODE_CHANNEL_UP; wait_frames 2 && [ "$(last)" = "start 102.ts" ] && ok "next channel" || bad "next channel: $(last)"
shot 26-next
adb shell input keyevent KEYCODE_CHANNEL_UP; wait_frames 3 && ok "channel without picture markers starts" || bad "channel without picture markers shows nothing"
adb shell input keyevent HOME; for _ in $(seq 1 6); do sleep 2; [[ "$(last)" == stop* ]] && break; done; [ "$(last)" = "stop 103.ts" ] && ok "leaving frees the connection" || bad "still connected after leaving"
adb shell am start -n $PKG/.MainActivity; sleep 4; shot 27-back
adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1; adb pull /sdcard/ui.xml shots/27-ui.xml >/dev/null
adb shell input tap 337 224; sleep 1; adb shell input text "broken"; adb shell input keyevent KEYCODE_ENTER
tap "=Broken News"; sees "غير متاحة" && ok "dead channel explained" || bad "dead channel not explained"; shot 28-dead
adb shell input keyevent BACK; sleep 2; adb shell input keyevent BACK; sleep 2
menu "=القنوات الرئيسية"; sleep 1; N=$(frames); tap "دويتشه"; wait_frames $((N+1)) && ok "free channel shows a picture" || bad "free channel shows nothing"; moves && ok "free channel keeps moving" || bad "free channel picture is frozen"; shot 29-free
adb shell input keyevent BACK; sleep 2
menu "=أفلام"; sees "Drama Films" && ok "movie groups listed" || bad "movie groups missing"; shot 30-movies
tap "Drama Films"; sleep 2; N=$(frames); tap "=Film One"; wait_frames $((N+1)) && ok "movie shows a picture" || bad "movie shows nothing"; shot 31-movie
sleep 36; adb shell input keyevent BACK; sleep 2; N=$(frames); tap "=Film One"; wait_frames $((N+1)); adb logcat -d -s RafeeqTv:I | grep from | tail -1 | grep -qE "from [3-9][0-9]s" && ok "movie resumes" || bad "movie does not resume"
adb shell input keyevent BACK; sleep 2; N=$(frames); tap "=Film Two"; wait_frames $((N+1)) && ok "refused mkv falls back to mp4" || bad "refused mkv does not fall back"
adb shell input keyevent BACK; sleep 2; N=$(frames); tap "=Film Three"; wait_frames $((N+1)) && moves && ok "playlist named mkv plays" || bad "playlist named mkv does not play"; shot 31b-hls
adb shell input keyevent BACK; sleep 2; menu "=مسلسلات"; tap "Drama Shows"; sleep 2; tap "=Show One"; sees "الموسم ٢" && ok "seasons listed" || bad "seasons missing"; shot 32-episodes
tap "م١ ح١"; for _ in $(seq 1 15); do grep -q "file 612" $P && break; sleep 2; done; grep -q "file 612" $P && ok "next episode starts by itself" || bad "next episode does not start"; shot 33-episode
adb shell input keyevent BACK; sleep 2; adb shell input keyevent BACK; sleep 2; sees "=Show One\|Show One" && ok "back returns to the series list" || bad "back loses the series list"
menu "مصدر القنوات"; sees "انتهاء الاشتراك" && ok "expiry date shown" || bad "expiry date missing"; shot 34-account;  tap "=رابط M3U"; sleep 1; tap "=رابط القائمة"; adb shell input text "http://10.0.2.2:8099/list.m3u"
enter; tap "Kids, Fun"; N=$(frames); tap "=Cartoon, One"; wait_frames $((N+1)) && ok "M3U channel shows a picture" || bad "M3U channel shows nothing"
adb shell input keyevent BACK; sleep 2; adb shell am force-stop $PKG; adb shell am start -n $PKG/.MainActivity; sleep 8
menu "=مباشر"; sees "Kids, Fun" && ok "source kept after restart" || bad "source lost after restart"
adb shell "grep -rl 's3cret-Pa55' /data/data/$PKG" | grep . && bad "login stored in plain text" || ok "login is not stored in plain text"
adb logcat -d > shots/logcat.txt; grep -q 's3cret-Pa55' shots/logcat.txt && bad "login in the log" || ok "login not in the log"
grep -E "FATAL EXCEPTION|chromium.*(Uncaught|SyntaxError)" shots/logcat.txt && bad "crash or script error" || ok "no crashes or script errors"
exit $FAILED
