import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dualExample } from '../tools/pinplan/examples.mjs';
import { assessProject } from '../tools/pinplan/checks.mjs';
import { fitDual } from '../tools/pinplan/dual-plan.mjs';

const source=['bridge-multi.tsv','openings.csv'].map(name=>
  readFileSync(new URL('../tools/pinplan/examples/'+name,import.meta.url),'utf8'));
const sample=(mode='edge')=>dualExample(...source,mode);
const line=(rows,id='B04B')=>rows.find(r=>r.wire===id);
const pin4=p=>p.landing.find(r=>r.pin==='4');
const issuesFor=(p,id='B04B')=>assessProject(p).issues.filter(i=>i.wires?.includes(id)).map(i=>i.code);

// Permit only x/y offsets of selected endpoints. The full-project comparison
// catches changes to all other wires, rules, references, regions and bindings.
function candidate(p,ends,id='B04B'){
  const original=structuredClone(p),expected=structuredClone(p);
  const old=assessProject(original),result=fitDual(p,id);
  const {project,before,after,review,method}=result;
  assert.deepEqual(p,original);
  for(const [name,rows,changed] of [['die',expected.die,project.die],['land',expected.oa.wires,project.oa.wires]]){
    const row=line(rows,id),{dx,dy}=line(changed,id);
    if(ends.includes(name)){
      assert.notDeepEqual([dx,dy],[row.dx,row.dy],name+' should move');
      Object.assign(row,{dx,dy});
    }
  }
  assert.deepEqual(project,expected);
  assert.deepEqual(before,line(old.geometry.dual.rows,id));
  assert.deepEqual(review,assessProject(project));
  assert.deepEqual(after,line(review.geometry.dual.rows,id));
  assert.equal(before.status,'error');assert.equal(after.status,'ok');
  assert.equal(after.dieStatus,'ok');assert.equal(after.landStatus,'ok');
  assert.ok(after.margin>=-1e-7);assert.ok(method);
  assert.ok(line(review.geometry.wires,id).length>0);
  assert.equal(review.geometry.summary.omitted,0);
  assert.deepEqual(review.issues.filter(i=>i.wires?.includes(id)),[]);
  assert.equal(review.geometry.die.summary.unknownPairs,0);
  assert.equal(review.geometry.landing.summary.unknownPairs,0);
  return result;
}
function rejected(p,id='B04B',reason={name:'Error'}){
  const original=structuredClone(p);
  assert.throws(()=>fitDual(p,id),reason);
  assert.deepEqual(p,original);
}

test('两端冲突只改 B04B 两处全局偏移，旋转禁区和相邻线保持，重新评估全工程',()=>{
  const p=sample(),saved=structuredClone(p);
  assert.deepEqual(issuesFor(p).sort(),['DIE_EDGE','LAND_KEEPOUT_EDGE']);
  const {project,review,before,after}=candidate(p,['die','land']);
  assert.equal(before.dieMargin,-3);
  assert.ok(Math.abs(before.landMargin-(48-35*Math.sqrt(3)/2-14-10))<1e-10);
  assert.equal(before.limiting,'landEdge');
  assert.deepEqual(project,sample('ok'));
  assert.deepEqual([after.dieMargin,after.dieGapMargin,after.landGapMargin,after.margin],[2,17,4,2]);
  assert.ok(Math.abs(after.landMargin-(48-23*Math.sqrt(3)/2-14-10))<1e-10);
  assert.deepEqual([review.geometry.dual.summary.ok,review.geometry.summary.complete,review.geometry.summary.crossings],[30,30,0]);
  assert.deepEqual(review.issues,[]);
  // Editing or discarding a preview must not mutate nested source data.
  line(project.die).dx=99;line(project.oa.wires).dy=99;
  project.regions.shapes[0].points[0][0]=0;project.regions.keepouts[0].points[0][1]=0;
  project.oa.bindings[0].pad='other';
  assert.deepEqual(p,saved);
});

test('仅裸片有冲突时冻结封装端已经合规的非对称偏移',()=>{
  const p=sample('ok');line(p.die).dy=5;line(p.oa.wires).dy=22;
  const {before,project}=candidate(p,['die']);
  assert.deepEqual([before.dieStatus,before.landStatus],['error','ok']);
  assert.equal(line(project.oa.wires).dy,22);
});

test('仅封装有冲突时冻结裸片端两个非零偏移',()=>{
  const p=sample();Object.assign(line(p.die),{dx:4,dy:1});
  const {before,project}=candidate(p,['land']);
  assert.deepEqual([before.dieStatus,before.landStatus],['ok','error']);
  assert.deepEqual(project.die,p.die);
});

test('独立信号线也按线号调整，规则和逐线表顺序互不依赖',()=>{
  const p=sample('ok');line(p.die,'B01').dx=21;line(p.oa.wires,'B01').dy=45;
  p.die.reverse();p.landing.reverse();
  const {review}=candidate(p,['die','land'],'B01');
  assert.deepEqual(review.issues,[]);
});

test('邻球要求更严时不能停在仍冲突的窗心，可选择合法边界',()=>{
  const p=sample('ok');line(p.die,'B04A').minGap=29;
  const g=assessProject(p).geometry;
  assert.equal(line(g.die.rows).margin,2);
  assert.deepEqual([line(g.die.rows).worstNeighbor,line(g.die.rows).worstGapMargin],['B04A',-2]);
  const {review}=candidate(p,['die']);
  assert.ok(line(review.geometry.die.rows).gap>=29-1e-7);
  assert.equal(line(review.geometry.die.rows,'B04A').status,'ok');
});

test('孤立的原有冲突保留在完整复查中，单线修复不能改其他线',()=>{
  const p=sample();line(p.die,'B13B').dx=5;
  const {review}=candidate(p,['die','land']);
  assert.deepEqual(review.issues.map(i=>[i.code,i.wires]),[['DIE_EDGE',['B13B']]]);
  assert.equal(review.geometry.dual.summary.errors,1);
});

test('没有冲突、没有规则、线号不匹配或没有有效起点都不能创建候选',()=>{
  rejected(sample('ok'));rejected(sample('missing'));rejected(sample(),'b04b');
  const p=sample();p.die=p.die.filter(r=>r.wire!=='B04B');rejected(p);
  const q=sample();delete q.die;rejected(q);
  const z=sample();line(z.oa.wires).window='missing';rejected(z);
});

test('裸片无可行球心、邻球封死焊窗和封装禁区无解都拒绝调整',()=>{
  const a=sample();line(a.die).diameter=26;
  assert.equal(line(assessProject(a).geometry.die.rows).fits,false);rejected(a);
  const b=sample('ok');line(b.die,'B04A').minGap=31;
  // Farthest feasible centre is 13 µm sideways and 48 µm above B04A.
  assert.ok(Math.hypot(13,48)<(18+20)/2+31);rejected(b);
  const c=sample('ok');line(c.regions.balls).diameter=150;
  assert.equal(line(assessProject(c).geometry.landing.rows).status,'error');rejected(c);
});

test('一端已知冲突不能掩盖另一端或本端缺少的规则和偏移',()=>{
  for(const key of ['dx','dy','diameter','minEdge','minGap']){
    const p=sample();line(p.die)[key]=null;rejected(p);
  }
  for(const key of ['dx','dy','minEdge','minGap']){
    const p=sample();pin4(p)[key]=null;rejected(p);
  }
  const q=sample();q.regions.balls=q.regions.balls.filter(r=>r.wire!=='B04B');rejected(q);
});

test('任何一端邻线资料不足，剩余球对无法完全核对时不得给出自动候选',()=>{
  for(const key of ['dx','diameter','minGap']){
    const p=sample();line(p.die,'B04A')[key]=null;
    const g=assessProject(p).geometry;
    assert.equal(g.die.summary.unknownPairs,29);assert.equal(g.landing.summary.unknownPairs,0);
    rejected(p,'B04B',/球间净距/);
  }
  const p=sample();p.regions.balls=p.regions.balls.filter(r=>r.wire!=='B04A');
  const g=assessProject(p).geometry;
  assert.equal(g.die.summary.unknownPairs,0);assert.equal(g.landing.summary.unknownPairs,29);
  rejected(p,'B04B',/球间净距/);
});

test('缺少投影长度或偏角上限，无法完成复查时拒绝生成自动候选',()=>{
  for(const key of ['maxLength','maxAngle']){
    const p=sample();p.asic[key]=null;
    assert.ok(assessProject(p).issues.some(i=>i.code==='BOND_RULES'));
    rejected(p,'B04B',/投影长度.*偏角/);
  }
});

test('邻线共用落点时球对可测但投影不全，不能放行无法复查全部交叉的候选',()=>{
  const p=sample('ok');line(p.die).dy=5;
  const a=line(p.oa.wires,'B13A'),b=line(p.oa.wires,'B13B');
  Object.assign(a,{dx:b.dx,dy:b.dy});
  const g=assessProject(p).geometry;
  assert.deepEqual([g.summary.complete,g.summary.total],[28,30]);
  assert.deepEqual([g.die.summary.unknownPairs,g.landing.summary.unknownPairs],[0,0]);
  assert.ok(g.issues.some(i=>i.code==='WIRE_LEAD_REUSE'));
  rejected(p);
});

test('目标线自身落点重合时允许尝试，只有恢复全部投影的候选才可通过',()=>{
  const p=sample();line(p.oa.wires).dy=line(p.oa.wires,'B04A').dy;
  assert.equal(assessProject(p).geometry.summary.complete,28);
  const {review}=candidate(p,['die','land']);
  assert.equal(review.geometry.summary.complete,30);
  assert.deepEqual(review.issues,[]);
});

test('裸片移回合法范围后若必然新增投影超长或偏角超限，不得放行',()=>{
  for(const [rule,value,dx,dy,code] of [['maxLength',733,-30,0,'WIRE_LENGTH'],['maxAngle',7.7,0,5,'WIRE_ANGLE']]){
    const p=sample('ok');p.asic[rule]=value;Object.assign(line(p.die),{dx,dy});
    assert.ok(!issuesFor(p).includes(code));
    const centered=structuredClone(p);Object.assign(line(centered.die),{dx:0,dy:0});
    assert.equal(line(assessProject(centered).geometry.dual.rows).status,'ok');
    assert.deepEqual(issuesFor(centered),[code]);
    // The full feasible box is ±13 by ±2 µm, the target vector is (-740, 104.25).
    if(rule==='maxLength')assert.ok(Math.hypot(740-13,104.25-2)>value);
    else assert.ok(Math.atan2(104.25-2,740+13)*180/Math.PI>value);
    rejected(p);
  }
});

test('裸片回中产生新交叉时不放行，也不能移动已通过的封装端来绕过交叉',()=>{
  const p=sample('ok');line(p.oa.wires,'B04A').dy=23;line(p.oa.wires).dy=-23;line(p.die).dy=-60;
  const g=assessProject(p).geometry;
  assert.equal(g.summary.crossings,0);assert.equal(line(g.landing.rows).status,'ok');
  const centered=structuredClone(p);line(centered.die).dy=0;
  assert.equal(line(assessProject(centered).geometry.dual.rows).status,'ok');
  assert.deepEqual(issuesFor(centered),['WIRE_CROSS']);
  rejected(p);
});

test('回中会超角度时继续寻找合规偏移，交付的候选必须实际通过投影复查',()=>{
  const p=sample('ok');p.asic.maxAngle=7.95;line(p.die).dy=5;
  const centered=structuredClone(p);line(centered.die).dy=0;
  assert.deepEqual(issuesFor(centered),['WIRE_ANGLE']);
  const {review}=candidate(p,['die']);
  assert.ok(line(review.geometry.wires).angle<=p.asic.maxAngle+1e-9);
});
