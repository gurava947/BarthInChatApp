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
adb logcat -d -s AndroidRuntime:E > screens/crashes.txt
cat screens/channels.txt screens/link.txt screens/crashes.txt
grep -o "text=\"[^\"]*\"" screens/setup.xml
test "$(adb shell pidof com.gurava947.inchat)" != ""
! grep -q FATAL screens/crashes.txt
