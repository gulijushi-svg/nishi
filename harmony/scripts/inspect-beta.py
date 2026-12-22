#!/usr/bin/env python3
"""Read-only inspection of a Nishi APP, an entry HAP or both. No signature verification."""

import argparse
import hashlib
import io
import json
import sys
import zipfile
import zlib
from pathlib import Path


SIGNATURE = "未核验。包名、文件名及内容比对均不能证明签名有效。"
IGNORED = {"pack.info", ".pages.info"}
ELF_ABIS = {
    (2, 183): "arm64-v8a",
    (1, 40): "armeabi-v7a",
    (2, 62): "x86_64",
    (1, 3): "x86",
    (2, 243): "riscv64",
}


def digest(stream):
    value = hashlib.sha256()
    for block in iter(lambda: stream.read(1024 * 1024), b""):
        value.update(block)
    return value.hexdigest()


def entries(archive):
    files = [f.filename for f in archive.infolist() if not f.is_dir()]
    if len(set(files)) != len(files):
        raise ValueError("压缩包包含重复路径，无法唯一确定内容")
    return sorted(files)


def metadata(archive, name):
    if archive.getinfo(name).file_size > 8 * 1024 * 1024:
        raise ValueError(f"{name} 文件过大")
    data = json.loads(archive.read(name).decode("utf-8-sig"))
    if not isinstance(data, dict):
        raise ValueError(f"{name} 格式不正确")
    return data


def native_abi(path, header):
    if len(header) != 20 or header[:4] != b"\x7fELF" or header[5] not in (1, 2):
        raise ValueError(f"原生库 ELF 文件头无效 {path}")
    machine = int.from_bytes(header[18:20], "little" if header[5] == 1 else "big")
    actual = ELF_ABIS.get((header[4], machine))
    if not actual or actual != path.split("/")[1]:
        raise ValueError(f"原生库 ELF 架构未知或与目录不符 {path}")
    return actual


def identity(bundle, version, code):
    if not all(isinstance(x, str) and x.strip() for x in (bundle, version)) or type(code) is not int:
        raise ValueError("包名或版本信息无效")
    return {"bundleName": bundle, "versionName": version, "versionCode": code}


def string_list(data, key):
    values = data.get(key, [])
    if not isinstance(values, list) or not all(isinstance(x, str) and x for x in values):
        raise ValueError(f"module.json 的 {key} 声明无效")
    return values


def inspect_hap(stream):
    stream.seek(0)
    archive_hash = digest(stream)
    with zipfile.ZipFile(stream) as archive:
        names = entries(archive)
        manifest = metadata(archive, "module.json")
        app, module = manifest["app"], manifest["module"]
        if module["type"] != "entry" or not module["name"]:
            raise ValueError("需要一个 entry 模块")
        permissions = sorted(item["name"] for item in module.get("requestPermissions", []))
        if not all(isinstance(p, str) and p for p in permissions):
            raise ValueError("module.json 权限声明无效")
        files, libraries = {}, {}
        tree = hashlib.sha256()
        for name in names:
            if name in IGNORED:
                continue
            with archive.open(name) as item:
                files[name] = digest(item)
            # A name delimiter and fixed-size digest also distinguish renamed files.
            tree.update(name.encode("utf-8") + b"\0" + bytes.fromhex(files[name]))
            if name.startswith("libs/") and name.endswith(".so"):
                with archive.open(name) as item:
                    abi = native_abi(name, item.read(20))
                libraries.setdefault(abi, []).append(name)
        if not any(n.startswith("ets/") and n.endswith(".abc") for n in files):
            raise ValueError("缺少 ArkTS 程序文件")
        report = {
            "sha256": archive_hash,
            "identity": identity(app["bundleName"], app["versionName"], app["versionCode"]),
            "sdk": {k: app[k] for k in ("compileSdkType", "compileSdkVersion", "minAPIVersion",
                                         "targetAPIVersion", "apiReleaseType") if k in app},
            "buildMode": app.get("buildMode"),
            "debug": app.get("debug"),
            "module": module["name"],
            "deviceTypes": string_list(module, "deviceTypes"),
            "requestPermissions": permissions,
            "querySchemes": string_list(module, "querySchemes"),
            "nativeLibraries": libraries,
            "payloadFiles": len(files),
            "payloadSha256": tree.hexdigest(),
        }
    return report, files


def inspect_app(stream):
    stream.seek(0)
    archive_hash = digest(stream)
    with zipfile.ZipFile(stream) as archive:
        names = entries(archive)
        pack = metadata(archive, "pack.info")
        app = pack["summary"]["app"]
        version = app["version"]
        package = identity(app["bundleName"], version["name"], version["code"])
        choices = [p["name"] for p in pack["packages"] if p["moduleType"] == "entry"]
        if len(choices) != 1:
            raise ValueError("pack.info 必须唯一指定一个 entry HAP")
        name = choices[0] if choices[0].endswith(".hap") else choices[0] + ".hap"
        if archive.getinfo(name).file_size > 512 * 1024 * 1024:
            raise ValueError("内嵌 entry HAP 超过 512 MiB 的离线检查上限")
        nested, files = inspect_hap(io.BytesIO(archive.read(name)))
        if nested["identity"] != package:
            raise ValueError("APP 和内嵌 entry 的包名或版本不一致")
        modules = [m for m in pack["summary"]["modules"]
                   if m["distro"]["moduleType"] == "entry" and m["distro"]["moduleName"] == nested["module"]]
        if len(modules) != 1:
            raise ValueError("pack.info 的 entry 模块与内嵌 module.json 不符")
        pac = metadata(archive, "pac.json") if "pac.json" in names else None
        report = {
            "sha256": archive_hash,
            "identity": package,
            "apiVersion": modules[0].get("apiVersion", {}),
            "pac": pac,
            "entryPath": name,
            "entry": nested,
        }
    return report, files


def compare(embedded, standalone):
    return {
        "identical": embedded == standalone,
        "ignored": sorted(IGNORED),
        "onlyInAppEntry": sorted(embedded.keys() - standalone.keys()),
        "onlyInHap": sorted(standalone.keys() - embedded.keys()),
        "changed": sorted(k for k in embedded.keys() & standalone.keys() if embedded[k] != standalone[k]),
    }


def show_hap(label, report):
    package = report["identity"]
    print(f"{label}  SHA-256 {report['sha256']}")
    print(f"  {package['bundleName']}  {package['versionName']} ({package['versionCode']})"
          f"  {report['module']}  {report['buildMode']}  debug={report['debug']}")
    print("  SDK", json.dumps(report["sdk"], ensure_ascii=False))
    print("  设备", ", ".join(report["deviceTypes"]) or "无声明")
    print("  请求权限", ", ".join(report["requestPermissions"]) or "无")
    print("  查询协议", ", ".join(report["querySchemes"]) or "无")
    print("  原生库 ABI (ELF)", json.dumps(report["nativeLibraries"], ensure_ascii=False))
    print(f"  内容 {report['payloadFiles']} 个文件  SHA-256 {report['payloadSha256']}")


def display(result):
    if "app" in result:
        app = result["app"]
        print("APP  SHA-256", app["sha256"])
        print("  API", json.dumps(app["apiVersion"], ensure_ascii=False))
        print("  pac.json 声明", "缺失" if app["pac"] is None else json.dumps(app["pac"], ensure_ascii=False))
        show_hap("APP / " + app["entryPath"], app["entry"])
    if "hap" in result:
        show_hap("独立 HAP", result["hap"])
    if "comparison" in result:
        diff = result["comparison"]
        print("entry 内容比对", "一致" if diff["identical"] else "不一致", "  忽略", ", ".join(diff["ignored"]))
        for field in ("onlyInAppEntry", "onlyInHap", "changed"):
            if diff[field]:
                print(" ", field, ", ".join(diff[field]))
    print("签名", result["signature"])


def main(argv=None):
    parser = argparse.ArgumentParser(description="只读检查本地 APP 和 entry HAP。退出码 0 仅表示内容检查无异常，不含签名验证。")
    parser.add_argument("--app", type=Path, help="HarmonyOS APP 文件")
    parser.add_argument("--hap", type=Path, help="独立 entry HAP 文件")
    parser.add_argument("--json", action="store_true", help="以 JSON 输出结果")
    args = parser.parse_args(argv)
    if not (args.app or args.hap):
        parser.error("至少需要 --app 或 --hap")
    result = {"signature": SIGNATURE}
    embedded = None
    try:
        for kind, inspect in (("app", inspect_app), ("hap", inspect_hap)):
            path = getattr(args, kind)
            if not path:
                continue
            if path.suffix.lower() != "." + kind or not path.is_file():
                raise ValueError(f"需要有效的本地 .{kind} 文件")
            with path.open("rb") as stream:
                result[kind], files = inspect(stream)
            if kind == "app":
                embedded = files
            elif embedded is not None:
                result["comparison"] = compare(embedded, files)
    except (OSError, ValueError, EOFError, RuntimeError, KeyError, TypeError, AttributeError,
            zipfile.BadZipFile, zlib.error) as error:
        result["error"] = str(error)
        if not args.json:
            print("检查异常", error, file=sys.stderr)
            print("签名", SIGNATURE, file=sys.stderr)
    if args.json:
        print(json.dumps(result, ensure_ascii=False, indent=2))
    elif "error" not in result:
        display(result)
    if "error" in result:
        return 2
    return 0 if result.get("comparison", {}).get("identical", True) else 1


if __name__ == "__main__":
    sys.exit(main())
