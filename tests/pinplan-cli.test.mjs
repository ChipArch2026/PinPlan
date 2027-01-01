import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeProject } from '../tools/pinplan/inputs.mjs';
import { artifacts } from '../tools/pinplan/outputs.mjs';

const cli = fileURLToPath(new URL('../tools/pinplan/cli.mjs', import.meta.url));
const project = {
  name: '时钟输入',
  ports: [{ name: 'clk', kind: 'clock', direction: 'input', voltage: '1.8', standard: 'LVCMOS18', pin: 'C1' }],
  pins: [{ pin: 'C1', kind: 'clock', direction: 'input', bank: '1', voltage: '1.8', standards: 'LVCMOS18' }],
};

async function setup(t, files = {}) {
  const root = await realpath(tmpdir());
  const dir = await mkdtemp(path.join(root, 'pinplan-cli-'));
  t.after(async () => {
    assert.equal(await realpath(dir), dir);
    assert.equal(path.dirname(dir), root);
    await rm(dir, { recursive: true, force: true });
  });
  for (const [file, contents] of Object.entries(files)) await writeFile(path.join(dir, file), contents);
  const run = (status, ...args) => {
    const result = spawnSync(process.execPath, [cli, ...args], { cwd: dir, encoding: 'utf8', timeout: 10000 });
    assert.ifError(result.error);
    assert.equal(result.status, status, result.stderr + result.stdout);
    return result;
  };
  const read = file => readFile(path.join(dir, file), 'utf8');
  return { dir, read, run };
}

test('PinPlan CLI · 默认只读并支持含空格的中文路径及 UTF-8 BOM', async t => {
  const file = '工程 A.json';
  const source = '\uFEFF' + JSON.stringify(project);
  const { dir, read, run } = await setup(t, { [file]: source });
  const { stdout } = run(0, '--project', file);
  assert.match(stdout, /时钟输入 · 端口 1 · 管脚 1 · 冲突 0 · 待定 0/);
  assert.deepEqual(await readdir(dir), [file]);
  assert.equal(await read(file), source);
});

test('PinPlan CLI · 独立双表与工程 JSON 输出一致，不覆盖已有文件或目录', async t => {
  const { dir, read, run } = await setup(t, {
    'ports.csv': 'name,kind,direction,voltage,standard,pin\nclk,clock,input,1.8,LVCMOS18,C1\n',
    'pins.csv': 'pin,kind,direction,bank,voltage,standards\nC1,clock,input,1,1.8,LVCMOS18\n',
  });
  const opts = ['--ports', 'ports.csv', '--pins', 'pins.csv', '--out'];
  run(0, ...opts, '检查结果');
  const expected = artifacts(normalizeProject({ ...project, name: 'ports' }));
  for (const file of ['project.json', 'report.json', 'ports.csv', 'pins.csv', 'pinout.csv']) {
    assert.ok(Object.hasOwn(expected, file));
  }
  assert.deepEqual((await readdir(path.join(dir, '检查结果'))).sort(), Object.keys(expected).sort());
  for (const [file, data] of Object.entries(expected)) assert.equal(await read('检查结果/' + file), data);
  await writeFile(path.join(dir, '检查结果', 'project.json'), '原有数据');
  assert.match(run(1, ...opts, '检查结果').stderr, /已存在/);
  assert.equal(await read('检查结果/project.json'), '原有数据');
  const source = await read('pins.csv');
  assert.match(run(1, ...opts, 'pins.csv').stderr, /已存在/);
  assert.equal(await read('pins.csv'), source);
});

test('PinPlan CLI · 有冲突时仍交付报告，不输出草案，冲突退出码优先于待定', async t => {
  const bad = { ...project, ports: [{ ...project.ports[0], voltage: '3.3' }, { name: 'spare' }] };
  const { dir, read, run } = await setup(t, { 'bad.json': JSON.stringify(bad) });
  const { stdout } = run(2, '--project', 'bad.json', '--out', 'review');
  assert.match(stdout, /\[冲突\].*clk.*C1/);
  assert.match(stdout, /\[待定\].*spare/);
  assert.ok((await readdir(path.join(dir, 'review'))).includes('report.json'));
  assert.ok(!(await readdir(path.join(dir, 'review'))).includes('draft.xdc'));
  assert.equal(JSON.parse(await read('review/project.json')).ports[0].voltage, '3.3');
});

test('PinPlan CLI · 建议分配在副本上完成，未开启时保留待定', async t => {
  const pending = { ...project, ports: [{ ...project.ports[0], pin: '' }] };
  const source = JSON.stringify(pending);
  const { dir, read, run } = await setup(t, { 'pending.json': source });
  const opts = ['--project', 'pending.json'];
  assert.match(run(3, ...opts).stdout, /\[待定\].*clk/);
  assert.match(run(0, ...opts, '--suggest').stdout, /clk → C1/);
  assert.deepEqual(await readdir(dir), ['pending.json']);
  run(0, ...opts, '--suggest', '--out', 'candidate');
  assert.equal(JSON.parse(await read('candidate/project.json')).ports[0].pin, 'C1');
  assert.equal(await read('pending.json'), source);
});

test('PinPlan CLI · RTL 选择顶层、展开总线，缺电气资料不报通过', async t => {
  const { read, run } = await setup(t, {
    'multi.SV': 'module other(input x); endmodule\nmodule top(input [1:0] data); endmodule',
    'pins.csv': 'pin,kind,direction,bank,voltage,standards\nC1,io,input,1,1.8,LVCMOS18\n',
  });
  const opts = ['--ports', 'multi.SV', '--pins', 'pins.csv', '--out', 'rtl'];
  run(1, ...opts);
  run(3, ...opts, '--top', 'top', '--suggest');
  const result = JSON.parse(await read('rtl/project.json'));
  assert.equal(result.name, 'top');
  assert.deepEqual(result.ports.map(port => port.name).sort(), ['data[0]', 'data[1]']);
  assert.ok(result.ports.every(port => !port.pin && !port.standard));
});

test('PinPlan CLI · 提供帮助并拒绝歧义参数、无效文件，不产生输出', async t => {
  const { dir, run } = await setup(t, {
    'ok.json': JSON.stringify(project), 'bad.json': '{', 'invalid.json': Buffer.from([255, 254]),
  });
  assert.match(run(0, '--help').stdout, /--suggest/);
  for (const args of [
    [], ['--unknown'], ['--project'], ['--project', 'ok.json', '--project', 'ok.json'],
    ['--project', 'ok.json', '--ports', 'a.csv'], ['--ports', 'a.csv'],
    ['--project', 'ok.json', '--top', 'x'], ['--ports', 'a.csv', '--pins', 'b.csv', '--top', 'x'],
    ['--project', 'bad.json'], ['--project', 'invalid.json'], ['--project', 'missing.json'],
    ['--project', '.'], ['--project', 'ok.json', '--suggest', '--suggest'],
  ]) {
    assert.match(run(1, ...args, '--out', 'unused').stderr, /PinPlan/);
  }
  assert.deepEqual((await readdir(dir)).sort(), ['bad.json', 'invalid.json', 'ok.json']);
});
