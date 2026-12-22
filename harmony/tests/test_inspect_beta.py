"""Exercise inspect-beta.py against in-memory, unsigned fixtures only."""

import contextlib
import hashlib
import io
import json
import runpy
import unittest
import zipfile
from pathlib import Path
from unittest.mock import patch


main = runpy.run_path(str(Path(__file__).resolve().parents[1] / "scripts" / "inspect-beta.py"))["main"]


def archive(files):
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as package:
        for path, data in files.items():
            package.writestr(path, json.dumps(data) if isinstance(data, dict) else data)
    return buf.getvalue()


def hap(**changes):
    files = {
        "module.json": {
            "app": {"bundleName": "test.example", "versionName": "1.0", "versionCode": 1,
                    "compileSdkVersion": "26.0", "minAPIVersion": 12, "targetAPIVersion": 12},
            "module": {"type": "entry", "name": "entry", "deviceTypes": ["phone"],
                       "requestPermissions": [{"name": "ohos.permission.INTERNET"}]},
        },
        "pack.info": {},
        "ets/modules.abc": b"program",
        "resources.index": b"index",
        "resources/a.svg": b"resource",
        "libs/arm64-v8a/test.so": b"\x7fELF\x02\x01" + bytes(12) + b"\xb7\x00",
    }
    files.update(changes)
    return archive({k: v for k, v in files.items() if v is not None})


def app(entry, code=1, bundle="test.example"):
    return archive({
        "pack.info": {
            "summary": {
                "app": {"bundleName": bundle, "version": {"name": "1.0", "code": code}},
                "modules": [{"distro": {"moduleType": "entry", "moduleName": "entry"},
                             "apiVersion": {"compatible": 12, "target": 12}}],
            },
            "packages": [{"moduleType": "entry", "name": "entry-default"}],
        },
        "pac.json": {"dataProcess": [], "specialAPIs": []},
        "entry-default.hap": entry,
    })


class InspectBetaTest(unittest.TestCase):
    def inspect(self, **packages):
        args = ["--json"]
        for kind in packages:
            args.extend(["--" + kind, "sample-signed." + kind])
        output = io.StringIO()
        with patch.object(Path, "is_file", return_value=True), \
             patch.object(Path, "open", lambda p, mode: io.BytesIO(packages[p.suffix[1:]])), \
             contextlib.redirect_stdout(output):
            status = main(args)
        result = json.loads(output.getvalue())
        self.assertIn("未核验", result["signature"])
        self.assertNotIn("通过", result["signature"])
        return status, result

    def test_standalone_and_app_reports(self):
        entry = hap()
        for kind, data in (("app", app(entry)), ("hap", entry)):
            code, report = self.inspect(**{kind: data})
            self.assertEqual(code, 0)
            self.assertNotIn("comparison", report)
            self.assertEqual(report[kind]["sha256"], hashlib.sha256(data).hexdigest())
            if kind == "app":
                self.assertEqual(report["app"]["pac"]["specialAPIs"], [])
                self.assertEqual(report["app"]["apiVersion"]["compatible"], 12)
            module = report["app"]["entry"] if kind == "app" else report["hap"]
            self.assertEqual(module["identity"]["bundleName"], "test.example")
            self.assertEqual(module["sdk"]["compileSdkVersion"], "26.0")
            self.assertEqual(module["requestPermissions"], ["ohos.permission.INTERNET"])
            self.assertEqual(list(module["nativeLibraries"]), ["arm64-v8a"])

    def test_excludes_only_root_packaging_metadata(self):
        other = hap(**{"pack.info": {"different": 1}, ".pages.info": b"local"})
        code, result = self.inspect(app=app(hap()), hap=other)
        self.assertEqual(code, 0)
        self.assertTrue(result["comparison"]["identical"])
        self.assertEqual(result["app"]["entry"]["payloadSha256"], result["hap"]["payloadSha256"])

    def test_changed_program_resource_and_missing_member(self):
        other = hap(**{"ets/modules.abc": b"changed", "resources/a.svg": b"changed",
                       "resources.index": None, "resources/pack.info": b"asset"})
        code, result = self.inspect(app=app(hap()), hap=other)
        self.assertEqual(code, 1)
        self.assertEqual(result["comparison"]["onlyInAppEntry"], ["resources.index"])
        self.assertEqual(result["comparison"]["onlyInHap"], ["resources/pack.info"])
        self.assertEqual(result["comparison"]["changed"], ["ets/modules.abc", "resources/a.svg"])

    def test_malformed_archive_or_conflicting_metadata(self):
        for package in ({"hap": b"broken"}, {"app": app(hap(), 2)}, {"app": app(hap(), bundle="different")},
                        {"hap": hap(**{"module.json": None})},
                        {"hap": hap(**{"ets/modules.abc": None})},
                        {"hap": hap(**{"libs/arm64-v8a/test.so": b"\x7fELF\x02\x01" + bytes(12) + b"\x3e\0"})}):
            code, result = self.inspect(**package)
            self.assertEqual(code, 2)
            self.assertIn("error", result)


if __name__ == "__main__":
    unittest.main()
