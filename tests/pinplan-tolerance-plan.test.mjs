import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { toleranceExample } from '../tools/pinplan/examples.mjs';
import { fitTolerance } from '../tools/pinplan/tolerance-plan.mjs';
import { assessProject } from '../tools/pinplan/checks.mjs';

const source=['bridge-multi.tsv','openings.csv'].map(f=>readFileSync(new URL('../tools/pinplan/examples/'+f,import.meta.url),'utf8'));
const sample=(mode='edge')=>toleranceExample(...source,mode);
const line=(rows,id='B04B')=>rows.find(r=>r.wire===id);
const pin4=p=>p.landing.find(r=>r.pin==='4');
const audit=p=>assessProject(p).geometry;
const codes=(p,id='B04B')=>audit(p).issues.filter(i=>i.wires?.includes(id)).map(i=>i.code);
const close=(a,b)=>assert.ok(Number.isFinite(a)&&Math.abs(a-b)<1e-8,a+' ≠ '+b);

// Whitelist just the selected offsets. Comparing everything else detects a
// leaked trial diameter, an altered tolerance, a moved neighbour or a new table.
function accepted(p,ends,id='B04B'){
  const saved=structuredClone(p),expected=structuredClone(p),base=audit(saved);
  const proposal=fitTolerance(p,id),{project,before,after,review}=proposal;
  assert.deepEqual(p,saved);
  for(const [which,raw,preview] of [['die',expected.die,project.die],['land',expected.oa.wires,project.oa.wires]]){
    const row=line(raw,id),{dx,dy}=line(preview,id);
    if(ends.includes(which)){
      assert.notDeepEqual([dx,dy],[row.dx,row.dy],which+' must move');
      Object.assign(row,{dx,dy});
    }
  }
  assert.deepEqual(project,expected);
  assert.deepEqual(project.tolerances,saved.tolerances);
  assert.deepEqual(project.regions,saved.regions);
  assert.deepEqual(before,line(base.tolerance.rows,id));
  assert.deepEqual(review,assessProject(project));
  const g=review.geometry,t=g.tolerance;
  assert.deepEqual(after,line(t.rows,id));
  assert.equal(before.status,'error');assert.equal(after.status,'ok');assert.equal(after.nominalStatus,'ok');
  assert.equal(after.dieStatus,'ok');assert.equal(after.landStatus,'ok');
  assert.ok(after.margin>=-1e-7);assert.ok(proposal.method);
  for(const end of ['die','landing']){
    const n=line(base[end].rows,id),r=line(t[end].rows,id),rule=line(saved.tolerances,id);
    const key=end==='die'?'die':'land';
    assert.equal(r.diameter,n.diameter);assert.equal(r.maxDiameter,n.diameter+rule[key+'DiameterPlus']);
    assert.equal(r.allowance,rule[key+'Position']+rule[key+'DiameterPlus']/2);
    assert.equal(t[end].summary.unknownPairs,0);
  }
  assert.equal(g.summary.complete,g.summary.total);assert.equal(g.summary.omitted,0);
  assert.ok(line(g.wires,id).length>0);
  assert.deepEqual(review.issues.filter(i=>i.wires?.includes(id)),[]);
  return proposal;
}
function rejected(p,id='B04B'){
  const saved=structuredClone(p);
  assert.throws(()=>fitTolerance(p,id),{name:'Error'});
  assert.deepEqual(p,saved);
}

test('两端标称通过但公差均冲突，只改 B04B 偏移，实际球径、公差、禁区及源工程保持不变',()=>{
  const p=sample(),saved=structuredClone(p);
  assert.deepEqual(codes(p),['TOL_DIE_EDGE','TOL_LAND_KEEPOUT_EDGE']);
  const {before,after,project,review}=accepted(p,['die','land']);
  assert.deepEqual(project,sample('ok'));
  assert.deepEqual([before.nominalStatus,before.nominalMargin,before.dieMargin],['ok',.5,-1]);
  // Rotated keepout's lower edge is at local y = 48. The maximum ball radius
  // is (28+2)/2, with another 1 µm of radial displacement and 10 µm clearance.
  close(before.landMargin,48-27*Math.sqrt(3)/2-15-1-10);
  close(after.landMargin,48-23*Math.sqrt(3)/2-15-1-10);
  assert.deepEqual([after.dieMargin,after.dieGapMargin,after.landGapMargin,after.margin],[.5,14.5,1,.5]);
  assert.deepEqual(review.geometry.tolerance.summary,{total:30,ok:30,errors:0,unknowns:0,minMargin:.5,newErrors:0});
  assert.deepEqual(review.issues,[]);
  line(project.tolerances).diePosition=123;line(project.tolerances).source='edited';
  line(project.die).diameter=99;line(project.regions.balls).diameter=99;
  project.regions.shapes[0].points[0][0]=42;project.regions.keepouts[0].points[0][0]=42;
  line(project.oa.wires).dy=100;
  assert.deepEqual(p,saved);
});

test('仅裸片公差超限时保留封装端已经合规的非对称位置',()=>{
  const p=sample('ok');line(p.die).dy=1.5;line(p.oa.wires).dy=22.5;
  assert.deepEqual(codes(p),['TOL_DIE_EDGE']);
  const {before,project}=accepted(p,['die']);
  assert.equal(before.landStatus,'ok');assert.equal(line(project.oa.wires).dy,22.5);
});

test('仅封装公差侵入旋转禁区时原样保留裸片两轴的非零偏移',()=>{
  const p=sample();Object.assign(line(p.die),{dx:4,dy:.25});
  assert.deepEqual(codes(p),['TOL_LAND_KEEPOUT_EDGE']);
  const {before,project}=accepted(p,['land']);
  assert.equal(before.dieStatus,'ok');assert.deepEqual(project.die,p.die);
});

test('纯矩形工程不落入临时区域表，线号乱序时仍只修目标信号线',()=>{
  const p=sample('ok');delete p.regions;
  Object.assign(pin4(p),{width:88,height:112,diameter:32});
  line(p.die,'B01').dx=13.5;line(p.oa.wires,'B01').dy=29.5;
  p.tolerances.reverse();p.landing.reverse();p.die.reverse();
  assert.deepEqual(codes(p,'B01'),['TOL_DIE_EDGE','TOL_LAND_EDGE']);
  const {project}=accepted(p,['die','land'],'B01');
  assert.ok(!('regions' in project));
});

test('仅球间净距失效时考虑邻线公差和更严的规则，允许刚好落在可行边界',()=>{
  const p=sample('ok');line(p.die,'B04A').minGap=25;
  assert.deepEqual(codes(p),['TOL_DIE_GAP']);
  const {before,review}=accepted(p,['die']);
  assert.deepEqual([before.nominalStatus,before.dieGapMargin],['ok',-.5]);
  const t=review.geometry.tolerance,da=line(t.die.rows,'B04A'),db=line(t.die.rows);
  const worst=Math.hypot(db.x-da.x,db.y-da.y)-(.5+1)-(19+21)/2;
  close(db.gap,worst);assert.ok(worst>=25-1e-7);assert.equal(da.status,'ok');
});

test('同脚封装球距冲突按两颗不同实际球径与公差复算，不可复用名义球距',()=>{
  const p=sample('ok');pin4(p).minGap=12;
  assert.deepEqual(codes(p),['TOL_LAND_GAP']);
  const {before,review}=accepted(p,['land']);
  assert.deepEqual([before.nominalStatus,before.landGapMargin],['ok',-1]);
  const rows=review.geometry.tolerance.landing.rows,a=line(rows,'B04A'),b=line(rows);
  const worst=Math.hypot(a.x-b.x,a.y-b.y)-(.5+1)-(37+30)/2;
  close(b.gap,worst);assert.ok(worst>=12-1e-7);assert.equal(a.status,'ok');
});

test('标称本身也超限时仍要求候选同时消除标称和最坏冲突',()=>{
  const p=sample();line(p.die).dy=5;line(p.oa.wires).dy=35;
  const {before,after}=accepted(p,['die','land']);
  assert.equal(before.nominalStatus,'error');assert.equal(after.nominalStatus,'ok');assert.equal(after.status,'ok');
});

test('已通过、待定、未启用公差、孤儿或不存在的目标不能生成调整结果',()=>{
  rejected(sample('ok'));rejected(sample('missing'));rejected(sample(),'b04b');
  const p=sample();delete p.tolerances;rejected(p);
  const q=sample();line(q.tolerances).wire='unmatched';rejected(q);
  const r=sample();line(r.oa.wires).window='missing';rejected(r);
});

test('目标或邻线任一端公差缺失时，无法核对剩余球对，必须拒绝调整',()=>{
  for(const id of ['B04B','B04A'])for(const field of ['diePosition','dieDiameterPlus','landPosition','landDiameterPlus']){
    const p=sample();line(p.tolerances,id)[field]=null;
    const t=audit(p).tolerance;
    assert.equal(t[field.startsWith('die')?'die':'landing'].summary.unknownPairs,29);
    rejected(p);
  }
  const q=sample();q.tolerances=q.tolerances.filter(t=>t.wire!=='B04A');rejected(q);
});

test('缺少标称直径、偏移、边距、净距或投影约束时不借用公差默认值',()=>{
  for(const field of ['diameter','dx','dy','minEdge','minGap']){
    const p=sample();line(p.die)[field]=null;rejected(p);
  }
  const p=sample();p.regions.balls=p.regions.balls.filter(r=>r.wire!=='B04A');rejected(p);
  for(const field of ['maxLength','maxAngle']){
    const q=sample();q.asic[field]=null;rejected(q);
  }
});

test('公差后焊窗无解、邻球封死可行域、封装区放不下，均保留原工程',()=>{
  const p=sample('ok');line(p.tolerances).diePosition=2;
  const g=audit(p);
  assert.equal(line(g.die.rows).fits,true);assert.equal(line(g.tolerance.die.rows).fits,false);rejected(p);
  const q=sample('ok');line(q.die,'B04A').minGap=26.5;
  // The maximum feasible separation, minus radii and both radial motions,
  // falls short even at the farthest corner of the tolerance-shrunk box.
  assert.ok(Math.hypot(11.5,46.5)-(19+21)/2-1.5<26.5);
  assert.deepEqual(codes(q),['TOL_DIE_GAP']);rejected(q);
  const r=sample('ok');line(r.tolerances).landPosition=100;rejected(r);
});

test('源数据虽有效但公差包络超过自动调整的尺寸范围时安全退出',()=>{
  const p=sample();line(p.tolerances).dieDiameterPlus=10000000;
  assert.ok(line(audit(p).tolerance.die.rows).maxDiameter>10000000);rejected(p);
});

test('无法复查邻线投影时不可放行，即使两端球对均可计算',()=>{
  const p=sample('ok');line(p.die).dy=1.5;
  const a=line(p.oa.wires,'B13A'),b=line(p.oa.wires,'B13B');Object.assign(a,{dx:b.dx,dy:b.dy});
  const g=audit(p);
  assert.deepEqual([g.summary.complete,g.summary.total],[28,30]);
  assert.deepEqual([g.tolerance.die.summary.unknownPairs,g.tolerance.landing.summary.unknownPairs],[0,0]);
  rejected(p);
});

test('公差允许范围内所有候选都会新增偏角或长度超限时拒绝，不能放宽约束',()=>{
  for(const [key,value,dx,issue] of [['maxAngle',7.82,12,'WIRE_ANGLE'],['maxLength',735,-12.9,'WIRE_LENGTH']]){
    const p=sample('ok');Object.assign(line(p.die),{dx,dy:1.5});p.asic[key]=value;
    assert.deepEqual(codes(p),['TOL_DIE_EDGE']);
    const g=audit(p),d=line(g.tolerance.die.rows);
    assert.equal(d.nominalStatus,'ok');assert.deepEqual([d.usableWidth,d.usableHeight],[23,1]);
    // The target vector from the aperture centre is (-740, 104.25).
    if(key==='maxAngle')assert.ok(Math.atan2(104.25-.5,740+11.5)*180/Math.PI>value);
    else assert.ok(Math.hypot(740-11.5,104.25-.5)>value);
    const center=structuredClone(p);Object.assign(line(center.die),{dx:0,dy:0});
    assert.equal(line(audit(center).tolerance.rows).status,'ok');
    assert.deepEqual(codes(center),[issue]);rejected(p);
  }
});

test('唯一公差可行点会引入同脚投影交叉时，不得放行或移动另一端绕过交叉',()=>{
  const p=sample('ok');
  p.oa.openings.find(r=>r.cell==='SUP18'&&r.window==='W2').height=32;
  line(p.die).dy=1.5;line(p.tolerances).diePosition=1.5;
  Object.assign(pin4(p),{width:240,height:160});
  p.regions.shapes=p.regions.shapes.filter(r=>r.pin!=='4');p.regions.keepouts=[];
  // At x = -1590 the lower wire ends 0.06 µm above the corrected path
  // and below the initial path, whose start is 1.5 µm farther north.
  Object.assign(line(p.oa.wires,'B04A'),{dx:60,dy:125+104.25*680/740+.06-206.25});
  const g=audit(p),r=line(g.tolerance.die.rows);
  assert.deepEqual([r.fits,r.usableWidth,r.usableHeight],[true,0,0]);
  assert.deepEqual([g.dual.summary.ok,g.summary.crossings],[30,0]);
  assert.deepEqual(codes(p),['TOL_DIE_EDGE']);
  const centered=structuredClone(p);line(centered.die).dy=0;
  const h=audit(centered);assert.equal(h.tolerance.summary.ok,30);
  assert.deepEqual(codes(centered),['WIRE_CROSS']);assert.equal(h.summary.crossings,1);
  rejected(p);
});
