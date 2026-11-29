/**
 * 郑州师范学院教务直连。协议与 Android `GradeRepository.loginAndFetch` 相同：
 * login_slogin →（mmsfjm 不是 "0" 时）login_getPublicKey → login_slogin，
 * 再请求 kbcx/xskbcx_cxXsKb.html 与 cjcx/cjcx_cxXsgrcj.html。
 * 上游地址只来自服务端配置，不接受浏览器传入的任意 URL。
 */
import { CookieJar } from "./cookies.js";
import { encryptPassword } from "./rsa.js";
import { parseGrades, parseSchedule } from "./parse.js";
import { autoTerm, xqmOf } from "../../pwa/lib/term.js";

const USER_AGENT = "okhttp/4.12.0";
const DEFAULT_BASE = "https://jwgl.zznu.edu.cn/jwglxt/";

export function academicBase(env) {
  const configured = env?.ACADEMIC_BASE || DEFAULT_BASE;
  return configured.endsWith("/") ? configured : `${configured}/`;
}

function endpoint(base, path) {
  if (/^[a-z][a-z0-9+.-]*:/i.test(path) || path.startsWith("//")) {
    throw new Error("拒绝访问教务以外的地址");
  }
  const root = new URL(base);
  const url = new URL(path.replace(/^\/+/, ""), root);
  if (url.origin !== root.origin || !url.pathname.startsWith(root.pathname)) {
    throw new Error("拒绝访问教务以外的地址");
  }
  return url.toString();
}

export function inputValue(html, name) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const tag = new RegExp(`<input[^>]*name=["']${escaped}["'][^>]*>`, "i").exec(html)?.[0];
  if (!tag) return null;
  const value = /value\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(tag);
  if (!value) return null;
  const captured = value.slice(1).find((part) => part != null && part !== "");
  return captured ?? "";
}

function tipText(html) {
  const match = /<p[^>]*id=["']tips["'][^>]*>(.*?)<\/p>/is.exec(html);
  if (!match) return "";
  return match[1].replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim().slice(0, 80);
}

async function exchange(fetchImpl, jar, url, { method = "GET", headers = {}, body } = {}) {
  let current = url;
  let currentMethod = method;
  let currentBody = body;
  for (let hop = 0; hop < 8; hop += 1) {
    const cookie = jar.headerFor(current);
    const response = await fetchImpl(current, {
      method: currentMethod,
      redirect: "manual",
      headers: {
        "User-Agent": USER_AGENT,
        ...(cookie ? { Cookie: cookie } : {}),
        ...headers,
      },
      body: currentMethod === "GET" || currentMethod === "HEAD" ? undefined : currentBody,
      signal: AbortSignal.timeout(20000),
    });
    jar.absorb(response, current);
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get("location");
      if (!location) break;
      const next = new URL(location, current).toString();
      if (response.status === 303 || (response.status === 302 && currentMethod === "POST")) {
        currentMethod = "GET";
        currentBody = undefined;
      }
      current = next;
      continue;
    }
    const text = await response.text();
    if (text.length > 2_000_000) throw new Error("教务返回内容异常");
    return { status: response.status, url: current, text };
  }
  throw new Error("教务登录重定向过多");
}

function formBody(fields) {
  const params = new URLSearchParams();
  for (const [key, value] of fields) params.append(key, value);
  return params.toString();
}

function loginFailure(tip) {
  if (tip.includes("用户名或密码")) return "用户名或密码不正确";
  if (tip.includes("验证码")) return "需要验证码，请稍后重试或改用 Android 版网页登录导入";
  if (tip) return tip;
  return "教务登录失败，请检查账号密码";
}

function resolveTerm(xnm, term) {
  if (xnm == null && term == null) return autoTerm();
  const chosen = { xnm: Number(xnm), term: Number(term) };
  if (![1, 2].includes(chosen.term) || !Number.isInteger(chosen.xnm) || chosen.xnm < 2000 || chosen.xnm > 2100) {
    return { error: "学期参数不正确" };
  }
  return chosen;
}

function scheduleHeaders(root) {
  return {
    Referer: endpoint(root, "kbcx/xskbcx_cxXskbcxIndex.html?gnmkdm=N2151"),
    "X-Requested-With": "XMLHttpRequest",
    "Content-Type": "application/x-www-form-urlencoded",
  };
}

function readSchedule(text, chosen, xqm) {
  if (text.includes("login_slogin") || text.includes("用户登录")) return { expired: true };
  let scheduleJson = null;
  try {
    scheduleJson = JSON.parse(text);
  } catch {
    scheduleJson = null;
  }
  const schedule = scheduleJson ? parseSchedule({ xnm: chosen.xnm, xqm, data: scheduleJson }) : null;
  return { expired: false, schedule };
}

async function loadTerm(fetchImpl, jar, root, chosen) {
  const xqm = xqmOf(chosen.term);
  // GradeRepository.loginAndFetch：kbcx/xskbcx_cxXsKb.html
  const direct = await exchange(fetchImpl, jar, endpoint(root, "kbcx/xskbcx_cxXsKb.html?gnmkdm=N2151"), {
    method: "POST",
    headers: scheduleHeaders(root),
    body: formBody([
      ["xnm", String(chosen.xnm)],
      ["xqm", xqm],
    ]),
  });
  let parsed = readSchedule(direct.text, chosen, xqm);
  if (parsed.expired) return { ok: false, message: "教务会话已失效，请重新登录" };
  // 网页导入 ScheduleWebImportActivity：kbcx/xskbcx_cxXsgrkb.html
  if (!parsed.schedule) {
    const personal = await exchange(fetchImpl, jar, endpoint(root, "kbcx/xskbcx_cxXsgrkb.html?gnmkdm=N2151"), {
      method: "POST",
      headers: scheduleHeaders(root),
      body: formBody([
        ["xnm", String(chosen.xnm)],
        ["xqm", xqm],
        ["kzlx", "ck"],
        ["xsdm", ""],
        ["kclbdm", ""],
        ["kclxdm", ""],
      ]),
    });
    parsed = readSchedule(personal.text, chosen, xqm);
    if (parsed.expired) return { ok: false, message: "教务会话已失效，请重新登录" };
  }
  const schedule = parsed.schedule;
  if (!schedule) return { ok: false, message: "没有读取到课表，请稍后重试" };

  const gradePage = await exchange(fetchImpl, jar, endpoint(root, "cjcx/cjcx_cxXsgrcj.html?doType=query&gnmkdm=N305005"), {
    method: "POST",
    headers: {
      Referer: endpoint(root, "cjcx/cjcx_cxXsgrcj.html?gnmkdm=N305005"),
      "X-Requested-With": "XMLHttpRequest",
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: formBody([
      ["xnm", String(chosen.xnm)],
      ["xqm", xqm],
      ["_search", "false"],
      ["nd", String(Date.now())],
      ["queryModel.showCount", "100"],
      ["queryModel.currentPage", "1"],
      ["queryModel.sortName", ""],
      ["queryModel.sortOrder", "asc"],
      ["time", "0"],
    ]),
  });
  let grades = null;
  if (!gradePage.text.includes("login_slogin") && !gradePage.text.includes("用户登录")) {
    try {
      grades = parseGrades({ xnm: chosen.xnm, xqm, data: JSON.parse(gradePage.text) });
    } catch {
      grades = null;
    }
  }
  return { ok: true, schedule, grades };
}

export async function fetchScheduleWithCookies(fetchImpl, {
  base = DEFAULT_BASE,
  cookies,
  account,
  xnm,
  term,
} = {}) {
  const chosen = resolveTerm(xnm, term);
  if (chosen.error) return { ok: false, message: chosen.error };
  const jar = CookieJar.fromJSON(cookies);
  const root = base.endsWith("/") ? base : `${base}/`;
  try {
    const loaded = await loadTerm(fetchImpl, jar, root, chosen);
    if (!loaded.ok) return loaded;
    return { ...loaded, account, cookies: jar.toJSON() };
  } catch (error) {
    const message = error?.name === "TimeoutError" ? "连接教务系统超时，请稍后重试" : (error?.message || "读取课表失败");
    if (/fetch failed|network|ECONNREFUSED|ENOTFOUND/i.test(message)) {
      return { ok: false, message: "无法连接教务系统，请稍后重试" };
    }
    return { ok: false, message };
  }
}

export async function loginAndImport(fetchImpl, {
  account,
  password,
  base = DEFAULT_BASE,
  xnm,
  term,
} = {}) {
  const trimmed = String(account || "").trim();
  if (!trimmed || !password) return { ok: false, message: "请输入学号和密码" };
  const chosen = resolveTerm(xnm, term);
  if (chosen.error) return { ok: false, message: chosen.error };
  const jar = new CookieJar();
  const root = base.endsWith("/") ? base : `${base}/`;
  try {
    const loginPage = await exchange(fetchImpl, jar, endpoint(root, "xtgl/login_slogin.html"));
    const csrf = inputValue(loginPage.text, "csrftoken");
    if (csrf == null) return { ok: false, message: "教务登录页缺少 csrftoken" };
    const mmsfjm = inputValue(loginPage.text, "mmsfjm");
    let encrypted = password;
    if (mmsfjm !== "0") {
      const keyPage = await exchange(fetchImpl, jar, endpoint(root, "xtgl/login_getPublicKey.html"));
      let key;
      try {
        key = JSON.parse(keyPage.text);
      } catch {
        return { ok: false, message: "获取教务公钥失败" };
      }
      if (!key?.modulus || !key?.exponent) return { ok: false, message: "获取教务公钥失败" };
      encrypted = encryptPassword(password, key.modulus, key.exponent);
    }
    const fields = [
      ["csrftoken", csrf],
      ["language", "zh_CN"],
      ["ydType", ""],
      ["yhm", trimmed],
      ["mm", encrypted],
    ];
    if (mmsfjm) fields.push(["mmsfjm", mmsfjm]);
    const login = await exchange(fetchImpl, jar, endpoint(root, "xtgl/login_slogin.html"), {
      method: "POST",
      headers: {
        Referer: endpoint(root, "xtgl/login_slogin.html"),
        "X-Requested-With": "XMLHttpRequest",
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: formBody(fields),
    });
    const tip = tipText(login.text);
    const explicitError = tip.includes("用户名或密码") || tip.includes("验证码") || tip.includes("密码");
    if (explicitError) return { ok: false, message: loginFailure(tip) };
    const stillLogin = login.text.includes("login_slogin")
      && login.text.includes("csrftoken")
      && !login.text.includes("index_initMenu")
      && !login.url.includes("index_initMenu");
    if (stillLogin) {
      return { ok: false, message: tip || "教务登录失败：登录页没有返回有效会话，请检查账号密码或学校登录方式" };
    }

    const loaded = await loadTerm(fetchImpl, jar, root, chosen);
    if (!loaded.ok) return loaded;
    return {
      ok: true,
      account: trimmed,
      cookies: jar.toJSON(),
      schedule: loaded.schedule,
      grades: loaded.grades,
    };
  } catch (error) {
    const message = error?.name === "TimeoutError" ? "连接教务系统超时，请稍后重试" : (error?.message || "登录或读取课表失败");
    if (/fetch failed|network|ECONNREFUSED|ENOTFOUND/i.test(message)) {
      return { ok: false, message: "无法连接教务系统，请稍后重试" };
    }
    return { ok: false, message };
  }
}

const QUERY_TAIL = () => [
  ["_search", "false"],
  ["nd", String(Date.now())],
  ["queryModel.showCount", "100"],
  ["queryModel.currentPage", "1"],
  ["queryModel.sortName", ""],
  ["queryModel.sortOrder", "asc"],
  ["time", "0"],
];

/** 教务工具。路径和表单与 GradeRepository 里同名函数一致。 */
export async function fetchCampus(fetchImpl, { base = DEFAULT_BASE, cookies, kind, xnm, term } = {}) {
  const chosen = (xnm == null && term == null) ? autoTerm() : resolveTerm(xnm, term);
  if (chosen.error) return { ok: false, message: chosen.error };
  const xqm = chosen.term === 1 ? "3" : "12";
  const jar = CookieJar.fromJSON(cookies);
  const root = base.endsWith("/") ? base : `${base}/`;
  const headers = {
    Referer: endpoint(root, "xtgl/index_initMenu.html"),
    "X-Requested-With": "XMLHttpRequest",
    "Content-Type": "application/x-www-form-urlencoded",
  };
  try {
    if (kind === "overview") {
      const page = await exchange(fetchImpl, jar, endpoint(root, "xsxy/xsxyqk_cxXsxyqkIndex.html?gnmkdm=N105515&layout=default"), { headers });
      if (page.text.includes("login_slogin") || page.text.includes("用户登录")) {
        return { ok: false, message: "教务会话已失效，请重新登录" };
      }
      const text = page.text.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ");
      const pick = (pattern) => pattern.exec(text)?.[1] || "";
      return {
        ok: true,
        overview: {
          gpa: pick(/(?:GPA|平均学分绩点)[^0-9]{0,20}(\d+(?:\.\d+)?)/),
          requiredCredits: pick(/要求学分[^0-9]{0,10}(\d+(?:\.\d+)?)/),
          earnedCredits: pick(/获得学分[^0-9]{0,10}(\d+(?:\.\d+)?)/),
          passedCourses: pick(/通过\s*(\d+)\s*门/),
          failedCourses: pick(/未通过\s*(\d+)\s*门/),
        },
      };
    }
    const spec = {
      exams: ["kwgl/kscx_cxXsksxxIndex.html?doType=query&gnmkdm=N358105", [["xnm", String(chosen.xnm)], ["xqm", xqm], ...QUERY_TAIL()]],
      notices: ["xtgl/index_cxDbsy.html?doType=query", [
        ["sfyy", "0"], ["flag", "1"], ["_search", "false"], ["nd", String(Date.now())],
        ["queryModel.showCount", "1000"], ["queryModel.currentPage", "1"],
        ["queryModel.sortName", "cjsj"], ["queryModel.sortOrder", "desc"], ["time", "0"],
      ]],
      selected: ["xsxk/zzxkyzb_cxZzxkYzbChoosedDisplay.html?gnmkdm=N253512", [["xkxnm", String(chosen.xnm)], ["xkxqm", xqm]]],
    }[kind];
    if (!spec) return { ok: false, message: "没有这个教务功能" };
    const page = await exchange(fetchImpl, jar, endpoint(root, spec[0]), {
      method: "POST",
      headers,
      body: formBody(spec[1]),
    });
    if (page.text.includes("login_slogin") || page.text.includes("用户登录")) {
      return { ok: false, message: "教务会话已失效，请重新登录" };
    }
    const data = JSON.parse(page.text);
    if (kind === "exams") {
      return { ok: true, exams: (data.items || []).map((item) => ({
        title: item.kcmc || "", time: item.kssj || "", place: item.cdmc || "",
        seat: item.zwh || "", teacher: item.jsxx || "", examName: item.ksmc || "", credit: item.xf || "",
      })) };
    }
    if (kind === "notices") {
      return { ok: true, notices: (data.items || []).map((item) => {
        const raw = String(item.xxnr || "");
        const parts = raw.split(":");
        return {
          title: item.xxbt || item.bt || "",
          type: parts.length > 1 ? parts[0] : "",
          content: parts.length > 1 ? parts.slice(1).join(":") : raw,
          time: item.cjsj || "",
        };
      }) };
    }
    const rows = Array.isArray(data) ? data : [];
    return { ok: true, courses: rows.map((item) => ({
      title: item.kcmc || "", teacher: item.jsxx || "", credit: item.xf || "",
      category: item.kklxmc || "", place: item.jxdd || "", time: item.sksj || "",
    })) };
  } catch (error) {
    return { ok: false, message: error?.message || "读取失败" };
  }
}
