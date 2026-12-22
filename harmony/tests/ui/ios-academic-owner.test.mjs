import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import test from 'node:test';
import { compileFunction } from 'node:vm';

const installed = new URL('../../entry/src/main/ets/', import.meta.url);
const root = installed;
const from = name => readFileSync(new URL(name, root), 'utf8');
const dashboard = from('ui/Dashboard.ets');
const notice = from('features/study/NoticeCenter.ets');
const grades = from('features/study/AcademicPanel.ets');
const part = (source, first, last) => {
  const i = source.indexOf(first), j = source.indexOf(last, i + first.length);
  assert.ok(j > i && i >= 0, `extracting actual source methods ${first}`);
  return source.slice(i, j);
};
const dashboardPart = part(dashboard, '  private accountChanged()', '  private openCourse(');
const noticePart = part(notice, '  private owner()', '  private category(');
const academicPart = part(grades, '  private schoolAccount()', '  private sameTerm(');

class AcademicData { constructor() { this.rows = []; this.kind = ''; } }
class AcademicBook { constructor() { this.sets = []; this.doneTaskKeys = []; this.revision = 0; } }
class AcademicTerm { constructor(year, semester) { Object.assign(this, { year, semester }); } }
const scopeTerm = new AcademicTerm(2025, 1);
const gradeBook = (point, year = 2025) => ({ sets: [{ kind: 'grades', year, semester: 1, rows: [{ point }] }], doneTaskKeys: [], revision: 1 });
const noticeBook = (count, source) => ({ sets: [{ kind: 'notices', rows: Array.from({ length: count }, () => ({ unread: true, title: source })) }], doneTaskKeys: [], revision: 1 });
const context = {};
function later() {
  let resolve;
  const promise = new Promise(reply => { resolve = reply; });
  return { promise, resolve };
}
const owners = { A: 'a'.repeat(64), B: 'b'.repeat(64), C: 'c'.repeat(64), D: 'd'.repeat(64) };
function host(part, dictionaries) {
  return compileFunction(stripTypeScriptTypes('class Seen {\n' + part + '\n}\n') + '\nreturn new Seen()', Object.keys(dictionaries))(...Object.values(dictionaries));
}
function dashboardWidget(readAcademics) {
  const view = host(dashboardPart, {
    readAcademics, AcademicBook, AcademicData, DEMO_OWNER: 'offline-demo',
    academicTotals: rows => ({ gpa: rows[0]?.point ?? '—' }),
    coursework: rows => rows, courseChanges: rows => rows
  });
  const inbox = [];
  Object.assign(view, {
    visible: true, active: true, academicTicket: 0, realTeachingIdentity: owners.A, realNoticeIdentity: owners.C,
    getUIContext: () => ({ getHostContext: () => context }),
    onPending: n => { view.pending = n }, onUnread: n => inbox.push(n), unread: inbox,
  });
  return view;
}

test('Actual Dashboard ignores a stale A response after B has become the verified teaching owner', async () => {
  const started = later(), old = later(), observed = later(), read = [];
  const view = dashboardWidget(async (_ctx, owner) => {
    read.push(owner);
    if (owner === owners.A) { started.resolve(); return old.promise; }
    if (owner === owners.B) return gradeBook('3.22', 2026);
    if (owner === owners.C) return noticeBook(2, '独立通知来源 C');
    return new AcademicBook();
  });
  const task = view.refreshAcademics();
  await started.promise;
  assert.equal(read[0], owners.A);
  const setter = view.onUnread;
  view.onUnread = n => { setter(n); if (n === 2) observed.resolve(); };
  view.realTeachingIdentity = owners.B;
  view.accountChanged();
  assert.equal(view.gpa, '--');
  await observed.promise;
  assert.equal(view.gpa, '3.22');
  assert.match(view.gradeTerm, /26-27/);
  old.resolve(gradeBook('4.00', 2025));
  await task;
  assert.equal(view.gpa, '3.22');
  assert.equal(view.unread.at(-1), 2);
});

test('Dashboard bindings changing during an unresolved read cannot paint the old account before the next watcher runs', async () => {
  const started = later(), old = later();
  const view = dashboardWidget(async (_ctx, owner) => {
    if (owner === owners.A) { started.resolve(); return old.promise; }
    if (owner === owners.D) return noticeBook(7, '切换后的独立通知来源 D');
    return new AcademicBook();
  });
  const work = view.refreshAcademics();
  await started.promise;
  // Standalone robustness: simulate data binding arriving just before its watcher.
  view.realTeachingIdentity = owners.B;
  view.realNoticeIdentity = owners.D;
  old.resolve(gradeBook('4.00'));
  await work;
  assert.notEqual(view.gpa, '4.00');
});

test('Actual AcademicPanel owner watcher invalidates old grades and loads the new owner-only dataset', { timeout: 3000 }, async () => {
  const started = later(), old = later(), updated = later();
  const view = host(academicPart, {
    AcademicData, AcademicBook, AcademicTerm, schoolTerm: () => scopeTerm, recentTerms: () => [],
    findSet: (book, kind) => book.sets.find(set => set.kind === kind),
    readAcademics: async (_ctx, owner) => {
      if (owner === owners.A) { started.resolve(); return old.promise; }
      if (owner === owners.B) return gradeBook('3.33');
      return new AcademicBook();
    }
  });
  let display;
  Object.assign(view, {
    mounted: true, generation: 0, term: scopeTerm, realOwner: owners.A, destination: 'grades', realConnected: false,
    getUIContext: () => ({ getHostContext: () => context }),
  });
  Object.defineProperty(view, 'snapshot', {
    get: () => display, set: next => { display = next; if (next?.rows?.[0]?.point === '3.33') updated.resolve(); }
  });
  const stale = view.initialize();
  await started.promise;
  view.realOwner = owners.B;
  view.connectedChanged();
  assert.equal(view.snapshot.kind, '');
  await updated.promise;
  old.resolve(gradeBook('4.00'));
  await stale;
  assert.equal(view.snapshot.rows[0].point, '3.33');
});

test('Actual NoticeCenter owner change clears A immediately and no late local response replaces B', async () => {
  const started = later(), old = later();
  const view = host(noticePart, {
    AcademicData, AcademicBook, schoolTerm: () => scopeTerm,
    findSet: (book, kind) => book.sets.find(set => set.kind === kind),
    readAcademics: async (_ctx, owner) => {
      if (owner === owners.C) { started.resolve(); return old.promise; }
      return noticeBook(3, '合成通知 D');
    }
  });
  Object.assign(view, { alive: true, serial: 0, realOwner: owners.C, rebuild() {}, getUIContext: () => ({ getHostContext: () => context }) });
  const first = view.reload();
  await started.promise;
  view.realOwner = owners.D;
  await view.reload();
  old.resolve(noticeBook(1, '合成通知 C'));
  await first;
  assert.equal(view.copied.rows.length, 3);
  assert.equal(view.copied.rows[0].title, '合成通知 D');
});
