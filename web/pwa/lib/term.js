/**
 * 学期推算，与 Android `TermCalculator` 保持同一套校历规则。
 * 日期一律按公历年月日计算，不依赖运行环境的本地时区。
 */

export function zonedYmd(timeZone, date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const pick = (type) => Number(parts.find((part) => part.type === type)?.value);
  return { y: pick("year"), m: pick("month"), d: pick("day") };
}

export function shanghaiToday(now = new Date()) {
  return zonedYmd("Asia/Shanghai", now);
}

export function pad(number) {
  return String(number).padStart(2, "0");
}

export function formatIso(date) {
  return `${date.y}-${pad(date.m)}-${pad(date.d)}`;
}

export function parseIso(iso) {
  const [y, m, d] = String(iso).split("-").map(Number);
  return { y, m, d };
}

export function toUtcDate(date) {
  return new Date(Date.UTC(date.y, date.m - 1, date.d));
}

export function fromUtcDate(date) {
  return { y: date.getUTCFullYear(), m: date.getUTCMonth() + 1, d: date.getUTCDate() };
}

export function addDays(date, days) {
  const next = toUtcDate(date);
  next.setUTCDate(next.getUTCDate() + days);
  return fromUtcDate(next);
}

/** 9 月起为当年学年第 1 学期；3 月起为上学年第 2 学期；1–2 月仍算上学年秋季学期。 */
export function autoTerm(today = shanghaiToday()) {
  if (today.m >= 9) return { xnm: today.y, term: 1 };
  if (today.m >= 3) return { xnm: today.y - 1, term: 2 };
  return { xnm: today.y - 1, term: 1 };
}

export function xqmOf(term) {
  if (term === 1) return "3";
  if (term === 2) return "12";
  if (term === 3) return "16";
  return "3";
}

export function termOfXqm(raw) {
  const text = String(raw ?? "").trim();
  if (text === "3" || text === "1") return 1;
  if (text === "12" || text === "2") return 2;
  if (text === "16" || text === "3") return 3;
  const numeric = Number(text);
  if (!Number.isInteger(numeric)) return 1;
  return numeric > 2 ? 1 : numeric;
}

export function termLabel(xnm, term) {
  return `${xnm}-${xnm + 1}学年 第${term}学期`;
}

/** 第 1 学期锚在 9 月 7 日，第 2 学期锚在次年 2 月 23 日，再取当天或之后的第一个周一。 */
export function defaultTermStart(xnm, term) {
  let anchor;
  if (term === 2) anchor = { y: xnm + 1, m: 2, d: 23 };
  else if (term === 3) anchor = { y: xnm + 1, m: 6, d: 1 };
  else anchor = { y: xnm, m: 9, d: 7 };
  const date = toUtcDate(anchor);
  const weekday = date.getUTCDay();
  const delta = (1 - weekday + 7) % 7;
  date.setUTCDate(date.getUTCDate() + delta);
  return fromUtcDate(date);
}

export function weekOf(termStart, today = shanghaiToday()) {
  const start = typeof termStart === "string" ? parseIso(termStart) : termStart;
  const days = Math.round((toUtcDate(today) - toUtcDate(start)) / 86400000);
  if (days < 0) return 1;
  return Math.min(30, Math.floor(days / 7) + 1);
}

export function weekStart(termStart, week) {
  const start = typeof termStart === "string" ? parseIso(termStart) : termStart;
  return addDays(start, (week - 1) * 7);
}

export function selectableTerms(center) {
  const terms = [];
  for (let xnm = center.xnm - 1; xnm <= center.xnm + 1; xnm += 1) {
    terms.push({ xnm, term: 1 });
    terms.push({ xnm, term: 2 });
  }
  return terms;
}

export function formatMonthDay(date) {
  const value = typeof date === "string" ? parseIso(date) : date;
  return `${value.m}月${value.d}日`;
}
