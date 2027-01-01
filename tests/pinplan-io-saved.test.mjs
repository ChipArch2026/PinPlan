import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ioArtifacts } from '../tools/pinplan/io-output.mjs';
import { compareSavedRing } from '../tools/pinplan/io-saved.mjs';

const read = name => readFileSync(new URL('../tools/pinplan/examples/' + name, import.meta.url), 'utf8');
const workspace = JSON.parse(read('ring32.json'));
const placement = read('native-placement.tsv');
const saved = read('native-saved.tsv');
const stream = read('native-stream.json');
const run = (oa, gds) => ioArtifacts(workspace, placement, undefined, oa, gds);
const original = run(saved, stream);
const audit = (oa, gds) => compareSavedRing(original.report.native.rows, original.report.readback, oa, gds);
function mutateStream(change) {
  const data = JSON.parse(stream);
  change(data);
  return JSON.stringify(data);
}
function mutatePad(change) {
  return saved.replace(/^PAD_9\t[^\r\n]+/m, line => {
    const row = line.split('\t');
    change(row);
    return row.join('\t');
  });
}
function fails(result, code) {
  assert.equal(result.ok, false, code);
  assert.ok(result.issues.some(i => i.code === code), JSON.stringify(result.issues.slice(0, 3)));
}
function blocked({ report, files }) {
  assert.equal(report.ready, false);
  assert.equal(report.nativeReady, false);
  assert.deepEqual(report.backend.files, []);
  for (const name of ['native-plan.json', 'create-ring.il', 'create-metal-test.il', 'pad-ring.def',
    'io-constraints.tcl', 'pad-placement.csv']) assert.equal(Object.hasOwn(files, name), false, name);
}

test('真实 OA 独立复开和 GDS 几何均匹配，未保留实例名时不能宣称身份核实或签核', () => {
  const { report, files } = original;
  const r = report.saved;
  assert.equal(report.nativeReady, true);
  assert.equal(r.ok, true);
  assert.equal(r.approved, false);
  assert.deepEqual(r.summary, { expected: 151, observed: 151, matched: 151, masters: 17, offGrid: 0 });
  assert.equal(r.dbuPerUm, 1000);
  assert.equal(r.gridDBU, 5);
  assert.equal(r.stream.byGeometry, 151);
  assert.equal(r.stream.matched, 151);
  assert.equal(r.stream.identity, false);
  assert.equal(r.stream.nativeVerified, false);
  assert.equal(r.stream.approved, false);
  assert.equal(JSON.parse(files['native-plan.json']).rows.length, 151);
  assert.equal(files['saved-instances.csv'].trim().split('\n').length, 152);
  assert.match(files['verify-saved.il'], /ppRingVerifySaved/);
  assert.deepEqual(new Set(r.rows.map(x => x.orient)), new Set(['R0', 'R90', 'R180', 'R270']));
  assert.ok(r.rows.some(x => x.masterBox[0] !== -x.masterBox[2]));
  const oaOnly = run(saved).report.saved;
  assert.equal(oaOnly.ok, true);
  assert.equal(oaOnly.stream, null);
});

test('旧版放置读回失败同样关闭后端输出，缺少上游记录不能越级验证', () => {
  const stale = placement.replace('PAD_11\t', 'PAD_10\t');
  const v = ioArtifacts(workspace, stale);
  assert.equal(v.report.readback.ok, false);
  blocked(v);
  blocked(ioArtifacts(workspace, stale, undefined, saved, stream));
  assert.throws(() => ioArtifacts(workspace, undefined, undefined, saved));
  assert.throws(() => run(undefined, stream));
});

test('独立复开拒绝错目标、重复与缺失、非整数 DBU、错误单位和截断记录', () => {
  const v = run(saved.replace('PP_RING_final', 'PP_RING_other'));
  blocked(v);
  fails(JSON.parse(v.files['saved-audit.json']), 'OA_TARGET');
  const duplicate = audit(mutatePad(row => { row[0] = 'PAD_8'; }));
  fails(duplicate, 'OA_EXTRA');
  fails(duplicate, 'OA_MISSING');
  for (const bad of [saved.replace('\tum', '\tnm'), saved.replace('END\t151', 'END\t150'),
    saved.replace('0.005000000000', '0.000500000000'), mutatePad(row => { row[5] = '-736.0001'; })])
    fails(audit(bad), 'SAVED_INPUT');
});

test('原点、偏心主单元及制造网格单独复核，外框相同也能发现错误', () => {
  const off = audit(mutatePad(row => { row[5] = '-736.001'; }));
  fails(off, 'OA_DIFFERENCE');
  assert.equal(off.summary.offGrid, 1);
  const diff = off.rows.find(r => r.pad === 'PAD_9').differences;
  for (const key of ['origin', 'transform', 'grid']) assert.ok(diff.includes(key), key);
  // R180 下平移主单元和实例原点相同距离，世界坐标外框仍然完全相同。
  const moved = audit(mutatePad(row => { for (const k of [5, 7, 9]) row[k] = String(+row[k] + 1); }));
  fails(moved, 'OA_DIFFERENCE');
  assert.ok(moved.rows.some(x => x.differences.includes('masterBox')));
  for (const [k, value] of [[1, 'PP_OTHER'], [2, 'ANA33'], [4, 'R0'], [11, '-788.505']])
    fails(audit(mutatePad(row => { row[k] = value; })), 'OA_DIFFERENCE');
});

test('流文件拒绝重复顶替、错误顶层、额外图形、错误坐标、伪造签核及名实不符', () => {
  const v = run(saved, mutateStream(d => { d.rows[1] = d.rows[0]; }));
  blocked(v);
  fails(v.report.saved, 'STREAM_UNRESOLVED');
  fails(v.report.saved, 'STREAM_MISSING');
  for (const [code, change] of [
    ['STREAM_TOP', d => { d.top = 'OTHER'; }],
    ['STREAM_TOP_SHAPES', d => { d.topShapes = 1; }],
    ['STREAM_COUNT', d => { d.rows.pop(); }],
    ['STREAM_UNRESOLVED', d => { d.rows[0].origin[0]++; }],
    ['STREAM_MISMATCH', d => { d.rows[0].pad = 'PAD_9'; }],
    ['SAVED_INPUT', d => { d.rows[0].box[0] += 0.1; }],
    ['SAVED_INPUT', d => { d.approved = true; }],
    ['SAVED_INPUT', d => { d.sourceSha256 = 'bad'; }]
  ]) fails(audit(saved, mutateStream(change)), code);
});
