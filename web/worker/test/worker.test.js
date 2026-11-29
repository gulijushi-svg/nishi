import assert from "node:assert/strict";
import test from "node:test";
import worker, { clearHotCacheForTests } from "../src/index.js";
import { openSession } from "../src/session.js";
import { createMemoryStore } from "../src/store.js";
import { startMockJwgl } from "./mock-jwgl.js";

const SECRET = "test-secret-test-secret-test-secret";

test("login, calendar subscription, resync, and a second student stay separate", async (t) => {
  const mock = await startMockJwgl();
  t.after(() => mock.close());
  clearHotCacheForTests();
  const store = createMemoryStore();
  const env = {
    SESSION_SECRET: SECRET,
    ACADEMIC_BASE: `${mock.url}/jwglxt/`,
    RATE_LIMIT: "0",
    store,
  };
  const login = async (account, feedToken) => {
    const response = await worker.fetch(new Request("https://nishi.example/api/jw/login", {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: "https://gulijushi-svg.github.io" },
      body: JSON.stringify({
        account,
        password: mock.password,
        feedToken,
        xnm: 2026,
        term: 1,
        academicBase: "http://127.0.0.1:9/jwglxt/",
      }),
    }), env);
    return { status: response.status, body: await response.json(), cors: response.headers.get("access-control-allow-origin") };
  };

  const first = await login("20240001");
  assert.equal(first.status, 200);
  assert.equal(first.cors, "*");
  assert.equal(first.body.schedule.student.studentId, "20240001");
  assert.equal(first.body.schedule.courses.some((course) => course.name === "高等数学（上）"), true);
  assert.equal(first.body.grades.records.length, 3);
  assert.match(first.body.calendar.webcalUrl, /^webcal:\/\/nishi\.example\/calendar\/[A-Za-z0-9_-]{43}\.ics$/);
  assert.equal(JSON.stringify(first.body).includes(mock.password), false);
  const session = await openSession(first.body.token, SECRET);
  assert.equal(JSON.stringify(session).includes(mock.password), false);
  assert.equal(store.entries().some(([, value]) => JSON.stringify(value).includes(mock.password)), false);
  assert.equal(mock.requests.some((item) => item.path.includes("127.0.0.1:9")), false);

  const icsResponse = await worker.fetch(new Request(first.body.calendar.httpsUrl), env);
  const ics = await icsResponse.text();
  assert.equal(icsResponse.headers.get("content-type"), "text/calendar; charset=utf-8");
  assert.match(ics, /BEGIN:VCALENDAR/);
  assert.match(ics, /高等数学（上）/);
  assert.equal(ics.includes("演示同学"), false);

  const download = await worker.fetch(new Request(first.body.calendar.downloadUrl), env);
  assert.match(download.headers.get("content-disposition"), /attachment/);

  const again = await worker.fetch(new Request("https://nishi.example/api/import", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${first.body.token}` },
    body: JSON.stringify({ feedToken: first.body.calendar.token, xnm: 2026, term: 2 }),
  }), env);
  const synced = await again.json();
  assert.equal(again.status, 200, synced.message);
  assert.equal(synced.calendar.token, first.body.calendar.token);
  assert.equal(synced.schedule.term, 2);
  const spring = mock.requests.filter((item) => item.path.startsWith("/jwglxt/kbcx/"));
  assert.equal(spring.at(-1).form.xqm, "12");

  const second = await login("20240002", first.body.calendar.token);
  assert.equal(second.status, 200);
  assert.notEqual(second.body.calendar.token, first.body.calendar.token);
  const firstFeed = await (await worker.fetch(new Request(first.body.calendar.httpsUrl), env)).text();
  assert.match(firstFeed, /20270301T081000/);
  const secondFeed = await (await worker.fetch(new Request(second.body.calendar.httpsUrl), env)).text();
  assert.match(secondFeed, /20260907T081000/);
  assert.equal(secondFeed.includes("20270301T081000"), false);

  const missing = await worker.fetch(new Request("https://nishi.example/calendar/abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOP.ics"), env);
  assert.equal(missing.status, 404);
});

test("preflight, missing secret, and missing store are explicit", async () => {
  const preflight = await worker.fetch(new Request("https://nishi.example/api/login", { method: "OPTIONS" }), {});
  assert.equal(preflight.status, 204);
  const noSecret = await worker.fetch(new Request("https://nishi.example/api/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ account: "20240001", password: "x" }),
  }), { RATE_LIMIT: "0", store: createMemoryStore() });
  assert.equal(noSecret.status, 500);
  const health = await worker.fetch(new Request("https://nishi.example/api/health"), {
    SESSION_SECRET: SECRET,
    store: createMemoryStore(),
  });
  const body = await health.json();
  assert.equal(body.store, "memory");
  assert.equal(body.secret, true);
  assert.equal(body.academicHost, "jwgl.zznu.edu.cn");
});
