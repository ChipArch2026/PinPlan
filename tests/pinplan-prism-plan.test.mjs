import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { prismExample } from '../tools/pinplan/examples.mjs';
import { normalizeProject } from '../tools/pinplan/inputs.mjs';
import { fitLoop } from '../tools/pinplan/loop-plan.mjs';
import { assessProject } from '../tools/pinplan/checks.mjs';

const source=['bridge-multi.tsv','openings.csv'].map(f=>readFileSync(new URL('../tools/pinplan/examples/'+f,import.meta.url),'utf8'));
const sample=mode=>prismExample(...source,mode);
const wire=(rows,id='B17B')=>rows.find(r=>r.wire===id);
const rotated={id:'Tilt',kind:'rotated',angle:-32,xMin:-1281.5,xMax:-1279.5,yMin:1081.375,yMax:1083.375,zMin:-100,zMax:240,minGap:4};
const prism={id:'Bottom',kind:'prism',minGap:4,zMin:-100,zMax:240,
  points:[[-1281.5,1081.375],[-1279.5,1081.375],[-1279.5,1083.375],[-1280,1083.375],[-1280,1082.875],[-1281.5,1082.875]]};
function accept(raw,id='B17B'){
  const p=normalizeProject(raw),saved=structuredClone(p),expected=structuredClone(p);
  const initial=assessProject(p).geometry;
  const result=fitLoop(p,id),{project,before,after,beforeSpace,afterSpace,review}=result,g=review.geometry;
  assert.deepEqual(p,saved);
  assert.notEqual(after.height,before.height);
  wire(expected.wireLoops,id).points[0][2]=wire(project.wireLoops,id).points[0][2];
  assert.deepEqual(project,expected);
  assert.deepEqual(review,assessProject(project));
  assert.deepEqual(beforeSpace,wire(initial.space.rows,id));
  assert.deepEqual(afterSpace,wire(g.space.rows,id));
  assert.deepEqual([beforeSpace.status,afterSpace.status,after.status],['error','ok','ok']);
  for(const key of ['wires','dual','tolerance','projection','spacing','sweep'])assert.deepEqual(g[key],initial[key],key);
  assert.equal(g.loops.summary.checkedPairs,435);
  assert.equal(g.space.summary.checked,30*p.packageSpace.length);
  assert.ok(!review.issues.some(i=>i.wires?.includes(id)));
  return result;
}
function reject(p,reason){
  const saved=structuredClone(p);
  assert.throws(()=>fitLoop(p,'B17B'),reason);
  assert.deepEqual(p,saved);
}

test('异形结构调整 · 只降低 B17B 峰点，复核 435 对三维线距和 120 项结构净距',()=>{
  const p=sample(),saved=structuredClone(p);
  const {project,before,after,beforeSpace,review}=accept(p);
  assert.deepEqual(beforeSpace.codes,['SPACE_ROTATED','SPACE_PRISM']);
  assert.deepEqual([before.status,before.height,after.height],['ok',200,170]);
  assert.deepEqual(project,sample('ok'));
  assert.deepEqual(review.issues,[]);
  project.packageSpace.find(t=>t.kind==='prism').points[0][0]=42;
  project.packageSpace.find(t=>t.kind==='rotated').angle=-13;
  assert.deepEqual(p,saved);
  for(const rows of [p.packageSpace,p.wireLoops,p.oa.wires,p.die])rows.reverse();
  delete p.wireSweep;
  assert.equal(accept(p).after.height,170);
});

test('低处异形障碍 · 旋转盒和凹棱柱分别阻挡 B01，允许仅通过升弧修复',()=>{
  for(const [rule,code] of [[rotated,'SPACE_ROTATED'],[prism,'SPACE_PRISM']]){
    const p=sample('ok');p.packageSpace.push(rule);
    const {before,after,beforeSpace,review}=accept(p,'B01');
    assert.deepEqual([before.height,after.height],[160,180]);
    assert.deepEqual(beforeSpace.codes,[code]);
    assert.deepEqual(review.issues,[]);
  }
});

test('中值候选引入另一旋转盒冲突时继续搜索，无解时不改结构、轮廓或限值',()=>{
  const p=sample();
  p.packageSpace.push({...rotated,xMin:1279,xMax:1281,yMin:-1095.875,yMax:-1093.875,zMin:245,zMax:255});
  const trial=structuredClone(p);
  wire(trial.wireLoops).points[0][2]=250;
  const g=assessProject(normalizeProject(trial)).geometry;
  assert.equal(wire(g.space.rows).peer,'Tilt');
  assert.equal(wire(g.space.rows).status,'error');
  const {after,review}=accept(p);
  assert.notEqual(after.height,170);
  assert.deepEqual(review.issues,[]);
  wire(p.wireLoops).minHeight=165;
  reject(p,/未找到/);
});

test('已有其他棱柱问题仍可见，缺少转角、轮廓或上下限时拒绝调整',()=>{
  const p=sample();p.packageSpace.push({...prism,zMax:500});
  const prior=assessProject(normalizeProject(p)).issues.filter(i=>!i.wires.includes('B17B'));
  assert.deepEqual(prior.map(i=>i.code),['SPACE_PRISM']);
  assert.deepEqual(accept(p).review.issues,prior);
  for(const [kind,k] of [['rotated','angle'],['prism','points'],['rotated','xMax'],['prism','zMin'],['prism','minGap']]){
    const q=sample();q.packageSpace.find(r=>r.kind===kind)[k]=null;
    reject(q,/未核对/);
  }
  reject(sample('ok'),/没有可调整/);
});
