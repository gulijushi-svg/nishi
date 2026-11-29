import { addDays, formatIso, formatMonthDay, parseIso, weekOf, weekStart } from "./lib/term.js";

const KEY = "nishi.web.v1";
const HUES = [0, 25, 50, 85, 130, 165, 195, 225, 265, 300, 330, 355];
const DAY = ["一", "二", "三", "四", "五", "六", "日"];

const app = document.querySelector("#app");
const state = load();

function load() {
  try {
    return {
      tab: "schedule",
      week: null,
      showWeekend: true,
      hint: true,
      busy: false,
      error: "",
      notice: "",
      offline: !navigator.onLine,
      course: null,
      ...JSON.parse(localStorage.getItem(KEY) || "{}"),
    };
  } catch {
    return { tab: "schedule", showWeekend: true, hint: true, error: "" };
  }
}

function save() {
  const { session, account, schedule, grades, gradesMessage, calendar, showWeekend, hint, tab } = state;
  localStorage.setItem(KEY, JSON.stringify({ session, account, schedule, grades, gradesMessage, calendar, showWeekend, hint, tab }));
}

function apiBase() {
  return String(window.NISHI_API_BASE || "").replace(/\/$/, "");
}

function apiUrl(path) {
  const base = apiBase();
  if (base) return base + path;
  return new URL(path.replace(/^\//, ""), document.baseURI).toString();
}

async function api(path, { method = "GET", body, auth = true } = {}) {
  const headers = { Accept: "application/json" };
  if (body) headers["Content-Type"] = "application/json";
  if (auth && state.session) headers.Authorization = `Bearer ${state.session}`;
  let response;
  try {
    response = await fetch(apiUrl(path), { method, headers, body: body ? JSON.stringify(body) : undefined });
  } catch {
    throw new Error("无法连接泥石服务，请检查网络或部署地址");
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.ok === false) {
    const error = new Error(data.message || "请求失败");
    error.status = response.status;
    throw error;
  }
  return data;
}

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[char]));
}

function shanghaiToday() {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(new Date());
  const pick = (type) => Number(parts.find((part) => part.type === type)?.value);
  return { y: pick("year"), m: pick("month"), d: pick("day") };
}

function installed() {
  return window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;
}

function ios() {
  return /iPhone|iPad|iPod/.test(navigator.userAgent);
}

function applyResult(data) {
  state.schedule = data.schedule;
  state.grades = data.grades;
  state.gradesMessage = data.gradesMessage || "";
  state.calendar = data.calendar;
  state.account = data.account || state.account;
  if (data.token) state.session = data.token;
  state.week = data.schedule?.week || 1;
  state.terms = data.terms || state.terms;
  state.error = "";
  state.notice = data.gradesMessage && data.schedule ? "课表已导入。成绩暂未公布。" : "课表已导入。";
  save();
}

function pagesWithoutApi() {
  return !apiBase() && location.hostname === "nishiapp.app";
}

async function login(form) {
  if (pagesWithoutApi()) {
    state.error = "nishiapp.app 目前只托管页面。登录教务还要把 Cloudflare Worker 的 https 地址填进 config.js 的 NISHI_API_BASE。";
    render();
    return;
  }
  const account = new FormData(form).get("account");
  const password = new FormData(form).get("password");
  state.busy = true;
  state.error = "";
  render();
  try {
    const data = await api("/api/login", {
      method: "POST",
      auth: false,
      body: { account, password, feedToken: state.calendar?.token || "" },
    });
    applyResult(data);
    state.forceLogin = false;
    state.tab = "schedule";
  } catch (error) {
    state.error = error.message;
  } finally {
    state.busy = false;
    render();
  }
}

async function sync(selected) {
  if (!state.session) {
    state.forceLogin = true;
    save();
    render();
    return;
  }
  const selectedTerm = selected
    || document.querySelector("#term")?.value
    || (state.schedule ? `${state.schedule.xnm}:${state.schedule.term}` : "");
  state.busy = true;
  state.error = "";
  render();
  try {
    const [xnm, term] = selectedTerm.split(":");
    const data = await api("/api/import", {
      method: "POST",
      body: {
        xnm: xnm ? Number(xnm) : undefined,
        term: term ? Number(term) : undefined,
        feedToken: state.calendar?.token || "",
      },
    });
    applyResult(data);
  } catch (error) {
    state.error = error.status === 401 ? "登录已失效，请重新登录" : error.message;
    if (error.status === 401) {
      state.session = "";
      state.forceLogin = true;
    }
  } finally {
    state.busy = false;
    save();
    render();
  }
}

function colors() {
  const names = [...new Set((state.schedule?.courses || []).map((course) => course.name))].sort();
  return new Map(names.map((name, index) => {
    const hue = HUES[index % HUES.length];
    return [name, { bg: `hsl(${hue} 68% 90%)`, ink: `hsl(${hue} 52% 32%)` }];
  }));
}

function render() {
  app.innerHTML = state.schedule && !state.forceLogin ? shell() : loginScreen();
}

function hint() {
  if (!state.hint || installed()) return "";
  const text = ios()
    ? "用 Safari 打开本页，点底部分享按钮，选择「添加到主屏幕」，即可像 App 一样使用。"
    : "浏览器菜单里可以选择「安装应用」或「添加到主屏幕」。";
  return `<div class="banner"><span>${text}</span><button type="button" data-action="dismiss-hint">知道了</button></div>`;
}

function loginScreen() {
  return `<main class="login">${hint()}
    <section class="card">
      <img class="brand-mark" src="icons/apple-touch-icon.png" alt="">
      <h1>泥石</h1>
      <p class="subtitle">先登录教务，再导入课表</p>
      <form id="login-form">
        <label class="field"><span>学号</span><input name="account" autocomplete="username" inputmode="numeric" required value="${esc(state.account || "")}"></label>
        <label class="field"><span>教务密码</span>
          <span class="password-row">
            <input name="password" type="password" autocomplete="current-password" required>
            <button class="ghost tiny" type="button" data-action="toggle-password">显示</button>
          </span>
        </label>
        <p class="error">${esc(state.error || (pagesWithoutApi() ? "页面在 nishiapp.app。登录教务还需要 Cloudflare 接口地址。" : ""))}</p>
        <button class="primary" type="submit" ${state.busy ? "disabled" : ""}>${state.busy ? "正在登录并导入课表…" : "登录并导入课表"}</button>
      </form>
      <p class="fine">登录地址和 Android 版一样，是郑州师范学院教务 jwgl.zznu.edu.cn。密码只用于这一次登录，不会保存。请使用教务系统密码，连续输错会被学校锁定。</p>
    </section>
  </main>`;
}

function shell() {
  const schedule = state.schedule;
  const today = shanghaiToday();
  const termStart = schedule.termStart;
  const maxWeek = Math.max(schedule.week || 1, ...(schedule.courses || []).flatMap((course) => course.weeks), 1);
  const week = Math.min(Math.max(state.week || schedule.week || weekOf(termStart, today), 1), maxWeek);
  state.week = week;
  const start = weekStart(termStart, week);
  const days = state.showWeekend ? [1, 2, 3, 4, 5, 6, 7] : [1, 2, 3, 4, 5];
  const shown = (schedule.courses || []).filter((course) => course.weeks.includes(week) && days.includes(course.dayOfWeek));
  const rows = Math.max(8, ...shown.map((course) => course.endPeriod), 0);
  const palette = colors();
  const termOptions = (state.terms || [{ xnm: schedule.xnm, term: schedule.term, label: schedule.termLabel }])
    .map((term) => {
      const value = `${term.xnm}:${term.term}`;
      const selected = term.xnm === schedule.xnm && term.term === schedule.term ? " selected" : "";
      return `<option value="${value}"${selected}>${esc(term.label || `${term.xnm}-${term.xnm + 1}学年第${term.term}学期`)}</option>`;
    }).join("");
  return `<main class="screen">
    <header class="top">
      <div class="top-row">
        <img src="icons/icon-192.png" alt="">
        <div class="grow"><h2>泥石</h2><p>${esc(schedule.student?.name || state.account || "已导入课表")}</p></div>
        <button class="ghost tiny" type="button" data-action="${state.session ? "sync" : "relogin"}" ${state.busy ? "disabled" : ""}>${state.busy ? "同步中…" : state.session ? "同步课表" : "重新登录"}</button>
      </div>
      ${state.tab === "schedule" ? `<div class="week-row">
        <button class="icon-btn" type="button" data-action="prev-week" aria-label="上一周">‹</button>
        <strong>第${week}周 · ${formatMonthDay(formatIso(start))}–${formatMonthDay(formatIso(addDays(start, days.length - 1)))}</strong>
        <button class="icon-btn" type="button" data-action="next-week" aria-label="下一周">›</button>
      </div>
      <div class="week-row">
        <select id="term" class="term" aria-label="学期">${termOptions}</select>
        <button class="ghost tiny" type="button" data-action="weekend">${state.showWeekend ? "隐藏周末" : "显示周末"}</button>
      </div>` : ""}
      ${state.error ? `<p class="error">${esc(state.error)}</p>` : ""}
      ${state.offline ? `<p class="offline">当前显示的是保存在这台设备上的课表。</p>` : ""}
    </header>
    ${state.tab === "grades" ? gradesView() : state.tab === "calendar" ? calendarView() : gridView(days, start, today, shown, rows, palette)}
    <nav class="tabbar">
      <button class="tab ${state.tab === "schedule" ? "active" : ""}" type="button" data-action="tab" data-tab="schedule">课表</button>
      <button class="tab ${state.tab === "grades" ? "active" : ""}" type="button" data-action="tab" data-tab="grades">成绩</button>
      <button class="tab ${state.tab === "calendar" ? "active" : ""}" type="button" data-action="tab" data-tab="calendar">日历</button>
    </nav>
    ${state.course ? courseSheet(state.course) : ""}
  </main>`;
}

function gridView(days, start, today, courses, rows, palette) {
  const heads = days.map((day) => {
    const date = addDays(start, day - 1);
    const isToday = formatIso(date) === formatIso(today);
    return `<div class="day-head${isToday ? " today" : ""}"><b>${isToday ? "今" : DAY[day - 1]}</b><span>${date.d}</span></div>`;
  }).join("");
  const columns = days.map((day) => {
    const blocks = courses.filter((course) => course.dayOfWeek === day).map((course, index, list) => {
      const overlap = list.filter((other) => other.startPeriod <= course.endPeriod && course.startPeriod <= other.endPeriod);
      const slot = Math.max(0, overlap.findIndex((other) => other === course));
      const width = 100 / overlap.length;
      const color = palette.get(course.name);
      const top = (course.startPeriod - 1) * 52 + 2;
      const height = (course.endPeriod - course.startPeriod + 1) * 52 - 6;
      return `<button class="block" type="button" data-action="course" data-key="${esc(courseKey(course))}" style="top:${top}px;height:${height}px;left:calc(${slot * width}% + 3px);width:calc(${width}% - 6px);background:${color.bg};color:${color.ink}"><strong>${esc(course.name)}</strong><em>${esc(course.place)}</em></button>`;
    }).join("");
    return `<div class="day-col" style="--rows:${rows}">${blocks}</div>`;
  }).join("");
  const periods = Array.from({ length: rows }, (_, index) => {
    const period = (state.schedule.periods || []).find((item) => item.period === index + 1);
    return `<div class="period">${index + 1}${period ? `<br>${period.start}` : ""}</div>`;
  }).join("");
  return `<div class="grid-scroll"><div class="grid${state.showWeekend ? "" : " hide-weekend"}">
    <div class="corner">${start.m}月</div>${heads}
    <div class="periods">${periods}</div>
    ${columns}
  </div></div>${courses.length ? "" : `<p class="empty">这一周没有课</p>`}`;
}

function courseKey(course) {
  return [course.name, course.dayOfWeek, course.startPeriod, course.endPeriod, course.teacher].join("|");
}

function courseSheet(course) {
  const period = (state.schedule.periods || []).find((item) => item.period === course.startPeriod);
  const end = (state.schedule.periods || []).find((item) => item.period === course.endPeriod);
  const time = period && end ? `${period.start}–${end.end}` : "";
  return `<div class="sheet-wrap" data-action="close-course"><section class="sheet" data-stop>
    <h3>${esc(course.name)}</h3>
    <p>${esc(time)} · 周${DAY[course.dayOfWeek - 1]} 第${course.startPeriod}${course.endPeriod === course.startPeriod ? "" : `–${course.endPeriod}`}节</p>
    <p>${esc(course.place)} ${esc(course.campus)}</p>
    <p>${esc(course.teacher)} · ${esc(course.weeksText || `第${course.weeks.join("、")}周`)}</p>
    <button class="primary" type="button" data-action="close-course">关闭</button>
  </section></div>`;
}

function gradesView() {
  const grades = state.grades;
  if (!grades?.records?.length) {
    return `<p class="empty">${esc(state.gradesMessage || "当前学期暂无成绩，或成绩尚未公布")}</p>`;
  }
  const summary = grades.summary || {};
  const number = (value) => value == null ? "—" : Number(value).toFixed(2);
  return `<section class="list">
    <div class="summary">
      <div><b>${number(summary.gpa)}</b><span>绩点</span></div>
      <div><b>${number(summary.weightedAverage)}</b><span>加权均分</span></div>
      <div><b>${number(summary.totalCredits)}</b><span>学分</span></div>
    </div>
    ${summary.usedFallbackGradePoint ? `<p class="fine">部分绩点按百分制估算，以教务公布为准。</p>` : ""}
    ${grades.records.map((record) => `<article class="grade"><div><b>${esc(record.title)}</b><small>${esc(record.teacher)} · ${esc(record.credit)} 学分</small></div><strong>${esc(record.grade || "—")}</strong></article>`).join("")}
  </section>`;
}

function calendarView() {
  const calendar = state.calendar;
  if (!calendar?.httpsUrl) return `<p class="empty">导入课表后会在这里生成订阅链接。</p>`;
  const when = calendar.updatedAt ? new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit",
  }).format(new Date(calendar.updatedAt)) : "";
  return `<section class="cal-card">
    <h3>苹果日历订阅</h3>
    <p class="muted">把下面的链接添加到「日历 → 添加日历订阅」。调课后在泥石里点「同步课表」，苹果日历会在下次刷新时更新，通常要数小时，不必即时。</p>
    <div class="linkbox" id="subscribe-link">${esc(calendar.webcalUrl || calendar.httpsUrl)}</div>
    <div class="actions">
      <button class="primary" type="button" data-action="copy">复制订阅链接</button>
      ${calendar.webcalUrl ? `<a class="ghost" href="${esc(calendar.webcalUrl)}">用苹果日历打开</a>` : `<p class="fine">本地 http 预览不能订阅。部署到 HTTPS 后，这里会出现 webcal 链接。</p>`}
      <button class="ghost" type="button" data-action="download">下载 .ics 文件</button>
      <button class="ghost" type="button" data-action="logout">退出登录</button>
    </div>
    <p class="fine">上次同步：${esc(when)}（北京时间）。这个链接等于课表的钥匙，不要发到群里或截图外传。下载的 .ics 不会自动更新。${calendar.subscriptionReady ? "" : ""}</p>
    <p class="notice">${esc(state.notice || "")}</p>
  </section>`;
}

app.addEventListener("submit", (event) => {
  if (event.target.id !== "login-form") return;
  event.preventDefault();
  login(event.target);
});

app.addEventListener("click", async (event) => {
  const target = event.target.closest("[data-action]");
  if (!target) return;
  const action = target.dataset.action;
  if (action === "toggle-password") {
    const input = app.querySelector('input[name="password"]');
    input.type = input.type === "password" ? "text" : "password";
    target.textContent = input.type === "password" ? "显示" : "隐藏";
    return;
  }
  if (action === "dismiss-hint") {
    state.hint = false;
    save();
    render();
    return;
  }
  if (action === "tab") {
    state.tab = target.dataset.tab;
    state.course = null;
    save();
    render();
    return;
  }
  if (action === "prev-week" || action === "next-week") {
    state.week += action === "next-week" ? 1 : -1;
    render();
    return;
  }
  if (action === "weekend") {
    state.showWeekend = !state.showWeekend;
    save();
    render();
    return;
  }
  if (action === "sync") {
    sync();
    return;
  }
  if (action === "relogin") {
    state.forceLogin = true;
    render();
    return;
  }
  if (action === "course") {
    state.course = (state.schedule?.courses || []).find((course) => courseKey(course) === target.dataset.key) || null;
    render();
    return;
  }
  if (action === "close-course") {
    if (event.target.closest("[data-stop]") && event.target.dataset.action !== "close-course") return;
    state.course = null;
    render();
    return;
  }
  if (action === "copy") {
    const text = state.calendar?.webcalUrl || state.calendar?.httpsUrl || "";
    try {
      await navigator.clipboard.writeText(text);
      state.notice = "订阅链接已复制";
    } catch {
      state.notice = "复制失败，请长按链接手动复制";
    }
    render();
    return;
  }
  if (action === "download") {
    const response = await fetch(state.calendar.downloadUrl);
    if (!response.ok) {
      state.error = "暂时下不了课表文件，请稍后再试";
      render();
      return;
    }
    const blob = await response.blob();
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = "泥石课表.ics";
    link.click();
    URL.revokeObjectURL(link.href);
    return;
  }
  if (action === "logout") {
    state.session = "";
    state.forceLogin = false;
    save();
    state.notice = "已退出登录。本机课表和订阅链接还在，重新登录后可以继续同步。";
    render();
  }
});

app.addEventListener("change", (event) => {
  if (event.target.id === "term") sync(event.target.value);
});

window.addEventListener("online", () => { state.offline = false; render(); });
window.addEventListener("offline", () => { state.offline = true; render(); });

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register(new URL("sw.js", document.baseURI), { scope: "./" }).catch(() => {});
}

render();
