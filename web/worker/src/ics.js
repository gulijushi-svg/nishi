import { addDays, defaultTermStart, formatIso, parseIso, weekStart } from "../../pwa/lib/term.js";
import { periodByNumber } from "../../pwa/lib/periods.js";

function utf8Length(text) {
  return new TextEncoder().encode(text).length;
}

function fold(line) {
  const bytes = new TextEncoder().encode(line);
  if (bytes.length <= 75) return line;
  const parts = [];
  let start = 0;
  let first = true;
  while (start < bytes.length) {
    const max = first ? 75 : 74;
    let end = Math.min(bytes.length, start + max);
    while (end > start && (bytes[end] & 0xc0) === 0x80) end -= 1;
    if (end === start) end = Math.min(bytes.length, start + max);
    const chunk = new TextDecoder().decode(bytes.slice(start, end));
    parts.push(first ? chunk : ` ${chunk}`);
    first = false;
    start = end;
  }
  return parts.join("\r\n");
}

function escapeText(value) {
  return String(value ?? "")
    .replace(/\\/g, "\\\\")
    .replace(/\r\n|\n|\r/g, "\\n")
    .replace(/,/g, "\\,")
    .replace(/;/g, "\\;");
}

function lookupPeriod(schedule, number) {
  const custom = schedule.periods?.find((item) => item.period === number) || schedule.periods?.[number - 1];
  if (custom?.start && custom?.end) return custom;
  return periodByNumber(number);
}

function utcStamp(date) {
  return date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

function localStamp(isoDate, time) {
  const [hour, minute] = time.split(":");
  return `${isoDate.replace(/-/g, "")}T${hour}${minute}00`;
}

async function sha256Hex(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function termStartOf(schedule) {
  return schedule.termStart ? parseIso(schedule.termStart) : defaultTermStart(schedule.xnm, schedule.term);
}

export async function buildIcs(schedule, { updatedAt = new Date(), calendarName = "泥石课表" } = {}) {
  const termStart = termStartOf(schedule);
  const sequence = Math.floor(new Date(updatedAt).getTime() / 1000);
  const events = [];
  for (const course of schedule.courses || []) {
    const startPeriod = lookupPeriod(schedule, course.startPeriod);
    const endPeriod = lookupPeriod(schedule, course.endPeriod);
    if (!startPeriod || !endPeriod) continue;
    for (const week of course.weeks || []) {
      if (week < 1 || week > 30) continue;
      const date = formatIso(addDays(weekStart(termStart, week), course.dayOfWeek - 1));
      const identity = [
        schedule.xnm,
        schedule.term,
        course.name,
        course.dayOfWeek,
        course.startPeriod,
        course.endPeriod,
        course.place,
        week,
      ].join("|");
      const uid = `nishi-${(await sha256Hex(identity)).slice(0, 32)}@nishi`;
      const description = [
        course.teacher ? `教师：${course.teacher}` : "",
        `节次：第${course.startPeriod}${course.endPeriod === course.startPeriod ? "" : `-${course.endPeriod}`}节`,
        course.weeksText ? `周次：${course.weeksText}` : `周次：第${week}周`,
        course.campus ? `校区：${course.campus}` : "",
      ].filter(Boolean).join("\n");
      events.push([
        "BEGIN:VEVENT",
        `UID:${uid}`,
        `DTSTAMP:${utcStamp(new Date(updatedAt))}`,
        `SEQUENCE:${sequence}`,
        `DTSTART;TZID=Asia/Shanghai:${localStamp(date, startPeriod.start)}`,
        `DTEND;TZID=Asia/Shanghai:${localStamp(date, endPeriod.end)}`,
        `SUMMARY:${escapeText(course.name)}`,
        `LOCATION:${escapeText([course.place, course.campus].filter(Boolean).join(" "))}`,
        `DESCRIPTION:${escapeText(description)}`,
        "STATUS:CONFIRMED",
        "END:VEVENT",
      ].join("\n"));
    }
  }
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//泥石//郑州师范学院课表//CN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeText(calendarName)}`,
    "X-WR-TIMEZONE:Asia/Shanghai",
    "X-PUBLISHED-TTL:PT6H",
    "REFRESH-INTERVAL;VALUE=DURATION:PT6H",
    "BEGIN:VTIMEZONE",
    "TZID:Asia/Shanghai",
    "BEGIN:STANDARD",
    "TZOFFSETFROM:+0800",
    "TZOFFSETTO:+0800",
    "TZNAME:CST",
    "DTSTART:19700101T000000",
    "END:STANDARD",
    "END:VTIMEZONE",
    ...events.flatMap((event) => event.split("\n")),
    "END:VCALENDAR",
  ];
  return `${lines.map(fold).join("\r\n")}\r\n`;
}

export function icsLineBytes(ics) {
  return ics.split("\r\n").filter((line) => line.length > 0).map((line) => utf8Length(line));
}

export function courseDate(schedule, course, week) {
  const termStart = termStartOf(schedule);
  return formatIso(addDays(weekStart(termStart, week), course.dayOfWeek - 1));
}

export { parseIso };
