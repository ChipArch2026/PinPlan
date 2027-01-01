import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inspectBonds } from '../tools/pinplan/bondcheck.mjs';
import { inspectLoops, loopPair } from '../tools/pinplan/loop-check.mjs';
import { loopExample } from '../tools/pinplan/examples.mjs';

const source=['bridge-multi.tsv','openings.csv'].map(f=>readFileSync(new URL('../tools/pinplan/examples/'+f,import.meta.url),'utf8'));
const demo=mode=>loopExample(...source,mode);
const line=(rows,id='B17A')=>rows.find(r=>r.wire===id);
const close=(a,b,tol=1e-8)=>assert.ok(Number.isFinite(a)&&Math.abs(a-b)<tol,a+' ≠ '+b);
const distance=(p,q)=>Math.hypot(p[0]-q[0],p[1]-q[1],p[2]-q[2]);
const codes=g=>g.issues.filter(i=>i.code.startsWith('LOOP_')).map(i=>i.code);
const vertical=x=>[[x,0,0],[x,50,0],[x,100,0]];
function fixture(paths,rules=[],sizes=[]){
  const wires=[],wireLoops=[],rows=[],issues=[];
  for(const [i,path] of paths.entries()){
    const wire='B'+(i+1),pad='P'+(i+1),pin=String(i+1);
    const [x1,y1,dieZ]=path[0],[x2,y2,landZ]=path.at(-1);
    wires.push({wire,pad,pin,x1,y1,x2,y2});
    rows.push({wire,pad,pin,diameter:4,minGap:2,...sizes[i]});
    wireLoops.push({wire,dieZ,landZ,minHeight:0,maxHeight:1000,points:path.slice(1,-1),source:'Fixture '+pin,...rules[i]});
  }
  const g={wires,spacing:{rows},issues};
  const emit=(level,code,message,pads,pins,wires)=>issues.push({level,code,message,pads,pins,wires});
  g.loops=inspectLoops({wireLoops},g,{eps:1e-7,show:String,emit,pairRoom:()=>true});
  return g;
}

test('缺省保持旧检查结果，线弧依赖线距规则，独立于线扫及两端位移公差',()=>{
  const p=demo('ok'),saved=structuredClone(p),base=structuredClone(p);delete base.wireLoops;
  const before=inspectBonds(base),{loops,...rest}=inspectBonds(p);
  assert.ok(!('loops' in before));assert.deepEqual(rest,before);assert.deepEqual(p,saved);
  assert.equal(loopPair(before,'B17A','B17B'),null);
  delete p.wireSweep;assert.deepEqual(inspectBonds(p).loops,loops);
  Object.assign(line(p.tolerances),{diePosition:100,landPosition:null,dieDiameterPlus:20,landDiameterPlus:80});
  assert.deepEqual(inspectBonds(p).loops,loops);
  delete p.wireSpacing;assert.throws(()=>inspectBonds(p),/线间距/);
});

test('实际偏移后的 XY 端点与绝对中间点构成折线，弧高超限与线间冲突分别计数',()=>{
  const p=demo(),g=inspectBonds(p),{rows,pairs,summary}=g.loops;
  const a=line(rows),b=line(rows,'B17B'),pair=loopPair(g,a.wire,b.wire);
  assert.deepEqual(codes(g),['LOOP_HEIGHT_HIGH','LOOP_GAP']);
  assert.deepEqual(g.issues.map(i=>[i.wires,i.pads,i.pins]),[
    [['B17A'],['PAD_17'],['17']],[['B17A','B17B'],['PAD_17'],['17']]]);
  assert.deepEqual(a.path,[[910,-690.25,80],[1280,-1062.125,280],[1650,-1420,0]]);
  assert.deepEqual([a.height,a.heightMargin,a.violations,a.codes],[200,-20,1,['LOOP_HEIGHT_HIGH','LOOP_GAP']]);
  assert.deepEqual([b.height,b.heightMargin,b.violations,b.codes],[200,40,1,['LOOP_GAP']]);
  close(a.length,Math.hypot(370,-371.875,200)+Math.hypot(370,-357.875,-280));
  assert.deepEqual(pair,pairs.find(q=>q.wireA==='B17A'&&q.wireB==='B17B'));
  assert.deepEqual([pair.segmentA,pair.segmentB,pair.required,pair.status],[2,1,8,'error']);
  close(pair.distance,23.54024480413357);close(pair.gap,pair.distance-20);close(pair.margin,pair.gap-8);
  close(distance(pair.pointA,pair.pointB),pair.distance);
  close(a.gap,pair.gap);close(b.worstGap,pair.gap);
  assert.deepEqual([summary.total,summary.ok,summary.errors,summary.unknowns,summary.failedPairs,summary.heightErrors],[30,28,2,0,1,1]);
  assert.deepEqual([summary.checkedPairs,summary.maxHeight,summary.minHeightMargin],[435,200,-20]);
  assert.equal(g.spacing.summary.errors,0);assert.equal(g.sweep.summary.errors,0);
  a.path[1][2]=123;assert.equal(line(p.wireLoops).points[0][2],280);
});

test('只改一根线的中间点 Z 后，最近线段、弧高、全工程最紧余量重新计算',()=>{
  const g=inspectBonds(demo('ok')),pair=loopPair(g,'B17A','B17B'),s=g.loops.summary;
  assert.deepEqual(g.issues,[]);assert.deepEqual([pair.segmentA,pair.segmentB],[1,1]);
  close(pair.distance,31.167556880360664);close(pair.gap,11.167556880360664);
  close(s.minMargin,1.2200669423437205);close(s.minGap,pair.gap);
  assert.deepEqual([line(g.loops.rows).height,s.ok,s.heightErrors,s.minHeightMargin],[140,30,0,20]);
  const reversed=loopPair(JSON.parse(JSON.stringify(g)),'B17B','B17A');
  assert.deepEqual([reversed.pointA,reversed.pointB,reversed.distance],[pair.pointB,pair.pointA,pair.distance]);
  assert.equal(loopPair(g,'B17A','B17A'),null);assert.equal(loopPair(g,'B17A','unknown'),null);
});

test('高度基准取两端较高的 Z，允许负坐标、向下路径和中间任意点达到峰值',()=>{
  const paths=[
    [[0,0,-10],[3,4,-10],[3,4,10],[3,4,0],[3,4,-5]],
    [[100,0,20],[100,5,0],[100,10,-10]],
    [[200,0,-4],[200,5,-2],[200,10,-3]]
  ];
  const g=fixture(paths,[{minHeight:15,maxHeight:15},{minHeight:1},{minHeight:0,maxHeight:1}]);
  const [a,b,c]=g.loops.rows;
  assert.deepEqual([a.height,a.heightMargin,a.length,a.status],[15,0,40,'ok']);
  assert.deepEqual([b.height,b.heightMargin,b.status],[0,-1,'error']);
  assert.deepEqual([c.height,c.heightMargin,c.status],[1,0,'ok']);
  assert.deepEqual(codes(g),['LOOP_HEIGHT_LOW']);assert.equal(g.loops.summary.heightErrors,1);
});

test('高度界限缺失按待定保留已知单侧结论，高度规则不减少三维线对覆盖',()=>{
  const p=fixture([vertical(0),vertical(10),vertical(20)],[
    {minHeight:1,maxHeight:null},{minHeight:null,maxHeight:10},{minHeight:null,maxHeight:null}]);
  assert.deepEqual(p.loops.rows.map(r=>[r.status,r.heightMargin]),[['error',-1],['unknown',10],['unknown',null]]);
  assert.deepEqual([p.loops.summary.checkedPairs,p.loops.summary.unknownPairs,p.loops.summary.heightErrors],[3,0,1]);
  assert.deepEqual(p.loops.rows[0].codes,['LOOP_INCOMPLETE','LOOP_HEIGHT_LOW']);
  assert.throws(()=>fixture([vertical(0)],[{minHeight:2,maxHeight:1}]),/最小弧高/);
});

test('缺中间点、端点 Z 或 XY 坐标不回退到直线，已知高度独立保留',()=>{
  for(const k of ['points','dieZ','landZ','xy']){
    const p=demo('ok');
    if(k==='xy')line(p.die).dx=null;else line(p.wireLoops)[k]=null;
    const g=inspectBonds(p),r=line(g.loops.rows),v=loopPair(g,'B17A','B17B');
    assert.deepEqual(codes(g),['LOOP_INCOMPLETE']);assert.equal(r.status,'unknown');
    assert.deepEqual([r.path,r.length,r.nearest,r.peer,r.gap,r.height],[null,null,'','',null,k==='xy'?140:null]);
    assert.deepEqual([v.distance,v.gap,v.margin,v.pointA,v.pointB,v.segmentA,v.segmentB],Array(7).fill(null));
    assert.deepEqual([v.status,v.required],['unknown',8]);
    assert.deepEqual([g.loops.summary.ok,g.loops.summary.unknowns,g.loops.summary.checkedPairs,g.loops.summary.unknownPairs],
      [29,1,406,29]);
  }
});

test('缺行、空表、孤儿和重复线号均显式处理，缺行不污染其他完整线',()=>{
  const p=demo('ok');line(p.wireLoops).wire='b17a';
  const g=inspectBonds(p);
  assert.deepEqual(g.issues.map(i=>[i.code,i.wires]),[['LOOP_ORPHAN',['b17a']],['LOOP_MISSING',['B17A']]]);
  assert.equal(line(g.loops.rows,'B17B').status,'ok');
  p.wireLoops=[];const s=inspectBonds(p).loops.summary;
  assert.deepEqual([s.ok,s.unknowns,s.checkedPairs,s.unknownPairs,s.maxHeight,s.minHeightMargin],[0,30,0,435,null,null]);
  const q=demo();q.wireLoops.push({...q.wireLoops[0]});assert.throws(()=>inspectBonds(q),/重复/);
});

test('平行重合、平行分离和端点投影到对方线段内部均给出有限最近点与段号',()=>{
  const a=[[0,0,0],[10,0,0],[20,0,0]],b=[[5,3,4],[12,3,4],[25,3,4]];
  const g=fixture([a,b],[],[{diameter:2},{diameter:4}]),p=g.loops.pairs[0];
  assert.deepEqual([p.distance,p.gap,p.margin,p.status],[5,2,0,'ok']);
  assert.deepEqual([p.segmentA,p.segmentB],[1,1]);close(distance(p.pointA,p.pointB),5);
  const c=loopPair(g,'B2','B1');assert.deepEqual([c.pointA,c.pointB],[p.pointB,p.pointA]);
  const h=fixture([a,[[10,0,0],[5,0,0],[-10,0,0]]]);
  assert.deepEqual([h.loops.pairs[0].distance,h.loops.pairs[0].gap],[0,-4]);assert.deepEqual(codes(h),['LOOP_OVERLAP']);
});

test('三维异面线的内部公垂线、真实交点和近乎平行的内部交点均可检出',()=>{
  const a=[[-10,0,0],[10,0,0],[20,0,0]];
  for(const z of [0,5]){
    const p=fixture([a,[[0,-10,z],[0,10,z],[0,20,z]]]).loops.pairs[0];
    close(p.distance,z);assert.deepEqual(p.pointA,[0,0,0]);assert.deepEqual(p.pointB,[0,0,z]);
  }
  const h=fixture([[[-1e6,0,0],[1e6,0,0],[2e6,0,0]],[[-1e6,-.001,2],[1e6,.001,2],[2e6,1,2]]]);
  const q=h.loops.pairs[0];close(q.distance,2);close(q.pointA[0],0);close(q.pointB[0],0);
});

test('重复顶点和完全退化折线保留原始段号，点对点及点到线距离可复算',()=>{
  const point=[2,3,4],a=[point,point,point],b=[[5,7,4],[5,7,4],[5,7,4]];
  const g=fixture([a,b]),p=g.loops.pairs[0];
  assert.equal(g.loops.rows[0].length,0);assert.deepEqual([p.distance,p.segmentA,p.segmentB],[5,1,1]);
  const c=[[0,0,0],[0,0,0],[10,0,0]],q=fixture([a,c]).loops.pairs[0];
  assert.deepEqual([q.distance,q.segmentA,q.segmentB,q.pointA,q.pointB],[5,1,2,point,[2,0,0]]);
  const r=fixture([c,a]).loops.pairs[0];assert.deepEqual([r.distance,r.segmentA,r.segmentB],[5,2,1]);
});

test('三维有净距不抵消二维交叉或线扫风险，二维状态也不能替代三维检查',()=>{
  const p=demo('ok'),a=line(p.oa.wires),b=line(p.oa.wires,'B17B');
  [a.dy,b.dy]=[b.dy,a.dy];
  for(const [wire,z] of [['B17A',400],['B17B',0]]){
    const r=line(p.wireLoops,wire);r.dieZ=r.landZ=z;r.points[0][2]=z+120;
  }
  const g=inspectBonds(p),v=loopPair(g,'B17A','B17B');
  assert.ok(g.issues.some(i=>i.code==='WIRE_CROSS'&&i.wires.includes('B17A')&&i.wires.includes('B17B')));
  assert.ok(g.summary.crossings>0);assert.equal(v.status,'ok');assert.ok(v.distance>=280);
});

test('两线半径和与较严净距各算一次，外缘相切、等于要求及数值容差边界',()=>{
  for(const [x,limit,code] of [[4,0,''],[4-1e-8,0,''],[4-1e-6,0,'LOOP_OVERLAP'],
    [6,2,''],[6-1e-8,2,''],[6-1e-6,2,'LOOP_GAP']]){
    const g=fixture([vertical(0),vertical(x)],[],[{diameter:2,minGap:0},{diameter:6,minGap:limit}]);
    assert.deepEqual(codes(g),code?[code]:[]);close(g.loops.pairs[0].margin,x-4-limit);
  }
  const h=fixture([vertical(0),vertical(10),vertical(-15)],[],[{}, {},{minGap:12}]),r=h.loops.rows[0];
  assert.deepEqual([r.nearest,r.gap,r.peer,r.worstGap,r.required,r.margin,r.violations],['B2',6,'B3',11,12,-1,1]);
});

test('缺直径或净距时保留测得的中心距及单侧可证明违规，不填造双边余量',()=>{
  const g=fixture([vertical(0),vertical(3)],[],[{diameter:null},{diameter:8}]),v=g.loops.pairs[0];
  assert.deepEqual([v.distance,v.gap,v.required,v.margin,v.status],[3,null,2,null,'error']);
  assert.deepEqual(codes(g),['LOOP_INCOMPLETE','LOOP_OVERLAP']);
  const h=fixture([vertical(0),vertical(10)],[],[{minGap:null},{minGap:7}]),q=h.loops.pairs[0];
  assert.deepEqual([q.distance,q.gap,q.required,q.margin,q.status],[10,6,null,null,'error']);
  assert.deepEqual([h.loops.summary.failedPairs,h.loops.summary.unknownPairs],[1,1]);
});

// Independent oracle: project a slider on segment A onto the finite segment
// B and minimise the resulting convex scalar distance by interval reduction.
function reference(a,b,c,d){
  const v=d.map((x,i)=>x-c[i]),size=v.reduce((s,x)=>s+x*x,0);
  function at(t){
    const p=a.map((x,i)=>x+t*(b[i]-x));
    const u=size?Math.max(0,Math.min(1,v.reduce((sum,x,i)=>sum+x*(p[i]-c[i]),0)/size)):0;
    return distance(p,c.map((x,i)=>x+u*v[i]));
  }
  let lo=0,hi=1;
  for(let i=0;i<70;i++){
    const s=(2*lo+hi)/3,t=(lo+2*hi)/3;
    if(at(s)<=at(t))hi=t;else lo=s;
  }
  return Math.min(at(0),at(1),at((lo+hi)/2));
}
test('独立一维极小值法逐对核验多段三维随机折线，含 16 个中间点与负坐标',()=>{
  let seed=141;
  const random=()=>((seed=(1664525*seed+1013904223)>>>0)/4294967296);
  const paths=Array.from({length:12},(_,i)=>Array.from({length:i?3+i%4:18},()=>[200*random()-100,180*random()-90,170*random()-70]));
  const g=fixture(paths);let k=0;
  for(let i=0;i<paths.length;i++)for(let j=i+1;j<paths.length;j++){
    const a=paths[i],b=paths[j],p=g.loops.pairs[k++];let best=Infinity;
    for(let s=1;s<a.length;s++)for(let t=1;t<b.length;t++)best=Math.min(best,reference(a[s-1],a[s],b[t-1],b[t]));
    close(p.distance,best,1e-7);close(distance(p.pointA,p.pointB),best,1e-7);
    for(const [path,n,point] of [[a,p.segmentA,p.pointA],[b,p.segmentB,p.pointB]]){
      assert.ok(n>=1&&n<path.length);
      close(distance(path[n-1],point)+distance(point,path[n]),distance(path[n-1],path[n]),1e-7);
    }
  }
  assert.equal(k,66);
});

test('8192 对后仍统计全量并可从已序列化结果回查最后一对最近位置',()=>{
  const n=132,paths=Array.from({length:n},(_,i)=>vertical(i*10));paths[n-1]=vertical((n-2)*10+3);
  const g=fixture(paths),{pairs,summary,rows}=g.loops,total=n*(n-1)/2;
  assert.deepEqual([pairs.length,summary.pairs,summary.checkedPairs,summary.omittedPairs],[8192,total,total,total-8192]);
  assert.deepEqual([summary.errors,summary.failedPairs,summary.minGap,summary.minMargin],[2,1,-1,-3]);
  const p=loopPair(JSON.parse(JSON.stringify(g)),'B131','B132');
  assert.deepEqual([p.distance,p.status,p.segmentA,p.segmentB],[3,'error',1,1]);close(distance(p.pointA,p.pointB),3);
  assert.deepEqual([rows.at(-1).peer,rows.at(-1).violations],['B131',1]);
});

test('密集冲突截断仅影响诊断明细，保留所有受影响线与总线对数',()=>{
  const p=demo('ok');p.wireSpacing.forEach(s=>s.diameter=5000);
  const g=inspectBonds(p),shown=g.issues.filter(i=>i.code==='LOOP_OVERLAP');
  const bucket=g.issues.find(i=>i.originalCode==='LOOP_OVERLAP');
  assert.equal(shown.length,96);assert.equal(bucket.count,435-96);
  assert.equal(new Set([...shown,bucket].flatMap(i=>i.wires)).size,30);
  assert.equal(g.loops.summary.failedPairs,435);assert.ok(g.loops.rows.every(r=>r.violations===29));
});
