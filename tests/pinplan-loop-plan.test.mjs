import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loopExample,sweepExample } from '../tools/pinplan/examples.mjs';
import { fitLoop } from '../tools/pinplan/loop-plan.mjs';
import { assessProject } from '../tools/pinplan/checks.mjs';

const source=['bridge-multi.tsv','openings.csv'].map(f=>readFileSync(new URL('../tools/pinplan/examples/'+f,import.meta.url),'utf8'));
const sample=mode=>loopExample(...source,mode);
const wire=(rows,id='B17A')=>rows.find(r=>r.wire===id);
const geometry=p=>assessProject(p).geometry;
const close=(a,b)=>assert.ok(Number.isFinite(a)&&Math.abs(a-b)<1e-9,a+' ≠ '+b);
function reject(p,reason,id='B17A'){
  const saved=structuredClone(p);
  assert.throws(()=>fitLoop(p,id),reason);
  assert.deepEqual(p,saved);
}
function accept(p,id='B17A'){
  const original=structuredClone(p),wanted=structuredClone(p),initial=geometry(p);
  const result=fitLoop(p,id),{project,before,after,review}=result,g=review.geometry;
  assert.deepEqual(p,original);
  const input=wire(wanted.wireLoops,id),output=wire(project.wireLoops,id);
  const base=Math.max(input.dieZ,input.landZ);
  for(const [i,point] of input.points.entries()){
    close(output.points[i][2],base+(point[2]-base)*after.height/before.height);
    point[2]=output.points[i][2];
  }
  assert.deepEqual(project,wanted);
  assert.deepEqual(before,wire(initial.loops.rows,id));
  assert.deepEqual(after,wire(g.loops.rows,id));
  assert.deepEqual(review,assessProject(project));
  assert.deepEqual([before.status,after.status,after.violations],['error','ok',0]);
  assert.ok(after.heightMargin>=-1e-7&&after.margin>=-1e-7);
  for(const check of ['wires','dual','tolerance','projection','spacing','sweep'])
    assert.deepEqual(g[check],initial[check],check);
  for(const check of [g.dual,g.tolerance,g.projection,g.spacing,g.sweep,g.loops].filter(Boolean))
    assert.equal(wire(check.rows,id).status,'ok');
  assert.equal(g.loops.summary.checkedPairs,435);
  assert.ok(!review.issues.some(i=>i.wires?.includes(id)));
  return result;
}

test('线弧候选 · 优先取限值中点，仅将 B17A 的中间点 Z 从 280 调到 220 µm',()=>{
  const p=sample(),saved=structuredClone(p);
  const {project,before,after,method,review}=accept(p);
  assert.match(method,/弧高/);
  assert.deepEqual(project,sample('ok'));
  assert.deepEqual(before.codes,['LOOP_HEIGHT_HIGH','LOOP_GAP']);
  assert.deepEqual([before.height,before.heightMargin,after.height,after.heightMargin],[200,-20,140,40]);
  assert.deepEqual(after.path,[[910,-690.25,80],[1280,-1062.125,220],[1650,-1420,0]]);
  close(before.worstGap,3.5402448041);close(after.worstGap,11.1675568804);
  assert.deepEqual(review.issues,[]);
  assert.equal(wire(review.geometry.loops.rows,'B17B').margin,after.margin);
  wire(project.wireLoops).points[0][0]=42;wire(project.wireLoops).minHeight=42;
  wire(project.wireSweep).maxSweep=0;wire(project.wireSpacing).diameter=1;
  wire(project.oa.wires).dy=0;wire(project.die).dy=3;project.asic.maxAngle=3;
  assert.deepEqual(p,saved);
  assert.deepEqual(fitLoop(p,'B17A').project,sample('ok'));
});

test('多个中间点相对较高的封装端等比缩放，负端点、乱序表和未启用线扫均可用',()=>{
  const p=sample('ok'),r=wire(p.wireLoops,'B01'),[x,y]=r.points[0];
  delete p.wireSweep;
  Object.assign(r,{dieZ:-120,landZ:-20,points:[[x-10,y+5,30],[x,y,180],[x+5,y-10,80]]});
  for(const table of [p.oa.wires,p.die,p.wireSpacing,p.wireLoops,p.tolerances])table.reverse();
  const {before,after,review}=accept(p,'B01');
  assert.deepEqual([before.height,after.height],[200,140]);
  assert.deepEqual(after.path.slice(1,-1).map(q=>q[2]),[15,120,50]);
  assert.deepEqual(review.issues,[]);
});

test('弧高过低可上调，弧高已合格时也可仅修复净距冲突',()=>{
  const p=sample('ok');wire(p.wireLoops,'B01').points[0][2]=150;
  const raised=accept(p,'B01');
  assert.deepEqual(raised.before.codes,['LOOP_HEIGHT_LOW']);
  assert.deepEqual([raised.before.height,raised.after.height],[70,140]);
  const q=sample();wire(q.wireLoops).maxHeight=240;
  const fixed=accept(q);
  assert.deepEqual(fixed.before.codes,['LOOP_GAP']);
  assert.deepEqual([fixed.after.height,fixed.after.heightMargin],[170,70]);
  assert.deepEqual(fixed.review.issues,[]);
});

test('中值候选引入新冲突时跳过该高度并沿用原规则继续搜索',()=>{
  const p=sample();wire(p.wireLoops,'B17B').points[0][2]=220;
  const trial=structuredClone(p);wire(trial.wireLoops).points[0][2]=220;
  assert.deepEqual(wire(geometry(p).loops.rows).codes,['LOOP_HEIGHT_HIGH']);
  assert.deepEqual(wire(geometry(trial).loops.rows).codes,['LOOP_GAP']);
  const {after,review}=accept(p);
  assert.notEqual(after.height,140);
  assert.deepEqual(review.issues,[]);
});

test('已有的其他线问题保持可见，不能把选中线的既有二维风险带进候选',()=>{
  const p=sample();wire(p.oa.wires,'B04B').dy=35;
  const prior=assessProject(p).issues.filter(i=>!i.wires.includes('B17A'));
  assert.ok(prior.some(i=>i.code==='LAND_KEEPOUT_EDGE'));
  assert.deepEqual(accept(p).review.issues,prior);
  const q=sample();wire(q.wireSweep).maxSweep=6;
  assert.equal(wire(geometry(q).sweep.rows).status,'error');
  reject(q,/未找到/);
});

test('缺少启用条件、未知线、待定项和已通过的线拒绝调整，原工程不变',()=>{
  reject(sweepExample(...source,'ok'),/规则/);
  reject(sample('ok'),/没有可调整/);
  reject(sample('missing'),/没有可调整|未核对/);
  reject(sample(),/没有可调整/,'B01');
  for(const id of ['','b17a','PAD_17','17','W1',null])reject(sample(),/线号/,id);
});

test('已证明一项超限时仍要求资料完整，不将缺少限值、端点或其他线的数据视作通过',()=>{
  for(const change of [
    p=>{wire(p.wireLoops).minHeight=null},
    p=>{wire(p.wireLoops,'B01').maxHeight=null},
    p=>{wire(p.wireLoops,'B01').dieZ=null},
    p=>{wire(p.wireLoops,'B01').points=null},
    p=>{p.wireLoops.push({...wire(p.wireLoops),wire:'orphan'})},
    p=>{wire(p.wireSweep,'B01').maxSweep=null},
    p=>{wire(p.wireSpacing,'B01').diameter=null},
    p=>{wire(p.wireSpacing,'B01').minGap=null},
    p=>{wire(p.tolerances,'B01').landPosition=null},
    p=>{wire(p.die,'B01').dx=null},
    p=>{p.asic.maxAngle=null}
  ]){
    const p=sample();change(p);
    reject(p,/未核对/);
  }
});

test('零弧高不猜测曲线形状，无解时不改变限值或移动邻线',()=>{
  const p=sample();wire(p.wireLoops).points[0][2]=79;
  reject(p,/弧高为零/);
  const q=sample();Object.assign(wire(q.wireLoops),{minHeight:194,maxHeight:198});
  reject(q,/未找到/);
});
