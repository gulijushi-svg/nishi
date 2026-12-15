import assert from 'node:assert/strict';
import test from 'node:test';
const installed = new URL('../integration/host-kits.mjs', import.meta.url);
const { root, useHostKits } = await import(installed);

let trace, succeeded, statHook, pickerHook;
const lines = ['模拟 A 的合成课程 · 90 分'];
const title = '泥石 · 学业成绩';
const term = '2026–27 学年第一学期';
const ctx = {};
const constPath = ['mock-destination.pdf'];
function defer() {
  let resolve;
  const promise = new Promise(result => { resolve = result; });
  return { promise, resolve };
}
const hooks = useHostKits({
  '@kit.AbilityKit': { common: {} },
  '@kit.CoreFileKit': {
    picker: {
      DocumentSaveOptions: class {},
      DocumentViewPicker: class { async save() {
        trace.push('picker');
        if (pickerHook) await pickerHook();
        return constPath;
      } }
    },
    fileIo: {
      OpenMode: { WRITE_ONLY: 1 },
      async open(destination) { trace.push('open'); return { fd: destination }; },
      async stat() { trace.push('stat'); if (statHook) await statHook(); return { size: 0 }; },
      async write(_, data) { trace.push('write'); succeeded = data; return data.length; },
      async fsync() { trace.push('fsync'); },
      async close() { trace.push('close'); }
    }
  }
});
const { saveStudyPdf } = await import(new URL('features/study/StudyPdf.ets', root));
hooks.deregister();

function reset() { trace = []; succeeded = undefined; statHook = undefined; pickerHook = undefined; }

test('Changing owner while waiting for system picker writes no old grades or filesystem handle', { timeout: 3000 }, async () => {
  reset();
  const entered = defer(), released = defer();
  pickerHook = async () => { entered.resolve(); await released.promise; };
  let current = 'owner-A';
  const save = saveStudyPdf(ctx, title, term, lines, () => current === 'owner-A');
  await entered.promise;
  current = 'owner-B';
  released.resolve();
  assert.equal(await save, false);
  assert.deepEqual(trace, ['picker']);
  assert.equal(succeeded, undefined);
});

test('Changing term while validating the file handle closes it but writes no bytes', { timeout: 3000 }, async () => {
  reset();
  const entered = defer(), released = defer();
  statHook = async () => { entered.resolve(); await released.promise; };
  let owned = true;
  const save = saveStudyPdf(ctx, title, term, lines, () => owned);
  await entered.promise;
  owned = false;
  released.resolve();
  assert.equal(await save, false);
  assert.deepEqual(trace, ['picker', 'open', 'stat', 'close']);
  assert.equal(succeeded, undefined);
});

test('The authorized selected document still produces a PDF with the same scope', async () => {
  reset();
  assert.equal(await saveStudyPdf(ctx, title, term, lines, () => true), true);
  assert.deepEqual(trace, ['picker', 'open', 'stat', 'write', 'fsync', 'close']);
  assert.match(succeeded, /^%PDF/);
  assert.doesNotMatch(succeeded, /student|jwgl|cookie/i);
});
