/**
 * 校园服务协议，常量与请求和 Android 版一致：
 * 电费 ElectricityApi，喝水 WaterApi，洗衣 WashRepository / WashSigningInterceptor。
 */
import { createCipheriv, createDecipheriv, createHash, randomInt } from "node:crypto";

const ELECTRICITY_BASE = "https://xqh5.17wanxiao.com";
const SCHOOL_CODE = "510";
const WATER_GATEWAY = "https://i.ilife798.com/api/v1";
const WATER_VERSION = "3.1.9";
const WATER_UA = `Android_ilife798_${WATER_VERSION}`;
const WATER_SALT = "AbCdEfGhIjKlMnOpQrStUvWxYz12345";
const WASH_BASE = "https://userapi.qiekj.com/";
const WASH_SECRET = "nFU9pbG8YQoAe1kFh+E7eyrdlSLglwEJeA0wwHB1j5o=";
const WASH_CHANNEL = "android_app";
const WASH_VERSION = "1.60.3";

function electricityKey(timestamp, randomStr) {
  let n = 0;
  for (const char of timestamp) {
    if (char >= "0" && char <= "9") n = (10 * n + (char.charCodeAt(0) - 48)) % 8;
  }
  const prefix = n % 2 === 1 ? timestamp.slice(0, 6) : timestamp.slice(-6);
  return (prefix + randomStr).slice(0, 16);
}

function aesEcb(value, key, decrypt) {
  const cipher = (decrypt ? createDecipheriv : createCipheriv)("aes-128-ecb", Buffer.from(key), null);
  cipher.setAutoPadding(true);
  const input = decrypt ? Buffer.from(value, "base64") : Buffer.from(value, "utf8");
  return Buffer.concat([cipher.update(input), cipher.final()]).toString(decrypt ? "utf8" : "base64");
}

export async function fetchElectricity(account) {
  const timestamp = String(Date.now());
  const alphabet = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  const randomStr = Array.from({ length: 10 }, () => alphabet[randomInt(alphabet.length)]).join("");
  const param = { cmd: "getbindroom", account, timestamp };
  const envelope = JSON.stringify({
    param: JSON.stringify(param),
    customercode: SCHOOL_CODE,
    method: "getbindroom",
    command: "JBSWaterElecService",
  });
  const body = new URLSearchParams({
    encryptData: aesEcb(envelope, electricityKey(timestamp, randomStr), false),
    randomStr,
    timestamp,
    method: "getbindroom",
  });
  const response = await fetch(`${ELECTRICITY_BASE}/smartWaterAndElectricityService/SWAEEncryptServlet`, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/x-www-form-urlencoded",
      "X-Requested-With": "com.newcapec.mobile.ncp",
      Referer: "https://xqh5.17wanxiao.com/userwaterelecmini/index.html",
    },
    body,
  });
  const raw = await response.text();
  if (!response.ok || !raw) return { ok: false, message: "宿舍电费接口暂时不可用" };
  let text = raw;
  try {
    const root = JSON.parse(raw);
    if (root.encryptData) text = aesEcb(root.encryptData, electricityKey(root.timestamp, root.randomStr), true);
  } catch { /* 明文响应保持原样 */ }
  return { ok: true, raw: text };
}

async function waterJson(path, { token = "", body, app = true } = {}) {
  const response = await fetch(WATER_GATEWAY + path, {
    method: body ? "POST" : "GET",
    headers: {
      ApplicationType: app ? "1,1" : "1,5",
      VersionCode: WATER_VERSION,
      "User-Agent": WATER_UA,
      "Content-Type": "application/json",
      "Accept-Language": "zh-Hans-CN;q=1",
      ...(token ? { Authorization: token } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (response.status === 401) return { ok: false, message: "喝水登录已过期，请重新登录" };
  const result = await response.json().catch(() => null);
  if (!result) return { ok: false, message: "喝水服务暂时不可用" };
  if (result.code === -99 || result.code === -21) return { ok: false, message: "喝水登录已过期，请重新登录" };
  if (result.code !== 0) return { ok: false, message: result.msg || `请求失败（${result.code}）` };
  return { ok: true, data: result };
}

export async function waterAction(action, payload) {
  if (action === "captcha") {
    const key = payload.key || "";
    const response = await fetch(`${WATER_GATEWAY}/captcha/?s=${encodeURIComponent(key)}&r=${Date.now()}`, {
      headers: { ApplicationType: "1,1", VersionCode: WATER_VERSION, "User-Agent": WATER_UA },
    });
    const bytes = Buffer.from(await response.arrayBuffer());
    if (!response.ok) return { ok: false, message: "图形验证码获取失败" };
    return { ok: true, image: `data:image/png;base64,${bytes.toString("base64")}` };
  }
  if (action === "sms") {
    return waterJson("/acc/login/code", { body: { un: payload.phone, authCode: payload.graph, s: payload.key } });
  }
  if (action === "login") {
    const sign = createHash("md5").update(`authCode=${payload.code}&un=${payload.phone}${WATER_SALT}`).digest("hex");
    const result = await waterJson(`/acc/login?sign=${sign}`, { body: { authCode: payload.code, un: payload.phone } });
    if (!result.ok) return result;
    const token = result.data?.data?.al?.token;
    if (!token || token === "null") return { ok: false, message: "登录未返回有效凭据，请重试" };
    return { ok: true, token };
  }
  if (action === "devices") {
    const result = await waterJson("/ui/app/master", { token: payload.token });
    if (!result.ok) return result;
    const data = result.data?.data;
    if (!data?.account) return { ok: false, message: "喝水登录已过期，请重新登录" };
    const devices = (data.favos || []).map((item) => ({ id: item.id, name: item.name || "饮水设备" })).filter((item) => item.id);
    return { ok: true, devices };
  }
  if (action === "start") {
    return waterJson(`/dev/start?did=${encodeURIComponent(payload.id)}&upgrade=true&ptype=91&rcp=false`, { token: payload.token });
  }
  return { ok: false, message: "没有这个喝水操作" };
}

function washSign(path, token, timestamp) {
  const raw = `appSecret=${WASH_SECRET}&channel=${WASH_CHANNEL}&timestamp=${timestamp}&token=${token}&version=${WASH_VERSION}&${path}`;
  return createHash("sha256").update(raw).digest("hex");
}

async function washPost(path, fields, token = "") {
  const timestamp = String(Date.now());
  const body = new URLSearchParams(fields);
  const response = await fetch(WASH_BASE + path, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Authorization: token,
      Version: WASH_VERSION,
      channel: WASH_CHANNEL,
      timestamp,
      sign: washSign(`/${path}`, token, timestamp),
    },
    body,
  });
  const result = await response.json().catch(() => null);
  if (!result) return { ok: false, message: "洗衣服务连接失败" };
  if (result.code === 2) return { ok: false, message: "洗衣登录已过期，请重新登录" };
  if (result.code !== 0) return { ok: false, message: result.msg || "操作失败" };
  return { ok: true, data: result.data };
}

export async function washAction(action, payload) {
  if (action === "sms") return washPost("common/sms/sendCode", { phone: payload.phone || "", template: "reg" });
  if (action === "login") {
    const result = await washPost("user/reg", { phone: payload.phone || "", verify: payload.code || "", channel: "android_app" });
    if (!result.ok) return result;
    if (!result.data?.token) return { ok: false, message: "登录返回信息不完整" };
    return { ok: true, token: result.data.token };
  }
  if (action === "devices") {
    const result = await washPost("goods/latestUsed", { categoryCode: payload.categoryCode || "00", token: payload.token || "" }, payload.token || "");
    if (!result.ok) return result;
    return { ok: true, devices: result.data || [] };
  }
  return { ok: false, message: "没有这个洗衣操作" };
}
