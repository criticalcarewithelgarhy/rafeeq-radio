#!/usr/bin/env bash
# Runs on the CI emulator with the clock in Ramadan: the countdown, an alarm before Fajr on two nights, and the widget.
set -uo pipefail
source "$(dirname "$0")/android-lib.sh"
sees() { for _ in 1 2 3 4 5; do adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1; adb shell cat /sdcard/ui.xml | grep -q "$1" && return 0; sleep 2; done; return 1; }
log() { adb logcat -d -s RafeeqAlarm:I | tr -d '\r'; }
wait_log() { for _ in $(seq 1 "$3"); do [ "$(log | grep -c "$1")" -ge "$2" ] && return 0; sleep 2; done; return 1; } # text, how many, tries
jump() { # ten seconds before the moment in the last line with this text
  local n; n=$(log | grep "$1" | tail -1 | grep -o "at [0-9]*$" | grep -o "[0-9]*"); [ "${n:-0}" -gt 0 ] || { bad "no time after: $1"; return 1; }
  adb shell "date \$(date -d @$(( n - 10 )) +%m%d%H%M%Y.%S)" >/dev/null; adb shell am broadcast -a android.intent.action.TIME_SET >/dev/null 2>&1
}
adb root >/dev/null; sleep 3; adb wait-for-device; adb shell settings put global hide_error_dialogs 1; adb shell wm density 480
for _ in 1 2 3 4 5; do adb shell settings put global auto_time 0; adb shell date 021009002027.00 >/dev/null; sleep 4; [ "$(adb shell date +%Y%m%d | tr -d '\r')" = 20270210 ] && break; done
adb install -r "$APK" && ok "installs" || bad "install"
adb shell pm grant $PKG android.permission.POST_NOTIFICATIONS 2>/dev/null; adb shell appops set $PKG SYSTEM_ALERT_WINDOW allow; adb shell appops set $PKG SCHEDULE_EXACT_ALARM allow 2>/dev/null
adb logcat -c; adb shell am start -W -n $MAIN; sleep 10; launcher_dialog
open_settings; settings_prayer; shot 60-settings; tap "Choose your city"; sleep 2; tap "=OK"; sleep 2; adb shell input keyevent BACK; sleep 1
sees "Iftar" && ok "countdown to iftar" || bad "no countdown"; shot 61-countdown
tap "Dhuhr|Asr|Iftar|Maghrib"; sleep 2; shot 62-times; sees "Imsak" && ok "imsak in the list" || bad "no imsak"; adb shell input keyevent BACK; sleep 1

open_settings; settings_end; settings_end; shot 63-ramadan-settings; tap "=Set"; sleep 2; shot 64-suhoor; tap "=Set alarm"; sleep 3; shot 65-suhoor-set
wait_log "^.*: set for" 1 5 && ok "handed to the phone" || bad "not handed to the phone"
adb shell input keyevent HOME; sleep 2; adb shell am kill $PKG
jump ": set for" && wait_log "ringing" 1 20 && ok "rings before Fajr, $(adb shell date +%H:%M | tr -d '\r') on the phone" || bad "does not ring before Fajr"
sleep 3; shot 66-ringing; adb shell am stopservice $PKG/uk.elgarhy.rafeeq.radio.AlarmService >/dev/null; sleep 2
log | grep ": set for" | tail -1 | grep -qE "set for 8[56][0-9]{3}s" && ok "moved on to the next night" || bad "not planned for the next night"
jump ": set for" && wait_log "ringing" 2 20 && ok "rings the next night" || bad "does not ring the next night"
adb shell am stopservice $PKG/uk.elgarhy.rafeeq.radio.AlarmService >/dev/null; sleep 1

adb shell input keyevent KEYCODE_WAKEUP; adb shell wm dismiss-keyguard; adb shell am start -n $MAIN >/dev/null; sleep 5
open_settings; settings_end; settings_end; tap "=Add prayer times"; sleep 4; shot 67-widget-ask; tap "Add automatically|Add to home screen|Add to Home screen|=Add|=ADD"; sleep 4
adb shell input keyevent HOME; sleep 3; shot 68-widget; log | grep widget: | tail -3
wait_log "widget: [a-z]* then" 1 5 && ok "widget placed" || bad "no widget"
# uiautomator cannot read a screen on which a timer runs, so this looks for the golden digits at the top left.
gold() { adb exec-out screencap | python3 -c '
import sys,struct
d=sys.stdin.buffer.read(); w,h=struct.unpack("<2I",d[:8]); o=len(d)-w*h*4; n=0
for y in range(h//20,h//3,2):
  for x in range(w//20,w*7//10,2):
    r,g,b=d[o+(y*w+x)*4:o+(y*w+x)*4+3]; n+=(abs(r-0x8a)+abs(g-0x5a)+abs(b-0x0b)<40) or (abs(r-0xe6)+abs(g-0xb6)+abs(b-0x5c)<40)
print(n)'; }
G=$(gold); echo "gold: $G"; [ "${G:-0}" -gt 100 ] && ok "widget shows the next prayer" || bad "the widget is empty"
n=$(log | grep widget: | tail -1); jump "widget:"; sleep 25; m=$(log | grep widget: | tail -1); shot 69-widget-next; echo "$n -> $m"
[ "${n##*at }" != "${m##*at }" ] && ok "the widget moves on at the prayer" || bad "the widget stays on the old prayer"
# In Arabic and dark, in the afternoon: to look at.
adb shell input keyevent KEYCODE_WAKEUP; adb shell am start -n $MAIN >/dev/null; sleep 4; open_settings; tap "=Dark"; sleep 1; adb shell input keyevent BACK; sleep 1; to_arabic; adb shell input keyevent HOME; sleep 2
adb shell date 021215002027.00 >/dev/null; adb shell am broadcast -a android.intent.action.TIME_SET >/dev/null 2>&1; sleep 4; shot 70-widget-ar-dark; log | grep "widget size" | sort | uniq -c
log | grep "widget date" | tail -1 | grep -q "الجمعة ١٢ فبراير · ٥ رمضان ١٤٤٨" && ok "both dates of today" || bad "wrong dates: $(log | grep "widget date" | tail -1)"
adb shell date 021223502027.00 >/dev/null; adb shell am start -n $MAIN >/dev/null; sleep 5; adb shell input keyevent HOME; sleep 2; log | grep "widget date" | tail -1 | grep -q "١٢ فبراير · ٥ رمضان" && ok "after Isha still the dates of today" || bad "the dates change too early"
adb shell date 021223592027.50 >/dev/null; adb shell am broadcast -a android.intent.action.TIME_SET >/dev/null 2>&1; sleep 25; shot 71-widget-midnight; log | grep "widget date" | tail -1 | grep -q "السبت ١٣ فبراير · ٦ رمضان" && ok "the dates change at midnight" || bad "the dates stay after midnight: $(log | grep "widget date" | tail -1)"
adb logcat -d > shots/logcat.txt; grep -E "FATAL EXCEPTION|chromium.*(Uncaught|SyntaxError)" shots/logcat.txt | grep -v "UiAutomation" && bad "crash or script error" || ok "no crashes or script errors"
exit $FAILED
