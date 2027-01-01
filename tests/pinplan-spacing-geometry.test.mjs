import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inspectBonds } from '../tools/pinplan/bondcheck.mjs';
import { inspectSpacing, spacingPair } from '../tools/pinplan/spacing-check.mjs';
import { spacingExample } from '../tools/pinplan/examples.mjs';

const source=['bridge-multi.tsv','openings.csv'].map(f=>readFileSync(new URL('../tools/pinplan/examples/'+f,import.meta.url),'utf8'));
const demo=mode=>spacingExample(...source,mode);
const line=(rows,id='B26A')=>rows.find(r=>r.wire===id);
const close=(a,b,tol=1e-8)=>assert.ok(Number.isFinite(a)&&Math.abs(a-b)<tol,a+' ≠ '+b);
const codes=g=>g.issues.filter(i=>i.code.startsWith('SPACING_')).map(i=>i.code);

// Each fixture directly specifies both endpoint coordinates, independent
// displacement radii, maximum wire diameter and a single-wire gap rule.
function fixture(specs){
  const wires=[],rules=[],rows=[],issues=[];
  for(const [i,[x1,y1,x2,y2,diePosition,landPosition,diameter,minGap]] of specs.entries()){
    const wire='B'+(i+1),pad='P'+(i+1),pin=String(i+1);
    wires.push({wire,pad,pin,x1,y1,x2,y2});
    rows.push({wire,pad,pin,diePosition,landPosition});
    rules.push({wire,diameter,minGap,source:'Fixture '+pin});
  }
  const g={wires,projection:{rows},issues};
  const emit=(level,code,message,pads,pins,wires)=>issues.push({level,code,message,pads,pins,wires});
  g.spacing=inspectSpacing({wireSpacing:rules},g,{eps:1e-7,show:String,emit,pairRoom:()=>true});
  return g;
}
const vertical=(x,d=4,gap=2,a=0,b=a)=>[x,0,x,100,a,b,d,gap];
const first=g=>g.spacing.pairs[0];

test('默认不检查线距，启用需投影规则，旧版几何与名义输出均独立保留',()=>{
  const p=demo('ok'),saved=structuredClone(p),base=structuredClone(p);
  delete base.wireSpacing;
  const before=inspectBonds(base),{spacing,...rest}=inspectBonds(p);
  assert.ok(!('spacing' in before));assert.deepEqual(before,rest);assert.deepEqual(p,saved);
  assert.deepEqual([spacing.summary.ok,spacing.summary.pairs,spacing.summary.checkedPairs],[30,435,435]);
  p.projection=false;assert.throws(()=>inspectBonds(p),/投影/);
  const q=demo();q.wireSpacing.push({...q.wireSpacing[0]});assert.throws(()=>inspectBonds(q),/重复/);
});

test('两根平行线使用法向间距，标称通过，最坏净距不足且只计一次',()=>{
  const p=demo(),g=inspectBonds(p),{rows,pairs,summary}=g.spacing;
  const a=line(rows),b=line(rows,'B26B'),pair=spacingPair(g,'B26A','B26B');
  const length=Math.hypot(521.25,740),nominal=46*740/length;
  assert.deepEqual(pair,pairs.find(r=>r.wireA==='B26A'&&r.wireB==='B26B'));
  close(pair.nominalDistance,nominal);close(pair.distance,nominal-1);
  close(pair.nominalGap,nominal-25);close(pair.gap,nominal-26);close(pair.margin,nominal-38);
  close(pair.nx,740/length);close(pair.ny,-521.25/length);
  assert.deepEqual([pair.status,pair.required,a.peer,b.peer,a.violations,b.violations],['error',12,'B26B','B26A',1,1]);
  assert.deepEqual([summary.ok,summary.errors,summary.unknowns,summary.failedPairs,summary.newFailures],[28,2,0,1,1]);
  close(summary.minGap,pair.gap);close(summary.minMargin,pair.margin);
  assert.deepEqual(codes(g),['SPACING_GAP']);
  assert.deepEqual(g.issues[0].wires,['B26A','B26B']);assert.deepEqual(g.issues[0].pins,['26']);
  assert.deepEqual([g.projection.summary.ok,g.projection.summary.possibleCrossings],[30,0]);
});

test('按需查询可反向，单位轴始终从 A 指向 B，序列化后仍可复算',()=>{
  const g=inspectBonds(demo()),saved=JSON.parse(JSON.stringify(g));
  const a=spacingPair(g,'B26A','B26B'),b=spacingPair(saved,'B26B','B26A');
  assert.deepEqual([b.wireA,b.wireB],['B26B','B26A']);
  for(const k of ['nominalDistance','distance','nominalGap','gap','margin'])close(a[k],b[k]);
  close(a.nx,-b.nx);close(a.ny,-b.ny);close(Math.hypot(a.nx,a.ny),1);
  assert.equal(spacingPair(g,'B26A','B26A'),null);assert.equal(spacingPair(g,'missing','B26A'),null);
  assert.equal(spacingPair({},'x','y'),null);
});

test('焊球尺寸及直径正公差不进入线材净距，输入线径按最大值直接取半',()=>{
  const p=demo(),ref=inspectBonds(p).spacing;
  const id='B26A';line(p.die,id).diameter=null;
  line(p.tolerances,id).dieDiameterPlus=55;line(p.tolerances,id).landDiameterPlus=null;
  p.landing.find(r=>r.pin==='26').diameter=150;
  assert.deepEqual(inspectBonds(p).spacing,ref);
  line(p.wireSpacing,id).diameter=23;
  const q=spacingPair(inspectBonds(p),'B26A','B26B');
  close(q.gap,q.distance-24);assert.equal(q.status,'ok');
});

test('楔形投影最近点落在公切线上，不能使用最大端半径扩张整段',()=>{
  const g=fixture([[0,0,0,150,24,0,2,1],[30,0,30,150,0,24,4,2]]);
  const p=first(g),nx=Math.sqrt(1-(24/150)**2);
  close(p.nx,nx);close(p.ny,24/150);
  close(p.nominalDistance,30);close(p.distance,30*nx-24);
  close(p.gap,30*nx-27);close(p.margin,30*nx-29);
  assert.equal(p.status,'ok');
  const t=fixture([[0,0,0,150,24,0,2,1],[24/nx,0,24/nx,150,0,24,4,2]]);
  close(first(t).distance,0);close(first(t).gap,-3);
});

test('异径端帽、包含圆盘和退化线段均按实际中心线集合计算',()=>{
  const g=fixture([[0,0,120,120,0,3,2,0],[130,130,210,210,4,0,2,0]]),p=first(g);
  close(p.nominalDistance,Math.sqrt(200));close(p.distance,Math.sqrt(200)-7);
  close(p.nx,Math.SQRT1_2);close(p.ny,Math.SQRT1_2);
  const h=fixture([[0,0,0,10,20,1,4,2],[30,0,30,0,2,3,4,2]]);
  close(first(h).nominalDistance,30);close(first(h).distance,7);close(first(h).gap,3);
  assert.equal(first(h).status,'ok');
});

test('投影相交时中心线距离归零，负间隙仅减半径和，区分既有与新增重叠',()=>{
  const g=fixture([[0,0,10,10,100,100,6,0],[10,0,0,10,100,100,4,0]]),p=first(g);
  assert.deepEqual([p.nominalDistance,p.distance,p.nominalGap,p.gap,p.margin,p.nx,p.ny],[0,0,-5,-5,-5,null,null]);
  assert.deepEqual(codes(g),['SPACING_OVERLAP']);
  assert.deepEqual([g.spacing.summary.failedPairs,g.spacing.summary.newFailures],[1,0]);
  const h=fixture([vertical(0,6,2,20),vertical(10,4,2,20)]);
  assert.deepEqual([first(h).distance,first(h).gap,h.spacing.summary.newFailures],[0,-5,1]);
});

test('外缘相切、等于要求与数值容差内均允许，负间距和正间距不足分开报告',()=>{
  for(const [x,rule,code] of [[4,0,''],[4-1e-8,0,''],[4-1e-6,0,'SPACING_OVERLAP'],
    [6,2,''],[6-1e-8,2,''],[6-1e-6,2,'SPACING_GAP']]){
    const g=fixture([vertical(0,2,0),vertical(x,6,rule)]);
    assert.deepEqual(codes(g),code?[code]:[]);assert.equal(first(g).status,code?'error':'ok');
    assert.equal(first(g).required,rule);close(first(g).margin,x-4-rule);
  }
});

test('最小实际间隙与最紧规则可来自不同线，对应名义间距与最坏值均指向最紧线',()=>{
  const g=fixture([vertical(0),vertical(10),vertical(-15,4,10,2)]),r=g.spacing.rows[0];
  assert.deepEqual([r.nearest,r.gap,r.peer,r.nominalGap,r.worstGap,r.required,r.margin],['B2',6,'B3',11,9,10,-1]);
  assert.deepEqual([r.violations,r.status,g.spacing.summary.newFailures],[1,'error',1]);
  assert.deepEqual(g.issues[0].wires,['B1','B3']);
  const tied=fixture([vertical(0),vertical(10),vertical(-10)]).spacing.rows[0];
  assert.deepEqual([tied.nearest,tied.peer],['B2','B2']);
});

test('缺线径仍保留已知中心距，其他完整线不跟随待定，缺行与孤儿分别定位',()=>{
  const p=demo('missing'),g=inspectBonds(p),r=spacingPair(g,'B26A','B26B'),s=g.spacing.summary;
  assert.deepEqual([s.ok,s.errors,s.unknowns,s.checkedPairs,s.unknownPairs],[29,0,1,406,29]);
  assert.ok(r.nominalDistance>r.distance);assert.equal(r.required,12);
  assert.deepEqual([r.nominalGap,r.gap,r.margin,r.status],[null,null,null,'unknown']);
  assert.equal(line(g.spacing.rows).status,'unknown');assert.equal(line(g.spacing.rows,'B26B').status,'ok');
  assert.deepEqual(codes(g),['SPACING_INCOMPLETE']);
  line(p.wireSpacing).wire='b26a';
  const h=inspectBonds(p);
  assert.deepEqual(h.issues.map(i=>[i.code,i.wires]),[['SPACING_ORPHAN',['b26a']],['SPACING_MISSING',['B26A']]]);
  p.wireSpacing=[];const empty=inspectBonds(p).spacing;
  assert.deepEqual([empty.summary.unknowns,empty.summary.checkedPairs,empty.summary.unknownPairs],[30,0,435]);
  assert.ok(empty.rows.every(t=>t.gap===null&&t.margin===null&&t.nearest===''&&t.peer===''));
});

test('单侧要求可独立证明违规，不捏造缺失的双边要求、余量或最紧邻线',()=>{
  const g=fixture([vertical(0,4,null),vertical(10,4,7)]),p=first(g);
  assert.deepEqual([p.gap,p.required,p.margin,p.status],[6,null,null,'error']);
  assert.deepEqual(codes(g),['SPACING_INCOMPLETE','SPACING_GAP']);
  assert.ok(g.spacing.rows.every(r=>r.violations===1&&r.status==='error'&&r.peer===''&&r.gap===6));
  assert.deepEqual([g.spacing.summary.failedPairs,g.spacing.summary.checkedPairs,g.spacing.summary.unknownPairs],[1,0,1]);
  const h=fixture([vertical(0,10,0),vertical(4,null,0)]);
  assert.deepEqual(codes(h),['SPACING_INCOMPLETE','SPACING_OVERLAP']);
  assert.equal(first(h).gap,null);
});

test('缺位移或端点时已知部分足以证明违规仍报错，不以零代替最坏距离',()=>{
  const g=fixture([vertical(0,4,2,6,null),vertical(10)]),p=first(g);
  assert.deepEqual([p.nominalDistance,p.nominalGap,p.distance,p.gap,p.margin,p.nx,p.ny],[10,6,null,null,null,null,null]);
  assert.deepEqual([p.status,g.spacing.summary.newFailures],['error',1]);
  assert.deepEqual(codes(g),['SPACING_INCOMPLETE','SPACING_GAP']);
  const h=fixture([[0,0,null,null,0,0,4,1],vertical(3)]),q=first(h);
  assert.deepEqual([q.nominalDistance,q.distance,q.gap,q.status],[null,null,null,'error']);
  assert.deepEqual(codes(h),['SPACING_INCOMPLETE','SPACING_OVERLAP']);
  const z=fixture([[null,null,null,null,0,0,4,1],vertical(3)]);assert.equal(first(z).status,'unknown');
});

// Independent continuous minimisation over the two segment parameters.
// At each station the disk radius is the affine interpolation of the two
// endpoint radii. The distance objective is convex in both parameters.
function referenceDistance(p,q,motion){
  function minimum(f){
    let lo=0,hi=1;
    for(let i=0;i<66;i++){
      const a=(2*lo+hi)/3,b=(lo+2*hi)/3;
      if(f(a)<=f(b))hi=b;else lo=a;
    }
    return Math.min(f(0),f(1),f((lo+hi)/2));
  }
  const mix=(a,b,t)=>a+(b-a)*t;
  return Math.max(0,minimum(s=>{
    const x=mix(p[0],p[2],s),y=mix(p[1],p[3],s),r=motion?mix(p[4],p[5],s):0;
    return minimum(t=>Math.hypot(x-mix(q[0],q[2],t),y-mix(q[1],q[3],t))-r-(motion?mix(q[4],q[5],t):0));
  }));
}

test('异径圆盘凸包距离对照独立连续极小值，逐对验证最优单位轴及方向',()=>{
  let seed=127;
  const random=()=>((seed=(1664525*seed+1013904223)>>>0)/4294967296);
  const specs=Array.from({length:16},(_,i)=>[-80+160*random(),-50+80*random(),
    -110+220*random(),50+100*random(),i%3?20*random():0,i%5?25*random():0,4+10*random(),5*random()]);
  const g=fixture(specs);let k=0;
  for(let i=0;i<specs.length;i++)for(let j=i+1;j<specs.length;j++){
    const p=specs[i],q=specs[j],v=g.spacing.pairs[k++];
    close(v.nominalDistance,referenceDistance(p,q,false),1e-7);
    close(v.distance,referenceDistance(p,q,true),1e-7);
    close(v.gap,v.distance-(p[6]+q[6])/2);
    close(v.margin,v.gap-Math.max(p[7],q[7]));
    if(v.distance>1e-7){
      const dot=(a,b)=>a*v.nx+b*v.ny;
      close(Math.hypot(v.nx,v.ny),1);
      const upper=Math.max(dot(p[0],p[1])+p[4],dot(p[2],p[3])+p[5]);
      const lower=Math.min(dot(q[0],q[1])-q[4],dot(q[2],q[3])-q[5]);
      close(lower-upper,v.distance);
    }
  }
  assert.equal(k,120);
});

test('8192 对后仍统计全表且能从 JSON 查询末尾违规线对，明细严格按原始线序',()=>{
  const n=132,specs=Array.from({length:n},(_,i)=>vertical(i*10));
  specs[n-1]=vertical((n-2)*10+3);
  const g=fixture(specs),{summary,pairs,rows}=g.spacing,total=n*(n-1)/2;
  assert.deepEqual([summary.pairs,summary.checkedPairs,summary.omittedPairs,pairs.length],[total,total,total-8192,8192]);
  assert.deepEqual([summary.failedPairs,summary.errors,summary.minMargin],[1,2,-3]);
  let k=0;
  for(let i=1;i<=n&&k<pairs.length;i++)for(let j=i+1;j<=n&&k<pairs.length;j++){
    const pair=pairs[k++];assert.equal(pair.wireA,'B'+i);assert.equal(pair.wireB,'B'+j);
  }
  const item=spacingPair(JSON.parse(JSON.stringify(g)),'B131','B132');
  assert.deepEqual([item.status,item.distance,item.gap,item.margin],['error',3,-1,-3]);
  assert.deepEqual([rows.at(-1).peer,rows.at(-1).violations],['B131',1]);
});

test('密集违规只截断诊断，不截断各线违规数、总数或参与者',()=>{
  const p=demo('ok');p.wireSpacing.forEach(r=>r.diameter=5000);
  const g=inspectBonds(p),shown=g.issues.filter(i=>i.code==='SPACING_OVERLAP');
  const bucket=g.issues.find(i=>i.originalCode==='SPACING_OVERLAP');
  assert.equal(shown.length,96);assert.equal(bucket.count,435-96);
  assert.equal(new Set([...shown,bucket].flatMap(i=>i.wires)).size,30);
  assert.deepEqual([g.spacing.summary.failedPairs,g.spacing.summary.newFailures],[435,0]);
  assert.ok(g.spacing.rows.every(r=>r.status==='error'&&r.violations===29));
});
