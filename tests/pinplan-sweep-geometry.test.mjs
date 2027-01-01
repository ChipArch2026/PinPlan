import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inspectBonds } from '../tools/pinplan/bondcheck.mjs';
import { inspectSpacing, spacingPair, sweepPair } from '../tools/pinplan/spacing-check.mjs';
import { sweepExample } from '../tools/pinplan/examples.mjs';

const source=['bridge-multi.tsv','openings.csv'].map(f=>readFileSync(new URL('../tools/pinplan/examples/'+f,import.meta.url),'utf8'));
const demo=mode=>sweepExample(...source,mode);
const line=(rows,id='B17A')=>rows.find(r=>r.wire===id);
const close=(a,b)=>assert.ok(Number.isFinite(a)&&Math.abs(a-b)<1e-8,a+' ≠ '+b);
const codes=g=>g.issues.map(i=>i.code);
const pair=g=>g.sweep.pairs[0];

// Parallel segments with independent endpoint displacement and lateral
// sweep limits. Raw coordinates expose the geometry contract in isolation.
function fixture(specs){
  const wires=[],wireSpacing=[],wireSweep=[],rows=[],issues=[];
  for(const [i,[x,maxSweep,diameter=4,minGap=2,diePosition=0,landPosition=diePosition]] of specs.entries()){
    const wire='B'+(i+1),pad='P'+(i+1),pin=String(i+1);
    wires.push({wire,pad,pin,x1:x,y1:0,x2:x,y2:100});
    rows.push({wire,pad,pin,diePosition,landPosition});
    wireSpacing.push({wire,diameter,minGap,source:'Line '+pin});
    wireSweep.push({wire,maxSweep,source:'Sweep '+pin});
  }
  const g={wires,projection:{rows},issues};
  const emit=(level,code,message,pads,pins,wires)=>issues.push({level,code,message,pads,pins,wires});
  g.spacing=inspectSpacing({wireSpacing,wireSweep},g,{eps:1e-7,show:String,emit,pairRoom:()=>true});
  return g;
}

test('直接几何入口拒绝缺少线距规则或形态无效的线扫表',()=>{
  const p=demo();
  assert.throws(()=>inspectBonds({...p,wireSpacing:undefined}),/线扫检查/);
  assert.throws(()=>inspectBonds({...p,wireSweep:null}),/线扫检查/);
});

test('缺省不生成线扫视图，开启后基础间距保持原值，输入和两组结果相互独立',()=>{
  const p=demo(),saved=structuredClone(p),base=structuredClone(p);delete base.wireSweep;
  const before=inspectBonds(base),g=inspectBonds(p);
  assert.ok(!('sweep' in before));assert.equal(sweepPair(before,'B17A','B17B'),null);
  for(const key of ['wires','summary','die','landing','dual','tolerance','projection','spacing'])assert.deepEqual(g[key],before[key],key);
  assert.deepEqual(p,saved);
  g.sweep.rows[0].codes.push('changed');g.sweep.pairs[0].gap=-123;g.sweep.summary.minMargin=-456;
  assert.deepEqual(g.spacing,before.spacing);
});

test('原生样例只新增 B17A 与 B17B 一对风险，扣两线扫幅再扣线半径',()=>{
  const p=demo(),g=inspectBonds(p),s=g.sweep.summary;
  const a=line(g.sweep.rows),b=line(g.sweep.rows,'B17B');
  const base=spacingPair(g,'B17A','B17B'),v=sweepPair(g,'B17A','B17B');
  assert.deepEqual(codes(g),['SWEEP_GAP']);
  assert.deepEqual([g.issues[0].wires,g.issues[0].pins,g.issues[0].pads],[['B17A','B17B'],['17'],['PAD_17']]);
  assert.deepEqual([s.total,s.ok,s.errors,s.unknowns,s.pairs,s.checkedPairs,s.failedPairs,s.newFailures,s.omittedPairs],
    [30,28,2,0,435,435,1,1,0]);
  assert.deepEqual([a.maxSweep,b.maxSweep,a.source],[2,2,line(p.wireSweep).source]);
  assert.deepEqual([a.peer,b.peer,a.nearest,b.nearest,a.violations,b.violations],['B17B','B17A','B17B','B17A',1,1]);
  assert.deepEqual([base.status,v.status,v.newRisk,v.totalSweep,v.required],['ok','error',true,4,8]);
  close(base.distance,31.75295732850472);close(v.baseDistance,base.distance);close(v.distance,base.distance-4);
  close(v.baseGap,base.distance-20);close(v.gap,v.distance-20);close(v.margin,v.gap-8);
  close(a.baseGap,v.baseGap);close(a.worstGap,v.gap);close(a.margin,v.margin);close(s.minMargin,v.margin);
  assert.deepEqual(g.sweep.pairs.find(q=>q.wireA==='B17A'&&q.wireB==='B17B'),v);
  const fixed=inspectBonds(demo('ok'));
  assert.deepEqual(fixed.issues,[]);assert.equal(fixed.sweep.summary.ok,30);
  close(sweepPair(fixed,'B17A','B17B').gap,8.286972937121647);
  close(fixed.sweep.summary.minMargin,.12006694234366933);
});

test('435 对逐对独立复核不同线扫上界，基础投影位移只扣一次',()=>{
  const p=demo('ok');
  p.wireSweep.forEach((r,i)=>r.maxSweep=i%6===0?500:i/3);p.wireSweep.reverse();
  const g=inspectBonds(p),limits=new Map(p.wireSweep.map(r=>[r.wire,r.maxSweep]));
  let failed=0;
  for(const [i,v] of g.sweep.pairs.entries()){
    const ref=g.spacing.pairs[i],a=line(p.wireSpacing,v.wireA),b=line(p.wireSpacing,v.wireB);
    assert.deepEqual([v.wireA,v.wireB,v.baseDistance,v.baseGap,v.nx,v.ny],
      [ref.wireA,ref.wireB,ref.distance,ref.gap,ref.nx,ref.ny]);
    const total=limits.get(v.wireA)+limits.get(v.wireB),distance=Math.max(0,ref.distance-total);
    const gap=distance-(a.diameter+b.diameter)/2,margin=gap-Math.max(a.minGap,b.minGap);
    close(v.totalSweep,total);close(v.distance,distance);close(v.gap,gap);close(v.margin,margin);
    const risk=margin < -1e-7;
    assert.equal(v.status,risk?'error':'ok');assert.equal(v.newRisk,risk);if(risk)failed++;
  }
  assert.equal(g.sweep.pairs.length,435);assert.equal(g.sweep.summary.failedPairs,failed);
  assert.equal(g.sweep.summary.newFailures,failed);
});

test('零线扫复制已有净距和违规状态，原问题不重报且不计入新增',()=>{
  const p=demo();p.wireSweep.forEach(r=>r.maxSweep=0);
  line(p.wireSpacing).minGap=12;
  const g=inspectBonds(p);
  assert.deepEqual(codes(g),['SPACING_GAP']);
  assert.deepEqual(g.sweep.summary,{...g.spacing.summary,newFailures:0});
  for(const [i,v] of g.sweep.pairs.entries()){
    const b=g.spacing.pairs[i];
    assert.deepEqual([v.baseDistance,v.distance,v.baseGap,v.gap,v.required,v.margin,v.status,v.newRisk],
      [b.distance,b.distance,b.gap,b.gap,b.required,b.margin,b.status,false]);
  }
  assert.deepEqual(line(g.sweep.rows).codes,['SPACING_GAP']);
});

test('位移和线扫累加，饱和后中心距不小于零，方向仍来自基础最优轴',()=>{
  const g=fixture([[0,15,2,1,1],[20,10,6,2,2]]),v=pair(g);
  assert.deepEqual([v.baseDistance,v.baseGap,v.totalSweep,v.distance,v.gap,v.required,v.margin],[17,13,25,0,-4,2,-6]);
  assert.deepEqual([v.nx,v.ny,v.newRisk],[1,0,true]);
  assert.deepEqual(codes(g),['SWEEP_OVERLAP']);
  const reversed=sweepPair(JSON.parse(JSON.stringify(g)),'B2','B1');
  assert.deepEqual([reversed.wireA,reversed.wireB,reversed.nx,reversed.ny,reversed.gap],['B2','B1',-1,0,-4]);
  assert.equal(sweepPair(g,'B1','B1'),null);assert.equal(sweepPair(g,'B1','absent'),null);
});

test('严侧要求、恰好相切、等于要求和微小数值偏差分开判定',()=>{
  for(const [sweep,limit,code] of [[3,3,''],[3+1e-8,3,''],[3+1e-6,3,'SWEEP_GAP'],
    [6,0,''],[6+1e-8,0,''],[6+1e-6,0,'SWEEP_OVERLAP']]){
    const g=fixture([[0,2,6,0],[12,sweep,2,limit]]),v=pair(g);
    close(v.gap,6-sweep);close(v.margin,6-sweep-limit);assert.equal(v.required,limit);
    assert.deepEqual(codes(g),code?[code]:[]);assert.equal(v.newRisk,!!code);
  }
});

test('最近间隙与最紧余量独立选择，线扫后邻线可改变，基准净距取当前最紧线对',()=>{
  const g=fixture([[0,0],[10,0],[-15,2,4,10]]),r=g.sweep.rows[0];
  assert.deepEqual([r.nearest,r.gap,r.peer,r.baseGap,r.worstGap,r.required,r.margin],['B2',6,'B3',11,9,10,-1]);
  assert.deepEqual([r.violations,r.status,g.sweep.summary.newFailures],[1,'error',1]);
  const h=fixture([[0,0],[10,0,4,5.5],[-14,5]]),q=h.sweep.rows[0];
  assert.equal(h.spacing.rows[0].nearest,'B2');
  assert.deepEqual([q.nearest,q.gap,q.peer,q.baseGap,q.worstGap,q.margin],['B3',5,'B2',6,6,.5]);
  const z=fixture([[0,0],[10,1],[-10,1]]).sweep.rows[0];assert.deepEqual([z.nearest,z.peer],['B2','B2']);
});

test('单线缺上界仅该线待定，保留基础距离和要求，不以零代入实际净距',()=>{
  const p=demo('missing'),g=inspectBonds(p),v=sweepPair(g,'B17A','B17B'),s=g.sweep.summary;
  assert.deepEqual(codes(g),['SWEEP_INCOMPLETE']);
  assert.deepEqual([s.ok,s.errors,s.unknowns,s.checkedPairs,s.unknownPairs],[29,0,1,406,29]);
  assert.deepEqual([v.distance,v.gap,v.margin,v.totalSweep,v.status,v.newRisk],[null,null,null,null,'unknown',false]);
  close(v.baseGap,12.286972937121647);assert.equal(v.required,8);
  const r=line(g.sweep.rows);assert.deepEqual([r.nearest,r.peer,r.maxSweep,r.gap,r.baseGap],['','',null,null,null]);
  assert.equal(line(g.sweep.rows,'B17B').status,'ok');assert.equal(g.spacing.summary.ok,30);
});

test('缺行、空表、大小写不符的孤儿和重复线号均不隐式补值',()=>{
  const p=demo('ok');line(p.wireSweep).wire='b17a';
  const g=inspectBonds(p);
  assert.deepEqual(g.issues.map(i=>[i.code,i.wires]),[['SWEEP_ORPHAN',['b17a']],['SWEEP_MISSING',['B17A']]]);
  assert.equal(g.sweep.summary.total,30);
  p.wireSweep=[];const s=inspectBonds(p).sweep;
  assert.deepEqual([s.summary.ok,s.summary.unknowns,s.summary.checkedPairs,s.summary.unknownPairs],[0,30,0,435]);
  assert.ok(s.rows.every(r=>r.codes.includes('SWEEP_MISSING')&&r.gap===null));
  const q=demo();q.wireSweep.push({...q.wireSweep[0]});assert.throws(()=>inspectBonds(q),/重复/);
});

test('缺少一侧上界时已知线扫足以证明违规，原合格对才计入新增',()=>{
  const g=fixture([[0,5],[10,null]]),v=pair(g);
  assert.deepEqual(codes(g),['SWEEP_INCOMPLETE','SWEEP_GAP']);
  assert.deepEqual([v.baseGap,v.gap,v.margin,v.totalSweep,v.status,v.newRisk],[6,null,null,null,'error',true]);
  assert.deepEqual([g.sweep.summary.failedPairs,g.sweep.summary.newFailures,g.sweep.summary.unknownPairs],[1,1,1]);
  assert.ok(g.sweep.rows.every(r=>r.status==='error'&&r.violations===1));
  assert.deepEqual(sweepPair(g,'B1','B2'),v);
  const h=fixture([[0,5,4,null],[10,0,4,2]]),w=pair(h);
  assert.deepEqual([w.gap,w.required,w.margin,w.status,w.newRisk],[1,null,null,'error',false]);
  assert.deepEqual(codes(h),['SPACING_INCOMPLETE','SWEEP_GAP']);
  assert.deepEqual([h.sweep.summary.failedPairs,h.sweep.summary.newFailures],[1,0]);
});

test('缺线径或位移时已知分量仍可证明重叠，复算和批量判断一致',()=>{
  for(const specs of [[[0,5,12],[15,5,null]],[[0,4,4,2,3,null],[10,2,4,2]]]){
    const g=fixture(specs),v=pair(g);
    assert.deepEqual(codes(g),['SPACING_INCOMPLETE','SWEEP_OVERLAP']);
    assert.equal(v.gap,null);assert.equal(v.newRisk,false);assert.equal(v.status,'error');
    assert.deepEqual(sweepPair(JSON.parse(JSON.stringify(g)),'B1','B2'),v);
  }
});

test('同一对既有违规不重报，另一个邻线的新增风险仍然单独标记',()=>{
  const g=fixture([[0,3],[5,4],[-8,0]]),s=g.sweep.summary;
  assert.deepEqual(g.issues.map(i=>[i.code,i.wires]),[['SPACING_GAP',['B1','B2']],['SWEEP_GAP',['B1','B3']]]);
  assert.deepEqual([s.failedPairs,s.newFailures,s.errors],[2,1,3]);
  assert.deepEqual(g.sweep.rows.map(r=>r.violations),[2,1,1]);
  assert.equal(g.sweep.pairs[0].gap,-4);assert.equal(g.sweep.pairs[0].newRisk,false);
  assert.equal(g.sweep.pairs[1].newRisk,true);
  const h=fixture([[0,null],[3,0]]);
  assert.deepEqual(codes(h),['SWEEP_INCOMPLETE','SPACING_OVERLAP']);
  assert.deepEqual([pair(h).status,pair(h).newRisk,pair(h).gap],['error',false,null]);
});

test('超过 8192 对后仍遍历全部，按原始线序保留明细并支持任意遗漏对回查',()=>{
  const n=132,specs=Array.from({length:n},(_,i)=>[i*10,0]);
  specs[n-2][1]=2.5;specs[n-1][1]=2.5;
  const g=fixture(specs),{summary,pairs,rows}=g.sweep,total=n*(n-1)/2;
  assert.deepEqual([summary.pairs,summary.checkedPairs,summary.omittedPairs,pairs.length],[total,total,total-8192,8192]);
  assert.deepEqual([summary.failedPairs,summary.newFailures,summary.errors,summary.minMargin],[1,1,2,-1]);
  assert.equal(g.spacing.summary.errors,0);
  for(const [i,v] of pairs.entries())assert.deepEqual([v.wireA,v.wireB],[g.spacing.pairs[i].wireA,g.spacing.pairs[i].wireB]);
  const q=sweepPair(JSON.parse(JSON.stringify(g)),'B131','B132');
  assert.deepEqual([q.status,q.baseDistance,q.distance,q.gap,q.margin,q.newRisk],['error',10,5,1,-1,true]);
  assert.deepEqual([rows.at(-1).peer,rows.at(-1).violations],['B131',1]);
});

test('密集线扫冲突限制明细，不丢失总风险数、参与线和每线违规次数',()=>{
  const p=demo('ok');p.wireSweep.forEach(r=>r.maxSweep=5000);
  const g=inspectBonds(p),shown=g.issues.filter(i=>i.code==='SWEEP_OVERLAP');
  const bucket=g.issues.find(i=>i.originalCode==='SWEEP_OVERLAP');
  assert.equal(shown.length,96);assert.equal(bucket.count,435-96);
  assert.equal(new Set([...shown,bucket].flatMap(i=>i.wires)).size,30);
  assert.deepEqual([g.sweep.summary.failedPairs,g.sweep.summary.newFailures],[435,435]);
  assert.ok(g.sweep.rows.every(r=>r.status==='error'&&r.violations===29));
  assert.equal(g.spacing.summary.failedPairs,0);
});
