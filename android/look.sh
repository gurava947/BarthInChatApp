# Used by .github/workflows/android.yml with a running emulator.
set -e
mkdir -p screens
adb install -r apk/*.apk
adb logcat -c
adb shell am start -W -n com.gurava947.inchat/.StartActivity
sleep 6
adb exec-out screencap -p > screens/setup.png
adb shell uiautomator dump /sdcard/setup.xml && adb pull /sdcard/setup.xml screens/setup.xml
adb shell dumpsys notification | grep -A2 "com.gurava947.inchat" | grep -i "channel" > screens/channels.txt || true
adb shell am start -W -a android.intent.action.VIEW -d inchat://setup > screens/link.txt
adb logcat -d -s AndroidRuntime:E > screens/crashes.txt
test "$(adb shell pidof com.gurava947.inchat)" != ""
