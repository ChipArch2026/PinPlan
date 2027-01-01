import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { anchorExample } from '../tools/pinplan/examples.mjs';
import { fitAnchor } from '../tools/pinplan/anchor-plan.mjs';
import { anchorHeights } from '../tools/pinplan/anchor-height.mjs';
import { anchorStudy } from '../tools/pinplan/anchor-output.mjs';
import { assessProject } from '../tools/pinplan/checks.mjs';

const src=['bridge-multi.tsv','openings.csv'].map(f=>readFileSync(new URL('../tools/pinplan/examples/'+f,import.meta.url),'utf8'));
const sample=mode=>anchorExample(...src,mode);
const geometry=p=>assessProject(p).geometry;
const focus=s=>s.rows.find(t=>t.wire==='B17A'&&t.peer==='B17B'&&t.kind==='pair');
const height=(s,wire='B17A')=>s.heights.rows.find(r=>r.wire===wire);
const line=(p,wire='B17A')=>p.wireLoops.find(t=>t.wire===wire);
const near=(x,y)=>assert.ok(Number.isFinite(x)&&Math.abs(x-y)<1e-7,x+' ≠ '+y);
function reject(p,wire,re){
 const copy=structuredClone(p);
 assert.throws(()=>fitAnchor(p,wire),re);
 assert.deepEqual(p,copy);
}
test('双端调整仅改变 B17A 的中间点高度，原工程、两端绑定、公差与其他线逐项不变',()=>{
 const p=sample(),saved=structuredClone(p),g=geometry(p);
 const {project,review,before,study,offset}=fitAnchor(p,'B17A');
 assert.deepEqual(p,saved);
 assert.equal(offset,-10);
 assert.deepEqual(project,sample('ok'));
 assert.deepEqual(project,{...saved,wireLoops:saved.wireLoops.map(t=>t.wire==='B17A'?
  {...t,points:t.points.map(([x,y,z])=>[x,y,z+offset])}:t)});
 const ends=g=>g.loops.rows.map(r=>[r.wire,r.pad,r.pin,r.path[0],r.path.at(-1)]);
 assert.deepEqual(ends(review.geometry),ends(g));
 assert.deepEqual(review,assessProject(project));
 assert.deepEqual(review.issues,[]);
 assert.deepEqual(study,anchorStudy(review.geometry,project.anchors));
 assert.deepEqual([before.summary.pairs,before.summary.structures,before.summary.certified,before.summary.witness],[435,120,554,1]);
 assert.equal(focus(before).status,'witness');
 near(focus(before).fixed,9.381706470736);near(focus(before).upper,7.40865251132);
 assert.deepEqual([study.summary.total,study.summary.certified,study.summary.witness,study.summary.unknown,study.summary.unresolved],[555,555,0,0,0]);
 near(focus(study).upper,8.27977690909);near(study.summary.minMargin,.249786557898);
 assert.deepEqual([height(before).low,height(before).high,height(study).low,height(study).high],[131.5,148.5,121.5,138.5]);
 assert.equal(study.heights.summary.certified,30);
});

test('多中间点统一平移，保持相邻点高度差与全部投影坐标',()=>{
 const p=sample();
 line(p).points.push([1465,-1241.0625,110]);
 const saved=structuredClone(p),v=fitAnchor(p,'B17A');
 assert.deepEqual(p,saved);assert.equal(v.offset,-10);
 assert.deepEqual(line(v.project).points,line(p).points.map(([x,y,z])=>[x,y,z+v.offset]));
 assert.equal(v.study.summary.certified,555);
});

test('单独弧高超限允许落在边界，调整后保留无关线的原超限',()=>{
 const p=sample();
 line(p,'B01').maxHeight=166;
 const saved=structuredClone(p),v=fitAnchor(p,'B01');
 assert.deepEqual(p,saved);
 assert.equal(v.offset,-2.5);
 assert.equal(height(v.before,'B01').status,'witness');
 assert.equal(height(v.before,'B01').high,168.5);
 assert.equal(height(v.study,'B01').high,166);
 assert.equal(height(v.study,'B01').status,'certified');
 assert.equal(v.study.heights.summary.minMargin,0);
 assert.deepEqual(focus(v.before),focus(v.study));assert.equal(v.study.summary.witness,1);
});

test('没有启用、没有目标线、目标线无超限及全工程通过时不自动修改',()=>{
 const no=sample();delete no.anchors;
 reject(no,'B17A',/先启用/);reject(sample(),'bad',/中间点/);
 reject(sample(),'B01',/没有可达超限/);reject(sample('ok'),'B17A',/没有可达超限/);
});

test('端点偏差缺失、目标线资料缺失或其他组合仍未决时拒绝调整',()=>{
 const missing=sample('missing');
 reject(missing,'B17A',/待核资料/);
 const p=sample();p.anchors.landZ=null;
 reject(p,'B17A',/待核资料/);
 const q=sample(),s=anchorStudy(geometry(q),q.anchors);
 const r=s.rows.find(t=>t.kind==='pair'&&t.wire==='B26A'&&t.peer==='B26B');
 assert.ok(r.lower<r.upper);
 q.wireSpacing.find(t=>t.wire==='B26A').minGap=(r.lower+r.upper)/2;
 assert.ok(anchorStudy(geometry(q),q.anchors).summary.unresolved>0);
 reject(q,'B17A',/未决/);
});

test('允许弧高区间过窄时拒绝候选，原有绑定和限值保持原样',()=>{
 const p=sample();line(p).minHeight=137;line(p).maxHeight=141;
 reject(p,'B17A',/未找到/);
});

const fixture=(heights,limits={})=>{
 const xyz=heights.map((z,i)=>[i,0,z]);
 return {wire:'X',path:xyz,minHeight:0,maxHeight:100,height:Math.max(...heights)-Math.max(heights[0],heights.at(-1)),...limits};
};
const analyse=(rows,dieZ=3,landZ=1,loopZ=.5)=>anchorHeights({loops:{rows},assembly:{rules:{loopZ}}},{dieZ,landZ});
test('弧高按实际较高端取基准，上下界可分别由不同焊点决定',()=>{
 const a=fixture([10,25,30,11],{minHeight:16.5,maxHeight:20.5});
 const b=fixture([11,30,10],{wire:'Y'});
 const source=[a,b],copy=structuredClone(source),result=analyse(source);
 // For X the upper endpoint reference is max(13,12), the lower max(7,10).
 assert.deepEqual(result.rows[0],{wire:'X',height:19,minHeight:16.5,maxHeight:20.5,low:16.5,high:20.5,margin:0,status:'certified'});
 assert.deepEqual([result.rows[1].low,result.rows[1].high],[15.5,21.5]);
 assert.deepEqual(result.summary,{total:2,certified:2,witness:0,unknown:0,minMargin:0});
 assert.deepEqual(source,copy);
});
test('两端参考并列、弧顶低于焊点和无中间点时弧高下界均不为负',()=>{
 const rows=[fixture([10,11,10]),fixture([10,2,9]),fixture([9,10])];
 const result=analyse(rows,2,2,1);
 assert.deepEqual(result.rows.map(t=>[t.low,t.high]),[[0,4],[0,0],[0,0]]);
 assert.equal(result.summary.certified,3);
 const none=analyse([fixture([7,9],{minHeight:1})],1,1,null);
 assert.equal(none.rows[0].status,'witness');assert.equal(none.rows[0].margin,-1);
});
test('单边限值缺失不宣称满足，另一边已知超限时仍给出超限结论',()=>{
 const a=fixture([10,30,11]);
 const r=analyse([{...a,minHeight:null},{...a,maxHeight:null},{...a,minHeight:null,maxHeight:20},
  {...a,minHeight:17,maxHeight:null},{...a,path:null}]);
 assert.deepEqual(r.rows.map(t=>t.status),['unknown','unknown','witness','witness','unknown']);
 assert.deepEqual(r.summary,{total:5,certified:0,witness:2,unknown:3,minMargin:null});
 assert.deepEqual([r.rows[0].low,r.rows[0].high],[16.5,20.5]);
 assert.deepEqual([r.rows[4].low,r.rows[4].high],[null,null]);
});
test('零公差与未提供公差独立处理，弧高判定沿用 10⁻⁷ µm 容差',()=>{
 const a=fixture([10,30,11]);
 for(const args of [[null,1,1],[1,null,1],[1,1,null],[1,-1,1]]){
  const r=analyse([a],...args);
  assert.deepEqual([r.summary.unknown,r.rows[0].low,r.rows[0].high,r.summary.minMargin],[1,null,null,null]);
 }
 const r=analyse([{...a,minHeight:19,maxHeight:19},{...a,minHeight:19+1e-8},{...a,maxHeight:19-1e-6}],0,0,0);
 assert.deepEqual(r.rows.map(t=>[t.low,t.high,t.status]),[[19,19,'certified'],[19,19,'certified'],[19,19,'witness']]);
 near(r.summary.minMargin,-1e-6);
});
test('独立枚举每个顶点的上下限，较高端发生切换时仍能包住全部弧高',()=>{
 let seed=30017;
 const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
 for(let i=0;i<80;i++){
  const z=Array.from({length:3+i%5},()=>120*rand()-30);
  const a=20*rand(),b=20*rand(),c=20*rand();
  const corners=Array.from({length:2**z.length},(_,n)=>{
   const y=z.map((v,j)=>v+((n>>j)&1?1:-1)*(j===0?a:j===z.length-1?b:c));
   return Math.max(...y)-Math.max(y[0],y.at(-1));
  });
  const result=analyse([fixture(z)],a,b,c).rows[0];
  near(result.low,Math.min(...corners));near(result.high,Math.max(...corners));
 }
});
