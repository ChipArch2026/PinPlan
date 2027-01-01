import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { assemblyExample, prismExample } from '../tools/pinplan/examples.mjs';
import { fitLoop } from '../tools/pinplan/loop-plan.mjs';
import { assessProject } from '../tools/pinplan/checks.mjs';
import { assemblyProof } from '../tools/pinplan/assembly-proof.mjs';
import { loopPair } from '../tools/pinplan/loop-check.mjs';

const src=['bridge-multi.tsv','openings.csv'].map(f=>readFileSync(new URL('../tools/pinplan/examples/'+f,import.meta.url),'utf8'));
const sample=mode=>assemblyExample(...src,mode);
const geometry=p=>assessProject(p).geometry;
const focus=g=>assemblyProof(g,'B17B','B17A');
const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-7,x+' ≠ '+y);
test('The assembly budget marks a risk without turning a nominal pass into a collision',()=>{
 const p=sample(),saved=structuredClone(p),g=geometry(p);
 const {assembly,...rest}=p;
 assert.deepEqual(rest,{...prismExample(...src,'ok'),name:p.name});
 assert.equal(g.loops.summary.failedPairs,0);assert.equal(g.space.summary.failed,0);
 assert.equal(g.assembly.summary.failedPairs,1);near(g.assembly.summary.minPairMargin,-.08496086273);
 const {project,review,beforeAssembly,afterAssembly,after}=fitLoop(p,'B17B');
 assert.deepEqual(p,saved);assert.equal(after.height,174.375);
 assert.deepEqual(project,sample('ok'));assert.deepEqual(review.issues,[]);
 near(beforeAssembly.pairMargin,-.08496086273);near(afterAssembly.pairMargin,.51099604672);
 near(afterAssembly.spaceMargin,3.85114427586);near(review.geometry.assembly.summary.minPairMargin,.22006694234);
 assert.deepEqual(review,assessProject(project));
});
test('An unknown rule or fixed failing height leaves the original project untouched',()=>{
 for(const key of ['xy','lidZ']){
  const p=sample();p.assembly[key]=null;
  const before=structuredClone(p);assert.throws(()=>fitLoop(p,'B17B'),/补齐/);assert.deepEqual(p,before);
 }
 const p=sample(),r=p.wireLoops.find(r=>r.wire==='B17B');
 r.minHeight=r.maxHeight=170;
 const saved=structuredClone(p);assert.throws(()=>fitLoop(p,'B17B'),/未找到/);assert.deepEqual(p,saved);
 assert.throws(()=>fitLoop(sample('ok'),'B17B'),/没有可调整/);
});
test('Segment certificates cover the full Z intervals with a realizable matching witness',()=>{
 for(const [mode,expected] of [['edge',8.7437126777],['ok',9.3817064707]]){
  const g=geometry(sample(mode)),saved=structuredClone(g);
  const a=focus(g),b=assemblyProof(g,'B17A','B17B');
  assert.equal(a.status,'certified');assert.equal(a.bounds.length,4);
  near(a.lower,expected);near(a.upper,expected);near(a.lower,b.lower);near(a.upper,b.upper);
  assert.ok(a.bounds.every(d=>d.lower<=d.upper+1e-9&&d.lower>=8));
  assert.deepEqual(g,saved);
 }
});
test('Wider deviations give a feasible failing sample, never a false certificate',()=>{
 const p=sample();p.assembly.loopZ=4;
 const g=geometry(p),a=focus(g);
 assert.equal(a.status,'witness');near(a.upper,7.1074866451);
 const local=structuredClone(g);
 for(const id of ['A','B'])local.loops.rows.find(t=>t.wire===a['wire'+id]).path=a.witness['ends'+id];
 near(loopPair(local,a.wireA,a.wireB).gap,a.upper);
});
test('Zero, missing and degenerate inputs keep their separate meanings',()=>{
 const p=sample();p.assembly.loopZ=0;
 const g=geometry(p),a=focus(g);near(a.lower,a.nominal);near(a.upper,a.nominal);
 assert.equal(assemblyProof(g,'B17A','B17A'),null);
 assert.equal(assemblyProof(g,'bad','B17A'),null);
 g.assembly.rules.loopZ=null;assert.equal(focus(g),null);
 g.assembly.rules.loopZ=1;
 const r=g.loops.rows.find(t=>t.wire==='B17B');r.path=null;assert.equal(focus(g),null);
 r.path=[[0,0,0],[0,0,0],[0,0,0]];assert.ok(Number.isFinite(focus(g).lower));
});
test('Vertical and skew segments bound all independently perturbed interior vertices',()=>{
 const g=geometry(sample()),rows=['B17A','B17B'].map(w=>g.loops.rows.find(t=>t.wire===w));
 rows[0].path=[[1,0,12],[1,0,90],[20,120,110],[80,220,0]];
 rows[1].path=[[22,2,8],[30,35,60],[64,75,97],[152,192,60]];
 g.assembly.rules.loopZ=7;
 const bound=focus(g);assert.equal(bound.bounds.length,9);
 let seed=5;const noise=()=>14*((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)-7;
 const paths=rows.map(t=>structuredClone(t.path));
 for(let k=0;k<200;k++){
  for(const [j,row] of rows.entries())for(let i=1;i<row.path.length-1;i++)row.path[i][2]=paths[j][i][2]+noise();
  const actual=loopPair(g,'B17B','B17A').gap;
  assert.ok(bound.lower<=actual+1e-7);
 }
});
