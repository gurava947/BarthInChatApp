# Used by .github/workflows/android.yml with a running emulator.
set -e
mkdir -p screens
adb install -r public/inchat.apk
adb logcat -c
adb shell am start -W -n com.gurava947.inchat/.StartActivity
sleep 6
adb exec-out screencap -p > screens/setup.png
adb shell uiautomator dump /sdcard/setup.xml && adb pull /sdcard/setup.xml screens/setup.xml
adb shell dumpsys notification | grep -oE "mId='(messages|calls|quiet)_1'.*mImportance=[0-9].*mSound=[^,]*" | sort -u > screens/channels.txt
adb shell am start -W -a android.intent.action.VIEW -d inchat://setup > screens/link.txt
adb shell pm grant com.gurava947.inchat android.permission.READ_CONTACTS
adb shell am start -W -a android.intent.action.VIEW -d inchat://contacts > screens/contacts.txt
sleep 3
grep -q "Status: ok" screens/contacts.txt
# The view-once screen: the phone marks its window as secure, and a screenshot of it has nothing on it.
adb shell am start -W -a android.intent.action.VIEW -d inchat://once --es media none --es user none --es pass none --es caption hidden > screens/once.txt
sleep 4
grep -q "Status: ok" screens/once.txt
adb shell uiautomator dump /sdcard/once.xml && adb pull /sdcard/once.xml screens/once.xml
grep -q "can no longer be opened" screens/once.xml
adb shell dumpsys window windows | awk '/Window #/ { mine = /OnceActivity/ } mine && /fl=/' | tee screens/once-flags.txt
grep -q SECURE screens/once-flags.txt
adb exec-out screencap -p > screens/once.png || true
adb shell input keyevent HOME
sleep 2
! adb shell dumpsys activity activities | grep -q "Hist .*OnceActivity"
adb logcat -d -s AndroidRuntime:E > screens/crashes.txt
cat screens/channels.txt screens/link.txt screens/crashes.txt
grep -o "text=\"[^\"]*\"" screens/setup.xml
test "$(adb shell pidof com.gurava947.inchat)" != ""
! grep -q FATAL screens/crashes.txt

# Past the first page, INChat opens in the browser, also when the browser does not answer.
front() { adb shell dumpsys activity activities | grep -m1 -E "topResumedActivity|mResumedActivity"; }
adb shell am force-stop com.gurava947.inchat
adb shell am start -W -n com.gurava947.inchat/.SetupActivity
sleep 2
# The test phone has a small screen, so the swipe follows its size.
size=$(adb shell wm size | tail -1 | grep -oE "[0-9]+x[0-9]+"); w=${size%x*}; h=${size#*x}
for i in 1 2 3; do adb shell input swipe $((w / 2)) $((h * 7 / 10)) $((w / 2)) $((h / 5)) 300; sleep 1; done
adb shell uiautomator dump /sdcard/setup.xml && adb pull /sdcard/setup.xml screens/setup-end.xml
adb shell input tap $(grep -o 'resource-id="com.gurava947.inchat:id/done"[^>]*bounds="[^"]*"' screens/setup-end.xml | sed -E 's/.*\[([0-9]+),([0-9]+)\]\[([0-9]+),([0-9]+)\].*/\1 \2 \3 \4/' | awk '{ print int(($1 + $3) / 2), int(($2 + $4) / 2) }')
sleep 10
adb exec-out screencap -p > screens/opened.png
echo "opened: $(front)"
adb shell pm list packages | grep -iE "chrome|webview|browser" || echo "no browser on this phone"
adb logcat -d -v brief -s INChat:* TWALauncherActivity:* TwaLauncher:* AndroidRuntime:E ActivityTaskManager:I | tail -60
front | grep -q com.android.chrome
adb root && sleep 3 && adb wait-for-device
adb shell input keyevent HOME
adb shell am force-stop com.gurava947.inchat
adb shell am force-stop com.android.chrome
adb logcat -c
# Chrome is held still every time it starts, so its answer never comes.
adb shell 'end=$(($(date +%s) + 17)); while [ $(date +%s) -lt $end ]; do p=$(pidof com.android.chrome) && kill -STOP $p; sleep 0.05; done' &
sleep 1
adb shell am start -n com.gurava947.inchat/.StartActivity
sleep 5
adb exec-out screencap -p > screens/waiting.png
echo "while waiting: $(front)"
front | grep -q com.gurava947.inchat/.StartActivity
wait
adb shell 'p=$(pidof com.android.chrome) && kill -CONT $p' || true
sleep 12
echo "after no answer: $(front)"
adb logcat -d -s INChat:W AndroidRuntime:E | tee screens/no-answer.txt
ls -l screens
grep -q "opening a page" screens/no-answer.txt
! grep -q FATAL screens/no-answer.txt
front | grep -q com.android.chrome
# The logo comes in once and then rests (1.22.0), so two pictures of it are alike. What counts is that it is there:
# a white page alone makes a picture of a few kB.
test "$(wc -c < screens/waiting.png)" -gt 20000
