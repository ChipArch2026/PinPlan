import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spaceExample,loopExample } from '../tools/pinplan/examples.mjs';
import { normalizeProject } from '../tools/pinplan/inputs.mjs';
import { fitLoop } from '../tools/pinplan/loop-plan.mjs';
import { assessProject } from '../tools/pinplan/checks.mjs';

const source=['bridge-multi.tsv','openings.csv'].map(f=>readFileSync(new URL('../tools/pinplan/examples/'+f,import.meta.url),'utf8'));
const sample=mode=>spaceExample(...source,mode);
const wire=(rows,id='B17B')=>rows.find(r=>r.wire===id);
const body={id:'Body',kind:'cavity',xMin:-2000,xMax:2000,yMin:-2000,yMax:2000,zMin:-100,minGap:8};
const lid={id:'Cover',kind:'lid',zMax:335,minGap:10};
const lowBox={id:'Rib',kind:'keepout',xMin:-1281.5,xMax:-1279.5,yMin:1081.375,yMax:1083.375,zMin:-100,zMax:240,minGap:4};
const custom=(rules,mode='ok')=>normalizeProject({...loopExample(...source,mode),packageSpace:rules});
const close=(a,b)=>assert.ok(Number.isFinite(a)&&Math.abs(a-b)<1e-8,a+' ≠ '+b);
function accept(p,id='B17B'){
  const saved=structuredClone(p),expected=structuredClone(p),initial=assessProject(p).geometry;
  const result=fitLoop(p,id),{project,before,after,beforeSpace,afterSpace,review}=result,g=review.geometry;
  assert.deepEqual(p,saved);
  const a=wire(expected.wireLoops,id),b=wire(project.wireLoops,id);
  const base=Math.max(a.dieZ,a.landZ);
  assert.notEqual(after.height,before.height);
  for(const [i,t] of a.points.entries()){
    close(b.points[i][2],base+(t[2]-base)/before.height*after.height);
    t[2]=b.points[i][2];
  }
  assert.deepEqual(project,expected);
  assert.deepEqual(review,assessProject(project));
  assert.deepEqual(before,wire(initial.loops.rows,id));
  assert.deepEqual(after,wire(g.loops.rows,id));
  assert.deepEqual(beforeSpace,wire(initial.space.rows,id));
  assert.deepEqual(afterSpace,wire(g.space.rows,id));
  assert.deepEqual([after.status,afterSpace.status,afterSpace.violations],['ok','ok',0]);
  assert.ok(afterSpace.margin>=-1e-7&&after.heightMargin>=-1e-7&&after.margin>=-1e-7);
  for(const key of ['wires','dual','tolerance','projection','spacing','sweep'])assert.deepEqual(g[key],initial[key],key);
  assert.equal(g.loops.summary.checkedPairs,435);
  assert.equal(g.space.summary.checked,30*p.packageSpace.length);
  assert.ok(!review.issues.some(i=>i.wires?.includes(id)));
  return result;
}
function reject(p,reason,id='B17B'){
  const saved=structuredClone(p);
  assert.throws(()=>fitLoop(p,id),reason);
  assert.deepEqual(p,saved);
}

test('仅封装结构冲突 · 只将 B17B 中间点 Z 从 280 调到 250，同时解除盖板与禁入盒冲突',()=>{
  const p=sample(),saved=structuredClone(p);
  const {project,before,after,beforeSpace,afterSpace,review}=accept(p);
  assert.deepEqual([before.status,before.height,after.height],['ok',200,170]);
  assert.deepEqual(beforeSpace.codes,['SPACE_LID','SPACE_KEEPOUT']);
  assert.equal(beforeSpace.violations,2);
  close(beforeSpace.margin,-12.4397068247);close(afterSpace.margin,8.9120381714);
  assert.deepEqual(project,sample('ok'));
  assert.deepEqual(review.issues,[]);
  project.packageSpace[0].xMin=0;wire(project.wireLoops).points[0][2]=666;
  assert.deepEqual(p,saved);
});

test('低处禁入盒 · 下调无解时允许提高弧高，表格乱序和未启用线扫不影响定位',()=>{
  const p=custom([lowBox,lid,body]);
  delete p.wireSweep;
  for(const table of [p.oa.wires,p.die,p.wireSpacing,p.wireLoops,p.tolerances])table.reverse();
  const {before,after,beforeSpace,afterSpace,review}=accept(p,'B01');
  assert.deepEqual([before.status,before.height,after.height],['ok',160,180]);
  assert.deepEqual(beforeSpace.codes,['SPACE_KEEPOUT']);
  assert.equal(beforeSpace.gap,-10);
  close(afterSpace.gap,7.2311347891);
  assert.deepEqual(review.issues,[]);
});

test('线弧冲突 · 中值会侵入禁入盒时换用其他高度，不移动端点、其他线或结构',()=>{
  const obstacle={...lowBox,xMin:1279,xMax:1281,yMin:-1063,yMax:-1061,zMin:215,zMax:225};
  const p=custom([body,lid,obstacle],'edge');
  const trial=structuredClone(p);wire(trial.wireLoops,'B17A').points[0][2]=220;
  const g=assessProject(trial).geometry;
  assert.deepEqual([g.loops.summary.ok,g.space.summary.failed],[30,1]);
  const {beforeSpace,before,after,review}=accept(p,'B17A');
  assert.deepEqual([beforeSpace.status,before.status,after.height],['ok','error',120]);
  assert.deepEqual(review.issues,[]);
});

test('原有其他结构问题仍需呈现，调整后复查全部线对和结构',()=>{
  const p=custom([body,{...lid,zMax:285},{...lowBox,zMax:330}]);
  const prior=assessProject(p).issues.filter(i=>!i.wires.includes('B17B'));
  assert.deepEqual(prior.map(i=>i.code),['SPACE_KEEPOUT']);
  const {review}=accept(p);
  assert.deepEqual(review.issues,prior);
  assert.equal(review.geometry.space.summary.failed,1);
});

test('已证明一项超限时仍要求资料完整，不将缺失的结构、线弧或公差数据视作通过',()=>{
  for(const change of [
    p=>{p.packageSpace[0].xMin=null},
    p=>{p.packageSpace[1].minGap=null},
    p=>{p.packageSpace[2].zMin=null},
    p=>{wire(p.wireLoops,'B01').points=null},
    p=>{wire(p.wireSpacing,'B01').diameter=null},
    p=>{wire(p.wireSweep,'B01').maxSweep=null},
    p=>{wire(p.tolerances,'B01').landPosition=null}
  ]){
    const p=sample();change(p);
    reject(p,/未核对/);
  }
  reject(sample('ok'),/没有可调整/);
  reject(sample('missing'),/没有可调整|未核对/);
  reject(sample(),/线号/,'b17b');
});

test('不可行的盖板、腔壁或禁入盒不放宽约束，清除结构超限也不能新增线间冲突',()=>{
  reject(custom([body,lid,{...lowBox,zMax:500}]),/未找到/,'B01');
  reject(custom([{...body,xMax:1655},lid]),/未找到/);
  reject(custom([body,{...lid,zMax:195}]),/未找到/);
  // A 245 µm lid allows only heights up to 145 µm. All such heights
  // within the narrowed original interval now fail B17A/B17B clearance.
  const p=custom([body,{...lid,zMax:245}]);
  wire(p.wireLoops).minHeight=130;
  const trial=structuredClone(p);wire(trial.wireLoops).points[0][2]=220;
  const g=assessProject(trial).geometry;
  assert.equal(wire(g.space.rows).status,'ok');
  assert.ok(wire(g.loops.rows).codes.includes('LOOP_GAP'));
  reject(p,/未找到/);
});
