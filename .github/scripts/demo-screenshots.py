"""Capture the offline demo build on a disposable GitHub Actions emulator.

The demo variant has no INTERNET permission and every record is fictional.
"""
import os
import re
import subprocess
import time
import traceback
import xml.etree.ElementTree as ET
from pathlib import Path

if os.getenv("GITHUB_ACTIONS") != "true" or os.getenv("ANDROID_SERIAL") != "emulator-5554":
    raise RuntimeError("This script only runs on the disposable GitHub Actions emulator")

PACKAGE = "com.fengkao.timetable.demo"
ACTIVITY = PACKAGE + "/com.fengkao.timetable.demo.DemoActivity"
SCREENS = Path("screens")
SCREENS.mkdir(exist_ok=True)


def adb(*args):
    return subprocess.check_output(["adb", *map(str, args)], timeout=30)


def shell(*args):
    return adb("shell", *args).decode().strip()


def nodes():
    try:
        raw = adb("exec-out", "uiautomator", "dump", "/dev/tty")
    except Exception:
        return []
    if b"<hierarchy" not in raw or b"</hierarchy>" not in raw:
        return []
    try:
        tree = ET.fromstring(raw[raw.index(b"<hierarchy"):raw.index(b"</hierarchy>") + len(b"</hierarchy>")])
    except ET.ParseError:
        return []
    return [x.attrib for x in tree.iter("node") if x.get("package") == PACKAGE]


def visible(limit=26):
    seen = []
    for node in nodes():
        for key in ("text", "content-desc"):
            value = (node.get(key) or "").strip()
            if value and value not in seen:
                seen.append(value)
    return " | ".join(seen[:limit])


def find(label, field=None):
    for node in nodes():
        if field:
            if node.get(field) == label:
                return node
        elif label in (node.get("text", ""), node.get("content-desc", "")):
            return node
    return None


def wait_for(fn, label, timeout=30):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        result = fn()
        if result:
            return result
        time.sleep(0.5)
    raise AssertionError("等待「%s」超时；当前可见：%s" % (label, visible()))


def tap(label, field="text"):
    node = wait_for(lambda: find(label, field), label)
    x1, y1, x2, y2 = map(int, re.findall(r"\d+", node["bounds"]))
    assert x2 > x1 and y2 > y1, node["bounds"]
    shell("input", "tap", (x1 + x2) // 2, (y1 + y2) // 2)
    time.sleep(0.6)


def shot(name):
    time.sleep(0.7)
    raw = adb("exec-out", "screencap", "-p")
    assert raw[:8] == b"\x89PNG\r\n\x1a\n", "screencap did not return a PNG"
    (SCREENS / (name + ".png")).write_bytes(raw)
    print("Captured", name, len(raw), "bytes", flush=True)


def diagnose():
    parts = []
    try:
        win = shell("dumpsys", "window", "windows")
        focus = [line.strip() for line in win.splitlines() if "mCurrentFocus" in line or "mFocusedApp" in line]
        parts.append("focus=" + " ; ".join(focus)[:220])
    except Exception as exc:
        parts.append("window-error=%s" % exc)
    try:
        act = shell("dumpsys", "activity", "activities")
        top = [line.strip() for line in act.splitlines() if "topResumedActivity" in line or "mResumedActivity" in line]
        parts.append("top=" + " ; ".join(top)[:220])
    except Exception as exc:
        parts.append("activity-error=%s" % exc)
    try:
        log = adb("logcat", "-d", "-t", "500").decode("utf-8", "replace")
        keep = [line.strip() for line in log.splitlines()
                if "AndroidRuntime" in line or "FATAL" in line or "Process: " in line or "demo" in line.lower()]
        parts.append("log=" + " || ".join(keep[-10:])[:480])
    except Exception as exc:
        parts.append("logcat-error=%s" % exc)
    return " ;; ".join(parts)


def launch(screen=None):
    shell("am", "force-stop", PACKAGE)
    args = ["am", "start", "-W", "-n", ACTIVITY]
    if screen:
        args += ["--es", "screen", screen]
    report = shell(*args)
    assert "Status: ok" in report, report
    try:
        wait_for(lambda: any(n.get("package") == PACKAGE for n in nodes()), "demo window")
    except AssertionError:
        raise AssertionError("demo 窗口未出现（screen=%s）：%s" % (screen or "home", diagnose()))
    time.sleep(1.2)


def run():
    # 首页（tab 0）
    launch()
    wait_for(lambda: find("快捷入口"), "home")
    shot("01-home")

    # 底部「日程」tab → 日程列表：课程行地点应显示「东校区 明理楼 A201」而不是「郑州师范学院 · 东校区 …」
    tap("日程")
    wait_for(lambda: find("月历"), "agenda")
    time.sleep(0.8)
    shot("02-agenda")

    tap("周课表")
    wait_for(lambda: find("本周"), "week")
    shot("03-week")

    tap("月历")
    wait_for(lambda: find("今天"), "month")
    shot("04-month")

    launch("electricity")
    wait_for(lambda: find("宿舍剩余电量"), "electricity")
    shot("05-electricity")

    launch("learning")
    wait_for(lambda: find("成绩查询"), "learning")
    shot("06-learning")

    launch("profile")
    wait_for(lambda: find("校园服务账户"), "profile")
    shot("07-profile")

    launch("water-login")
    wait_for(lambda: find("登录喝水账户"), "water login")
    shot("08-water-login")

    launch("wash-login")
    wait_for(lambda: find("登录洗衣账户"), "wash login")
    shot("09-wash-login")

    # 大字号：切到 1.5x 字体，确认主要按钮跟着长高而不是裁字
    shell("settings", "put", "system", "font_scale", "1.5")
    time.sleep(1.5)
    launch("water-login")
    wait_for(lambda: find("登录喝水账户"), "water login large")
    shot("10-water-login-font-150")
    launch("wash-login")
    wait_for(lambda: find("登录洗衣账户"), "wash login large")
    shot("11-wash-login-font-150")
    shell("settings", "put", "system", "font_scale", "1.0")


def main():
    try:
        run()
    except Exception as exc:
        message = "%s: %s" % (type(exc).__name__, exc)
        print("::error title=demo-screenshots::" + message.replace("\n", " ")[:900], flush=True)
        traceback.print_exc()
        raise SystemExit(1)


if __name__ == "__main__":
    main()
