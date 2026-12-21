"""Capture the offline demo build's main screens in light and dark appearance.

Talks to the emulator named by ANDROID_SERIAL. Every screen is opened through DemoActivity's intent
extras, so nothing is tapped. The demo variant has no INTERNET permission and all of its data is fictional.

Usage: android-ui-screenshots.py <output-dir>
"""
import os
import subprocess
import sys
import time
import xml.etree.ElementTree as ET
from pathlib import Path

PACKAGE = "com.fengkao.timetable.demo"
ACTIVITY = PACKAGE + "/com.fengkao.timetable.demo.DemoActivity"
PNG_MAGIC = b"\x89PNG\r\n\x1a\n"

# (file name, DemoActivity "screen" extra, text that proves the screen is showing, extra string extras)
SCREENS = [
    ("01-home", None, "快捷入口", {}),
    ("02-agenda", "agenda", "今天", {}),
    ("03-week", "week", "本周", {}),
    ("04-month", "month", "今天", {}),
    ("05-learning", "learning", "成绩查询", {}),
    ("06-grades", "grades", "课程成绩", {}),
    ("07-profile", "profile", "校园服务账户", {}),
    ("08-water", "water", "我的设备", {}),
    ("09-wash", "wash", "自助洗衣", {}),
    ("10-wash-detail", "wash", "选择洗衣模式", {"serviceState": "detail"}),
    ("11-electricity", "electricity", "宿舍剩余电量", {}),
    ("12-water-login", "water-login", "登录喝水账户", {}),
    ("13-wash-login", "wash-login", "登录洗衣账户", {}),
    ("14-login", "login", "使用教务网页登录导入", {}),
    ("15-welcome", "welcome", "初次设置", {}),
]
THEMES = ("light", "dark")
LABEL_TIMEOUT = 60
# A device that fails this many screens in a row is not going to recover inside the job's time limit.
GIVE_UP_AFTER = 4
# Once the accessibility dump itself stops answering there is no point waiting a minute per screen.
BLIND_SETTLE = 8


def adb(*args, timeout=60):
    return subprocess.run(["adb", *map(str, args)], capture_output=True, timeout=timeout)


def shell(*args):
    return adb("shell", *args).stdout.decode("utf-8", "replace").strip()


def dump():
    """Returns (texts, problem). texts is None when no hierarchy came back, and problem then says why."""
    try:
        result = adb("exec-out", "uiautomator", "dump", "/dev/tty")
    except subprocess.TimeoutExpired:
        return None, "uiautomator dump timed out"
    raw = result.stdout
    start, end = raw.find(b"<hierarchy"), raw.rfind(b"</hierarchy>")
    if start < 0 or end < 0:
        said = (raw + result.stderr).decode("utf-8", "replace").strip()
        return None, "uiautomator dump returned no hierarchy: %s" % (said[-240:] or "(no output)")
    try:
        tree = ET.fromstring(raw[start:end + len(b"</hierarchy>")])
    except ET.ParseError as exc:
        return None, "uiautomator dump was not valid XML: %s" % exc
    texts = []
    for node in tree.iter("node"):
        for key in ("text", "content-desc"):
            value = (node.get(key) or "").strip()
            if value:
                texts.append((node.get("package", ""), value))
    return texts, None


def wait_for_label(label):
    """Returns None once the demo app shows the label, otherwise the reason it never did."""
    deadline = time.monotonic() + LABEL_TIMEOUT
    texts, problem = None, "not polled"
    while time.monotonic() < deadline:
        latest, failure = dump()
        if latest is None:
            problem = failure
        else:
            texts = latest
            if any(package == PACKAGE and label in value for package, value in texts):
                return None
        time.sleep(1)
    if texts is None:
        return problem
    seen = []
    for package, value in texts:
        entry = value if package == PACKAGE else "[%s] %s" % (package, value)
        if entry not in seen:
            seen.append(entry)
    return "「%s」 never appeared; on screen: %s" % (label, " | ".join(seen[:30]) or "(no text)")


def screencap():
    raw = adb("exec-out", "screencap", "-p").stdout
    if not raw.startswith(PNG_MAGIC):
        raise RuntimeError("screencap did not return a PNG (%d bytes)" % len(raw))
    return raw


def stable_frame():
    """Two identical captures in a row, so a transition or a late image load is not frozen mid-way."""
    previous = screencap()
    for _ in range(8):
        time.sleep(0.6)
        current = screencap()
        if current == previous:
            return current
        previous = current
    return previous


def launch(screen, theme, extras):
    shell("am", "force-stop", PACKAGE)
    args = ["am", "start", "-W", "-n", ACTIVITY, "--es", "theme", theme]
    if screen:
        args += ["--es", "screen", screen]
    for key, value in extras.items():
        args += ["--es", key, value]
    report = shell(*args)
    if "Error" in report or "Exception" in report:
        raise RuntimeError("am start failed: %s" % report[-400:])


def diagnose(out):
    focus = [line.strip() for line in shell("dumpsys", "window").splitlines() if "mCurrentFocus" in line]
    print("focus:", "; ".join(focus)[:300], flush=True)
    log = adb("logcat", "-d", "-t", "4000").stdout
    (out / "logcat.txt").write_bytes(log)
    for line in log.decode("utf-8", "replace").splitlines():
        if "AndroidRuntime" in line or "FATAL EXCEPTION" in line or "ANR in" in line:
            print("logcat:", line[:300], flush=True)


def capture(out, shot, screen, theme, label, extras, blind):
    """Saves one screen and returns None, or returns why the saved frame (if any) cannot be trusted."""
    try:
        launch(screen, theme, extras)
        if blind:
            time.sleep(BLIND_SETTLE)
            problem = "not checked: the accessibility dump stopped answering earlier in this run"
        else:
            problem = wait_for_label(label)
        frame = stable_frame()
    except Exception as exc:  # one dead screen must not cost the rest of the run
        return "%s: %s" % (type(exc).__name__, exc)
    # A frame nobody could vouch for is still worth looking at, but it must not pass for a checked one.
    target = out / ("screens" if problem is None else "unverified") / (shot + ".png")
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(frame)
    if problem is None:
        print("captured %s (%d bytes)" % (shot, len(frame)), flush=True)
    return problem


def main():
    out = Path(sys.argv[1])
    failures = []
    blind = False
    streak = 0
    for theme in THEMES:
        for name, screen, label, extras in SCREENS:
            if streak >= GIVE_UP_AFTER and not blind:
                break
            shot = "%s/%s" % (theme, name)
            problem = capture(out, shot, screen, theme, label, extras, blind)
            if problem is None:
                streak = 0
                continue
            streak += 1
            failures.append((shot, problem))
            print("::error title=%s::%s" % (shot, problem.replace("\n", " ")[:800]), flush=True)
            if not blind:
                diagnose(out)
                blind = "uiautomator dump" in problem
    if streak >= GIVE_UP_AFTER and not blind:
        failures.append(("run", "stopped after %d screens failed in a row" % streak))

    summary = os.getenv("GITHUB_STEP_SUMMARY")
    if summary:
        total = len(THEMES) * len(SCREENS)
        with open(summary, "a", encoding="utf-8") as handle:
            handle.write("### Android UI screenshots\n\n")
            checked = sum(1 for _ in (out / "screens").rglob("*.png"))
            handle.write("%d of %d screens captured and checked.\n\n" % (checked, total))
            for shot, problem in failures:
                handle.write("- `%s`: %s\n" % (shot, problem.replace("\n", " ")[:300]))
    if failures:
        print("%d screen(s) failed" % len(failures), flush=True)
        return 1
    print("done", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
