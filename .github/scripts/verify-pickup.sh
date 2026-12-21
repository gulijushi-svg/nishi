#!/usr/bin/env bash
set -euo pipefail

sdk="${ANDROID_SDK_ROOT:-$ANDROID_HOME}/build-tools/36.0.0"
apk=app/build/outputs/apk/pickup/app-pickup.apk
demo=app/build/outputs/apk/demo/app-demo.apk
"$sdk/apksigner" verify --verbose --print-certs "$apk"
badging="$("$sdk/aapt" dump badging "$apk")"
grep -F "package: name='com.fengkao.timetable.pickupqa.inline'" <<< "$badging"
grep -F "launchable-activity: name='com.fengkao.timetable.PickupTestActivity'" <<< "$badging"
grep -F "application-label:'泥石·菜鸟内测'" <<< "$badging"
grep -F "versionName='1.3.2-inline-test'" <<< "$badging"
grep -F "sdkVersion:'26'" <<< "$badging"
grep -F "native-code: 'arm64-v8a'" <<< "$badging"
grep -F "android.permission.READ_SMS" <<< "$("$sdk/aapt" dump permissions "$apk")"
if "$sdk/aapt" dump permissions "$demo" | grep -E 'android.permission.(INTERNET|READ_SMS)'; then
    echo "Offline demo must not read SMS or use the network."
    exit 1
fi
if "$sdk/aapt" dump permissions "$apk" | grep -E 'android.permission.READ_PHONE_(NUMBERS|STATE)'; then
    exit 1
fi
python3 - "$apk" <<'PY'
import sys
import zipfile
from pathlib import Path
from xml.etree import ElementTree as ET

with zipfile.ZipFile(sys.argv[1]) as apk:
    for entry in apk.namelist():
        if not entry.endswith(".dex"):
            continue
        data = apk.read(entry)
        for marker in ("PickupSample", "DEMO-LOCAL-SMS", "DEMO1000000", "NOT-VALID-", "演示校区", "express-sample"):
            if marker.encode() in data:
                raise SystemExit(f"Demo content in {entry}")

for variant in ["Debug", "Qa", "Pickup"]:
    folder = Path("app/build/test-results") / f"test{variant}UnitTest"
    suites = [ET.parse(path).getroot() for path in folder.glob("TEST-*.xml")]
    for name, part in [("all", suites), ("pickup", [s for s in suites if ".pickup." in s.get("name")])]:
        counts = {k: sum(int(s.get(k)) for s in part) for k in ("tests", "failures", "errors", "skipped")}
        print(variant, name, counts)
        if counts["tests"] == 0 or counts["failures"] or counts["errors"] or (name == "pickup" and counts["skipped"]):
            raise SystemExit("Missing tests, failures or a skipped pickup test")
PY
mkdir -p build/pickup-artifact
cp "$apk" build/pickup-artifact/Nishi-1.3.2-Inline-Test.apk
cd build/pickup-artifact
sha256sum Nishi-1.3.2-Inline-Test.apk | tee Nishi-1.3.2-Inline-Test.apk.sha256
