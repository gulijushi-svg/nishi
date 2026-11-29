import { PERIODS } from "./lib/periods.js";
import { addDays, formatIso, formatMonthDay, toUtcDate, weekOf, weekStart } from "./lib/term.js";

const MONTH_EN = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
const WEEKDAY = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
const NAV = [
  ["home", "首页", "home"],
  ["course", "课表", "calendar"],
  ["mine", "我的", "person"],
];
const ICONS = {
  sun: '<circle cx="12" cy="12" r="3.2" fill="currentColor"/><path d="M12 3.5v2.2M12 18.3v2.2M4.8 12H2.6M21.4 12h-2.2M6.2 6.2 4.6 4.6M19.4 19.4l-1.6-1.6M17.8 6.2l1.6-1.6M4.6 19.4l1.6-1.6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
  cap: '<path d="M3 10 12 5l9 5-9 5-9-5Z" fill="currentColor"/><path d="M7 12.2V16c1.6 1.3 3.2 2 5 2s3.4-.7 5-2v-3.8" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>',
  exam: '<rect x="6" y="3.5" width="12" height="17" rx="2" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M9 8h6M9 12h6M9 16h4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>',
  drop: '<path d="M12 3s6 6.4 6 10.2A6 6 0 1 1 6 13.2C6 9.4 12 3 12 3Z" fill="currentColor"/>',
  bolt: '<path d="M13 2 4.5 13.2h6.2L10 22l8.8-12.2h-6.3L13 2Z" fill="currentColor"/>',
  wash: '<rect x="4" y="3.5" width="16" height="17" rx="2" fill="none" stroke="currentColor" stroke-width="1.7"/><circle cx="12" cy="13" r="4.2" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M8 7h.1M11 7h.1" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>',
  home: '<path d="M4 11.5 12 4l8 7.5V20a1 1 0 0 1-1 1h-5v-6H10v6H5a1 1 0 0 1-1-1v-8.5Z" fill="currentColor"/>',
  calendar: '<rect x="4" y="5" width="16" height="15" rx="2" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M8 3.5v3M16 3.5v3M4 10h16" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>',
  person: '<circle cx="12" cy="8" r="3.2" fill="currentColor"/><path d="M5.5 19.5c1.2-3 3.5-4.5 6.5-4.5s5.3 1.5 6.5 4.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
};

function icon(name) {
  return `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;
}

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
  state.notice = "";
  state.subscribeOpen = Boolean(data.calendar?.httpsUrl || data.calendar?.webcalUrl);
  save();
}

function pagesWithoutApi() {
  return !apiBase() && location.hostname === "nishiapp.app";
}

async function login(form) {
  if (pagesWithoutApi()) {
    state.error = "nishiapp.app 目前只托管页面。登录学习通还要把接口的 https 地址填进 config.js 的 NISHI_API_BASE。";
    render();
    return;
  }
  const account = new FormData(form).get("account");
  const password = new FormData(form).get("password");
  state.account = String(account || "").trim();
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
      <p class="subtitle">登录学习通，导入课表</p>
      <form id="login-form">
        <label class="field"><span>学习通账号</span><input name="account" autocomplete="username" required value="${esc(state.account || "")}"></label>
        <label class="field"><span>学习通密码</span>
          <span class="password-row">
            <input name="password" type="password" autocomplete="current-password" required>
            <button class="ghost tiny" type="button" data-action="toggle-password">显示</button>
          </span>
        </label>
        <p class="error">${esc(state.error || (pagesWithoutApi() ? "页面在 nishiapp.app。登录学习通还需要一个能代为保存 Cookie 的接口地址。" : ""))}</p>
        <button class="primary" type="submit" ${state.busy ? "disabled" : ""}>${state.busy ? "正在登录并导入课表…" : "登录并导入课表"}</button>
      </form>
      <p class="fine">课表来自学习通，和 Android 版同一套接口。密码只用于这一次登录，不会保存。上课时间用学习通返回的节次表。</p>
    </section>
  </main>`;
}

function currentTab() {
  if (state.tab === "schedule" || state.tab === "calendar") return "course";
  if (state.tab === "grades" || state.tab === "learn" || state.tab === "service") return "home";
  if (!state.tab) return "home";
  return state.tab;
}

function greeting(hour) {
  if (hour < 11) return "上午好";
  if (hour < 14) return "中午好";
  if (hour < 18) return "下午好";
  return "晚上好";
}

function todayCourses(schedule, today, week) {
  const dow = toUtcDate(today).getUTCDay();
  const day = dow === 0 ? 7 : dow;
  return (schedule.courses || [])
    .filter((course) => course.dayOfWeek === day && course.weeks.includes(week))
    .sort((a, b) => a.startPeriod - b.startPeriod);
}

function shell() {
  state.tab = currentTab();
  const schedule = state.schedule;
  const today = shanghaiToday();
  const termStart = schedule.termStart;
  const maxWeek = Math.max(schedule.week || 1, ...(schedule.courses || []).flatMap((course) => course.weeks), 1);
  const week = Math.min(Math.max(state.week || schedule.week || weekOf(termStart, today), 1), maxWeek);
  state.week = week;
  const start = weekStart(termStart, week);
  const days = state.showWeekend ? [1, 2, 3, 4, 5, 6, 7] : [1, 2, 3, 4, 5];
  const shown = (schedule.courses || []).filter((course) => course.weeks.includes(week) && days.includes(course.dayOfWeek));
  const palette = colors();
  const termOptions = (state.terms || [{ xnm: schedule.xnm, term: schedule.term, label: schedule.termLabel }])
    .map((term) => {
      const value = `${term.xnm}:${term.term}`;
      const selected = term.xnm === schedule.xnm && term.term === schedule.term ? " selected" : "";
      return `<option value="${value}"${selected}>${esc(term.label || `${term.xnm}-${term.xnm + 1}学年第${term.term}学期`)}</option>`;
    }).join("");
  return `<main class="screen">
    <header class="top">
      ${state.tab === "course" ? `<div class="week-row">
        <button class="icon-btn" type="button" data-action="prev-week" aria-label="上一周">‹</button>
        <strong>第${week}周 · ${formatMonthDay(formatIso(start))}–${formatMonthDay(formatIso(addDays(start, days.length - 1)))}</strong>
        <button class="icon-btn" type="button" data-action="next-week" aria-label="下一周">›</button>
      </div>
      <div class="week-row">
        <select id="term" class="term" aria-label="学期">${termOptions}</select>
        <button class="ghost tiny" type="button" data-action="${state.session ? "sync" : "relogin"}" ${state.busy ? "disabled" : ""}>${state.busy ? "导入中…" : "导入课表"}</button>
      </div>` : ""}
      ${state.error ? `<p class="error">${esc(state.error)}</p>` : ""}
      ${state.offline ? `<p class="offline">当前显示的是保存在这台设备上的课表。</p>` : ""}
    </header>
    ${state.tab === "home" ? homeView(schedule, today, week) : ""}
    ${state.tab === "course" ? gridView(days, start, today, shown, palette) : ""}
    ${state.tab === "mine" ? mineView() : ""}
    <nav class="tabbar">
      ${NAV.map(([id, label, glyph]) => `<button class="tab ${state.tab === id ? "active" : ""}" type="button" data-action="tab" data-tab="${id}">${icon(glyph)}<span>${label}</span></button>`).join("")}
    </nav>
    ${state.course ? courseSheet(state.course) : ""}
    ${state.subscribeOpen ? subscribeDialog() : ""}
  </main>`;
}

function gridView(days, start, today, courses, palette) {
  const maxPeriod = Math.max(8, ...courses.map((course) => course.endPeriod), 0);
  const heads = days.map((day) => {
    const date = addDays(start, day - 1);
    const isToday = formatIso(date) === formatIso(today);
    const weekend = day >= 6 ? " weekend" : "";
    return `<div class="day-head${isToday ? " today" : ""}${weekend}"><b>${isToday ? "今" : DAY[day - 1]}</b><span>${date.d}</span><i></i></div>`;
  }).join("");
  const times = Array.from({ length: maxPeriod }, (_, index) => {
    const period = (state.schedule?.periods || [])[index] || PERIODS[index];
    return `<div class="ptime" style="grid-row:${index + 2}"><b>${index + 1}</b><span>${period?.start || ""}</span><span>${period?.end || ""}</span></div>`;
  }).join("");
  const blocks = courses.map((course) => {
    const column = days.indexOf(course.dayOfWeek);
    if (column < 0) return "";
    const color = palette.get(course.name);
    const span = course.endPeriod - course.startPeriod + 1;
    return `<button class="block" type="button" data-action="course" data-key="${esc(courseKey(course))}" style="grid-column:${column + 2};grid-row:${course.startPeriod + 1} / span ${span};background:${color.bg};color:${color.ink}"><strong>${esc(course.name)}</strong><em>${esc(course.teacher)}</em><em>${esc(course.place)}</em></button>`;
  }).join("");
  return `<div class="grid-scroll"><div class="grid" style="grid-template-columns:46px repeat(${days.length},minmax(0,1fr));grid-template-rows:auto repeat(${maxPeriod},64px)">
    <div class="corner"><b>${start.m}</b><span>${MONTH_EN[start.m - 1]}</span></div>${heads}
    ${times}${blocks}
  </div></div>${courses.length ? "" : `<p class="empty">这一周没有课</p>`}`;
}

function courseKey(course) {
  return [course.name, course.dayOfWeek, course.startPeriod, course.endPeriod, course.teacher].join("|");
}

function courseSheet(course) {
  const periods = state.schedule?.periods?.length ? state.schedule.periods : PERIODS;
  const period = periods[course.startPeriod - 1];
  const end = periods[course.endPeriod - 1];
  const time = period && end ? `${period.start}–${end.end}` : "";
  return `<div class="sheet-wrap" data-action="close-course"><section class="sheet" data-stop>
    <h3>${esc(course.name)}</h3>
    <p>${esc(time)} · 周${DAY[course.dayOfWeek - 1]} 第${course.startPeriod}${course.endPeriod === course.startPeriod ? "" : `–${course.endPeriod}`}节</p>
    <p>${esc(course.place)} ${esc(course.campus)}</p>
    <p>${esc(course.teacher)} · ${esc(course.weeksText || `第${course.weeks.join("、")}周`)}</p>
    <button class="primary" type="button" data-action="close-course">关闭</button>
  </section></div>`;
}

function homeView(schedule, today, week) {
  if (state.panel === "water" || state.panel === "wash" || state.panel === "power") {
    state.serviceKind = state.panel;
    return `${pageTitle(state.panel === "water" ? "喝水" : state.panel === "wash" ? "洗衣" : "宿舍电量")}<button class="ghost tiny" type="button" data-action="home">返回</button>${state.panel === "power" ? powerPanel() : state.panel === "wash" ? washPanel() : waterPanel()}</main>`;
  }
  if (state.panel === "grades" || state.panel === "exams") {
    state.learnPage = state.panel === "grades" ? "grades" : "exams";
    return learnView();
  }
  const hour = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Shanghai", hour: "numeric", hourCycle: "h23" }).format(new Date());
  const name = schedule.student?.name || "同学";
  const courses = todayCourses(schedule, today, week);
  const next = courses[0];
  const periods = schedule.periods?.length ? schedule.periods : PERIODS;
  const period = next ? periods[next.startPeriod - 1] : null;
  const end = next ? periods[next.endPeriod - 1] : null;
  const powerText = state.power?.remaining != null ? `${state.power.remaining} 度` : "查看剩余电量";
  return `<main class="home">
    <p class="hello">${greeting(Number(hour))}，${esc(name)}</p>
    <p class="hello-sub">${today.m}月${today.d}日 ${WEEKDAY[toUtcDate(today).getUTCDay()]} · 第 ${week} 周</p>
    <button class="today-card" type="button" data-action="tab" data-tab="course">
      <i class="tone-sky">${icon("sun")}</i>
      <span class="today-copy"><b>${next ? esc(next.name) : "今天没有课"}</b><span>${next ? `第 ${week} 周 · ${period?.start || ""}–${end?.end || ""} ${esc(next.place)}` : `第 ${week} 周 · 今日没有课程安排`}</span></span>
    </button>
    <div class="home-grid">
      <button type="button" data-action="panel" data-panel="grades"><i class="tone-blue">${icon("cap")}</i><b>成绩</b><span>成绩与绩点</span></button>
      <button type="button" data-action="panel" data-panel="exams"><i class="tone-purple">${icon("exam")}</i><b>考试</b><span>${(state.campus?.exams?.exams || []).length ? `${state.campus.exams.exams.length} 场安排` : "暂无安排"}</span></button>
      <button type="button" data-action="panel" data-panel="water"><i class="tone-teal">${icon("drop")}</i><b>喝水</b><span>启动饮水设备</span></button>
      <button type="button" data-action="panel" data-panel="power"><i class="tone-gold">${icon("bolt")}</i><b>宿舍电量</b><span>${esc(powerText)}</span></button>
      <button class="wide" type="button" data-action="panel" data-panel="wash"><i class="tone-green">${icon("wash")}</i><b>洗衣</b><span>查看洗衣机</span></button>
    </div>
  </main>`;
}

function pageTitle(title) {
  return `<main class="page"><h2>${title}</h2>`;
}

function serviceView() {
  const kind = state.serviceKind || "water";
  const tools = [["water", "喝水"], ["wash", "洗衣"], ["power", "电费"]];
  return `${pageTitle("校园服务")}
    <div class="segment">${tools.map(([id, label]) => `<button type="button" class="${kind === id ? "active" : ""}" data-action="service-kind" data-kind="${id}">${label}</button>`).join("")}</div>
    ${kind === "power" ? powerPanel() : kind === "wash" ? washPanel() : waterPanel()}
  </main>`;
}

function powerPanel() {
  const room = state.power;
  return `<section class="group">
    <p class="fine">使用教务学号查询，接口与 Android 版宿舍电费相同。</p>
    <button class="primary" type="button" data-action="power" ${state.busy ? "disabled" : ""}>${state.busy ? "查询中…" : "查询电费"}</button>
    ${room ? `<article class="grade"><div><b>${esc(room.name || "宿舍")}</b><small>剩余 ${esc(room.remaining)} · 已用 ${esc(room.used)}</small></div><strong>${room.poweredOn ? "供电" : "断电"}</strong></article>` : ""}
    ${state.error && state.serviceKind === "power" ? `<p class="error">${esc(state.error)}</p>` : ""}
  </section>`;
}

function waterPanel() {
  return `<section class="group">
    <label class="field"><span>手机号</span><input id="water-phone" inputmode="tel" value="${esc(state.waterPhone || "")}"></label>
    <label class="field"><span>图形码</span><input id="water-graph" value=""></label>
    <div class="actions">
      <button class="ghost" type="button" data-action="water-captcha">获取图形验证码</button>
      <button class="ghost" type="button" data-action="water-sms">发送短信</button>
      <label class="field"><span>短信验证码</span><input id="water-code" inputmode="numeric"></label>
      <button class="primary" type="button" data-action="water-login">登录并查看设备</button>
    </div>
    ${state.waterImage ? `<img alt="图形验证码" src="${state.waterImage}" style="height:48px">` : ""}
    ${(state.waterDevices || []).map((item) => `<article class="row"><div><b>${esc(item.name)}</b><span>${esc(item.id)}</span></div><button class="ghost tiny" type="button" data-action="water-start" data-id="${esc(item.id)}">启动</button></article>`).join("")}
    ${state.serviceKind === "water" && state.error ? `<p class="error">${esc(state.error)}</p>` : ""}
  </section>`;
}

function washPanel() {
  return `<section class="group">
    <label class="field"><span>手机号</span><input id="wash-phone" inputmode="tel" value="${esc(state.washPhone || "")}"></label>
    <div class="actions">
      <button class="ghost" type="button" data-action="wash-sms">发送验证码</button>
      <label class="field"><span>验证码</span><input id="wash-code" inputmode="numeric"></label>
      <button class="primary" type="button" data-action="wash-login">登录并查看设备</button>
    </div>
    ${(state.washDevices || []).map((item) => `<article class="row"><div><b>${esc(item.goodsName || item.name || "洗衣机")}</b><span>${esc(item.shopName || "")}</span></div></article>`).join("")}
    ${state.serviceKind === "wash" && state.error ? `<p class="error">${esc(state.error)}</p>` : ""}
    <p class="fine">支付仍走胖乖生活原接口。这里先完成登录和最近设备，避免在网页里误下单。</p>
  </section>`;
}

function learnView() {
  const page = state.learnPage || "home";
  if (page === "home") {
    const items = [
      ["grades", "成绩查询", "绩点、学分与加权均分"],
      ["overview", "学业生涯", "GPA、学分与通过课程"],
      ["exams", "考试信息", "考试时间、地点、座位号"],
      ["notices", "通知消息", "停补换课与教务通知"],
      ["selected", "已选课程", "查看已选课程"],
    ];
    return `${pageTitle("学习")}<section class="group">${items.map(([id, title, sub]) => `<button class="row" type="button" data-action="learn" data-kind="${id}"><div><b>${title}</b><span>${sub}</span></div></button>`).join("")}</section></main>`;
  }
  if (page === "grades") return `${pageTitle("成绩")}<button class="ghost tiny" type="button" data-action="learn-home">返回</button>${gradesView()}</main>`;
  const pack = state.campus?.[page];
  const back = `<button class="ghost tiny" type="button" data-action="learn-home">返回</button>`;
  let body = `<p class="empty">${state.busy ? "正在读取…" : "暂无数据"}</p>`;
  if (page === "overview" && pack?.overview) {
    const item = pack.overview;
    body = `<section class="summary"><div><b>${esc(item.gpa || "—")}</b><span>GPA</span></div><div><b>${esc(item.earnedCredits || "—")}</b><span>获得学分</span></div><div><b>${esc(item.passedCourses || "—")}</b><span>通过</span></div></section>`;
  }
  if (page === "exams") body = (pack?.exams || []).map((item) => `<article class="row"><div><b>${esc(item.title)}</b><span>${esc(item.time)} ${esc(item.place)} ${esc(item.seat)}</span></div></article>`).join("") || body;
  if (page === "notices") body = (pack?.notices || []).map((item) => `<article class="row"><div><b>${esc(item.title)}</b><span>${esc(item.time)} ${esc(item.content)}</span></div></article>`).join("") || body;
  if (page === "selected") body = (pack?.courses || []).map((item) => `<article class="row"><div><b>${esc(item.title)}</b><span>${esc(item.teacher)} ${esc(item.time)} ${esc(item.place)}</span></div></article>`).join("") || body;
  return `${pageTitle(page === "overview" ? "学业生涯" : page === "exams" ? "考试信息" : page === "notices" ? "通知消息" : "已选课程")}${back}${state.error ? `<p class="error">${esc(state.error)}</p>` : ""}${body}</main>`;
}

function mineView() {
  const student = state.schedule?.student || {};
  return `${pageTitle("我的")}
    <button class="row" type="button" data-action="learn" data-kind="grades"><div><b>${esc(student.name || state.account || "当前用户")}</b><span>账号 ${esc(student.studentId || state.account || "暂无信息")}</span></div></button>
    <section class="group">
      <div class="row"><div><b>显示周末</b><span>在课程表中显示周六 / 周日</span></div><button class="ghost tiny" type="button" data-action="weekend">${state.showWeekend ? "开" : "关"}</button></div>
      <div class="row"><div><b>${esc(student.major || "专业")}</b><span>${esc(student.department || "")} ${esc(student.className || "")}</span></div></div>
    </section>
    <button class="ghost" type="button" data-action="logout">退出登录</button>
    <p class="fine"><a href="/">下载 Android 版</a></p>
  </main>`;
}

async function loadCampus(kind) {
  if (kind === "grades") {
    state.learnPage = "grades";
    state.tab = "learn";
    render();
    return;
  }
  state.busy = true;
  state.error = "";
  state.learnPage = kind;
  state.tab = "learn";
  render();
  try {
    state.campus = { ...state.campus, [kind]: await api("/api/campus", { method: "POST", body: { kind, xnm: state.schedule?.xnm, term: state.schedule?.term } }) };
  } catch (error) {
    state.error = error.message;
  } finally {
    state.busy = false;
    render();
  }
}

async function serviceCall(area, action, extra = {}) {
  state.busy = true;
  state.error = "";
  render();
  try {
    const data = await api("/api/service", { method: "POST", auth: false, body: { area, action, ...extra } });
    return data;
  } catch (error) {
    state.error = error.message;
    return null;
  } finally {
    state.busy = false;
  }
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

function subscribeDialog() {
  const calendar = state.calendar;
  if (!calendar) return "";
  const link = calendar.webcalUrl || calendar.httpsUrl;
  return `<div class="sheet-wrap" data-action="close-subscribe"><section class="sheet" data-stop>
    <h3>订阅链接</h3>
    <div class="linkbox">${esc(link)}</div>
    <div class="actions">
      <button class="primary" type="button" data-action="copy">${esc(state.notice || "复制订阅链接")}</button>
      <button class="ghost" type="button" data-action="close-subscribe">关闭</button>
    </div>
  </section></div>`;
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
  if (action === "service-kind") {
    state.tab = "service";
    state.serviceKind = target.dataset.kind;
    state.error = "";
    render();
    return;
  }
  if (action === "home" || action === "learn-home") {
    state.panel = "";
    state.learnPage = "home";
    state.tab = "home";
    state.error = "";
    render();
    return;
  }
  if (action === "panel") {
    state.panel = target.dataset.panel;
    state.tab = "home";
    state.error = "";
    if (target.dataset.panel === "exams") loadCampus("exams");
    else render();
    return;
  }
  if (action === "learn") {
    loadCampus(target.dataset.kind);
    return;
  }
  if (action === "power") {
    state.serviceKind = "power";
    serviceCall("electricity", "fetch", { account: state.schedule?.student?.studentId || state.account || "" }).then((data) => {
      if (!data?.ok) return;
      try {
        const parsed = JSON.parse(data.raw);
        const body = typeof parsed.body === "string" ? JSON.parse(parsed.body) : (parsed.body || parsed);
        const detail = body.detaillist?.[0] || body.roomlist?.[0]?.detaillist?.[0] || {};
        state.power = { name: body.roomfullname || body.roomlist?.[0]?.roomfullname || "宿舍", remaining: detail.odd, used: detail.use, poweredOn: String(detail.status) === "1" };
      } catch {
        state.error = "电费数据暂时无法识别";
      }
      render();
    });
    return;
  }
  if (action === "water-captcha") {
    const key = `nishi${Date.now()}`;
    state.waterKey = key;
    serviceCall("water", "captcha", { key }).then((data) => { if (data?.image) state.waterImage = data.image; render(); });
    return;
  }
  if (action === "water-sms") {
    state.waterPhone = document.querySelector("#water-phone")?.value || "";
    serviceCall("water", "sms", { phone: state.waterPhone, graph: document.querySelector("#water-graph")?.value || "", key: state.waterKey || "" }).then(() => render());
    return;
  }
  if (action === "water-login") {
    state.waterPhone = document.querySelector("#water-phone")?.value || "";
    serviceCall("water", "login", { phone: state.waterPhone, code: document.querySelector("#water-code")?.value || "" }).then(async (data) => {
      if (!data?.token) return render();
      state.waterToken = data.token;
      const devices = await serviceCall("water", "devices", { token: data.token });
      state.waterDevices = devices?.devices || [];
      render();
    });
    return;
  }
  if (action === "water-start") {
    serviceCall("water", "start", { token: state.waterToken, id: target.dataset.id }).then(() => render());
    return;
  }
  if (action === "wash-sms") {
    state.washPhone = document.querySelector("#wash-phone")?.value || "";
    serviceCall("wash", "sms", { phone: state.washPhone }).then(() => render());
    return;
  }
  if (action === "wash-login") {
    state.washPhone = document.querySelector("#wash-phone")?.value || "";
    serviceCall("wash", "login", { phone: state.washPhone, code: document.querySelector("#wash-code")?.value || "" }).then(async (data) => {
      if (!data?.token) return render();
      state.washToken = data.token;
      const devices = await serviceCall("wash", "devices", { token: data.token });
      state.washDevices = devices?.devices || [];
      render();
    });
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
  if (action === "close-subscribe") {
    if (event.target.closest("[data-stop]") && event.target.dataset.action !== "close-subscribe") return;
    state.subscribeOpen = false;
    state.notice = "";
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
