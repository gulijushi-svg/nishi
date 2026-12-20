#!/usr/bin/env bash
set -euo pipefail
[[ "${GITHUB_ACTIONS:-}" == true ]] || exit 1
export PATH="$ANDROID_HOME/cmdline-tools/latest/bin:$ANDROID_HOME/emulator:$ANDROID_HOME/platform-tools:$PATH"
export ANDROID_SERIAL=emulator-5554
script="$PWD/.github/scripts/pickup-ui.py"
cd build/pickup-ui
sha256sum --check Nishi-1.3.2-Inline-Test.apk.sha256
if [[ "${PICKUP_WEB_ONLY:-false}" != true ]]; then
    curl -fsSL --retry 3 -o release.apk https://github.com/gulijushi-svg/nishi/releases/download/v1.3.2/nishi-1.3.2-release.apk
    echo "1c5fb7a9479f506556fce63246d9ea585f96056fc04773a518613b5118fd12a2  release.apk" | sha256sum --check
fi

python3 -m venv .venv
.venv/bin/python -m pip install --only-binary=:all: zxing-cpp==2.3.0 pillow==11.3.0
if [[ ! -w /dev/kvm ]]; then
    sudo chown "$USER" /dev/kvm
fi
case "${PICKUP_API:-}" in
    30|35) ;;
    *) echo "Expected a supported Android API level."; exit 1 ;;
esac
image="system-images;android-${PICKUP_API};google_apis;x86_64"
sdkmanager --install "$image" platform-tools emulator > sdk.log || { tail -n 30 sdk.log; exit 1; }
# Make the new command-line tools and emulator agree on the AVD directory.
export ANDROID_USER_HOME="$HOME/.android"
export ANDROID_EMULATOR_HOME="$ANDROID_USER_HOME"
export ANDROID_AVD_HOME="$ANDROID_USER_HOME/avd"
mkdir -p "$ANDROID_AVD_HOME"
echo no | avdmanager create avd --force --name pickup --package "$image" --device pixel_6 --path "$ANDROID_AVD_HOME/pickup.avd"
if [[ ! -s "$ANDROID_AVD_HOME/pickup.ini" && -s "$ANDROID_AVD_HOME/pickup.avd/config.ini" ]]; then
    printf 'avd.ini.encoding=UTF-8\npath=%s\ntarget=android-35\n' "$ANDROID_AVD_HOME/pickup.avd" > "$ANDROID_AVD_HOME/pickup.ini"
fi
emulator -list-avds | grep -Fx pickup || { avdmanager list avd; exit 1; }
adb start-server
emulator -avd pickup -port 5554 -no-window -no-audio -no-snapshot -no-boot-anim -no-metrics \
    -memory 3072 -cores 2 -gpu swiftshader_indirect -partition-size 4096 > emulator.log 2>&1 &
emulator_pid=$!
trap 'adb emu kill || true' EXIT
for attempt in {1..120}; do
    kill -0 "$emulator_pid" || { tail -n 50 emulator.log; exit 1; }
    if adb get-state 2>/dev/null | grep -Fxq device; then break; fi
    sleep 2
done
adb get-state || { tail -n 50 emulator.log; exit 1; }
for attempt in {1..120}; do
    if [[ "$(adb shell getprop sys.boot_completed | tr -d '\r')" == 1 ]]; then break; fi
    sleep 2
done
[[ "$(adb shell getprop sys.boot_completed | tr -d '\r')" == 1 ]] || { tail -n 50 emulator.log; exit 1; }
adb shell wm dismiss-keyguard
adb shell svc power stayon true
adb shell settings put global animator_duration_scale 0
adb shell settings put global window_animation_scale 0
adb shell settings put global transition_animation_scale 0
adb shell wm size 810x1800
adb shell wm density 315
adb shell getprop ro.product.cpu.abilist
adb shell getprop ro.build.version.release
[[ "$(adb shell getprop ro.build.version.sdk | tr -d '\r')" == "$PICKUP_API" ]]
if [[ "${PICKUP_WEB_ONLY:-false}" == true ]]; then
    adb install Nishi-1.3.2-Inline-Test.apk
    .venv/bin/python -u "$script"
    exit 0
fi
adb install release.apk
if [[ -d previous ]]; then
    (
        cd previous
        sha256sum --check Nishi-1.3.2-Station-Test.apk.sha256
        "$ANDROID_HOME/build-tools/36.0.0/apksigner" verify Nishi-1.3.2-Station-Test.apk
    )
    adb install previous/Nishi-1.3.2-Station-Test.apk
    export PICKUP_COMPARE=1
fi
adb install Nishi-1.3.2-Inline-Test.apk
adb install app-demo.apk
adb shell pm list packages -U com.fengkao.timetable

# A separate, permission-free app places a fixed fictional notification on the
# emulator clipboard. It is never packaged with Nishi or uploaded as an artifact.
tools="$ANDROID_HOME/build-tools/36.0.0"
platform="$ANDROID_HOME/platforms/android-36/android.jar"
mkdir -p fixture
(
    cd fixture
    cat > AndroidManifest.xml <<'MANIFEST'
<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="test.nishi.clip">
    <uses-sdk android:minSdkVersion="26" android:targetSdkVersion="35" />
    <application><activity android:name=".PasteFixture" android:exported="true" /></application>
</manifest>
MANIFEST
    cat > PasteFixture.java <<'JAVA'
package test.nishi.clip;

import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;

public class PasteFixture extends Activity {
    @Override public void onWindowFocusChanged(boolean focused) {
        super.onWindowFocusChanged(focused);
        if (focused) {
            getSystemService(ClipboardManager.class).setPrimaryClip(
                ClipData.newPlainText("fixture", "【菜鸟驿站】您的快递已入库，取件码5-23-4806"));
            finish();
        }
    }
}
JAVA
    javac --release 17 -encoding UTF-8 -classpath "$platform" -d . PasteFixture.java
    "$tools/d8" --lib "$platform" --min-api 26 --output . test/nishi/clip/PasteFixture.class
    "$tools/aapt" package -f -M AndroidManifest.xml -I "$platform" -F clipboard.apk
    "$tools/aapt" add clipboard.apk classes.dex
    keytool -genkeypair -alias fixture -keystore ephemeral.jks -storepass fixture -keypass fixture \
        -dname CN=Fixture -keyalg RSA -validity 1
    "$tools/apksigner" sign --ks ephemeral.jks --ks-pass pass:fixture clipboard.apk
    adb install clipboard.apk
)
.venv/bin/python -u "$script"
