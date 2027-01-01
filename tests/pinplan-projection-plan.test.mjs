import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { projectionExample,toleranceExample } from '../tools/pinplan/examples.mjs';
import { fitProjection } from '../tools/pinplan/projection-plan.mjs';
import { assessProject } from '../tools/pinplan/checks.mjs';

const source=['bridge-multi.tsv','openings.csv'].map(f=>readFileSync(new URL('../tools/pinplan/examples/'+f,import.meta.url),'utf8'));
const sample=mode=>projectionExample(...source,mode);
const wire=(rows,id='B08')=>rows.find(r=>r.wire===id);
const rule=p=>p.landing.find(r=>r.pin==='8');
const geometry=p=>assessProject(p).geometry;
const block=(p,y)=>p.regions.keepouts.push({pin:'8',id:'K8',points:[[-42,y],[42,y],[42,44],[-42,44]]});

function reject(p,reason,id='B08'){
  const saved=structuredClone(p);
  assert.throws(()=>fitProjection(p,id),reason);
  assert.deepEqual(p,saved);
}
function accept(p,side,id='B08'){
  const original=structuredClone(p),wanted=structuredClone(p);
  const initial=assessProject(p),result=fitProjection(p,id);
  const {project,before,after,review,method}=result,g=review.geometry;
  assert.deepEqual(p,original);
  assert.equal(method,side==='die'?'仅移动裸片焊点':'仅移动封装落点');
  const target=q=>wire(side==='die'?q.die:q.oa.wires,id);
  const {dx,dy}=target(project);
  assert.notDeepEqual([dx,dy],[target(p).dx,target(p).dy]);
  // Comparing all fields also protects limits, tolerances, OA records,
  // the other end, the original footprint and every neighbouring wire.
  Object.assign(target(wanted),{dx,dy});
  assert.deepEqual(project,wanted);
  assert.deepEqual(before,wire(initial.geometry.projection.rows,id));
  assert.deepEqual(review,assessProject(project));
  assert.deepEqual(after,wire(g.projection.rows,id));
  assert.deepEqual([before.status,after.status],['error','ok']);
  assert.ok(after.lengthMargin>=-1e-7&&after.angleMargin>=-1e-9);
  assert.ok(after.minLength>0&&after.minOutward>0);
  assert.deepEqual([after.crossings,after.possibleCrossings],[0,0]);
  assert.deepEqual([g.summary.complete,g.summary.omitted],[g.summary.total,0]);
  for(const s of [g.projection,g.tolerance.die,g.tolerance.landing])assert.equal(s.summary.unknownPairs,0);
  for(const s of [g.dual,g.tolerance,g.projection])assert.equal(wire(s.rows,id).status,'ok');
  assert.ok(!review.issues.some(i=>i.wires?.includes(id)));
  return result;
}

test('投影候选 · B08 仅改封装 dy 0→12.75，前后独立核算并保持工程与公差快照隔离',()=>{
  const p=sample('edge'),saved=structuredClone(p);
  const {project,before,after,review}=accept(p,'landing');
  assert.deepEqual(project,sample('ok'));
  assert.deepEqual([wire(p.oa.wires).dy,wire(project.oa.wires).dy],[0,12.75]);
  assert.ok(before.lengthMargin<0&&before.angleMargin<0);
  const length=Math.hypot(739,736.75-12.75);
  const angle=(Math.atan2(736.75-12.75,739)+Math.asin(7/length))*180/Math.PI;
  assert.ok(Math.abs(after.lengthMargin-(1047-length-7))<1e-9);
  assert.ok(Math.abs(after.angleMargin-(45-angle))<1e-9);
  assert.deepEqual(review.issues,[]);
  assert.equal(review.geometry.projection.summary.ok,30);
  project.asic.maxLength=1;project.asic.maxAngle=1;
  wire(project.die).dy=100;wire(project.oa.wires).dy=100;
  wire(project.tolerances).landPosition=0;
  project.regions.shapes[0].points[0][0]=42;
  assert.deepEqual(p,saved);
  assert.deepEqual(fitProjection(p,'B08').project,sample('ok'));
});

test('封装端只允许中心时转查裸片端，保留极限可用点和两项独立阈值',()=>{
  const p=sample();
  // Package radius 16 + radial allowance 4.5 + clearance 10 = 30.5 µm.
  Object.assign(rule(p),{width:61,height:61});
  Object.assign(p.asic,{maxAngle:45.2,maxLength:1050});
  assert.equal(wire(geometry(p).tolerance.landing.rows).margin,0);
  const {project,review}=accept(p,'die');
  assert.equal(wire(project.die).dx,0);
  assert.ok(wire(project.die).dy<0);
  assert.equal(wire(review.geometry.tolerance.landing.rows).margin,0);
  assert.deepEqual(review.issues,[]);
});

test('首选偏移标称通过但计入公差后侵入禁区，跳过该点并重新检查完整候选',()=>{
  const p=sample();block(p,40);
  const blocked=structuredClone(p);wire(blocked.oa.wires).dy=12.75;
  const g=geometry(blocked);
  assert.equal(wire(g.projection.rows).status,'ok');
  assert.equal(wire(g.dual.rows).status,'ok');
  assert.deepEqual(wire(g.tolerance.landing.rows).codes,['TOL_LAND_KEEPOUT_EDGE']);
  const {project,review}=accept(p,'landing');
  const d=wire(project.oa.wires).dy;
  assert.ok(d>0&&d<=40-(16+4.5+10));
  assert.deepEqual(review.issues,[]);
});

test('旋转多边形不借用矩形宽高，规则表乱序仍按独立线号定位',()=>{
  const p=sample();
  Object.assign(rule(p),{width:null,height:null});
  p.regions.shapes.push({pin:'8',angle:7,points:[[-40,-55],[40,-55],[40,55],[-40,55]]});
  p.tolerances.reverse();p.landing.reverse();p.die.reverse();
  const {project,review}=accept(p,'landing');
  assert.deepEqual([rule(project).width,rule(project).height],[null,null]);
  assert.equal(wire(review.geometry.landing.rows).shape,'polygon');
  assert.deepEqual(review.issues,[]);
});

test('标称线本身也超限时，调整后同时消除标称和最坏投影问题',()=>{
  const p=sample();wire(p.oa.wires).dy=-10;
  assert.deepEqual(assessProject(p).issues.map(i=>i.code).sort(),['WIRE_ANGLE','WIRE_LENGTH']);
  const {review}=accept(p,'landing');
  assert.deepEqual(review.issues,[]);
});

test('其他线原有净距与投影冲突保留，不得动邻线或隐去原有问题',()=>{
  const p=sample();
  wire(p.oa.wires,'B04B').dy=35;
  wire(p.tolerances,'B01').diePosition=15;
  const rest=assessProject(p).issues.filter(i=>!i.wires.includes('B08'));
  assert.ok(rest.some(i=>i.code==='LAND_KEEPOUT_EDGE'));
  assert.ok(rest.some(i=>i.code==='PROJ_ANGLE'));
  const {review}=accept(p,'landing');
  assert.deepEqual(review.issues,rest);
  assert.equal(review.geometry.projection.summary.errors,1);
});

test('停用、已通过、待定及无效线号不生成投影候选',()=>{
  reject(toleranceExample(...source),/启用/);
  reject(sample('ok'),/没有可调整/);
  reject(sample('missing'),/没有可调整|不完整/);
  for(const id of ['','b08','8','PAD_8','B99',null])reject(sample(),/线号/,id);
  reject(sample(),/没有可调整/,'B04B');
});

test('投影阈值、邻线位置或两端净距资料不完整时不能调整，也不补默认值',()=>{
  for(const key of ['maxLength','maxAngle']){
    const p=sample();p.asic[key]=null;
    reject(p,/不完整/);
  }
  for(const key of ['diePosition','dieDiameterPlus','landPosition','landDiameterPlus']){
    const p=sample();wire(p.tolerances,'B01')[key]=null;
    reject(p,/不完整/);
  }
  for(const change of [
    p=>{wire(p.die,'B01').dx=null},
    p=>{wire(p.die).minGap=null},
    p=>{rule(p).diameter=null},
    p=>{rule(p).minEdge=null},
    p=>{wire(p.die).diameter=64}
  ]){
    const p=sample();change(p);
    reject(p,/不完整|可用焊窗/);
  }
});

test('不允许牺牲公差净距或放宽阈值，无单端候选时保留原工程',()=>{
  const p=sample();block(p,30.5);
  const g=geometry(p);
  assert.equal(wire(g.tolerance.landing.rows).margin,0);
  assert.equal(wire(g.tolerance.rows).status,'ok');
  reject(p,/未找到/);
  const noFit=sample();
  noFit.asic.maxLength=700;
  // Neither endpoint can move far enough to reduce even the outward
  // component (739 µm) below 700 µm without leaving its permitted area.
  reject(noFit,/未找到/);
});
