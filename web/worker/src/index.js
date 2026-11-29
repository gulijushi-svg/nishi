/**
 * 泥石网页后端：教务登录会话、课表导入、保密 ICS 订阅。
 * 密码只在这一次请求里使用，不写入存储，也不出现在响应里。
 */
import { academicBase, fetchCampus, fetchScheduleWithCookies, loginAndImport } from "./academic.js";
import { fetchElectricity, washAction, waterAction } from "./service.js";
import { importXuexitong, loginXuexitong } from "./xuexitong.js";
import { buildIcs } from "./ics.js";
import { CALENDAR_TOKEN_RE, newCalendarToken, openSession, sealSession } from "./session.js";
import { resolveStore, saveFeed } from "./store.js";
import { summarizeGrades } from "./parse.js";
import { autoTerm, defaultTermStart, formatIso, selectableTerms, termLabel, weekOf } from "../../pwa/lib/term.js";
import { PERIODS } from "../../pwa/lib/periods.js";

const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const hotFeeds = new Map();

export function clearHotCacheForTests() {
  hotFeeds.clear();
}

const loginBuckets = new Map();

function allowLogin(ip, now = Date.now()) {
  const recent = (loginBuckets.get(ip) || []).filter((time) => now - time < 10 * 60 * 1000);
  if (recent.length >= 8) {
    loginBuckets.set(ip, recent);
    return false;
  }
  recent.push(now);
  loginBuckets.set(ip, recent);
  return true;
}

export function resetLoginLimitForTests() {
  loginBuckets.clear();
}

function clientIp(request) {
  return request.headers.get("CF-Connecting-IP")
    || request.headers.get("x-forwarded-for")?.split(",")[0]?.trim()
    || "local";
}

function corsHeaders(request, env) {
  const origin = request.headers.get("Origin") || "";
  const allowed = String(env.ALLOWED_ORIGINS || "*").split(",").map((item) => item.trim()).filter(Boolean);
  const allow = allowed.length === 1 && allowed[0] === "*"
    ? "*"
    : (allowed.includes(origin) ? origin : "null");
  return {
    "Access-Control-Allow-Origin": allow,
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
}

function securityHeaders() {
  return {
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "no-store",
  };
}

function json(data, status, cors) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...securityHeaders(),
      ...cors,
    },
  });
}

function sessionSecret(env) {
  const secret = env.SESSION_SECRET || "";
  if (secret.length < 16) return "";
  return secret;
}

async function readJson(request, limit) {
  const text = await request.text();
  if (text.length > limit) return { error: "请求内容过大" };
  if (!text) return { value: {} };
  try {
    const value = JSON.parse(text);
    if (!value || typeof value !== "object" || Array.isArray(value)) return { error: "请求格式不正确" };
    return { value };
  } catch {
    return { error: "请求格式不正确" };
  }
}

function bearer(request) {
  const header = request.headers.get("Authorization") || "";
  const match = /^Bearer\s+(\S+)$/i.exec(header);
  return match?.[1] || "";
}

function presentSchedule(schedule) {
  const termStart = schedule.termStart || formatIso(defaultTermStart(schedule.xnm, schedule.term));
  return {
    ...schedule,
    termLabel: schedule.termLabel || termLabel(schedule.xnm, schedule.term),
    termStart,
    week: schedule.week || weekOf(termStart),
    periods: schedule.periods?.length ? schedule.periods : PERIODS,
  };
}

function calendarLinks(request, token) {
  const url = new URL(request.url);
  const path = `/calendar/${token}.ics`;
  const https = url.protocol === "https:";
  return {
    token,
    httpsUrl: `${url.origin}${path}`,
    webcalUrl: https ? `webcal://${url.host}${path}` : "",
    downloadUrl: `${url.origin}${path}?download=1`,
    subscriptionReady: https,
  };
}

function rememberFeed(record) {
  hotFeeds.set(record.token, record);
  if (hotFeeds.size > 200) {
    const oldest = hotFeeds.keys().next().value;
    hotFeeds.delete(oldest);
  }
}

async function readFeed(store, token) {
  if (hotFeeds.has(token)) return hotFeeds.get(token);
  const record = await store.get(`feed:${token}`);
  if (record) hotFeeds.set(token, record);
  return record;
}

async function handleLogin(request, env, cors) {
  if (env.RATE_LIMIT !== "0" && !allowLogin(clientIp(request))) {
    return json({ ok: false, message: "尝试过于频繁，请稍后再试" }, 429, cors);
  }
  const secret = sessionSecret(env);
  if (!secret) return json({ ok: false, message: "服务器还没有配置 SESSION_SECRET" }, 500, cors);
  const body = await readJson(request, 4096);
  if (body.error) return json({ ok: false, message: body.error }, 400, cors);
  const account = typeof body.value.account === "string" ? body.value.account : "";
  const password = typeof body.value.password === "string" ? body.value.password : "";
  if (account.trim().length > 32 || password.length > 64) {
    return json({ ok: false, message: "请输入学号和密码" }, 400, cors);
  }
  const result = await loginAndImport(env.fetch || fetch, {
    account,
    password,
    base: academicBase(env),
    xnm: body.value.xnm,
    term: body.value.term,
  });
  if (!result.ok) return json({ ok: false, message: result.message }, 401, cors);
  const token = await sealSession({
    v: 1,
    account: result.account,
    cookies: result.cookies,
    exp: Date.now() + SESSION_TTL_MS,
  }, secret);
  const imported = await persistImport(request, env, result, typeof body.value.feedToken === "string" ? body.value.feedToken : "");
  if (!imported.ok) return json({ ok: false, message: imported.message }, imported.status, cors);
  return json({
    ok: true,
    token,
    account: result.account,
    ...imported.body,
  }, 200, cors);
}

async function persistImport(request, env, result, feedToken) {
  const store = resolveStore(env);
  if (!store) {
    return {
      ok: false,
      status: 503,
      message: "服务器还没有绑定课表存储。请按部署说明创建免费的 Cloudflare KV。",
    };
  }
  const isValid = (token) => CALENDAR_TOKEN_RE.test(token || "");
  isValid.newToken = newCalendarToken;
  const record = await saveFeed(store, {
    schedule: result.schedule,
    grades: result.grades,
    feedToken,
    account: result.account,
    tokenIsValid: isValid,
  });
  rememberFeed(record);
  const summary = summarizeGrades(result.grades);
  return {
    ok: true,
    body: {
      schedule: presentSchedule(result.schedule),
      grades: result.grades ? { ...result.grades, summary } : null,
      gradesMessage: result.grades?.records?.length ? "" : "当前学期暂无成绩，或成绩尚未公布",
      calendar: {
        ...calendarLinks(request, record.token),
        updatedAt: record.updatedAt,
      },
      terms: selectableTerms(autoTerm()).map((term) => ({ ...term, label: termLabel(term.xnm, term.term) })),
    },
  };
}

async function requireSession(request, env) {
  const secret = sessionSecret(env);
  if (!secret) return { error: json({ ok: false, message: "服务器还没有配置 SESSION_SECRET" }, 500, corsHeaders(request, env)) };
  const payload = await openSession(bearer(request), secret);
  if (!payload?.cookies) {
    return { error: json({ ok: false, message: "登录已失效，请重新登录" }, 401, corsHeaders(request, env)) };
  }
  return { payload };
}

async function handleXuexitongLogin(request, env, cors) {
  if (env.RATE_LIMIT !== "0" && !allowLogin(clientIp(request))) {
    return json({ ok: false, message: "尝试过于频繁，请稍后再试" }, 429, cors);
  }
  const secret = sessionSecret(env);
  if (!secret) return json({ ok: false, message: "服务器还没有配置 SESSION_SECRET" }, 500, cors);
  const body = await readJson(request, 4096);
  if (body.error) return json({ ok: false, message: body.error }, 400, cors);
  const account = typeof body.value.account === "string" ? body.value.account : "";
  const password = typeof body.value.password === "string" ? body.value.password : "";
  if (account.trim().length > 64 || password.length > 64) {
    return json({ ok: false, message: "请输入学习通账号和密码" }, 400, cors);
  }
  const result = await loginXuexitong(account, password, xuexitongBases(env));
  if (!result.ok) return json({ ok: false, message: result.message }, 401, cors);
  const token = await sealSession({
    v: 1,
    kind: "xuexitong",
    account: result.account,
    cookies: result.cookies,
    exp: Date.now() + SESSION_TTL_MS,
  }, secret);
  const imported = await persistImport(request, env, result, typeof body.value.feedToken === "string" ? body.value.feedToken : "");
  if (!imported.ok) return json({ ok: false, message: imported.message }, imported.status, cors);
  return json({ ok: true, token, account: result.account, ...imported.body }, 200, cors);
}

async function handleImport(request, env, cors) {
  const auth = await requireSession(request, env);
  if (auth.error) return auth.error;
  if (auth.payload.kind === "xuexitong") {
    const body = await readJson(request, 8192);
    if (body.error) return json({ ok: false, message: body.error }, 400, cors);
    const result = await importXuexitong(auth.payload.cookies, auth.payload.account, xuexitongBases(env).schedule);
    if (!result.ok) return json({ ok: false, message: result.message }, result.expired ? 401 : 502, cors);
    const imported = await persistImport(request, env, result, typeof body.value.feedToken === "string" ? body.value.feedToken : "");
    if (!imported.ok) return json({ ok: false, message: imported.message }, imported.status, cors);
    const token = await sealSession({
      v: 1,
      kind: "xuexitong",
      account: auth.payload.account,
      cookies: result.cookies,
      exp: auth.payload.exp,
    }, sessionSecret(env));
    return json({ ok: true, token, account: auth.payload.account, ...imported.body }, 200, cors);
  }
  const body = await readJson(request, 8192);
  if (body.error) return json({ ok: false, message: body.error }, 400, cors);
  const result = await fetchScheduleWithCookies(env.fetch || fetch, {
    base: academicBase(env),
    cookies: auth.payload.cookies,
    account: auth.payload.account,
    xnm: body.value.xnm,
    term: body.value.term,
  });
  if (!result.ok) {
    const status = result.message.includes("失效") ? 401 : 502;
    return json({ ok: false, message: result.message }, status, cors);
  }
  const imported = await persistImport(
    request,
    env,
    { ...result, account: auth.payload.account },
    typeof body.value.feedToken === "string" ? body.value.feedToken : "",
  );
  if (!imported.ok) return json({ ok: false, message: imported.message }, imported.status, cors);
  const secret = sessionSecret(env);
  const token = await sealSession({
    v: 1,
    account: auth.payload.account,
    cookies: result.cookies,
    exp: auth.payload.exp,
  }, secret);
  return json({ ok: true, token, account: auth.payload.account, ...imported.body }, 200, cors);
}

async function handleCalendar(request, env, token, cors) {
  if (!CALENDAR_TOKEN_RE.test(token)) return json({ ok: false, message: "订阅链接无效" }, 404, cors);
  const store = resolveStore(env);
  if (!store) return json({ ok: false, message: "课表存储尚未配置" }, 503, cors);
  const record = await readFeed(store, token);
  if (!record?.schedule) return json({ ok: false, message: "找不到这份课表订阅" }, 404, cors);
  const ics = await buildIcs(record.schedule, { updatedAt: record.updatedAt });
  const download = new URL(request.url).searchParams.get("download") === "1";
  const encodedName = encodeURIComponent("泥石课表.ics");
  return new Response(ics, {
    status: 200,
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": download
        ? `attachment; filename="nishi.ics"; filename*=UTF-8''${encodedName}`
        : "inline; filename=\"nishi.ics\"",
      "Cache-Control": "public, max-age=1800",
      ETag: `"${record.updatedAt}"`,
      ...securityHeaders(),
      "Cache-Control": "public, max-age=1800",
      ...cors,
    },
  });
}

async function handleService(request, env, cors) {
  const body = await readJson(request, 20000);
  if (body.error) return json({ ok: false, message: body.error }, 400, cors);
  const { area, action } = body.value;
  try {
    if (area === "electricity") return json(await fetchElectricity(String(body.value.account || "").trim()), 200, cors);
    if (area === "water") return json(await waterAction(action, body.value), 200, cors);
    if (area === "wash") return json(await washAction(action, body.value), 200, cors);
    return json({ ok: false, message: "没有这个校园服务" }, 404, cors);
  } catch (error) {
    return json({ ok: false, message: error?.message || "校园服务暂时不可用" }, 502, cors);
  }
}

function xuexitongBases(env) {
  return {
    passport: env.XUEXITONG_PASSPORT || undefined,
    schedule: env.XUEXITONG_SCHEDULE || undefined,
  };
}

async function handleCampus(request, env, cors) {
  const auth = await requireSession(request, env);
  if (auth.error) return auth.error;
  if (auth.payload.kind === "xuexitong") {
    return json({ ok: false, message: "成绩和考试在教务系统。当前用学习通登录，只能导入课表。" }, 400, cors);
  }
  const body = await readJson(request, 8192);
  if (body.error) return json({ ok: false, message: body.error }, 400, cors);
  const result = await fetchCampus(env.fetch || fetch, {
    base: academicBase(env),
    cookies: auth.payload.cookies,
    kind: body.value.kind,
    xnm: body.value.xnm,
    term: body.value.term,
  });
  return json(result, result.ok ? 200 : 502, cors);
}

async function handleHealth(env, cors) {
  const store = resolveStore(env);
  let host = "";
  try {
    host = new URL(academicBase(env)).host;
  } catch {
    host = "";
  }
  return json({
    ok: true,
    store: store?.kind || "missing",
    secret: Boolean(sessionSecret(env)),
    academicHost: host,
  }, 200, cors);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const cors = corsHeaders(request, env);
    if (request.method === "OPTIONS" && (url.pathname.startsWith("/api/") || url.pathname.startsWith("/calendar/"))) {
      return new Response(null, { status: 204, headers: cors });
    }
    try {
      if (url.pathname === "/api/health" && request.method === "GET") return handleHealth(env, cors);
      if (url.pathname === "/api/login" && request.method === "POST") return handleXuexitongLogin(request, env, cors);
      if (url.pathname === "/api/jw/login" && request.method === "POST") return handleLogin(request, env, cors);
      if (url.pathname === "/api/import" && request.method === "POST") return handleImport(request, env, cors);
      if (url.pathname === "/api/campus" && request.method === "POST") return handleCampus(request, env, cors);
      if (url.pathname === "/api/service" && request.method === "POST") return handleService(request, env, cors);
      const calendar = /^\/calendar\/([A-Za-z0-9_-]+)\.ics$/.exec(url.pathname);
      if (calendar && request.method === "GET") return handleCalendar(request, env, calendar[1], cors);
      if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/calendar/")) {
        return json({ ok: false, message: "没有这个接口" }, 404, cors);
      }
      if (env.ASSETS) return env.ASSETS.fetch(request);
      return new Response("泥石网页需要由静态资源或开发服务器提供页面", {
        status: 404,
        headers: { "Content-Type": "text/plain; charset=utf-8" },
      });
    } catch (error) {
      return json({ ok: false, message: "服务暂时不可用，请稍后重试" }, 500, cors);
    }
  },
};
