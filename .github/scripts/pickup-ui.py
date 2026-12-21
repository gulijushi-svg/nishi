"""Only for a fresh CI emulator. All parcels, SMS and barcodes are synthetic."""
import io
import os
from pathlib import Path
import re
import subprocess
import time
import xml.etree.ElementTree as ET

from PIL import Image
import zxingcpp

if os.getenv("GITHUB_ACTIONS") != "true" or os.getenv("ANDROID_SERIAL") != "emulator-5554":
    raise RuntimeError("This test is for the disposable cloud emulator only")

BASE = "com.fengkao.timetable"
TEST = BASE + ".pickupqa.inline"
DEMO = BASE + ".demo"
PREVIOUS = BASE + ".pickupqa.station"
COMPARE = os.getenv("PICKUP_COMPARE") == "1"
SCREENS = Path("screens")
SCREENS.mkdir(exist_ok=True)


def adb(*args):
    return subprocess.check_output(["adb", *map(str, args)], timeout=30)


def shell(*args):
    return adb("shell", *args).decode().strip()


def wait_for(fn, label, timeout=28):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        result = fn()
        if result:
            return result
        time.sleep(0.55)
    raise AssertionError("Timeout waiting for " + label)


def nodes(web_only=False, native_only=False):
    raw = adb("exec-out", "uiautomator", "dump", "/dev/tty")
    if b"<hierarchy" not in raw or b"</hierarchy>" not in raw:
        return []
    tree = ET.fromstring(raw[raw.index(b"<hierarchy"):raw.index(b"</hierarchy>") + len(b"</hierarchy>")])
    if native_only:
        for root in list(tree.iter("node")):
            if root.get("class") == "android.webkit.WebView":
                root.clear()
    if web_only:
        return [x.attrib for root in tree.iter("node") if root.get("class") == "android.webkit.WebView"
                and root.get("package") == TEST for x in root.iter("node")]
    return [x.attrib for x in tree.iter("node") if x.get("package") in (DEMO, TEST, BASE, PREVIOUS)]


def find(label, field=None, package=None):
    for node in nodes():
        if package and node.get("package") != package:
            continue
        if (node.get(field) == label if field else label in (node["text"], node["content-desc"])):
            return node
    return None


def has(label, field=None, package=None):
    return wait_for(lambda: find(label, field, package), label)


def tap(label, field=None):
    x1, y1, x2, y2 = map(int, re.findall(r"\d+", has(label, field)["bounds"]))
    assert x2 > x1 and y2 > y1
    shell("input", "tap", (x1+x2)//2, (y1+y2)//2)
    time.sleep(0.5)


def shot(name):
    raw = adb("exec-out", "screencap", "-p")
    picture = Image.open(io.BytesIO(raw))
    picture.load()
    (SCREENS / (name + ".png")).write_bytes(raw)
    return picture


def launch(package, *extras):
    activity = {
        BASE: ".MainActivity", TEST: ".PickupTestActivity",
        PREVIOUS: ".PickupTestActivity", DEMO: ".demo.DemoActivity",
    }[package]
    shell("am", "force-stop", package)
    report = shell("am", "start", "-W", "-n", package + "/" + BASE + activity, *extras)
    assert "Status: ok" in report, report
    wait_for(lambda: any(x["package"] == package for x in nodes()), package)


def assert_code(label, platform, name, qr=False):
    has(label, "content-desc", DEMO)
    time.sleep(0.45)
    codes = zxingcpp.read_barcodes(shot(name))
    expected = zxingcpp.BarcodeFormat.QRCode if qr else zxingcpp.BarcodeFormat.Code128
    matches = [b.text for b in codes if b.format == expected and b.text.startswith("DEMO-" + platform + "-NOT-VALID-")]
    assert len(matches) == 1, "Missing or undecodable " + name
    print("Decoded synthetic", name, expected)
    return matches[0]


def check_installation():
    provider = re.search(r"Current WebView package .*?: \(([^)]+)\)", shell("dumpsys", "webviewupdate"))
    if provider:
        print("Emulator WebView provider:", provider.group(1))
    packages = shell("pm", "list", "packages", "-U", BASE)
    mapping = dict(re.findall(r"package:([^ ]+) uid:(\d+)", packages))
    installs = [BASE, TEST, DEMO] + ([PREVIOUS] if COMPARE else [])
    assert len({mapping[k] for k in installs}) == len(installs)
    launch(BASE)
    if COMPARE:
        launch(PREVIOUS)
        has("身份码", package=PREVIOUS)
    launch(TEST)
    has("身份码", package=TEST)
    shot("01-cloud-start")
    tap("身份码")
    tap("菜鸟")
    tap("登录淘宝")
    has("使用淘宝网页登录")
    shot("02-login")
    tap("使用短信验证码登录")
    has("获取验证码")
    tap("返回快递")
    has("菜鸟出库码")
    has("登录淘宝")
    assert not find("顺丰身份码")
    assert not find("菜鸟出库码", "content-desc")
    shot("22-signed-out")
    print("Distinct UIDs, release and station APK cold start, canceled login stays on Cainiao OK")


def check_account_forms():
    launch(TEST)
    tap("识别设置")
    has("开启短信识别")
    has("开启通知识别")
    has("跨平台补查")
    shot("15-recognition-options")
    tap("完成")
    tap("账号")
    has("使用淘宝网页登录")
    tap("顺丰")
    has("顺丰 · 短信验证码登录")
    has("获取验证码")
    shot("16-sf-login")
    tap("拼多多")
    has("扫码登录")
    shot("17-pdd-login")
    tap("返回快递")
    has("包裹")
    print("Permission opt-ins and all three account forms OK")


def check_paste_without_permissions():
    # Exercise the installed cloud APK itself, signed out, before granting any permissions.
    try:
        launch(TEST)
        has("暂无待取件包裹")
        paste_fixture()
        tap("添加")
        has("加入本机待取件？")
        tap("取消")
        launch(TEST)
        has("暂无待取件包裹")
        assert not find("5-23-4806")
        paste_fixture()
        tap("添加")
        has("加入本机待取件？")
        tap("确认添加")
        has("5-23-4806")
        launch(TEST)
        has("5-23-4806")
        shot("21-no-permission")
        if COMPARE:
            launch(PREVIOUS)
            has("暂无待取件包裹", package=PREVIOUS)
            assert not find("5-23-4806")
            launch(TEST)
            has("5-23-4806", package=TEST)
            print("Previous pickup APK and new station APK have isolated parcel storage OK")
        tap("识别设置")
        has("开启短信识别")
        has("开启通知识别")
        tap("完成")
        print("Cancel, explicit paste, persistence and no permission requests OK")
    finally:
        assert "Success" in shell("pm", "clear", TEST)


def check_sms():
    shell("appops", "set", "com.android.shell", "WRITE_SMS", "allow")
    try:
        # Newest first. The first visible Mark picked action must belong to A-12-0345.
        now = int(shell("date", "+%s")) * 1000
        for i, body in enumerate([
            "【妈妈驿站】您的中通包裹已到，请凭A-12-0345取件",
            "【菜鸟驿站】您的快递已入库，取件码5-23-4806",
            "您的登录验证码为487310，取件码555666",
        ]):
            stamp = now - 60_000 - i*5000
            response = shell("content", "insert", "--uri", "content://sms/inbox",
                             "--bind", "address:s:10000", "--bind", f"date:l:{stamp}",
                             "--bind", "read:i:1", "--bind", "body:s:" + body)
            if "Error" in response or "Exception" in response:
                raise AssertionError("Could not insert fixture message")
    finally:
        shell("appops", "set", "com.android.shell", "WRITE_SMS", "ignore")
    launch(TEST)
    has("暂无待取件包裹")
    assert not find("A-12-0345"), "Read SMS before permission"
    shell("pm", "grant", TEST, "android.permission.READ_SMS")
    launch(TEST)
    has("5-23-4806")
    has("A-12-0345")
    assert not find("555666")
    shot("03-sms")
    tap("已取出")
    has("5-23-4806")
    assert not find("A-12-0345")
    tap("删除", "content-desc")
    tap("删除", "text")
    has("暂无待取件包裹")
    launch(TEST)
    has("暂无待取件包裹")
    tap("已签收")
    has("妈妈驿站")
    assert not find("A-12-0345")
    shot("04-picked")
    print("SMS filtering, marking, deletion and restart OK")
    tap("待取件")
    has("暂无待取件包裹")
    paste_fixture()
    tap("添加")
    has("加入本机待取件？")
    tap("确认添加")
    has("5-23-4806")
    launch(TEST)
    has("5-23-4806")
    assert sum(n["text"] == "5-23-4806" for n in nodes()) == 1
    print("Explicit paste restored only the selected deleted item")


def paste_fixture():
    shell("am", "start", "-W", "-n", "test.nishi.clip/.PasteFixture")
    time.sleep(1.2)
    field = wait_for(lambda: next((n for n in nodes() if n["class"] == "android.widget.EditText"), None), "text field")
    x1, y1, x2, y2 = map(int, re.findall(r"\d+", field["bounds"]))
    shell("input", "tap", (x1+x2)//2, (y1+y2)//2)
    time.sleep(0.65)
    shell("input", "keyevent", "279")
    has("已识别取件码，确认后仅保存在本机")


def check_codes():
    launch(DEMO, "--es", "screen", "express-sample")
    has("A-12-0345")
    tap("运输中")
    has("虚构包裹 · 离线演示")
    tap("已签收")
    has("虚构包裹 · 离线演示")
    tap("待取件")
    has("A-12-0345")
    tap("身份码")
    assert_code("顺丰身份码", "SF", "05-sf")
    tap("淘宝")
    before = assert_code("淘宝身份码", "TAOBAO", "06-taobao", True)
    tap("显示条形码")
    assert before == assert_code("淘宝身份码", "TAOBAO", "07-taobao-linear")
    tap("菜鸟")
    before = assert_code("菜鸟出库码", "CAINIAO", "08-cainiao")
    tap("刷新出库码")
    assert before != assert_code("菜鸟出库码", "CAINIAO", "09-cainiao-refreshed")
    tap("菜鸟出库码", "content-desc")
    has("全屏身份码")
    windows = shell("dumpsys", "window", "windows")
    assert "SECURE" in windows and "sbrt=1.0" in windows
    tap("全屏身份码")
    tap("拼多多")
    before = assert_code("拼多多身份码", "PDD", "10-pdd")
    assert "sbrt=1.0" not in shell("dumpsys", "window", "windows")
    print("All four identities, two Taobao formats, refresh, secure fullscreen and brightness restore OK")
    # The offline fixture expires after 60 seconds. Check actual on-screen replacement.
    time.sleep(60)
    assert before != assert_code("拼多多身份码", "PDD", "20-pdd-renewed")
    print("Automatic barcode renewal after expiry OK")


def check_binding():
    launch(DEMO, "--es", "screen", "express-sample", "--ez", "unbound", "true")
    tap("身份码")
    tap("淘宝")
    has("请先确认菜鸟取件授权")
    tap("菜鸟")
    has("在泥石内打开菜鸟网页")
    assert not find("菜鸟出库码", "content-desc")
    shot("11-cainiao-unbound")
    tap("重新查询")
    has("请先确认菜鸟取件授权")
    tap("粘贴取件通知")
    has("返回单号查询")
    shot("12-local-add")
    paste_fixture()
    tap("添加")
    has("加入本机待取件？")
    tap("确认添加")
    has("查询")
    has("5-23-4806")
    print("Unbound guidance and local-only input OK")


def check_offline_sms_login():
    # Only the permission-free demo provides this in-memory login transport.
    def fill(index, value):
        fields = wait_for(
            lambda: [n for n in nodes() if n["package"] == DEMO and n["class"] == "android.widget.EditText"],
            "offline phone and SMS inputs",
        )
        assert len(fields) == 2
        x1, y1, x2, y2 = map(int, re.findall(r"\d+", fields[index]["bounds"]))
        shell("input", "tap", (x1+x2)//2, (y1+y2)//2)
        time.sleep(0.8)
        shell("input", "text", value)
        time.sleep(0.45)
        if "mInputShown=true" in shell("dumpsys", "input_method"):
            shell("input", "keyevent", "BACK")
            time.sleep(0.5)

    launch(DEMO, "--es", "screen", "express-sample", "--es", "station", "sms-flow")
    tap("身份码")
    tap("菜鸟")
    tap("登录淘宝")
    tap("使用短信验证码登录")
    has("获取验证码")
    fill(0, "10000001234")
    tap("获取验证码")
    has("验证码已发至尾号 1234，请填写最新的 4 位验证码")
    fill(1, "0000")
    tap("短信登录")
    has("验证码未通过，请核对最近收到的短信")
    assert not find("查看菜鸟出库码")
    assert not find("菜鸟出库码", "content-desc")
    shot("30-offline-sms-rejected")
    fill(1, "1234")
    tap("短信登录")
    has("淘宝已登录 · 登录手机尾号 1234")
    assert not any("10000001234" in n["text"] for n in nodes())
    assert not find("验证码未通过，请核对最近收到的短信")
    shot("31-offline-sms-account")
    tap("查看菜鸟出库码")
    has("请绑定本人收件手机号")
    assert not find("菜鸟出库码", "content-desc")
    tap("重新查询")
    assert_code("菜鸟出库码", "CAINIAO", "32-offline-sms-barcode")
    tap("管理账号")
    tap("退出当前账号")
    tap("确认退出")
    has("使用淘宝网页登录")
    assert not find("查看菜鸟出库码")
    tap("返回快递")
    has("登录淘宝")
    assert not find("菜鸟出库码", "content-desc")
    print("Synthetic four-digit SMS rejection, retry, masked account, station steps and logout OK")


def check_offline_web_cancel():
    # The demo variant has no INTERNET permission. Exercise only the WebView shell and cancellation.
    shell("pm", "clear", DEMO)
    launch(DEMO, "--es", "screen", "express")
    tap("身份码")
    tap("菜鸟")
    tap("登录淘宝")
    tap("使用淘宝网页登录")
    has("淘宝网页登录")
    has("关闭")
    assert "SECURE" in shell("dumpsys", "window", "windows")
    tap("关闭")
    has("使用淘宝网页登录")
    assert not find("淘宝已登录")
    tap("返回快递")
    has("登录淘宝")
    has("菜鸟出库码")
    print("Offline secure Taobao WebView opens, cancels, and does not report a login OK")


def check_station_steps():
    # Offline account and response fixtures. The app receives no real platform credentials.
    for state, title, name in [
        ("PROFILE", "菜鸟暂未查到驿站档案", "24-profile"),
        ("CHECK_WEB", "请在菜鸟网页查看出库码", "33-web-only"),
        ("VERIFICATION", "菜鸟要求验证当前账号", "25-verify"),
        ("unavailable", "菜鸟出库码", "26-unavailable"),
        ("expired", "登录已失效，请重新登录", "27-relogin"),
    ]:
        launch(DEMO, "--es", "screen", "express-sample", "--es", "station", state)
        if state == "PROFILE":
            tap("账号")
            has("淘宝已登录")
            has("在泥石内打开菜鸟网页")
            has("切换淘宝账号")
            assert not find("使用淘宝网页登录")
            shot("23-signed-in")
            tap("退出当前账号")
            has("退出淘宝账号？")
            tap("取消")
            has("淘宝已登录")
            tap("查看菜鸟出库码")
        else:
            tap("身份码")
            tap("菜鸟")
        if state in ("CHECK_WEB", "VERIFICATION"):
            has("取件官方网页", package=DEMO)
            tap("返回并查码")
            has(title, "text", DEMO)
            assert not find("取件官方网页"), "Must not reopen on retry"
        has(title, "text", DEMO)
        assert not find("菜鸟出库码", "content-desc")
        if state == "unavailable":
            has("平台暂未提供可用的菜鸟出库码，请稍后重试。")
            assert not find("待认证")
        if state == "expired":
            has("登录淘宝")
            assert not find("打开菜鸟")
        has("在泥石内打开菜鸟网页")
        shot(name)
        if state == "expired":
            tap("登录淘宝")
            has("淘宝登录已失效，请重新登录收件账号。")
            has("使用淘宝网页登录")
            tap("返回快递")
            has("登录已失效，请重新登录")
            assert not find("顺丰身份码", "content-desc")
        print("Station status OK", state)
    print("Signed-in account, logout cancellation, station routing and expired session OK")


def check_independent_station():
    # A successful Cainiao barcode can coexist with a missing Taobao pickup profile.
    launch(DEMO, "--es", "screen", "express-sample", "--es", "station", "separate-stations")
    tap("身份码")
    tap("淘宝")
    has("淘宝暂未查到驿站档案")
    assert not find("菜鸟暂未查到驿站档案")
    shot("34-taobao-missing")
    tap("查看菜鸟出库码")
    assert_code("菜鸟出库码", "CAINIAO", "35-native-station")
    assert not find("淘宝身份码", "content-desc")
    print("Missing Taobao profile and valid independent native Cainiao barcode OK")


def check_web_from_account():
    launch(DEMO, "--es", "screen", "express-sample", "--es", "station", "PROFILE")
    tap("账号")
    has("淘宝已登录")
    tap("在泥石内打开菜鸟网页")
    has("取件官方网页", package=DEMO)
    tap("返回并查码")
    has("菜鸟暂未查到驿站档案")
    assert not find("淘宝暂未查到驿站档案")
    assert not find("菜鸟出库码", "content-desc")
    tap("管理账号")
    has("淘宝已登录")
    print("Account page opens the official viewer, returns to Cainiao and preserves login without invented success OK")


def observe_public_document(entry):
    # Only inspect the signed-out UI. No raw page text, URLs or screen captures leave this function.
    seen = set()
    deadline = time.monotonic() + 36
    while time.monotonic() < deadline:
        if any(n.get("text") in ("重新打开网页", "页面加载失败，请检查网络后刷新", "已阻止跳转到非平台登录页")
               for n in nodes() if n.get("package") == TEST):
            seen.add("load_error")
            break
        page = nodes(web_only=True)
        if page:
            seen.add("webview")
        if any(n.get("class") == "android.widget.EditText" for n in page):
            seen.add("input_field")
        if any(n.get("class") == "android.widget.Button" for n in page):
            seen.add("button")
        for node in page:
            for attr in ("text", "content-desc"):
                label = "".join(node.get(attr, "").lower().split())
                for category, keywords in [
                    ("page_title", ("身份码", "取件码", "我的驿站", "校园驿站", "菜鸟驿站")),
                    ("login", ("登录", "登陆", "signin", "login")),
                    ("authorization", ("授权", "同意", "服务协议", "用户协议", "隐私政策")),
                    ("mobile", ("手机号", "手机号码", "本机号码", "短信验证", "获取验证码", "phonenumber")),
                    ("challenge", ("验证身份", "安全验证", "滑块", "安全检查", "验证失败")),
                    ("launch_app", ("打开app", "前往淘宝", "去淘宝", "打开淘宝", "下载菜鸟", "打开菜鸟")),
                    ("service_message", ("访问受限", "请重试", "访问异常", "开小差", "网络错误", "暂不可用", "已失效")),
                    ("loading", ("加载中", "loading")),
                ]:
                    if any(keyword in label for keyword in keywords):
                        seen.add(category)
        if "input_field" in seen and ("login" in seen or "mobile" in seen):
            break
        if "authorization" in seen and ("login" in seen or "button" in seen):
            break
        time.sleep(1)
    print("Signed-out observation", entry, sorted(seen))


def tap_native(label):
    def target():
        return next((n for n in nodes(native_only=True) if n.get("package") == TEST
                     and label in (n.get("text"), n.get("content-desc"))), None)
    bounds = wait_for(target, label)["bounds"]
    x1, y1, x2, y2 = map(int, re.findall(r"\d+", bounds))
    assert x2 > x1 and y2 > y1
    shell("input", "tap", (x1+x2)//2, (y1+y2)//2)
    time.sleep(.6)


def check_public_entry():
    # A fresh, account-free copy of the deliverable. Only native navigation is tapped.
    # Do not submit credentials, interact with web controls, accept terms, or request an SMS.
    assert "Success" in shell("pm", "clear", TEST)
    try:
        launch(TEST)
        tap_native("身份码")
        tap_native("菜鸟")
        has("登录淘宝")
        tap_native("在泥石内打开菜鸟网页")
        has("取件官方网页", package=TEST)
        has("淘宝驿站", package=TEST)
        assert "SECURE" in shell("dumpsys", "window", "windows")
        observe_public_document("Cainiao")
        has("取件官方网页", package=TEST)
        tap_native("淘宝驿站")
        has("在取件页找「手机号管理」，按提示核对本人收件号。", package=TEST)
        observe_public_document("Taobao-station")
        has("取件官方网页", package=TEST)
        tap_native("关闭网页")
        has("登录淘宝", package=TEST)
        assert not find("菜鸟出库码", "content-desc")
        tap_native("登录淘宝")
        tap_native("使用淘宝网页登录")
        has("淘宝网页登录", package=TEST)
        assert "SECURE" in shell("dumpsys", "window", "windows")
        observe_public_document("Taobao-login")
        has("淘宝网页登录", package=TEST)
        tap_native("关闭")
        has("使用淘宝网页登录", package=TEST)
        assert not find("查看菜鸟出库码")
        print("Actual APK kept the web flow in Nishi, close did not create a session OK")
    finally:
        shell("am", "force-stop", TEST)
        shell("pm", "clear", TEST)


def check_inline_web():
    # Only the no-network demo. No real login, account, web content or permissions.
    launch(DEMO, "--es", "screen", "express-sample", "--es", "station", "MOBILE")
    tap("身份码")
    tap("菜鸟")
    has("请绑定本人收件手机号")
    tap("在泥石内打开菜鸟网页")
    has("取件官方网页", package=DEMO)
    has("其他方式")
    window = shell("dumpsys", "window", "windows")
    assert "SECURE" in window
    print("Station profile mode:", "separate directory" if "StationWebActivity" in window else "WebView profile")
    has("淘宝驿站", package=DEMO)
    has("page.cainiao.com")
    tap("淘宝驿站")
    has("pages-fast.m.taobao.com")
    tap("菜鸟出库码")
    has("page.cainiao.com")
    tap("其他方式")
    has("打开菜鸟 App")
    has("打开手机淘宝")
    tap("清除网页登录并重试")
    has("page.cainiao.com")
    tap("关闭网页", "content-desc")
    has("请绑定本人收件手机号")
    assert not find("菜鸟出库码", "content-desc")
    launch(DEMO, "--es", "screen", "express-sample", "--es", "station", "inline-check")
    tap("身份码")
    tap("菜鸟")
    has("请绑定本人收件手机号")
    tap("在泥石内打开菜鸟网页")
    has("取件官方网页", package=DEMO)
    tap("返回并查码")
    assert_code("菜鸟出库码", "CAINIAO", "36-checked-in-app")
    print("Secure in-app web viewer, official entry switch, reset, no false success and explicit check OK")


def check_station_return():
    launch(DEMO, "--es", "screen", "express-sample", "--es", "station", "bind-on-return")
    tap("身份码")
    tap("菜鸟")
    has("请绑定本人收件手机号")
    has("在泥石内打开菜鸟网页")
    assert not find("菜鸟出库码", "content-desc")
    shot("28-bind-phone")
    # Leave and resume via an offline system activity. The second response only contains a synthetic code.
    shell("am", "start", "-W", "-a", "android.settings.SETTINGS")
    time.sleep(1)
    shell("input", "keyevent", "BACK")
    assert_code("菜鸟出库码", "CAINIAO", "29-after-return")
    has("可出示")
    assert not find("请绑定本人收件手机号")
    assert not find("重新查询")
    print("Return from an external screen rechecks Cainiao and decodes only the new barcode OK")


def check_parcel_detail():
    shell("pm", "clear", DEMO)
    launch(DEMO, "--es", "screen", "express-sample")
    has("A-12-0345")
    tap("虚构包裹 · 离线演示")
    has("演示包裹已到达东门驿站")
    shot("18-parcel-detail")
    shell("input", "keyevent", "BACK")
    has("A-12-0345")
    field = next(n for n in nodes() if n["class"] == "android.widget.EditText")
    x1, y1, x2, y2 = map(int, re.findall(r"\d+", field["bounds"]))
    shell("input", "tap", (x1+x2)//2, (y1+y2)//2)
    time.sleep(0.65)
    shell("input", "text", "DEMO10000002")
    tap("查询")
    has("取件码（DEMO10000002）· 点击复制")
    has("A-12-0345")
    shot("19-local-lookup")
    tap("关闭查询结果")
    tap("已取出")
    has("暂无待取件包裹")
    tap("已签收")
    has("DEMO10000002")
    assert not find("A-12-0345")
    launch(DEMO, "--es", "screen", "express-sample")
    has("暂无待取件包裹")
    print("Parcel details, exact local lookup and collected status on restart OK")


def tap_bounds(node):
    x1, y1, x2, y2 = map(int, re.findall(r"\d+", node["bounds"]))
    assert x2 > x1 and y2 > y1
    shell("input", "tap", (x1+x2)//2, (y1+y2)//2)
    time.sleep(0.5)


def picker_boxes():
    boxes = [n for n in nodes() if n.get("package") == DEMO and n.get("checkable") == "true"]
    boxes.sort(key=lambda n: (int(re.findall(r"\d+", n["bounds"])[1]), int(re.findall(r"\d+", n["bounds"])[0])))
    return boxes


def visible_platform_tiles():
    return {n["text"] for n in nodes() if n.get("package") == DEMO and n.get("text") in ("顺丰", "淘宝", "菜鸟", "拼多多")}


def check_cainiao_loading():
    # Demo skips the inline WebView card; this still checks the shared native loading card.
    shell("pm", "clear", DEMO)
    launch(DEMO, "--es", "screen", "express-sample", "--es", "station", "slow-cainiao")
    tap("身份码")
    tap("菜鸟")
    has("正在获取菜鸟驿站身份码")
    assert not find("菜鸟出库码", "content-desc")
    shot("37-cainiao-loading")
    assert_code("菜鸟出库码", "CAINIAO", "38-cainiao-after-loading")
    print("Cainiao loading card kept the placeholder copy until the barcode was ready OK")


def check_identity_display():
    shell("pm", "clear", DEMO)
    launch(DEMO, "--es", "screen", "express-sample")
    tap("身份码")
    has("显示平台")
    has("管理账号")
    assert visible_platform_tiles() == {"顺丰", "淘宝", "菜鸟", "拼多多"}
    tap("显示平台")
    has("选择显示的平台")
    has("勾选后，身份码页只显示这些取件平台。至少保留 1 个。")
    boxes = wait_for(lambda: picker_boxes() if len(picker_boxes()) == 4 else None, "platform checkboxes")
    shot("39-platform-picker")
    tap_bounds(boxes[1])  # 淘宝
    tap_bounds(picker_boxes()[3])  # 拼多多
    tap("完成")
    wait_for(lambda: visible_platform_tiles() == {"顺丰", "菜鸟"}, "hidden unused platforms")
    assert not find("淘宝")
    assert not find("拼多多")
    shot("40-two-platforms")
    tap("顺丰")
    has("顺丰身份码", "content-desc")
    tap("显示平台")
    has("选择显示的平台")
    tap_bounds(picker_boxes()[0])  # hide the current 顺丰 tile
    tap("完成")
    assert_code("菜鸟出库码", "CAINIAO", "41-switched-after-hide")
    assert visible_platform_tiles() == set()
    shot("42-single-platform")
    tap("显示平台")
    has("选择显示的平台")
    last = wait_for(lambda: picker_boxes() if len(picker_boxes()) == 4 else None, "remaining platform checkbox")
    assert last[2].get("checked") == "true"
    assert last[2].get("enabled") == "false"
    tap_bounds(last[2])
    tap("完成")
    has("菜鸟出库码", "content-desc")
    launch(DEMO, "--es", "screen", "express-sample")
    tap("身份码")
    has("菜鸟出库码", "content-desc")
    assert visible_platform_tiles() == set()
    shot("43-platform-choice-persisted")
    tap("显示平台")
    has("选择显示的平台")
    boxes = wait_for(lambda: picker_boxes() if len(picker_boxes()) == 4 else None, "restore platform checkboxes")
    for index in (0, 1, 3):
        if picker_boxes()[index].get("checked") != "true":
            tap_bounds(picker_boxes()[index])
    tap("完成")
    wait_for(lambda: visible_platform_tiles() == {"顺丰", "淘宝", "菜鸟", "拼多多"}, "restored platforms")
    print("Identity page platform picker hide, switch, single-platform and persistence OK")


def check_large_font():
    shell("pm", "clear", DEMO)
    shell("settings", "put", "system", "font_scale", "1.4")
    shell("wm", "density", "385")
    launch(DEMO, "--es", "screen", "express-sample")
    has("A-12-0345")
    has("已取出")
    parcel = shot("13-narrow-parcel").convert("RGB")
    # This sample uses dark mode. A dim navy foreground on the dark card would
    # pass a text-only test, so check for bright glyphs in the actual code area.
    bounds = has("A-12-0345", "text", DEMO)["bounds"]
    region = parcel.crop(tuple(map(int, re.findall(r"\d+", bounds))))
    def luminance(rgb):
        values = [c / 255 for c in rgb]
        linear = [v / 12.92 if v <= .04045 else ((v + .055) / 1.055) ** 2.4 for v in values]
        return sum(a*b for a, b in zip(linear, (.2126, .7152, .0722)))

    pixels = sorted(luminance(rgb) for rgb in region.getdata())
    contrast = (pixels[-51] + .05) / (pixels[50] + .05)
    print("Rendered shelf code contrast", round(contrast, 2))
    assert contrast >= 4.5, "Low contrast shelf code"
    tap("身份码")
    tap("菜鸟")
    assert_code("菜鸟出库码", "CAINIAO", "14-narrow-code")
    labels = {n["text"]: n["bounds"] for n in nodes() if n["text"] in ("顺丰", "淘宝", "菜鸟", "拼多多")}
    assert len(labels) == 4
    rows = [int(re.findall(r"\d+", labels[label])[1]) for label in ("顺丰", "淘宝", "菜鸟", "拼多多")]
    assert rows[0] == rows[1] < rows[2] == rows[3], "Expected a two-column selector"
    print("Narrow screen, large text, code contrast and two-column layout OK")


failures = []
scenarios = [
    check_installation, check_account_forms, check_paste_without_permissions, check_sms,
    check_offline_web_cancel, check_offline_sms_login, check_codes, check_binding, check_station_steps, check_station_return,
    check_independent_station, check_inline_web, check_web_from_account, check_public_entry, check_parcel_detail,
    check_cainiao_loading, check_identity_display, check_large_font,
]
if os.getenv("PICKUP_WEB_ONLY") == "true":
    scenarios = [check_public_entry]
for check in scenarios:
    try:
        print("Running", check.__name__)
        check()
    except Exception as error:
        import traceback
        traceback.print_exc()
        failures.append(check.__name__)
        if check is check_public_entry:
            continue
        # Secure windows can return zero bytes on older Android. Never try to capture them.
        try:
            print("Visible controls", [node["text"] or node["content-desc"] for node in nodes() if node["text"] or node["content-desc"]][:40])
            if "SECURE" not in shell("dumpsys", "window", "windows"):
                shot("error-" + check.__name__)
        except Exception as diagnostic:
            print("Diagnostics unavailable:", type(diagnostic).__name__)
if failures:
    raise SystemExit("Failed scenarios: " + ", ".join(failures))
