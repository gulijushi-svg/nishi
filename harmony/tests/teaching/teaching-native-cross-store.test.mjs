import assert from 'node:assert/strict';
import test from 'node:test';
const installed = new URL('../integration/host-kits.mjs', import.meta.url);
const { root, useHostKits } = await import(installed);

const files = new Map();
const props = new Map();
globalThis.AppStorage = { get: key => props.get(key), setOrCreate: (key, value) => props.set(key, value) };
const ctx = { filesDir: '/simulated/app' };
const fileIo = {
  OpenMode: { CREATE: 1, WRITE_ONLY: 2, TRUNC: 4 },
  async access(path) { return files.has(path); },
  async readText(path) { return files.get(path); },
  accessSync(path) { return files.has(path); },
  readTextSync(path) { return files.get(path); },
  async open(path) { files.set(path, ''); return { fd: path }; },
  async write(fd, content) { files.set(fd, content); return Buffer.byteLength(content); },
  async fsync() {},
  async close() {},
  async rename(from, to) { files.set(to, files.get(from)); files.delete(from); },
  async unlink(path) { files.delete(path); },
};
const hooks = useHostKits({
  '@kit.AbilityKit': { common: {} },
  '@kit.BasicServicesKit': { BusinessError: Error },
  '@kit.CoreFileKit': { fileIo },
});
const { Course, initialSchedule, saveCourse } = await import(new URL('features/schedule/ScheduleModel.ts', root));
const { commitSchedule, readSchedule } = await import(new URL('features/schedule/ScheduleStore.ets', root));
const { replaceAcademicSchedule, selectScheduleTerm } = await import(new URL('features/schedule/ScheduleTermStore.ets', root));
const { AcademicTerm } = await import(new URL('features/study/AcademicData.ets', root));
const { fetchWebGrades } = await import(new URL('features/study/AcademicFeed.ets', root));
hooks.deregister();

const feed = name => JSON.stringify({ kbList: [{ kcmc: name, xqj: 1, jcs: '1-2', zcd: '1-8' }] });

function actualGradeFeed(firstError, backup = '{"items":[{"kcmc":"合成课","cj":"91","xf":"4.0","jd":"4.1"}]}') {
  const calls = [];
  return {
    calls,
    active: () => true,
    async read(query) {
      calls.push(query.path);
      if (calls.length === 1) throw new Error(firstError);
      return backup;
    }
  };
}

test('Grade query must not retry backup after expired login or server throttling', async () => {
  for (const code of ['SESSION_EXPIRED', 'RATE_LIMITED']) {
    const feed = actualGradeFeed(code);
    await assert.rejects(fetchWebGrades(feed, new AcademicTerm(2025, 2)), error => error.message === code);
    assert.equal(feed.calls.length, 1, `redundant second request after ${code}`);
  }
});

test('Grade query still uses original backup path for an unsupported result, never via synthetic data', async () => {
  const feed = actualGradeFeed('GRADE_QUERY_FAILED');
  assert.equal((await fetchWebGrades(feed, new AcademicTerm(2025, 2))).rows[0].title, '合成课');
  assert.deepEqual(feed.calls.map(path => path.split('?')[0]), [
    '/jwglxt/cjcx/cjcx_cxXsgrcj.html', '/jwglxt/cjcx/cjcx_cxDgXscj.html'
  ]);
});

test('A current-term-only sync cannot reactivate a different term after the user has explicitly switched', async () => {
  files.clear();
  const initial = initialSchedule(Date.parse('2026-09-07T08:00:00+08:00'));
  const manual = Object.assign(new Course(), { name: '合成自建课', weeks: [1] });
  await commitSchedule(ctx, saveCourse(initial, manual));
  await replaceAcademicSchedule(ctx, feed('上期数据'), 2025, 2, 'teaching');
  const original = await replaceAcademicSchedule(ctx, feed('本期数据'), 2026, 1, 'teaching');
  // Captured sync target is original (2026,1). Concurrent UI navigation changes to 2025,2.
  const changed = await selectScheduleTerm(ctx, original, 2025, 2);
  assert.equal(changed.academicYear, 2025);
  // Guard should be validated under the store's existing `switching` lock, not by a UI-side read.
  await assert.rejects(replaceAcademicSchedule(ctx, feed('本期晚到请求'), 2026, 1, 'teaching', true), /TERM_CHANGED/);
  const after = await readSchedule(ctx);
  assert.equal(after.revision, changed.revision);
  assert.deepEqual(after.courses.map(course => course.name), ['合成自建课', '上期数据']);
});
