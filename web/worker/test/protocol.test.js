import assert from "node:assert/strict";
import { generateKeyPairSync, privateDecrypt, constants } from "node:crypto";
import test from "node:test";
import { inputValue, loginAndImport } from "../src/academic.js";
import { buildIcs, icsLineBytes } from "../src/ics.js";
import { parseGrades, parseSchedule, summarizeGrades } from "../src/parse.js";
import { encryptPassword } from "../src/rsa.js";
import { autoTerm, defaultTermStart, formatIso, weekOf } from "../../pwa/lib/term.js";
import { startMockJwgl } from "./mock-jwgl.js";

test("reads the live login page shape: unquoted mmsfjm and a csrf token containing a comma", () => {
  const html = `<input type="hidden" name="mmsfjm" id="mmsfjm" value= 0>
    <input type="hidden" id="csrftoken" name="csrftoken" value="0d97,second"/>`;
  assert.equal(inputValue(html, "mmsfjm"), "0");
  assert.equal(inputValue(html, "csrftoken"), "0d97,second");
  assert.equal(inputValue(html, "missing"), null);
});

test("RSA PKCS1 ciphertext matches Node's private key", () => {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 1024 });
  const jwk = publicKey.export({ format: "jwk" });
  const toB64 = (value) => {
    const pad = value.length % 4 === 0 ? "" : "=".repeat(4 - (value.length % 4));
    return value.replace(/-/g, "+").replace(/_/g, "/") + pad;
  };
  const cipher = encryptPassword("p@ss w/中文", toB64(jwk.n), toB64(jwk.e));
  const plain = privateDecrypt(
    { key: privateKey, padding: constants.RSA_PKCS1_PADDING },
    Buffer.from(cipher, "base64"),
  );
  assert.equal(plain.toString("utf8"), "p@ss w/中文");
});

test("parses the same zhengfang kbList fixture as the Android parser", () => {
  const schedule = parseSchedule({
    xnm: "2026",
    xqm: "3",
    data: JSON.stringify({
      xsxx: { XM: "演示同学", XH_ID: "000000000000", BJMC: "24计算机科学与技术1班" },
      kbList: [{
        kcmc: "高等数学（上）",
        cdmc: "明理楼 A-201",
        xm: "陈立群",
        xqj: "1",
        jc: "1-2",
        zcd: "1-16周",
        xqmc: "东校区",
      }],
    }),
  });
  assert.equal(schedule.xnm, 2026);
  assert.equal(schedule.term, 1);
  assert.equal(schedule.student.studentId, "000000000000");
  assert.equal(schedule.courses.length, 1);
  assert.equal(schedule.courses[0].name, "高等数学（上）");
  assert.equal(schedule.courses[0].startPeriod, 1);
  assert.equal(schedule.courses[0].endPeriod, 2);
  assert.deepEqual(schedule.courses[0].weeks, Array.from({ length: 16 }, (_, i) => i + 1));
});

test("splits sections, odd weeks, and merges the same cell", () => {
  const schedule = parseSchedule({
    xnm: 2026,
    xqm: "12",
    data: {
      kbList: [
        { kcmc: "实验", xqj: "3", jcs: "5-6,9-10", zcd: "1-16周(单)", cdmc: "D-102", xm: "甲" },
        { kcmc: "实验", xqj: "3", jc: "5-6", zcd: "2-4周(双)", cdmc: "D-102", xm: "甲" },
        { kcmc: "节次编码", xqj: "1", jc: "0102", zcd: "" },
      ],
    },
  });
  assert.equal(schedule.term, 2);
  const five = schedule.courses.find((course) => course.name === "实验" && course.startPeriod === 5);
  assert.deepEqual(five.weeks.filter((week) => week <= 4), [1, 2, 3, 4]);
  assert.equal(five.weeks.includes(6), false);
  assert.equal(schedule.courses.some((course) => course.name === "实验" && course.startPeriod === 9), true);
  const coded = schedule.courses.find((course) => course.name === "节次编码");
  assert.equal(coded.startPeriod, 1);
  assert.equal(coded.endPeriod, 2);
  assert.equal(coded.weeks.length, 16);
});

test("parses grade JSON, keeps an official zero, and estimates a missing point", () => {
  const official = parseGrades({
    xnm: "2026",
    xqm: "3",
    data: JSON.stringify({
      items: [{ kch_id: "DEMO-CS101", kcmc: "程序设计基础", jsxm: "示例教师", xf: "3.0", cj: "92", jd: "4.2", ksxz: "考试" }],
    }),
  });
  assert.equal(official.term, 1);
  assert.equal(official.records[0].score, 92);
  assert.equal(official.records[0].gradePoint, 4.2);
  assert.equal(summarizeGrades(official).gpa, 4.2);
  assert.equal(official.usedFallbackGradePoint, false);

  const zero = parseGrades({
    items: [
      { kcmc: "零绩点样例", xf: 2, cj: 55, jd: 0 },
      { kcmc: "缺失绩点样例", xf: 2, cj: 60 },
    ],
  });
  assert.equal(zero.records[0].gradePoint, 0);
  assert.equal(zero.records[1].gradePoint, null);
  assert.equal(zero.usedFallbackGradePoint, false);
  assert.equal(summarizeGrades(zero).gpa, 0);

  const estimated = parseGrades({ items: [{ kcmc: "估算", xf: 1, cj: "92" }] });
  assert.equal(estimated.usedFallbackGradePoint, true);
  assert.equal(estimated.records[0].gradePoint, 4.2);
});

test("term boundaries and the default Monday match the Android calendar", () => {
  assert.deepEqual(autoTerm({ y: 2026, m: 11, d: 29 }), { xnm: 2026, term: 1 });
  assert.deepEqual(autoTerm({ y: 2027, m: 3, d: 5 }), { xnm: 2026, term: 2 });
  assert.deepEqual(autoTerm({ y: 2027, m: 1, d: 15 }), { xnm: 2026, term: 1 });
  assert.equal(formatIso(defaultTermStart(2026, 1)), "2026-09-07");
  assert.equal(formatIso(defaultTermStart(2026, 2)), "2027-03-01");
  assert.equal(weekOf("2026-09-07", { y: 2026, m: 9, d: 7 }), 1);
  assert.equal(weekOf("2026-09-07", { y: 2026, m: 9, d: 14 }), 2);
});

test("ICS uses school bell times and skips even weeks for 单周", async () => {
  const schedule = parseSchedule({
    xnm: 2026,
    xqm: "3",
    data: {
      xsxx: { XH_ID: "SID20240001", XM: "演示同学" },
      kbList: [
        { kcmc: "高等数学（上）", cdmc: "明理楼,A-201", xm: "陈立群", xqj: "1", jc: "1-2", zcd: "1-2周" },
        { kcmc: "大学物理实验", cdmc: "实验楼 D-102", xm: "实验员", xqj: "3", jc: "11-12", zcd: "1-4周(单)" },
      ],
    },
  });
  const ics = await buildIcs(schedule, { updatedAt: "2026-11-29T02:00:00.000Z" });
  assert.match(ics, /DTSTART;TZID=Asia\/Shanghai:20260907T081000/);
  assert.match(ics, /DTEND;TZID=Asia\/Shanghai:20260907T095000/);
  assert.match(ics, /SUMMARY:高等数学（上）/);
  assert.match(ics, /LOCATION:明理楼\\,A-201/);
  assert.equal(ics.includes("SID20240001"), false);
  assert.equal(ics.includes("演示同学"), false);
  assert.match(ics, /20260909T183000/);
  assert.equal(ics.includes("20260916T183000"), false);
  assert.match(ics, /20260923T183000/);
  for (const length of icsLineBytes(ics)) assert.ok(length <= 75, `ICS line is ${length} octets`);
});

test("plaintext login follows the current mmsfjm=0 page and imports the timetable", async () => {
  const mock = await startMockJwgl();
  try {
    const result = await loginAndImport(fetch, {
      account: "20240001",
      password: mock.password,
      base: `${mock.url}/jwglxt/`,
      xnm: 2026,
      term: 1,
    });
    assert.equal(result.ok, true, result.message);
    assert.equal(result.schedule.courses.length >= 6, true);
    assert.equal(result.grades.records.length, 3);
    const login = mock.requests.find((item) => item.method === "POST" && item.path.startsWith("/jwglxt/xtgl/login_slogin.html"));
    assert.equal(login.form.mm, mock.password);
    assert.equal(login.form.mmsfjm, "0");
    assert.equal(login.form.csrftoken, "csrf-token,second");
    assert.equal(login.headers["x-requested-with"], "XMLHttpRequest");
    assert.match(login.headers.cookie, /JSESSIONID=/);
    assert.match(login.headers.cookie, /route=mock-route/);
    const schedule = mock.requests.find((item) => item.path.startsWith("/jwglxt/kbcx/xskbcx_cxXsKb.html"));
    assert.equal(schedule.form.xnm, "2026");
    assert.equal(schedule.form.xqm, "3");
    assert.match(schedule.headers.referer, /xskbcx_cxXskbcxIndex\.html\?gnmkdm=N2151/);
    assert.match(schedule.headers.cookie, /JSESSIONID=logged-/);
  } finally {
    await mock.close();
  }
});

test("empty direct timetable falls back to the WebView import endpoint in the repo", async () => {
  const mock = await startMockJwgl({ emptyDirectSchedule: true });
  try {
    const result = await loginAndImport(fetch, {
      account: "20240001",
      password: mock.password,
      base: `${mock.url}/jwglxt/`,
      xnm: 2026,
      term: 1,
    });
    assert.equal(result.ok, true, result.message);
    const personal = mock.requests.find((item) => item.path.startsWith("/jwglxt/kbcx/xskbcx_cxXsgrkb.html"));
    assert.equal(personal.form.kzlx, "ck");
    assert.equal(personal.form.xqm, "3");
    assert.equal(result.schedule.courses.length >= 6, true);
  } finally {
    await mock.close();
  }
});

test("encrypted login and rejected passwords use the Android messages", async () => {
  const encrypted = await startMockJwgl({ encrypt: true });
  const wrong = await startMockJwgl();
  const captcha = await startMockJwgl({ captcha: true });
  try {
    const ok = await loginAndImport(fetch, {
      account: "20240001",
      password: encrypted.password,
      base: `${encrypted.url}/jwglxt/`,
    });
    assert.equal(ok.ok, true, ok.message);
    const post = encrypted.requests.find((item) => item.method === "POST" && item.path.includes("login_slogin"));
    assert.notEqual(post.form.mm, encrypted.password);
    assert.equal(post.form.mmsfjm, "1");

    const bad = await loginAndImport(fetch, {
      account: "20240001",
      password: "nope",
      base: `${wrong.url}/jwglxt/`,
    });
    assert.equal(bad.ok, false);
    assert.equal(bad.message, "用户名或密码不正确");

    const code = await loginAndImport(fetch, {
      account: "20240001",
      password: captcha.password,
      base: `${captcha.url}/jwglxt/`,
    });
    assert.match(code.message, /验证码/);
  } finally {
    await encrypted.close();
    await wrong.close();
    await captcha.close();
  }
});
