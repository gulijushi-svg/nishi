#!/usr/bin/env bash
# Boots a throwaway emulator on a GitHub-hosted runner (KVM), installs the offline demo build and
# captures its screens. Guarded to CI because it rewrites the device clock and animation settings.
set -Eeuo pipefail
trap 'echo "::error title=android-ui-screenshots::line $LINENO exited with $?"' ERR
[[ "${GITHUB_ACTIONS:-}" == true ]] || { echo "Only for the disposable GitHub Actions emulator." >&2; exit 1; }

sdk="${ANDROID_HOME:-${ANDROID_SDK_ROOT:?ANDROID_HOME is not set}}"
export PATH="$sdk/cmdline-tools/latest/bin:$sdk/emulator:$sdk/platform-tools:$PATH"
export ANDROID_SERIAL=emulator-5554
export ANDROID_AVD_HOME="$HOME/.android/avd"

# AOSP image without Google services: boots faster and stays quiet enough for the accessibility dump.
image="system-images;android-35;default;x86_64"
avd=nishi-ui
out="$GITHUB_WORKSPACE/build/ui-screenshots"
apk="$(find app/build/outputs/apk/demo -maxdepth 1 -name '*.apk' -type f -print -quit)"
[[ -n "$apk" ]] || { echo "demo APK not found; run :app:assembleDemo first" >&2; exit 1; }
mkdir -p "$out" "$ANDROID_AVD_HOME"

[[ -r /dev/kvm && -w /dev/kvm ]] || sudo chmod a+rw /dev/kvm

(yes 2> /dev/null || true) | sdkmanager --licenses > /dev/null
sdkmanager --install "$image" emulator platform-tools > "$out/sdkmanager.log" || { tail -n 30 "$out/sdkmanager.log"; exit 1; }
# A generic 1080x2400 profile. The Pixel profiles switch on a cutout overlay after boot, and the status
# bar then keeps its old height and clips its own clock.
profiles="$(avdmanager list device -c)"
profile=medium_phone
grep -Fxq "$profile" <<< "$profiles" || profile="Nexus 5X"
echo no | avdmanager create avd --force --name "$avd" --package "$image" --device "$profile"
# Captured first: under pipefail a grep -q that exits early turns the writer's SIGPIPE into a failure.
avds="$(emulator -list-avds)"
grep -Fxq "$avd" <<< "$avds"

adb start-server
emulator -avd "$avd" -port 5554 -no-window -no-audio -no-snapshot -no-boot-anim -no-metrics \
    -gpu swiftshader_indirect -memory 3072 -cores 3 -camera-back none -camera-front none > "$out/emulator.log" 2>&1 &
emulator_pid=$!
trap 'adb emu kill > /dev/null 2>&1 || true' EXIT

booted=
for _ in $(seq 1 300); do
    kill -0 "$emulator_pid" 2> /dev/null || { tail -n 60 "$out/emulator.log"; exit 1; }
    if [[ "$(adb shell getprop sys.boot_completed 2> /dev/null | tr -d '\r')" == 1 ]]; then booted=1; break; fi
    sleep 2
done
[[ -n "$booted" ]] || { echo "emulator did not boot within 10 minutes" >&2; tail -n 60 "$out/emulator.log"; exit 1; }

# boot_completed fires before the launcher has drawn; launching into that still loses the first window.
focus=
for _ in $(seq 1 60); do
    focus="$(adb shell dumpsys window 2> /dev/null | grep mCurrentFocus || true)"
    if [[ "$focus" == *auncher* ]]; then break; fi
    sleep 2
done
echo "focused window: ${focus:-unknown}"

adb shell settings put global window_animation_scale 0
adb shell settings put global transition_animation_scale 0
adb shell settings put global animator_duration_scale 0
adb shell settings put system font_scale 1.0
adb shell svc power stayon true
adb shell wm dismiss-keyguard

# Pin the clock to Tuesday 08:30 of the current week, campus time: the demo timetable then has a class
# in progress and another one coming up, whatever hour the runner happens to start at.
stamp="$(python3 - <<'PY'
from datetime import datetime, timedelta, timezone
now = datetime.now(timezone(timedelta(hours=8)))
tuesday = (now - timedelta(days=now.weekday() - 1)).replace(hour=8, minute=30, second=0, microsecond=0)
print(int(tuesday.timestamp()))
PY
)"
# adb root restarts adbd. wait-for-device returns while the transport is still dropping commands.
if adb root > /dev/null 2>&1; then
    ready=
    for _ in $(seq 1 30); do
        if [[ "$(adb shell echo ok 2> /dev/null | tr -d '\r')" == ok ]]; then ready=1; break; fi
        sleep 1
    done
    [[ -n "$ready" ]] || echo "::warning title=android-ui-screenshots::adb stayed offline after root"
fi
adb shell settings put global auto_time 0 || echo "::warning title=android-ui-screenshots::could not disable automatic time"
adb shell settings put global auto_time_zone 0 || true
adb shell cmd alarm set-timezone Asia/Shanghai > /dev/null 2>&1 || adb shell setprop persist.sys.timezone Asia/Shanghai || true
adb shell cmd alarm set-time "${stamp}000" > /dev/null 2>&1 || adb shell date "@$stamp" > /dev/null 2>&1 || true
device_now="$(adb shell date +%s | tr -dc '0-9')"
drift=$(( ${device_now:-0} - stamp ))
if (( drift < 0 || drift > 300 )); then
    echo "::warning title=android-ui-screenshots::could not pin the device clock; the home card shows whatever the current time implies"
fi
adb shell date

adb install -r "$apk"
installed="$(adb shell pm list packages com.fengkao.timetable.demo | tr -d '\r')"
grep -Fxq package:com.fengkao.timetable.demo <<< "$installed"
# The home screen asks for this on first launch, and the system dialog would cover every capture.
adb shell pm grant com.fengkao.timetable.demo android.permission.POST_NOTIFICATIONS

python3 -u "$GITHUB_WORKSPACE/.github/scripts/android-ui-screenshots.py" "$out"
