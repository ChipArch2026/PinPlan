import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sweepExample,spacingExample } from '../tools/pinplan/examples.mjs';
import { fitSpacing } from '../tools/pinplan/spacing-plan.mjs';
import { fitSweep } from '../tools/pinplan/sweep-plan.mjs';
import { assessProject } from '../tools/pinplan/checks.mjs';

const source=['bridge-multi.tsv','openings.csv'].map(f=>readFileSync(new URL('../tools/pinplan/examples/'+f,import.meta.url),'utf8'));
const sample=mode=>sweepExample(...source,mode);
const wire=(rows,id='B17A')=>rows.find(r=>r.wire===id);
const land=(p,pin='17')=>p.landing.find(r=>r.pin===pin);
const geometry=p=>assessProject(p).geometry;
const close=(a,b)=>assert.ok(Number.isFinite(a)&&Math.abs(a-b)<1e-9,a+' ≠ '+b);
function inherited(){
  const p=spacingExample(...source,'edge');
  p.wireSweep=sample('ok').wireSweep.map(r=>({...r,maxSweep:0}));
  return p;
}
function reject(p,reason,id='B17A',fit=fitSweep){
  const saved=structuredClone(p);
  assert.throws(()=>fit(p,id),reason);
  assert.deepEqual(p,saved);
}
function accept(p,ends,id='B17A'){
  const original=structuredClone(p),wanted=structuredClone(p),initial=geometry(p);
  const result=fitSweep(p,id),{project,before,after,review}=result,g=review.geometry;
  assert.deepEqual(p,original);
  for(const [side,get] of [['die',q=>q.die],['land',q=>q.oa.wires]]){
    if(!ends.includes(side))continue;
    const row=wire(get(wanted),id),{dx,dy}=wire(get(project),id);
    assert.notDeepEqual([dx,dy],[row.dx,row.dy]);
    Object.assign(row,{dx,dy});
  }
  assert.deepEqual(project,wanted);
  assert.deepEqual(before,wire(initial.sweep.rows,id));
  assert.deepEqual(after,wire(g.sweep.rows,id));
  assert.deepEqual(review,assessProject(project));
  assert.deepEqual([before.status,after.status,after.violations],['error','ok',0]);
  assert.ok(after.margin>=-1e-7);
  for(const check of [g.dual,g.tolerance,g.projection,g.spacing,g.sweep])assert.equal(wire(check.rows,id).status,'ok');
  for(const check of [g.tolerance.die,g.tolerance.landing,g.projection,g.spacing,g.sweep]){
    assert.equal(check.summary.unknownPairs,0);
    assert.equal(check.summary.pairs,435);
  }
  assert.equal(g.summary.complete,g.summary.total);
  assert.equal(g.summary.omitted,0);
  assert.ok(!review.issues.some(i=>i.wires?.includes(id)));
  return result;
}

test('线扫候选 · 只将 B17A 两端 Y 各加 0.75 µm，保持线长和偏角，复查全部 435 对',()=>{
  const p=sample(),saved=structuredClone(p);
  const {project,before,after,method,review}=accept(p,['die','land']);
  assert.equal(method,'两端等量平移');
  assert.deepEqual(project,sample('ok'));
  const a=wire(geometry(p).wires),b=wire(review.geometry.wires);
  assert.deepEqual([b.x1-a.x1,b.x2-a.x2,b.y1-a.y1,b.y2-a.y2],[0,0,.75,.75]);
  assert.deepEqual([b.length,b.angle],[a.length,a.angle]);
  const cos=740/Math.hypot(740,729.75);
  close(before.baseGap,46*cos-1-20);
  close(before.worstGap,46*cos-1-20-4);
  close(after.worstGap,46.75*cos-1-20-4);
  close(after.margin,after.worstGap-8);
  assert.deepEqual(review.issues,[]);
  assert.equal(review.geometry.sweep.summary.checkedPairs,435);
  assert.equal(wire(review.geometry.sweep.rows,'B17B').margin,after.margin);
  wire(project.wireSweep).source='edited';wire(project.wireSweep).maxSweep=0;
  wire(project.wireSpacing).diameter=1;wire(project.tolerances).diePosition=100;
  wire(project.die).dy=3;wire(project.oa.wires).dy=3;project.asic.maxAngle=3;land(project).minGap=2;
  assert.deepEqual(p,saved);
  assert.deepEqual(fitSweep(p,'B17A').project,sample('ok'));
});

test('反向选择 B17B · 乱序输入仍取两线更严的净距限值，叠加各自的线扫量',()=>{
  const p=sample();
  wire(p.wireSpacing).minGap=8.1;
  wire(p.wireSpacing,'B17B').minGap=7;
  wire(p.wireSweep).maxSweep=1.5;
  wire(p.wireSweep,'B17B').maxSweep=2.5;
  for(const table of [p.oa.wires,p.die,p.wireSpacing,p.wireSweep,p.tolerances])table.reverse();
  const {project,before,after,review}=accept(p,['die','land'],'B17B');
  assert.deepEqual([before.required,after.required,before.peer],[8.1,8.1,'B17A']);
  close(before.baseGap-before.worstGap,4);
  assert.ok(wire(project.die,'B17B').dy<0);
  assert.deepEqual(review.issues,[]);
});

test('封装端公差净距限制 Y 位移时排除优先平移，保留矩形与工艺规则',()=>{
  const p=sample();
  p.regions.shapes=p.regions.shapes.filter(q=>q.pin!=='17');
  Object.assign(land(p),{width:100,height:100});
  const trial=structuredClone(p);
  for(const list of [trial.die,trial.oa.wires])wire(list).dy+=.75;
  const g=geometry(trial);
  for(const check of [g.sweep,g.spacing,g.dual,g.projection])assert.equal(wire(check.rows).status,'ok');
  assert.equal(wire(g.tolerance.landing.rows).margin,-.75);
  const {project,review}=accept(p,['die','land']);
  assert.equal(wire(project.oa.wires).dy,23);
  assert.deepEqual(review.issues,[]);
});

test('继承已有线距问题时可调整单端，线扫前失败不重复归为新增风险',()=>{
  const p=inherited();
  p.regions.shapes=p.regions.shapes.filter(q=>q.pin!=='26');
  Object.assign(land(p,'26'),{width:102,height:54});
  wire(p.oa.wires,'B26A').dx=-24;
  const {issues,geometry:g}=assessProject(p);
  assert.deepEqual([g.sweep.summary.failedPairs,g.sweep.summary.newFailures],[1,0]);
  assert.deepEqual(issues.map(r=>r.code),['SPACING_GAP']);
  assert.equal(wire(g.tolerance.landing.rows,'B26A').margin,0);
  const {method,review}=accept(p,['die'],'B26A');
  assert.equal(method,'仅移动裸片焊点');
  assert.deepEqual(review.issues,[]);
});

test('仅移动封装落点时复查投影，标称未超限但最坏长度超限的候选不可用',()=>{
  const p=inherited();
  Object.assign(p.oa.openings.find(r=>r.cell==='GND0'&&r.window==='W1'),{width:30,height:30});
  const {method,project,review}=accept(p,['land'],'B26A');
  assert.equal(method,'仅移动封装落点');
  assert.deepEqual(review.issues,[]);
  p.asic.maxLength=906.2;project.asic.maxLength=906.2;
  assert.equal(wire(geometry(p).projection.rows,'B26A').status,'ok');
  const g=geometry(project);
  assert.equal(wire(g.sweep.rows,'B26A').status,'ok');
  assert.ok(wire(g.wires,'B26A').length<906.2);
  assert.deepEqual(wire(g.projection.rows,'B26A').codes,['PROJ_LENGTH']);
  reject(p,/未找到/,'B26A');
});

test('调整 B17A 后保留邻线既有问题，线扫前已不足时同时复核两种净距',()=>{
  const p=sample();
  wire(p.oa.wires,'B04B').dy=35;
  wire(p.wireSpacing).minGap=11.8;
  wire(p.wireSweep).maxSweep=.05;
  wire(p.wireSweep,'B17B').maxSweep=.05;
  const initial=assessProject(p);
  const prior=initial.issues.filter(i=>!i.wires.includes('B17A'));
  assert.ok(prior.some(i=>i.code==='LAND_KEEPOUT_EDGE'));
  assert.equal(initial.geometry.sweep.summary.newFailures,0);
  const {before,review}=accept(p,['die','land']);
  assert.ok(before.baseGap<before.required);
  assert.deepEqual(review.issues,prior);
});

test('旧工程、未知线、待定项和已通过的线拒绝调整，原工程不变',()=>{
  reject(spacingExample(...source,'ok'),/规则/);
  reject(sample('ok'),/没有可调整/);
  reject(sample('missing'),/没有可调整|未核对/);
  reject(sample(),/没有可调整/,'B01');
  for(const id of ['','b17a','PAD_17','17','W1',null])reject(sample(),/线号/,id);
});

test('任一线缺少线扫量、线径或位移等资料时拒绝调整，不借用邻线数据',()=>{
  for(const change of [
    p=>{wire(p.wireSweep,'B01').maxSweep=null},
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

test('线扫上限过大导致无解时拒绝调整，保守中心距下界最低取零',()=>{
  const p=sample();wire(p.wireSweep).maxSweep=60;
  const g=geometry(p),q=g.sweep.pairs.find(r=>r.wireA==='B17A'&&r.wireB==='B17B');
  assert.deepEqual([q.totalSweep,q.distance,q.gap,q.margin,q.newRisk],[62,0,-20,-28,true]);
  assert.deepEqual(wire(g.sweep.rows).codes,['SWEEP_OVERLAP']);
  reject(p,/未找到/);
});

test('原有线距候选启用线扫时也要通过新增检查，缺值或无法消除目标风险时拒绝',()=>{
  const p=inherited(),{wireSweep,...legacy}=p;
  wire(wireSweep,'B26A').maxSweep=2;
  const usual=fitSpacing(legacy,'B26A').project;
  assert.equal(wire(geometry({...usual,wireSweep}).sweep.rows,'B26A').status,'error');
  const q=fitSpacing(p,'B26A');
  assert.deepEqual(q.review.issues,[]);
  assert.deepEqual(q.project.wireSweep,wireSweep);
  assert.equal(wire(q.review.geometry.sweep.rows,'B26A').status,'ok');
  wire(wireSweep,'B26A').maxSweep=60;
  reject(p,/未找到/,'B26A',fitSpacing);
  wire(wireSweep,'B01').maxSweep=null;
  reject(p,/未核对/,'B26A',fitSpacing);
});
