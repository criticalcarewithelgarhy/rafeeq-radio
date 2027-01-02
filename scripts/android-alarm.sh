#!/usr/bin/env bash
# Runs on the CI emulator: switches the language, then sets the alarm and checks that it rings with the
# app closed and the screen off, snoozes, falls back to the phone's sound offline, and survives a restart.
set -uo pipefail
source "$(dirname "$0")/android-lib.sh"
sees() { for _ in 1 2 3 4 5; do adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1; adb shell cat /sdcard/ui.xml | grep -q "$1" && return 0; sleep 2; done; return 1; }
logs() { adb logcat -d -s RafeeqAlarm:I | grep -c "$1"; }
wait_log() { for _ in $(seq 1 "$3"); do [ "$(logs "$1")" -ge "$2" ] && return 0; sleep 2; done; return 1; } # text, how many, tries
planned() { adb shell dumpsys alarm | grep -qE "RTC_WAKEUP #[0-9]+: Alarm\{.*$PKG"; } # pending ones only, not the history
clock() { adb shell "date $DAY$1$YEAR.$2" >/dev/null; adb shell am broadcast -a android.intent.action.TIME_SET >/dev/null 2>&1; } # hhmm, ss

adb root >/dev/null; sleep 3; adb wait-for-device
adb shell settings put global hide_error_dialogs 1
adb shell settings put global auto_time 0
adb shell wm density 480
read -r DAY YEAR < <(adb shell 'date -d @$(( $(date +%s) + 86400 )) "+%m%d %Y"' | tr -d '\r')
for _ in 1 2 3 4 5; do # right after starting, the phone may put its clock back to the real time
  adb shell settings put global auto_time 0; clock 0650 00; sleep 4
  now=$(adb shell date +%m%d%H | tr -d '\r'); [ "$now" = "${DAY}06" ] && break; echo "the clock went back to $now"
done
[ "$now" = "${DAY}06" ] || bad "could not set the clock"
adb install -r "$APK" && ok "installs" || bad "install"
adb logcat -c
adb shell am start -W -n $MAIN; sleep 10; launcher_dialog
pixel() { adb exec-out screencap | python3 -c 'import sys,struct; d=sys.stdin.buffer.read(); w,h=struct.unpack("<2I",d[:8]); o=len(d)-w*h*4+(20*w+w//2)*4; print("light" if sum(d[o:o+3])>600 else "dark")'; } # the status bar takes the colour of the page
shot 37-first; [ "$(pixel)" = light ] && ok "starts light on a light phone" || bad "a new listener does not get the look of the phone"
open_menu; sees "Favorites" && ok "English on an English phone" || bad "does not follow the phone's language"; adb shell input keyevent BACK; sleep 1; open_settings; shot 37b-settings-en; tap "=العربية"; sleep 6
open_menu; shot 38-menu; menu_end; shot 39-menu-end; tap "=المنبه"; sleep 2; shot 40-alarm-ar; adb shell input keyevent BACK; sleep 1
# Dark and light: as the phone is, and as chosen.
open_settings; tap "=كإعداد الهاتف"; sleep 1; adb shell input keyevent BACK; sleep 1
adb shell cmd uimode night no; sleep 3; A=$(pixel); shot 41a-light; adb shell cmd uimode night yes; sleep 3; B=$(pixel); shot 41b-dark
open_settings; tap "=فاتح"; sleep 2; C=$(pixel); shot 41c-menu-light; adb shell input keyevent BACK; sleep 1; shot 41d-light-chosen; echo "looks: $A $B $C"
[ "$A $B $C" = "light dark light" ] && ok "dark and light, as the phone and as chosen" || bad "wrong colours: $A $B $C"
open_settings; tap "=English"; sleep 6
sees "Holy Quran\|Favorites" || { echo "the page cannot be read after the change of language: starting the app again"; adb shell am force-stop $PKG; adb shell am start -W -n $MAIN; sleep 8; } # uiautomator sometimes loses a page that loads again
sees "Holy Quran\|Favorites" && ok "switches to English" || { bad "does not switch to English"; shot 42-home-en; adb logcat -d > shots/logcat.txt; exit 1; }; shot 42-home-en
open_menu; shot 43-menu-en; tap "World countries"; sleep 8; shot 44-countries-en
if [ "$PKG" = uk.elgarhy.rafeeq ]; then
  adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1; adb shell cat /sdcard/ui.xml | grep -q '"TV"' && bad "TV button in the radio-only app" || ok "no TV in the radio-only app"
else
open_menu; tap "=TV"; sleep 5; shot 45-tv-en; tap "=Channel source"; sleep 2; shot 46-source-en; adb shell input keyevent BACK; sleep 1
open_menu; tap "=Radio"; sleep 2
fi

open_menu; menu_end; tap "=Alarm"; sleep 2; shot 47-alarm-en; tap "Starts quietly"; tap "=Set alarm"; sleep 3; shot 48-permission; tap "=Allow"; sleep 3
if [ "$PKG" = uk.elgarhy.rafeeq ]; then # this edition has to ask for exact alarms
  adb shell dumpsys activity activities | grep -i "ResumedActivity" | grep -q "com.android.settings" && ok "opens the alarm permission page" || bad "does not ask for exact alarms"; shot 48b-exact
  adb shell appops set $PKG SCHEDULE_EXACT_ALARM allow; sleep 3; adb shell am start -n $MAIN >/dev/null; sleep 2
fi
if [ "$PKG" != uk.elgarhy.rafeeq ]; then # this edition may show the alarm over other apps
  adb shell dumpsys activity activities | grep -i "ResumedActivity" | grep -q "com.android.settings" && ok "asks to appear on top" || bad "does not ask to appear on top"; shot 48c-on-top
  adb shell appops set $PKG SYSTEM_ALERT_WINDOW allow; sleep 1; adb shell am start -n $MAIN >/dev/null; sleep 2
fi
tap "⏰"; sleep 2; shot 48d-edit; sees "Save changes" && sees "Cancel alarm" && ok "tapping the set alarm opens it" || bad "the set alarm does not open"; adb shell input keyevent BACK; sleep 1
planned && ok "alarm handed to the phone" || { bad "alarm not handed to the phone"; adb logcat -d > shots/logcat.txt; exit 1; }
adb shell input keyevent HOME; sleep 2; adb shell input keyevent KEYCODE_SLEEP; sleep 2; adb shell am kill $PKG; sleep 2
adb shell pidof $PKG >/dev/null && echo "note: the app is still in memory" || echo "note: the app is closed"
clock 0659 50
wait_log "ringing" 1 20 && ok "rings with the app closed" || bad "does not ring"
wait_log "plays\|beeps" 1 20 && ok "sound: $(adb logcat -d -s RafeeqAlarm:I | grep -E "plays|beeps" | tail -1 | sed 's/.*: //' | tr -d '\r')" || bad "no sound"
[ "$(logs "starts quietly")" = 1 ] && ok "starts quietly" || bad "not a gentle alarm"
sleep 3; adb shell dumpsys power | grep -q "mWakefulness=Awake" && ok "turns the screen on" || bad "screen stays off"; shot 49-ringing
tap "=Snooze 10 min"; wait_log "stopped" 1 5 && ok "snooze stops the sound" || bad "snooze does not stop"
planned && ok "snooze is planned" || bad "snooze not planned"
adb shell wm dismiss-keyguard; sleep 1; adb shell am start -a android.settings.SETTINGS >/dev/null; sleep 3
clock 0711 00 # jumps over the snooze time: must ring at once
wait_log "ringing" 2 20 && ok "rings again after snooze, though the clock jumped over it" || bad "does not ring after snooze"; sleep 2; shot 49b-ringing-screen-on
[ "$PKG" = uk.elgarhy.rafeeq ] || { adb shell dumpsys activity activities | grep -i "ResumedActivity" | grep -q AlarmActivity && ok "full screen while the phone is in use" || bad "only a pop-up while the phone is in use"; }
# With the screen on Android shows a pop-up instead of the full screen, which uiautomator cannot see.
adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1; adb shell cat /sdcard/ui.xml | grep -q '"Stop"' || { adb shell cmd statusbar expand-notifications; sleep 2; }
tap "=Stop"; wait_log "stopped" 2 5 && ok "stop works" || bad "stop does not work"
adb shell cmd statusbar collapse; sleep 1; planned && bad "still planned after ringing once" || ok "rings only once"

# Every Saturday…Friday, offline: the phone's own sound.
adb shell svc wifi disable; adb shell svc data disable
adb shell input keyevent KEYCODE_WAKEUP; adb shell wm dismiss-keyguard; adb shell am start -n $MAIN >/dev/null; sleep 5
open_menu; menu_end; tap "=Alarm"; sleep 2
for d in Saturday Sunday Monday Tuesday Wednesday Thursday Friday; do tap "=$d"; done; sleep 1; shot 50-every-day; tap "=Set alarm"; sleep 2
open_menu; menu_end; tap "=Alarm"; sleep 2; tap "=+ New alarm"; sleep 1; tap "=Set alarm"; sleep 2; shot 50b-two-alarms
adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1; [ "$(adb shell cat /sdcard/ui.xml | grep -o 'text="⏰' | wc -l)" = 2 ] && ok "two alarms" || bad "not two alarms"
DAY=$(adb shell 'date -d @$(( $(date +%s) + 86400 )) +%m%d' | tr -d '\r'); YEAR=$(adb shell 'date -d @$(( $(date +%s) + 86400 )) +%Y' | tr -d '\r')
clock 0659 50
wait_log "ringing" 3 20 && ok "daily alarm rings" || bad "daily alarm does not ring"
wait_log "alarm sound plays\|beeps" 1 25 && ok "offline: the phone's alarm sound" || bad "offline: silent"
adb shell cmd statusbar expand-notifications; sleep 2; shot 51-notification
tap "=Stop"; wait_log "stopped" 3 5 && ok "stop works from the notification, offline" || bad "stop does not work from the notification"
adb shell cmd statusbar collapse
planned && ok "planned for the next day" || bad "daily alarm forgotten"

# The adhan: with the app closed, offline, at its exact time.
before() { # jumps to ten seconds before the next adhan
  local n; n=$(adb logcat -d -s RafeeqAlarm:I | grep -o "adhan set for .*at [0-9]*" | tail -1 | grep -o "[0-9]*$"); [ -n "$n" ] || return 1
  adb shell "date \$(date -d @$(( n - 10 )) +%m%d%H%M%Y.%S)" >/dev/null; adb shell am broadcast -a android.intent.action.TIME_SET >/dev/null 2>&1
}
adb shell input keyevent KEYCODE_WAKEUP; adb shell wm dismiss-keyguard; adb shell am start -n $MAIN >/dev/null; sleep 5
open_settings; settings_prayer; tap "Choose your city"; sleep 2; shot 52-city; tap "=OK"; sleep 2; shot 52b-settings; adb shell input keyevent BACK; sleep 1
tap "Fajr|Sunrise|Dhuhr|Asr|Maghrib|Isha"; sleep 2; tap "=Adhan for all prayers"; sleep 2; shot 53-adhan; sees "[0-9]* \(Rajab\|Shaban\|Ramadan\|Shawwal\|Dhul Qadah\|Dhul Hijjah\|Muharram\|Safar\|Rabi I\|Rabi II\|Jumada I\|Jumada II\) 14[0-9]* AH" && ok "Hijri date" || bad "wrong Hijri date"
tap "=Adhan voice"; sleep 2; shot 53b-voices; tap "Makkah"; sleep 1; shot 53c-makkah; tap "=OK"; sleep 1
adb logcat -d -s RafeeqAlarm:I | grep -q "adhan set for" && ok "adhan handed to the phone" || bad "adhan not handed to the phone"
adb shell input keyevent HOME; sleep 2; adb shell input keyevent KEYCODE_SLEEP; sleep 2; adb shell am kill $PKG; sleep 1
before && wait_log "adhan plays" 1 20 && ok "adhan plays with the app closed" || bad "no adhan"
[ "$(logs "adhan voice data/adhan-makkah.mp3")" = 1 ] && ok "in the chosen voice" || bad "not the chosen voice"
adb shell input keyevent KEYCODE_WAKEUP; adb shell wm dismiss-keyguard; adb shell cmd statusbar expand-notifications; sleep 2; shot 54-adhan-notification
tap "=Stop"; wait_log "adhan stopped" 1 5 && ok "adhan stops from the notification" || bad "adhan does not stop"
adb shell cmd statusbar collapse
ringer() { adb shell dumpsys audio | grep -m1 -i "mode (external)" | tr -d '\r'; }
echo "set-ringer-mode says: $(adb shell cmd audio set-ringer-mode VIBRATE 2>&1 | head -1)"; sleep 1
ringer | grep -q VIBRATE || { adb shell cmd media_session volume --stream 2 --set 0 >/dev/null 2>&1; sleep 1; } # older phones: ring volume zero
echo "ringer: $(ringer)"; ringer | grep -q VIBRATE && ok "phone is on vibrate" || bad "could not put the phone on vibrate"; before
wait_log "adhan [a-z]* as a notification" 1 20 && ok "phone on vibrate: only a notification" || bad "phone on vibrate: no notification"
[ "$(logs "adhan plays")" = 1 ] && ok "and no sound" || bad "adhan heard on vibrate"
adb shell cmd audio set-ringer-mode NORMAL >/dev/null 2>&1; ringer | grep -q NORMAL || adb shell cmd media_session volume --stream 2 --set 5 >/dev/null 2>&1; echo "ringer: $(ringer)"; adb shell am start -n $MAIN >/dev/null; sleep 3
# A recording of one's own, from the phone's files.
adb push data/adhan.mp3 /sdcard/Download/myadhan.mp3 >/dev/null; adb shell am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d file:///sdcard/Download/myadhan.mp3 >/dev/null; sleep 2
sees 'text="Adhan voice' || { tap "Fajr|Dhuhr|Asr|Maghrib|Isha"; sleep 2; }
tap "=Adhan voice"; sleep 2; adb shell input swipe 500 1900 500 1300 400; sleep 1; tap "Adhan from your phone"; sleep 5; tap "=Show roots"; sleep 2; shot 55-picker; tap "=Downloads"; sleep 3; shot 55b-downloads; tap "=myadhan.mp3"; sleep 4; shot 56-own
sees "From your phone" && ok "own file taken" || bad "own file not taken"; tap "=OK"; sleep 1
before && wait_log "adhan voice own" 1 20 && ok "adhan from the own file" || bad "own file not used"
wait_log "adhan finished" 1 140 && ok "adhan plays to its end" || bad "adhan does not end"
before_adhan() { # the same, past a reminder that comes first
  adb logcat -d -s RafeeqAlarm:I | grep "adhan set for" | tail -1 | grep -q reminder && { before; sleep 14; }; before
}
# A reminder before the prayer: the next one is a quarter of an hour early.
adb shell input keyevent KEYCODE_WAKEUP; adb shell am start -n $MAIN >/dev/null; sleep 3
sees 'text="Adhan voice' || { tap "Fajr|Dhuhr|Asr|Maghrib|Isha"; sleep 2; }
adb shell input swipe 500 1900 500 1300 400; sleep 1; TAPX=930 tap "Reminder before the prayer"; sleep 2; shot 56b-reminder; tap "=15 min"; sleep 3; shot 56c-reminder-set
before && wait_log "reminder: [a-z]* in 15" 1 20 && ok "reminder before the prayer" || bad "no reminder"
adb shell cmd statusbar expand-notifications; sleep 2; shot 56d-reminder-note; sees "in 15 minutes" && ok "its notification" || bad "no notification for the reminder"; adb shell cmd statusbar collapse
# A volume button stops it: once asleep with the screen locked, once in use.
adb shell locksettings set-pin 1234; adb shell input keyevent HOME; sleep 1; adb shell input keyevent KEYCODE_SLEEP; sleep 8
before_adhan && wait_log "adhan plays" 3 20; sleep 2; echo "$(adb shell dumpsys power | grep -m1 mWakefulness= | tr -d '\r') $(adb shell dumpsys window | grep -m1 -i "mCurrentFocus" | tr -d '\r')"; adb shell input keyevent KEYCODE_VOLUME_DOWN
wait_log "adhan: volume button" 1 5 && wait_log "adhan stopped" 3 5 && ok "a volume button stops the adhan, screen off" || { bad "screen off: the volume button does not stop the adhan"; adb shell am stopservice $PKG/uk.elgarhy.rafeeq.radio.AdhanService >/dev/null; }
adb shell locksettings clear --old 1234; adb shell input keyevent KEYCODE_WAKEUP; adb shell wm dismiss-keyguard; sleep 2
n=$(logs "adhan: volume button"); before_adhan && wait_log "adhan plays" 4 20; sleep 2; adb shell input keyevent KEYCODE_VOLUME_DOWN
wait_log "adhan: volume button" $((n + 1)) 5 && ok "a volume button stops the adhan, screen on" || { bad "screen on: the volume button does not stop the adhan"; adb shell am stopservice $PKG/uk.elgarhy.rafeeq.radio.AdhanService >/dev/null; }
# The same for an alarm: a sound from the phone's files, offline, picked in the form.
adb shell input keyevent KEYCODE_WAKEUP; adb shell wm dismiss-keyguard; adb shell am start -n $MAIN >/dev/null; sleep 3
sees 'text="Adhan voice' && { adb shell input keyevent BACK; sleep 1; }
open_menu; menu_end; tap "=Alarm"; sleep 2; tap "=+ New alarm"; sleep 1; shot 57-alarm-form; tap "Sound from your phone"; sleep 5
sees 'text="myadhan.mp3' || { tap "=Show roots"; sleep 2; tap "=Downloads"; sleep 3; }
tap "=myadhan.mp3"; sleep 4; shot 58-alarm-own; tap "=Set alarm"; sleep 2
open_menu; menu_end; tap "=Alarm"; sleep 2; shot 58b-alarm-list; sees myadhan && ok "alarm: own file taken" || bad "alarm: own file not taken"
adb shell input keyevent HOME; sleep 1; adb shell am kill $PKG
DAY=$(adb shell 'date -d @$(( $(date +%s) + 61200 )) +%m%d' | tr -d '\r'); YEAR=$(adb shell 'date -d @$(( $(date +%s) + 61200 )) +%Y' | tr -d '\r') # the next 7:00: 17 hours on is tomorrow from 7:00, and today before
before_own=$(logs "ringing"); clock 0659 50
wait_log "ringing" $((before_own + 1)) 20 && wait_log "own file plays" 1 15 && ok "alarm rings with the own file" || bad "alarm: own file not used"
sleep 2; adb shell cmd statusbar expand-notifications; sleep 2; shot 59-own-ringing; sees "text=\"Stop\"" && ok "its stop button is in sight" || bad "no stop button"; tap "=Stop"; sleep 2; adb shell cmd statusbar collapse

adb logcat -d > shots/logcat.txt; grep -E "FATAL EXCEPTION|chromium.*(Uncaught|SyntaxError)" shots/logcat.txt | grep -v "UiAutomation" && bad "crash or script error" || ok "no crashes or script errors"

adb reboot; adb wait-for-device; for _ in $(seq 1 60); do [ "$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = 1 ] && break; sleep 2; done; sleep 15
for _ in $(seq 1 12); do planned && break; sleep 5; done # a slow emulator may not answer right after starting
adb shell dumpsys alarm > shots/dumpsys.txt 2>&1
planned && ok "still planned after a restart" || bad "forgotten after a restart"
# The real proof: it rings, although the app was not opened since the restart.
adb root >/dev/null; sleep 3; adb wait-for-device; adb shell settings put global auto_time 0; adb logcat -c
IFS=' ' read -r DAY YEAR < <(adb shell 'date -d @$(( $(date +%s) + 86400 )) "+%m%d %Y"' | tr -d '\r')
clock 0659 50
wait_log "ringing" 1 20 && ok "rings after a restart" || bad "does not ring after a restart"
wait_log "plays\|beeps" 1 20 && ok "with sound" || bad "without sound"
adb logcat -d -s RafeeqAlarm:I > shots/restart.txt
exit $FAILED
