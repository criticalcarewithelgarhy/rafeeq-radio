#!/usr/bin/env bash
# Shared by the emulator checks: results, screenshots and tapping by text.
APK="$1"; PKG="${PKG:-uk.elgarhy.rafeeq.radio}"; MAIN=$PKG/uk.elgarhy.rafeeq.radio.MainActivity; mkdir -p shots; FAILED=0
ok()   { echo "ok   $1" | tee -a shots/result.txt; }
bad()  { echo "FAIL $1" | tee -a shots/result.txt; FAILED=1; }
shot() { adb exec-out screencap -p > "shots/$1.png"; }
# tap "text": finds text on the page (WebView content is in the accessibility tree) and taps it; "=text" must match exactly
tap() {
  for _ in 1 2 3 4; do
    adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1
    xy=$(adb shell cat /sdcard/ui.xml | python3 -c '
import re,sys
want=sys.argv[1]
for n in re.findall(r"<node [^>]*>",sys.stdin.read()):
  g=lambda k:(re.search(k+r"=\"([^\"]*)\"",n) or [0,""])[1]
  if any(g("class").endswith(w[1:]) if w[0]=="%" else (w[1:] in (g("text"),g("content-desc"))) if w[0]=="=" else (w in g("text") or w in g("content-desc") or w in g("hint")) for w in want.split("|")):
    a=list(map(int,re.findall(r"\d+",g("bounds"))))
    if a[2]>a[0] and a[3]>a[1]: print((a[0]+a[2])//2,(a[1]+a[3])//2); break' "$1")
    [ -n "$xy" ] && { adb shell input tap ${TAPX:-${xy% *}} ${xy#* }; return 0; }
    sleep 2
  done
  bad "could not find: $1"; return 1
}
# The emulator's own home screen sometimes freezes while starting, and its message covers the app. Only that one is put away: a frozen Rafeeq must fail.
launcher_dialog() {
  for _ in 1 2 3; do
    adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1
    adb shell cat /sdcard/ui.xml | grep -q "Launcher isn.\{1,6\}t responding" || return 0
    echo "the home screen of the emulator froze: closing its message"; tap "=Close app"; sleep 3
  done
}
menu_end() { adb shell input swipe 600 1800 600 500 300; sleep 1; } # the settings at the end of the open side menu are below the screen
# Opens the side menu. A slow emulator can lose a tap, so it looks whether the menu came.
open_menu() {
  for _ in 1 2 3 4; do
    tap "=القائمة|=Menu"; sleep 1
    adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1; adb shell cat /sdcard/ui.xml | grep -q 'الإعدادات\|Settings' && return 0
    echo "the menu did not open: once more"; sleep 1
  done
  bad "the menu does not open"; return 1
}
# The phone speaks English, so the app starts in English. Most checks look for Arabic.
# The page of settings, from the end of the menu. settings_end shows its last lines.
open_settings() { open_menu; menu_end; tap "الإعدادات|Settings"; sleep 1; }
settings_prayer() { adb shell input swipe 300 1700 300 1250 1500; sleep 1; } # to the lines about prayer: slowly, so that the page does not run on
settings_end() { adb shell input swipe 300 1900 300 900 300; sleep 1; }
to_arabic() { open_settings; tap "=العربية"; sleep 6; }
