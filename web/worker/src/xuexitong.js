/**
 * 学习通课表，与 XuexitongApi / XuexitongRepository.fetchTimetable 一致。
 * 登录：passport2.chaoxing.com/fanyalogin（AES-128-CBC）。
 * 课表：kb.chaoxing.com/pc/curriculum/getMyLessons，按周拉取后合并。
 */
import { CookieJar } from "./cookies.js";
import { termLabel } from "../../pwa/lib/term.js";
import { zonedYmd, formatIso } from "../../pwa/lib/term.js";

const USER_AGENT = "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/118.0.0.0 Mobile Safari/537.36";
const AES_KEY = "u2oh6Vu^HWe4_AES";
const DEFAULT_PASSPORT = "https://passport2.chaoxing.com";
const DEFAULT_SCHEDULE = "https://kb.chaoxing.com";

export async function encryptLoginField(text) {
  const raw = new TextEncoder().encode(AES_KEY);
  const key = await crypto.subtle.importKey("raw", raw, "AES-CBC", false, ["encrypt"]);
  const cipher = await crypto.subtle.encrypt({ name: "AES-CBC", iv: raw }, key, new TextEncoder().encode(text));
  let binary = "";
  for (const byte of new Uint8Array(cipher)) binary += String.fromCharCode(byte);
  return btoa(binary);
}

async function exchange(jar, url, { method = "GET", headers = {}, body } = {}) {
  let current = url;
  let currentMethod = method;
  let currentBody = body;
  for (let hop = 0; hop < 8; hop += 1) {
    const cookie = jar.headerFor(current);
    const response = await fetch(current, {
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
      if (response.status === 303 || (response.status === 302 && currentMethod === "POST")) {
        currentMethod = "GET";
        currentBody = undefined;
      }
      current = new URL(location, current).toString();
      continue;
    }
    const text = await response.text();
    return { status: response.status, url: current, text };
  }
  throw new Error("学习通重定向过多");
}

function clean(value) {
  const text = value == null ? "" : String(value).trim();
  return text === "null" ? "" : text;
}

function intValue(item, key) {
  const value = item?.[key];
  if (typeof value === "number") return Math.trunc(value);
  const parsed = Number.parseInt(String(value ?? "").trim(), 10);
  return Number.isFinite(parsed) ? parsed : 0;
}

function longValue(item, key) {
  const value = item?.[key];
  if (typeof value === "number") return Math.trunc(value);
  const parsed = Number.parseInt(String(value ?? "").trim(), 10);
  return Number.isFinite(parsed) ? parsed : 0;
}

function parseWeeks(raw) {
  if (!raw) return [];
  const out = new Set();
  for (const part of String(raw).split(/[,，;；]/)) {
    const text = part.trim();
    const range = /^(\d+)\s*-\s*(\d+)$/.exec(text);
    if (range) {
      const start = Number(range[1]);
      const end = Number(range[2]);
      if (start <= end) for (let week = start; week <= end; week += 1) out.add(week);
    } else {
      for (const match of text.matchAll(/\d+/g)) out.add(Number(match[0]));
    }
  }
  return [...out].filter((week) => week > 0);
}

function compressWeeks(weeks) {
  const values = [...new Set(weeks.filter((week) => week > 0))].sort((a, b) => a - b);
  if (!values.length) return "";
  const parts = [];
  let start = values[0];
  let previous = start;
  for (const value of values.slice(1)) {
    if (value === previous + 1) {
      previous = value;
      continue;
    }
    parts.push(start === previous ? `${start}` : `${start}-${previous}`);
    start = value;
    previous = value;
  }
  parts.push(start === previous ? `${start}` : `${start}-${previous}`);
  return parts.join(",");
}

function parseSectionTimes(curriculum) {
  const array = curriculum.lessonTimeConfigArray;
  if (!Array.isArray(array)) return [];
  const pattern = /(\d{1,2}):(\d{2})\s*[-–]\s*(\d{1,2}):(\d{2})/;
  const periods = [];
  array.forEach((item, index) => {
    const match = pattern.exec(String(item));
    if (!match) return;
    periods.push({
      period: index + 1,
      start: `${match[1].padStart(2, "0")}:${match[2]}`,
      end: `${match[3].padStart(2, "0")}:${match[4]}`,
    });
  });
  return periods;
}

function parseLesson(item, fallbackWeek) {
  const begin = intValue(item, "beginNumber") > 0 ? intValue(item, "beginNumber") : 1;
  const length = intValue(item, "length") > 0 ? intValue(item, "length") : 1;
  let weeks = parseWeeks(clean(item.weeks));
  if (!weeks.length && fallbackWeek) weeks = [fallbackWeek];
  const day = intValue(item, "dayOfWeek");
  return {
    lessonId: clean(item.lessonId) || clean(item.id),
    name: clean(item.name) || clean(item.courseName),
    location: clean(item.location),
    teacher: clean(item.teacherName),
    dayOfWeek: day >= 1 && day <= 7 ? day : 1,
    beginNumber: begin,
    length,
    weeks,
  };
}

export function parseScheduleBody(text, requestedWeek) {
  if (text.trimStart().startsWith("<")) {
    const error = new Error("学习通登录已失效，请重新登录");
    error.expired = true;
    throw error;
  }
  const json = JSON.parse(text);
  if (json.result !== 1) {
    const message = clean(json.msg) || "学习通课表接口返回失败";
    const error = new Error(message.includes("登录") || message.includes("失效") || message.includes("未授权")
      ? "学习通登录已失效，请重新登录"
      : message);
    error.expired = message.includes("登录") || message.includes("失效") || message.includes("未授权");
    throw error;
  }
  const data = json.data || {};
  const curriculum = data.curriculum || {};
  const lessonArray = Array.isArray(data.lessonArray) ? data.lessonArray : [];
  const lessons = lessonArray.map((item) => parseLesson(item, requestedWeek)).filter((lesson) => lesson.name);
  return {
    schoolYear: clean(curriculum.schoolYear),
    semester: clean(curriculum.semester),
    userName: clean(curriculum.userName),
    className: clean(curriculum.className) || clean(curriculum.class_name),
    firstWeekDate: longValue(curriculum, "firstWeekDate") || longValue(curriculum, "firstWeekDateReal"),
    currentWeek: intValue(curriculum, "realCurrentWeek") || intValue(curriculum, "currentWeek"),
    maxWeek: intValue(curriculum, "maxWeek") || 20,
    sectionTimes: parseSectionTimes(curriculum),
    lessons,
  };
}

async function fetchSchedule(jar, week, base = DEFAULT_SCHEDULE) {
  const body = new URLSearchParams();
  if (week != null) body.set("week", String(week));
  const page = await exchange(jar, `${base}/pc/curriculum/getMyLessons`, {
    method: "POST",
    headers: {
      Referer: "https://kb.chaoxing.com/pc/curriculum/index",
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: body.toString(),
  });
  if (page.url.includes("passport")) {
    const error = new Error("学习通登录已失效，请重新登录");
    error.expired = true;
    throw error;
  }
  if (page.status >= 400) throw new Error(`学习通课表服务暂时不可用（${page.status}）`);
  return parseScheduleBody(page.text, week ?? null);
}

export async function fetchTimetable(jar, base = DEFAULT_SCHEDULE) {
  const first = await fetchSchedule(jar, null, base);
  const maxWeek = Math.min(30, Math.max(1, first.maxWeek || 20));
  const merged = new Map();
  let emptyStreak = 0;
  for (let week = 1; week <= maxWeek; week += 1) {
    const page = week === first.currentWeek ? first : await fetchSchedule(jar, week, base);
    if (!page.lessons.length) {
      emptyStreak += 1;
      if (emptyStreak >= 4) break;
      continue;
    }
    emptyStreak = 0;
    for (const lesson of page.lessons) {
      const key = [lesson.lessonId, lesson.name, lesson.dayOfWeek, lesson.beginNumber, lesson.length, lesson.location, lesson.teacher].join("|");
      const previous = merged.get(key);
      const weeks = new Set([...(previous?.weeks || []), ...lesson.weeks, week]);
      merged.set(key, { ...(previous || lesson), weeks: [...weeks].filter((item) => item > 0).sort((a, b) => a - b) });
    }
  }
  return { ...first, lessons: [...merged.values()] };
}

function termOf(timetable) {
  const year = Number((/(\d{4})/.exec(timetable.schoolYear) || [])[1]) || new Date().getFullYear();
  const semester = Number((/\d+/.exec(timetable.semester) || [])[0]);
  return { xnm: year, term: semester >= 1 && semester <= 3 ? semester : 1 };
}

export function toSchedule(timetable, account) {
  const term = termOf(timetable);
  const courses = timetable.lessons.flatMap((lesson) => {
    const weeks = (lesson.weeks || []).filter((week) => week > 0).sort((a, b) => a - b);
    if (!lesson.name || lesson.dayOfWeek < 1 || lesson.dayOfWeek > 7 || lesson.beginNumber < 1 || !weeks.length) return [];
    const end = Math.max(lesson.beginNumber, lesson.beginNumber + lesson.length - 1);
    return [{
      name: lesson.name,
      place: lesson.location,
      teacher: lesson.teacher,
      campus: "",
      dayOfWeek: lesson.dayOfWeek,
      startPeriod: lesson.beginNumber,
      endPeriod: end,
      weeks,
      weeksText: compressWeeks(weeks),
      className: timetable.className,
    }];
  });
  let termStart = "";
  if (timetable.firstWeekDate > 0) termStart = formatIso(zonedYmd("Asia/Shanghai", new Date(timetable.firstWeekDate)));
  return {
    xnm: term.xnm,
    term: term.term,
    termLabel: termLabel(term.xnm, term.term),
    termStart,
    week: timetable.currentWeek || 1,
    fetchedAt: Date.now(),
    student: { name: timetable.userName, studentId: account, className: timetable.className },
    courses,
    periods: timetable.sectionTimes,
  };
}

export async function loginXuexitong(account, password, bases = {}) {
  const name = String(account || "").trim();
  if (!name || !password) return { ok: false, message: "请输入学习通账号和密码" };
  const passport = bases.passport || DEFAULT_PASSPORT;
  const scheduleBase = bases.schedule || DEFAULT_SCHEDULE;
  const jar = new CookieJar();
  const body = new URLSearchParams({
    fid: "-1",
    uname: await encryptLoginField(name),
    password: await encryptLoginField(password),
    refer: "https%3A%2F%2Fi.chaoxing.com",
    t: "true",
    forbidotherlogin: "0",
    validate: "",
    doubleFactorLogin: "0",
    independentId: "0",
  });
  try {
    const page = await exchange(jar, `${passport}/fanyalogin`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
    });
    if (page.text.trimStart().startsWith("<")) {
      return { ok: false, message: "学习通触发了安全验证，请稍后重试或先在官方 App 登录一次" };
    }
    const json = JSON.parse(page.text);
    if (!json.status) return { ok: false, message: clean(json.msg2) || "账号或密码错误" };
    const timetable = await fetchTimetable(jar, scheduleBase);
    const schedule = toSchedule(timetable, name);
    if (!schedule.courses.length) return { ok: false, message: "学习通当前学期没有可导入的课程" };
    return { ok: true, account: name, cookies: jar.toJSON(), schedule };
  } catch (error) {
    return { ok: false, message: error?.expired ? "学习通登录已失效，请重新登录" : (error?.message || "学习通课表导入失败") };
  }
}

export async function importXuexitong(cookies, account, scheduleBase = DEFAULT_SCHEDULE) {
  const jar = CookieJar.fromJSON(cookies);
  try {
    const schedule = toSchedule(await fetchTimetable(jar, scheduleBase), account);
    if (!schedule.courses.length) return { ok: false, message: "学习通当前学期没有可导入的课程" };
    return { ok: true, account, cookies: jar.toJSON(), schedule };
  } catch (error) {
    return { ok: false, message: error?.message || "学习通课表导入失败", expired: Boolean(error?.expired) };
  }
}
