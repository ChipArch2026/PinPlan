import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spacingExample,projectionExample } from '../tools/pinplan/examples.mjs';
import { fitSpacing } from '../tools/pinplan/spacing-plan.mjs';
import { assessProject } from '../tools/pinplan/checks.mjs';

const source=['bridge-multi.tsv','openings.csv'].map(f=>readFileSync(new URL('../tools/pinplan/examples/'+f,import.meta.url),'utf8'));
const sample=mode=>spacingExample(...source,mode);
const wire=(rows,id='B26A')=>rows.find(r=>r.wire===id);
const land=p=>p.landing.find(r=>r.pin==='26');
const geometry=p=>assessProject(p).geometry;
const close=(a,b)=>assert.ok(Number.isFinite(a)&&Math.abs(a-b)<1e-9,a+' ≠ '+b);
function centerOnly(p){
  // The maximum die footprint costs 11 µm radius and 4 µm clearance.
  Object.assign(p.oa.openings.find(r=>r.cell==='GND0'&&r.window==='W1'),{width:30,height:30});
}
function narrowLead(p,height=88){
  p.regions.shapes=p.regions.shapes.filter(q=>q.pin!=='26');
  Object.assign(land(p),{width:100,height});
}
function reject(p,reason,id='B26A'){
  const saved=structuredClone(p);
  assert.throws(()=>fitSpacing(p,id),reason);
  assert.deepEqual(p,saved);
}
function accept(p,ends,id='B26A'){
  const original=structuredClone(p),wanted=structuredClone(p),initial=geometry(p);
  const result=fitSpacing(p,id),{project,before,after,review}=result,g=review.geometry;
  assert.deepEqual(p,original);
  for(const [side,get] of [['die',q=>q.die],['land',q=>q.oa.wires]]){
    if(!ends.includes(side))continue;
    const row=wire(get(wanted),id),{dx,dy}=wire(get(project),id);
    assert.notDeepEqual([dx,dy],[row.dx,row.dy]);
    Object.assign(row,{dx,dy});
  }
  // Only the specified offsets may differ, including in reordered tables.
  assert.deepEqual(project,wanted);
  assert.deepEqual(before,wire(initial.spacing.rows,id));
  assert.deepEqual(after,wire(g.spacing.rows,id));
  assert.deepEqual(review,assessProject(project));
  assert.deepEqual([before.status,after.status,after.violations],['error','ok',0]);
  assert.ok(after.margin>=-1e-7);
  for(const check of [g.dual,g.tolerance,g.projection,g.spacing])assert.equal(wire(check.rows,id).status,'ok');
  for(const check of [g.tolerance.die,g.tolerance.landing,g.projection,g.spacing])assert.equal(check.summary.unknownPairs,0);
  assert.equal(g.summary.complete,g.summary.total);
  assert.equal(g.summary.omitted,0);
  assert.ok(!review.issues.some(i=>i.wires?.includes(id)));
  return result;
}

test('线距候选 · 只将 B26A 两端 X 同减 0.75 µm，保持线长和偏角，复查全部 435 对',()=>{
  const p=sample(),saved=structuredClone(p);
  const {project,before,after,method,review}=accept(p,['die','land']);
  assert.equal(method,'两端等量平移');
  assert.deepEqual(project,sample('ok'));
  const a=wire(geometry(p).wires),b=wire(review.geometry.wires);
  assert.deepEqual([b.x1-a.x1,b.x2-a.x2,b.y1-a.y1,b.y2-a.y2],[-.75,-.75,0,0]);
  assert.deepEqual([b.length,b.angle],[a.length,a.angle]);
  const cos=740/Math.hypot(521.25,740);
  close(before.margin,46*cos-1-25-12);
  close(after.margin,46.75*cos-1-25-12);
  assert.deepEqual(review.issues,[]);
  assert.equal(review.geometry.spacing.summary.checkedPairs,435);
  assert.equal(wire(review.geometry.spacing.rows,'B26B').margin,after.margin);
  wire(project.wireSpacing).source='edited';wire(project.wireSpacing).diameter=1;
  wire(project.tolerances).diePosition=100;wire(project.die).dx=3;wire(project.oa.wires).dx=3;
  project.regions.shapes[0].points[0][0]=42;project.asic.maxAngle=3;land(project).minGap=2;
  assert.deepEqual(p,saved);
  assert.deepEqual(fitSpacing(p,'B26A').project,sample('ok'));
});

test('反向选择邻线时只移动 B26B，乱序输入仍取两线中更严的净距限值',()=>{
  const p=sample();
  wire(p.wireSpacing).minGap=12.1;
  wire(p.wireSpacing,'B26B').minGap=11.2;
  p.oa.wires.reverse();p.die.reverse();p.wireSpacing.reverse();p.tolerances.reverse();
  const {project,before,after,review}=accept(p,['die','land'],'B26B');
  assert.deepEqual([before.required,after.required,before.peer],[12.1,12.1,'B26A']);
  assert.ok(wire(project.die,'B26B').dx>0);
  assert.deepEqual(review.issues,[]);
});

test('优先平移会侵犯封装端公差净距时拒绝该点，保留原始矩形和所有工艺阈值',()=>{
  const p=sample();narrowLead(p);
  const trial=structuredClone(p);
  for(const list of [trial.die,trial.oa.wires])wire(list).dx-=.75;
  const g=geometry(trial);
  assert.deepEqual([wire(g.spacing.rows).status,wire(g.dual.rows).status,wire(g.projection.rows).status],['ok','ok','ok']);
  assert.equal(wire(g.tolerance.landing.rows).margin,-.75);
  const {project,review}=accept(p,['die','land']);
  assert.equal(wire(project.oa.wires).dx,-23);
  assert.deepEqual(review.issues,[]);
});

test('封装端沿负 X 无余量且 Y 仅可取中心，允许只移动裸片焊点',()=>{
  const p=sample();narrowLead(p,54);
  land(p).width=102;
  wire(p.oa.wires).dx=-24;
  assert.equal(wire(geometry(p).tolerance.landing.rows).margin,0);
  const {method,review}=accept(p,['die']);
  assert.equal(method,'仅移动裸片焊点');
  assert.deepEqual(review.issues,[]);
});

test('裸片仅可取中心时只移动封装端，重新计算投影后拒绝会新增最坏长度超限的候选',()=>{
  const p=sample();centerOnly(p);
  const window=wire(geometry(p).tolerance.die.rows);
  assert.deepEqual([window.fits,window.usableWidth,window.usableHeight],[true,0,0]);
  const {method,project,review}=accept(p,['land']);
  assert.equal(method,'仅移动封装落点');
  assert.deepEqual(review.issues,[]);
  // The candidate stays below the nominal length limit but exceeds it
  // after independently applying both position tolerances.
  p.asic.maxLength=906.2;
  project.asic.maxLength=906.2;
  assert.equal(wire(geometry(p).projection.rows).status,'ok');
  const g=geometry(project);
  assert.equal(wire(g.spacing.rows).status,'ok');
  assert.ok(wire(g.wires).length<906.2);
  assert.deepEqual(wire(g.projection.rows).codes,['PROJ_LENGTH']);
  reject(p,/未找到/);
});

test('既有邻线问题仍需呈现，标称净距已不足也能独立修正目标线',()=>{
  const p=sample();
  wire(p.oa.wires,'B04B').dy=35;
  wire(p.wireSpacing).minGap=12.8;
  const initial=assessProject(p);
  const prior=initial.issues.filter(i=>!i.wires.includes('B26A'));
  assert.ok(prior.some(i=>i.code==='LAND_KEEPOUT_EDGE'));
  assert.equal(initial.geometry.spacing.summary.newFailures,0);
  const {before,review}=accept(p,['die','land']);
  assert.ok(before.nominalGap<before.required);
  assert.deepEqual(review.issues,prior);
});

test('旧工程、未知线、待定项和已通过的线拒绝调整，原工程不变',()=>{
  reject(projectionExample(...source,'ok'),/规则/);
  reject(sample('ok'),/没有可调整/);
  reject(sample('missing'),/没有可调整|未核对/);
  reject(sample(),/没有可调整/,'B01');
  for(const id of ['','b26a','PAD_26','26','W1',null])reject(sample(),/线号/,id);
});

test('邻线缺直径、位移、净距或合格投影资料时不借用其他规则补齐',()=>{
  for(const change of [
    p=>{wire(p.wireSpacing,'B01').diameter=null},
    p=>{wire(p.wireSpacing,'B01').minGap=null},
    p=>{wire(p.tolerances,'B01').landPosition=null},
    p=>{wire(p.tolerances,'B01').dieDiameterPlus=null},
    p=>{wire(p.die,'B01').dx=null},
    p=>{wire(p.die).diameter=23},
    p=>{land(p).minEdge=null},
    p=>{p.asic.maxLength=null},
    p=>{p.asic.maxAngle=null}
  ]){
    const p=sample();change(p);
    reject(p,/未核对|焊窗不可用/);
  }
});

test('物理约束无法容纳所需间距时，不降低线径、位移、净距或改动邻线',()=>{
  const p=sample();wire(p.wireSpacing).minGap=40;
  // Even the largest feasible die-end separation is an upper bound on
  // centreline distance. Both independent position tolerances cost 1 µm.
  assert.ok(Math.hypot(46+1,12)-1-25<40);
  reject(p,/未找到/);
});
