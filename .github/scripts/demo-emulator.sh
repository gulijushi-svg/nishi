#!/usr/bin/env bash
# 在 GitHub 托管的临时模拟器上安装离线演示包并截图。
# 只使用权限最小化的 demo 变体（无 INTERNET 权限），内容全部是虚构演示数据。
set -Eeuo pipefail
trap 'echo "::error title=demo-emulator::命令失败（第 $LINENO 行，退出码 $?）"' ERR
[[ "${GITHUB_ACTIONS:-}" == true ]] || { echo "Only for the disposable GitHub Actions emulator." >&2; exit 1; }

export PATH="$ANDROID_HOME/cmdline-tools/latest/bin:$ANDROID_HOME/emulator:$ANDROID_HOME/platform-tools:$PATH"
export ANDROID_SERIAL=emulator-5554

apk="$(find app/build/outputs/apk/demo -maxdepth 1 -name '*.apk' -type f -print -quit)"
[[ -n "$apk" ]] || { echo "demo APK not found; run :app:assembleDemo first" >&2; exit 1; }
out="$GITHUB_WORKSPACE/build/demo-ui"
mkdir -p "$out/screens"
cp "$apk" "$out/app-demo.apk"

[[ -w /dev/kvm ]] || sudo chown "$USER" /dev/kvm
image="system-images;android-35;google_apis;x86_64"
sdkmanager --install "$image" platform-tools emulator > "$out/sdk.log" || { tail -n 30 "$out/sdk.log"; exit 1; }

export ANDROID_USER_HOME="$HOME/.android"
export ANDROID_EMULATOR_HOME="$ANDROID_USER_HOME"
export ANDROID_AVD_HOME="$ANDROID_USER_HOME/avd"
mkdir -p "$ANDROID_AVD_HOME"
echo no | avdmanager create avd --force --name demo --package "$image" --device pixel_6 --path "$ANDROID_AVD_HOME/demo.avd"
if [[ ! -s "$ANDROID_AVD_HOME/demo.ini" && -s "$ANDROID_AVD_HOME/demo.avd/config.ini" ]]; then
    printf 'avd.ini.encoding=UTF-8\npath=%s\ntarget=android-35\n' "$ANDROID_AVD_HOME/demo.avd" > "$ANDROID_AVD_HOME/demo.ini"
fi

adb start-server
emulator -avd demo -port 5554 -no-window -no-audio -no-snapshot -no-boot-anim -no-metrics \
    -memory 3072 -cores 2 -gpu swiftshader_indirect -partition-size 4096 > "$out/emulator.log" 2>&1 &
emulator_pid=$!
trap 'adb emu kill || true' EXIT
for attempt in $(seq 1 120); do
    kill -0 "$emulator_pid" || { tail -n 50 "$out/emulator.log"; exit 1; }
    if adb get-state 2>/dev/null | grep -Fxq device; then break; fi
    sleep 2
done
adb get-state || { tail -n 50 "$out/emulator.log"; exit 1; }
for attempt in $(seq 1 120); do
    if [[ "$(adb shell getprop sys.boot_completed | tr -d '\r')" == 1 ]]; then break; fi
    sleep 2
done
[[ "$(adb shell getprop sys.boot_completed | tr -d '\r')" == 1 ]] || { tail -n 50 "$out/emulator.log"; exit 1; }

adb shell wm dismiss-keyguard
adb shell svc power stayon true
adb shell settings put global animator_duration_scale 0
adb shell settings put global window_animation_scale 0
adb shell settings put global transition_animation_scale 0
adb shell settings put system font_scale 1.0 || true
# README 截图使用的画幅
adb shell wm size 1080x2400
adb shell wm density 420

# 安装失败（签名/ABI/解析问题）直接失败
adb install "$out/app-demo.apk"
adb shell pm list packages com.fengkao.timetable.demo | tr -d '\r' | grep -Fxq package:com.fengkao.timetable.demo

( cd "$out" && python3 -u "$GITHUB_WORKSPACE/.github/scripts/demo-screenshots.py" )
ls -l "$out/screens"
