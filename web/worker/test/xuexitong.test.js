import assert from "node:assert/strict";
import { createDecipheriv } from "node:crypto";
import http from "node:http";
import test from "node:test";
import { buildIcs } from "../src/ics.js";
import { encryptLoginField, loginXuexitong, parseScheduleBody } from "../src/xuexitong.js";
import worker from "../src/index.js";
import { createMemoryStore } from "../src/store.js";

const SECRET = "test-secret-test-secret-test-secret";
const KEY = Buffer.from("u2oh6Vu^HWe4_AES");

test("login field uses the same AES-128-CBC key and IV as the Android app", async () => {
  const cipher = Buffer.from(await encryptLoginField("13800001111"), "base64");
  const decipher = createDecipheriv("aes-128-cbc", KEY, KEY);
  const plain = Buffer.concat([decipher.update(cipher), decipher.final()]);
  assert.equal(plain.toString("utf8"), "13800001111");
});

test("parses the curriculum payload the Android test uses", () => {
  const timetable = parseScheduleBody(JSON.stringify({
    result: 1,
    data: {
      curriculum: {
        schoolYear: "2026-2027",
        semester: "1",
        userName: "张同学",
        className: "计算机1班",
        firstWeekDate: 1788105600000,
        currentWeek: 2,
        maxWeek: 18,
        lessonTimeConfigArray: ["08:10-08:55", "09:05-09:50"],
      },
      lessonArray: [{
        lessonId: "L1",
        name: "高等数学",
        location: "A201",
        teacherName: "李老师",
        dayOfWeek: 1,
        beginNumber: 1,
        length: 2,
        weeks: "2",
      }],
    },
  }), 2);
  assert.equal(timetable.schoolYear, "2026-2027");
  assert.equal(timetable.userName, "张同学");
  assert.equal(timetable.maxWeek, 18);
  assert.equal(timetable.sectionTimes[0].start, "08:10");
  assert.equal(timetable.sectionTimes[1].end, "09:50");
  assert.equal(timetable.lessons[0].name, "高等数学");
  assert.deepEqual(timetable.lessons[0].weeks, [2]);
});

test("login merges every week and the calendar uses Xuexitong times", async (t) => {
  const seen = [];
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = Buffer.concat(chunks).toString("utf8");
    seen.push({ path: req.url, body, cookie: req.headers.cookie || "" });
    if (req.url.startsWith("/fanyalogin")) {
      const form = new URLSearchParams(body);
      if (form.get("uname") === "13800001111" || form.get("password") === "secret-pass") {
        res.statusCode = 500;
      }
      res.setHeader("Set-Cookie", "JSESSIONID=abc; Path=/");
      res.end(JSON.stringify({ status: true }));
      return;
    }
    if (!String(req.headers.cookie || "").includes("JSESSIONID=abc")) {
      res.end("<html>passport login</html>");
      return;
    }
    const week = new URLSearchParams(body).get("week");
    const lesson = week === "2"
      ? { lessonId: "L2", name: "大学英语", location: "B1", teacherName: "王老师", dayOfWeek: 3, beginNumber: 3, length: 2, weeks: "2" }
      : { lessonId: "L1", name: "高等数学", location: "A201", teacherName: "李老师", dayOfWeek: 1, beginNumber: 1, length: 2, weeks: "1" };
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({
      result: 1,
      data: {
        curriculum: {
          schoolYear: "2026-2027",
          semester: "1",
          userName: "张同学",
          className: "计算机1班",
          firstWeekDate: Date.parse("2026-09-07T00:00:00+08:00"),
          currentWeek: 1,
          maxWeek: 2,
          lessonTimeConfigArray: ["08:10-08:55", "09:05-09:50", "10:10-10:55", "11:05-11:50"],
        },
        lessonArray: [lesson],
      },
    }));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  const result = await loginXuexitong("13800001111", "secret-pass", { passport: base, schedule: base });
  assert.equal(result.ok, true, result.message);
  assert.equal(result.schedule.student.name, "张同学");
  assert.equal(result.schedule.termStart, "2026-09-07");
  assert.equal(result.schedule.periods[2].start, "10:10");
  assert.deepEqual(result.schedule.courses.map((course) => course.name).sort(), ["大学英语", "高等数学"]);
  const math = result.schedule.courses.find((course) => course.name === "高等数学");
  const english = result.schedule.courses.find((course) => course.name === "大学英语");
  assert.deepEqual(math.weeks, [1]);
  assert.equal(english.endPeriod, 4);
  assert.equal(JSON.stringify(result.cookies).includes("secret-pass"), false);
  assert.equal(seen.some((item) => item.body.includes("secret-pass") || item.body.includes("13800001111")), false);
  assert.equal(seen.some((item) => item.path.startsWith("/pc/curriculum/getMyLessons") && item.body === "week=2"), true);

  const ics = await buildIcs(result.schedule, { updatedAt: new Date("2026-09-01T00:00:00Z") });
  assert.match(ics, /20260907T081000/);
  assert.match(ics, /20260907T095000/);
  assert.match(ics, /20260916T101000/);
  assert.match(ics, /20260916T115000/);

  const env = {
    SESSION_SECRET: SECRET,
    RATE_LIMIT: "0",
    store: createMemoryStore(),
    XUEXITONG_PASSPORT: base,
    XUEXITONG_SCHEDULE: base,
  };
  const response = await worker.fetch(new Request("https://nishi.example/api/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ account: "13800001111", password: "secret-pass" }),
  }), env);
  const payload = await response.json();
  assert.equal(response.status, 200, payload.message);
  assert.equal(payload.schedule.courses.length, 2);
  assert.equal(JSON.stringify(payload).includes("secret-pass"), false);
  const again = await worker.fetch(new Request("https://nishi.example/api/import", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${payload.token}` },
    body: JSON.stringify({ feedToken: payload.calendar.token }),
  }), env);
  const synced = await again.json();
  assert.equal(again.status, 200, synced.message);
  assert.equal(synced.calendar.token, payload.calendar.token);
  const campus = await worker.fetch(new Request("https://nishi.example/api/campus", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${payload.token}` },
    body: JSON.stringify({ kind: "grades" }),
  }), env);
  assert.equal(campus.status, 400);
});
