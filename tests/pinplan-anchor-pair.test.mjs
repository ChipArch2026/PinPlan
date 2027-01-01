import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { anchorPair, anchorPairFrame } from '../tools/pinplan/anchor-pair.mjs';
import { loopPair } from '../tools/pinplan/loop-check.mjs';
import { assemblyProof } from '../tools/pinplan/assembly-proof.mjs';
import { reachExample } from '../tools/pinplan/examples.mjs';
import { inspectBonds } from '../tools/pinplan/bondcheck.mjs';

const pos=(dieZ=0,landZ=0)=>({dieZ,landZ,source:'fixture'});
const close=(v,w,eps=1e-8)=>assert.ok(Number.isFinite(v)&&Math.abs(v-w)<eps,v+' ≠ '+w);
const at=(x,y,z)=>[[x,y,z],[x,y,z]];
function fixture(a,b,r=[[0,0],[0,0]],loopZ=0){
  const rows=[{wire:'A',path:a},{wire:'B',path:b}];
  return {loops:{rows},spacing:{rows:rows.map(({wire})=>({wire,diameter:2,minGap:1}))},
    projection:{rows:rows.map(({wire},i)=>({wire,diePosition:r[i][0],landPosition:r[i][1]}))},
    assembly:{rules:{loopZ}}};
}
function verify(g,rules,x='A',y='B'){
  const p=anchorPair(g,rules,x,y);
  assert.deepEqual([p.wire,p.peer,p.kind],[x,y,'pair']);
  assert.ok(p.lower<=p.upper&&p.upper<=p.fixed+1e-7&&p.fixed<=p.nominal+1e-7);
  close(p.lower,p.upper,1e-7);
  close(p.margin,p.upper-p.required);
  for(const [wire,d,l,w] of [[x,p.dieShift,p.landShift,p.wireShift],[y,p.otherDieShift,p.otherLandShift,p.otherWireShift]]){
    const t=g.projection.rows.find(t=>t.wire===wire);
    assert.ok(Math.hypot(d[0],d[1])<=t.diePosition+1e-10&&Math.abs(d[2])<=rules.dieZ);
    assert.ok(Math.hypot(l[0],l[1])<=t.landPosition+1e-10&&Math.abs(l[2])<=rules.landZ);
    assert.ok(Math.abs(w)<=(g.assembly.rules.loopZ??0));
  }
  const f=anchorPairFrame(g,JSON.parse(JSON.stringify(p)));
  assert.deepEqual(f.detail,loopPair(f.geometry,x,y));
  const d=f.detail;
  assert.deepEqual([p.upper,p.segment,p.segmentB,p.point,p.boundary],[d.gap,d.segmentA,d.segmentB,d.pointA,d.pointB]);
  close(Math.hypot(...p.boundary.map((v,k)=>v-p.point[k])),d.distance);
  return p;
}

test('裸片端两独立圆盘与 Z 区间联合相向移动，不能将 XY 半径逐轴重复使用',()=>{
  const g=fixture([[0,0,0],[-20,-20,0]],[[6,8,7],[20,30,7]],[[2,0],[1,0]]);
  const r=verify(g,pos(1.5,0));
  close(r.upper,Math.hypot(7,4)-2);
  close(r.dieShift[0],1.2);close(r.dieShift[1],1.6);close(r.dieShift[2],1.5);
  close(r.otherDieShift[0],-.6);close(r.otherDieShift[1],-.8);close(r.otherDieShift[2],-1.5);
  assert.deepEqual(r.landShift,[0,0,0]);assert.equal(r.status,'certified');
});

test('封装端的最近点随位移比例实时更新，两个端点各自独立，原始数据保持不变',()=>{
  const g=fixture([[-50,0,0],[0,0,0]],[[50,16,5],[0,16,5]],[[0,2],[0,4]]);
  const copy=structuredClone(g),r=verify(g,pos(0,1.5));
  close(r.upper,Math.hypot(10,2)-2);assert.deepEqual(r.dieShift,[0,0,0]);
  for(const f of [0,.125,.5,.75,1]){
    const frame=anchorPairFrame(g,r,f),a=frame.geometry.loops.rows[0];
    close(frame.detail.gap,Math.hypot(16-6*f,5-3*f)-2);
    close(a.dieZ,0);close(a.landZ,1.5*f);close(a.path.at(-1)[1],2*f);
    assert.deepEqual(frame.detail,loopPair(frame.geometry,'A','B'));
  }
  assert.deepEqual(g,copy);
  for(const f of [-1,1.001,Infinity,NaN,null])assert.equal(anchorPairFrame(g,r,f),null);
  for(const t of [{dieShift:null},{otherLandShift:[0,0,NaN]},{otherWireShift:Infinity}])
    assert.equal(anchorPairFrame(g,{...r,...t},.1),null);
});

test('向端点渐缩的圆盘改变段内最优点，和解析解一致',()=>{
  const g=fixture([[0,0,0],[10,0,0]],at(5,8,0),[[2,0],[0,0]]);
  const q=verify(g,pos());
  // Minimise sqrt((10s−5)^2+64) − 2(1−s). Its derivative vanishes strictly inside.
  close(q.upper,8*Math.sqrt(.96)-1-2);close(q.nominal,6);close(q.fixed,6);
  close(q.dieShift[0],.4);close(q.dieShift[1],Math.sqrt(4-.16));
  assert.ok(q.point[0]>0&&q.point[0]<5);
});

test('两条斜交投影的最近点都在线段内部，双端垂直偏移独立参与',()=>{
  const g=fixture([[-10,0,0],[10,0,0]],[[1,-10,8],[1,10,8]]);
  const q=verify(g,pos(2,2));
  close(q.nominal,6);close(q.upper,2);
  for(const [p,z] of [[q.point,2],[q.boundary,6]]){
    close(p[0],1);close(p[1],0);close(p[2],z);
  }
  assert.deepEqual(q.dieShift,[0,0,2]);assert.deepEqual(q.landShift,[0,0,2]);
  assert.deepEqual(q.otherDieShift,[0,0,-2]);assert.deepEqual(q.otherLandShift,[0,0,-2]);
});

test('一条线的两个中间点可同向移动，复现内部线段的最优高度和弧高',()=>{
  const g=fixture([[-30,0,0],[-10,0,8],[10,0,8],[30,0,0]],[[0,-30,20],[0,-10,12],[0,10,12],[0,30,20]],[[1,2],[1,2]],.75);
  const p=verify(g,pos(1,1));
  assert.deepEqual([p.segment,p.segmentB,p.wireShift,p.otherWireShift],[2,2,.75,-.75]);
  assert.equal(p.status,'witness');close(p.upper,.5);
  const rows=anchorPairFrame(g,p).geometry.loops.rows;
  close(rows[0].height,8.75);close(rows[1].height,0);
  assert.deepEqual(rows[0].path.map(q=>q[2]),[0,8.75,8.75,0]);
});

test('重合圆盘与相交高度区间只移动到重合所需的位置，半径只扣一次',()=>{
  const g=fixture(at(0,0,0),at(3,4,2),[[9,3],[5,4]]);
  g.spacing.rows[1].diameter=6;
  const r=verify(g,pos(8,4));
  close(r.upper,-4);close(r.lower,-4);assert.equal(r.status,'witness');
  assert.ok(Math.hypot(...r.dieShift.slice(0,2))<9&&Math.abs(r.dieShift[2])<8);
  const already=verify(fixture(at(0,0,0),at(0,0,0)),pos());
  close(already.upper,-2);assert.deepEqual(already.dieShift,[0,0,0]);
});

test('缺少定位公差仍显示标称和固定端点净距，只有标称帧可用',()=>{
  const g=fixture([[1,0,0],[0,0,1],[-1,0,0]],at(0,0,5),[[.5,.5],[.5,.5]],.5);
  for(const key of ['diePosition','landPosition','dieZ','landZ']){
    const t=structuredClone(g),r=pos(2,2);
    if(key.endsWith('Z'))r[key]=null;else t.projection.rows[1][key]=null;
    const a=anchorPair(t,r,'A','B');
    assert.equal(a.status,'unknown');close(a.nominal,2);close(a.fixed,1.5);
    for(const k of ['upper','lower','margin','point','segment','dieShift','otherWireShift'])assert.equal(a[k],null);
    assert.equal(anchorPairFrame(t,a,.1),null);close(anchorPairFrame(t,a,0).detail.gap,2);
  }
  g.assembly.rules.loopZ=null;
  assert.equal(anchorPair(g,pos(),'A','B').fixed,null);
  g.loops.rows[0].path=at(0,0,0);
  assert.equal(verify(g,pos()).status,'certified');
  g.spacing.rows[1].minGap=null;
  const a=anchorPair(g,pos(),'A','B');
  assert.equal(a.status,'unknown');assert.equal(a.required,null);close(a.fixed,3);
  g.spacing.rows[1].diameter=null;
  assert.equal(anchorPair(g,pos(),'A','B').nominal,null);
  assert.equal(anchorPair(g,pos(),'A','A'),null);assert.equal(anchorPair(g,pos(),'A','C'),null);
  g.loops.rows[0].path=null;
  assert.equal(anchorPairFrame(g,a,0),null);
});

test('按工程次序稳定选择最近点，交换线号后位移、段号与两侧最近点对调',()=>{
  const g=fixture([[0,0,0],[0,4,10],[0,8,0]],[[3,-1,2],[3,4,2],[3,8,2]],[[.3,.7],[.5,.1]],.5);
  const q=verify(g,pos(1,1)),v=verify(g,pos(1,1),'B','A');
  assert.deepEqual([q.upper,q.lower,q.fixed,q.nominal,q.margin,q.point,q.boundary,q.segment,q.segmentB],
   [v.upper,v.lower,v.fixed,v.nominal,v.margin,v.boundary,v.point,v.segmentB,v.segment]);
  assert.deepEqual([q.dieShift,q.landShift,q.wireShift,q.otherDieShift,q.otherLandShift,q.otherWireShift],
   [v.otherDieShift,v.otherLandShift,v.otherWireShift,v.dieShift,v.landShift,v.wireShift]);
});

test('区间跨阈值不以舍入后的数字判合格，明确的超限样本仍可复现',()=>{
  const g=fixture([[0,0,0],[0,10,0]],[[7,0,0],[7,10,0]],[[.5,.5],[.2,.2]]);
  let p=verify(g,pos());assert.ok(p.upper>p.lower);
  g.spacing.rows[0].minGap=(p.lower+p.upper)/2;
  p=verify(g,pos());assert.equal(p.status,'unresolved');
  g.spacing.rows[0].minGap=p.upper+1e-6;
  assert.equal(verify(g,pos()).status,'witness');
});

// Independent reference uses a value-only search with no derivative,
// projection direction, segment pruning or product witness.
function scalarMinimum(f){
  let a=0,b=1;
  for(let i=0;i<64;i++){
    const u=(2*a+b)/3,v=(a+2*b)/3;
    if(f(u)<f(v))b=v;else a=u;
  }
  return Math.min(f(0),f(1),f((a+b)/2));
}
function reference(g,rules){
  const [a,b]=g.loops.rows.map((r,j)=>r.path.map((v,i)=>{
    const t=g.projection.rows[j];
    return [...v,i===0?t.diePosition:i===r.path.length-1?t.landPosition:0,
      i===0?rules.dieZ:i===r.path.length-1?rules.landZ:g.assembly.rules.loopZ];
  }));
  function interpolate(a,i,s){return a[i].map((x,k)=>x*(1-s)+a[i+1][k]*s)}
  let best=Infinity;
  for(let i=0;i<a.length-1;i++)for(let j=0;j<b.length-1;j++){
    const res=scalarMinimum(s=>{
      const p=interpolate(a,i,s);
      return scalarMinimum(t=>{
        const q=interpolate(b,j,t);
        return Math.hypot(Math.max(0,Math.hypot(p[0]-q[0],p[1]-q[1])-p[3]-q[3]),
          Math.max(0,Math.abs(p[2]-q[2])-p[4]-q[4]));
      });
    });
    best=Math.min(best,res);
  }
  return best-2;
}
test('随机线弧与独立的标量搜索交叉核对，所有位置可重放且下界覆盖每组最小值',()=>{
  let seed=78394;
  const n=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const path=()=>Array.from({length:2+Math.floor(n()*2)},()=>[100*n(),100*n(),100*n()]);
  for(let i=0;i<36;i++){
    const g=fixture(path(),path(),[[n()*8,n()*6],[n()*4,n()*9]],n()*5),rules=pos(n()*7,n()*3);
    const p=verify(g,rules);
    const value=reference(g,rules);
    close(value,p.upper,1e-7);assert.ok(value>=p.lower-1e-8);
  }
});

test('实际示例的固定端点结果不变，加入定位偏差后找到超限，单根线降低后恢复余量',()=>{
  const files=['bridge-multi.tsv','openings.csv'].map(f=>readFileSync(new URL('../tools/pinplan/examples/'+f,import.meta.url),'utf8'));
  const p=reachExample(...files,'ok'),rules=pos(5,3);
  const g=inspectBonds(p),snapshot=structuredClone(g);
  const q=verify(g,rules,'B17B','B17A');
  close(q.fixed,assemblyProof(g,'B17B','B17A').upper);
  close(q.fixed,9.381706470736);close(q.upper,7.866223395588);
  assert.equal(q.status,'witness');assert.ok(q.fixed>=q.required);
  assert.deepEqual([q.segment,q.segmentB,q.dieShift[2],q.otherDieShift[2]],[1,1,-5,5]);
  assert.deepEqual(g,snapshot);
  p.wireLoops.find(t=>t.wire==='B17A').points[0][2]=215.625;
  const fixed=verify(inspectBonds(p),rules,'B17B','B17A');
  close(fixed.upper,8.305638230919);assert.equal(fixed.status,'certified');
});
