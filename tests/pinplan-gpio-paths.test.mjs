import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { reviewGpioPaths, gpioPathFiles } from '../tools/pinplan/io-gpio-paths.mjs';

const root=fileURLToPath(new URL('../tools/pinplan/',import.meta.url));
const file=k=>JSON.parse(readFileSync(join(root,'examples',k+'.json'),'utf8'));
const input=['gpio-paths','mpw7-programmed','gpio-corners'].map(file);
const audit=await reviewGpioPaths(...input);
test('固定版本的门级网、局部布线与 494 位接点复算一致，跨版本模型不作实测结论',()=>{
 const s=audit.summary;
 assert.deepEqual([s.gpios,s.bits,s.paths,s.shapes,s.cuts,s.differences,s.verifiedActivations],[38,494,532,9956,2492,1,0]);
 assert.equal(audit.approved,false);assert.notEqual(audit.openPdks,audit.modelRevision);
 assert.ok(audit.rows.every(r=>r.effectiveOe===null&&r.activation==='unverified'));
 assert.ok(audit.rows.every(r=>r.paths.length===14&&r.bus.length===13));
 assert.equal(new Set(audit.rows.flatMap(r=>r.paths.map(t=>t.net))).size,532);
 assert.deepEqual(audit.rows.filter(r=>r.differences.length).map(r=>[r.gpio,...r.differences]),[[29,3]]);
 assert.equal(audit.rows[29].scenarios.layout.disabled,0);assert.equal(audit.rows[29].scenarios.gate.disabled,1);
});
test('复位使能经复用，接收弧 when 与输入禁用和用户角色分别核对',()=>{
 for(const src of ['rtl','gate','layout']){
  const s=audit.summary.scenarios[src];
  assert.deepEqual([s.oeLow,s.oeHigh,s.oeUnknown],[8,25,5]);
  assert.deepEqual(s.when.tx0,{conditional:1,no:35,unknown:2});
  assert.deepEqual(s.when.tx1,{conditional:0,no:38,unknown:0});
  assert.deepEqual(s.when.rx,{conditional:38,no:0,unknown:0});
  assert.equal(s.rxInput,src==='layout'?38:37);
  const items=fn=>audit.rows.filter(r=>fn(r.scenarios[src])).map(r=>r.gpio);
  assert.deepEqual(items(t=>t.tx0==='conditional'),[29]);
  assert.deepEqual(items(t=>t.tx0==='unknown'),[0,1]);
  assert.deepEqual(items(t=>t.oe==null),[0,1,35,36,37]);
  assert.deepEqual(items(t=>t.userInput),[8,9,21,22,23,24]);
  assert.notEqual(audit.rows[21].scenarios[src].reg,audit.rows[21].scenarios[src].oe);
 }
});
test('拒绝篡改路径、控制位、来源和不相容时序表，异步复核使用同一份快照',async()=>{
 for(const edit of [a=>a[0].rows[29].paths[5].endpoints++,a=>a[0].rows[0].effectiveOe=0,a=>a[1].rows[29].layout='1808',
   a=>a[2].arcs[0].when='true',a=>a[0].reference.bits.OEB=4,a=>a[0].sources.gate.path='unrelated.v']){
  const copy=structuredClone(input);edit(copy);await assert.rejects(reviewGpioPaths(...copy));
 }
 const copy=structuredClone(input),pending=reviewGpioPaths(...copy);
 copy[0].rows[0].bus=[];copy[1].rows.length=0;copy[2].arcs.length=0;
 assert.deepEqual(await pending,audit);
});
test('路径报告含来源及 114 项条件和 532 项网络，CLI 返回已有差异，混用参数不产出文件',()=>{
 const files=gpioPathFiles(audit);
 assert.equal(files['gpio-net-paths.csv'].trim().split('\r\n').length,533);
 assert.equal(files['gpio-conditions.csv'].trim().split('\r\n').length,115);
 assert.match(files['gpio-conditions.csv'],/conditionalUserInput/);
 const dir=mkdtempSync(join(tmpdir(),'pinplan-conditions-'));
 try{
  const args=['io-cli.mjs','--gpio-paths','examples/gpio-paths.json','--programmed','examples/mpw7-programmed.json','--gpio-library','examples/gpio-corners.json'];
  const run=(out,more=[])=>spawnSync(process.execPath,[...args,...more,'--out',join(dir,out)],{cwd:root,encoding:'utf8'});
  assert.equal(run('ok').status,2);
  assert.equal(run('bad',['--query','examples/gpio-query.json']).status,1);
  assert.equal(existsSync(join(dir,'bad')),false);
  for(const [name,text] of Object.entries(files))assert.equal(readFileSync(join(dir,'ok',name),'utf8'),text);
 }finally{rmSync(dir,{recursive:true,force:true})}
});
