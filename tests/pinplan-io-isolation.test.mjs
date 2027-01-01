import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { evaluateIO, isolationExample } from '../tools/pinplan/io-design.mjs';
import { ioArtifacts } from '../tools/pinplan/io-output.mjs';
import { refineCandidate } from '../tools/pinplan/io-refine.mjs';
const read=f=>readFileSync(new URL('../tools/pinplan/examples/'+f,import.meta.url),'utf8');
const demo=JSON.parse(read('isolation-retry.json'));
const basic=structuredClone(demo);delete basic.refine;
const initial=evaluateIO(basic);
function independentlyCheck(r,v,raw,minimum){
 const ports=v.after.project.ports,old=initial.after.rows,now=v.after.rows;
 const fast=new Set([...raw.noise.fast,...ports.filter(p=>p.kind==='clock').map(p=>p.name)]);
 const analog=ports.filter(p=>p.kind==='analog').map(p=>p.name);
 const map=new Map(now.map(row=>[row.port,row]));
 const dist2=(a,b)=>Math.round((a.x-b.x)*1000)**2+Math.round((a.y-b.y)*1000)**2;
 let nearest=Infinity,n=0;
 for(const f of fast)for(const a of analog){
  const squared=dist2(map.get(f),map.get(a));nearest=Math.min(squared,nearest);n++;
  assert.ok(squared>=Math.round(minimum*1000)**2);
 }
 assert.equal(n,r.isolationRetry.pairs);
 assert.equal(Math.sqrt(nearest)/1000,r.after.isolation);
 const leads=new Map(initial.after.project.asic.leads.map(q=>[q.pin,q]));
 for(const p of old){
  const q=map.get(p.port);
  assert.equal(q.pin,p.pin);assert.equal(q.cell,p.cell);assert.equal(q.pad,p.pad);
  assert.equal(q.side,p.side);assert.ok(q.distance<=p.distance);
  if(p.locked||['power','ground'].includes(ports.find(t=>t.name===p.port).kind))assert.deepEqual([p.x,p.y],[q.x,q.y]);
  if(raw.refine.preserveBond)assert.ok(dist2(q,leads.get(q.pin))<=dist2(p,leads.get(p.pin)));
 }
 assert.ok(v.nativeReady&&!v.ready);assert.equal(v.geometry.summary.components,3);
 assert.deepEqual(v.after.issues.map(t=>t.code),['RNET_MISSING']);
 assert.equal(v.perimeter.summary.residual,0);assert.equal(r.after.crossings,0);
 assert.ok(r.transitions>r.isolationRetry.firstTransitions&&r.transitions<=12000000);
 assert.ok(r.locations>r.isolationRetry.firstLocations&&r.locations<=160000);
}
for(const [objective,protect,fillers,distance] of [
 ['fillers',true,107,21020.5],['distance',true,129,20858],['tradeoff',true,110,20885],
 ['fillers',false,93,20784],['distance',false,118,20360.5],['tradeoff',false,99,20399]
])test('isolation retry · '+objective+' · per-wire '+protect,()=>{
 const raw=structuredClone(demo);raw.refine.objective=objective;raw.refine.preserveBond=protect;
 if(objective!=='tradeoff')delete raw.refine.fillCost;
 const backup=structuredClone(raw),v=evaluateIO(raw),r=v.refinement;
 assert.deepEqual(raw,backup);assert.ok(r.accepted);assert.equal(r.before.distance,21364.25);
 assert.equal(r.after.distance,distance);assert.equal(r.after.fillers,fillers);
 assert.equal(r.isolationRetry.observed,389.75);assert.equal(r.isolationRetry.minimum,402.25);
 assert.equal(r.isolationRetry.pairs,18);assert.ok(r.isolationRetry.ports.includes('ain_p'));
 assert.equal(r.after.isolation,402.25);assert.ok(r.after.returnPeak<=r.before.returnPeak);
 independentlyCheck(r,v,raw,402.25);
});
test('isolation retry · always enforce project minimum, even when extra protection is off',()=>{
 const raw=structuredClone(demo);raw.refine.preserveReturn=false;
 const free=evaluateIO(raw).refinement;
 assert.ok(free.accepted);assert.equal(free.isolationRetry,undefined);assert.equal(free.after.isolation,389.75);
 raw.noise.isolation=390;const v=evaluateIO(raw),r=v.refinement;
 assert.equal(r.isolationRetry.minimum,390);assert.equal(r.after.isolation,394.75);
 independentlyCheck(r,v,raw,390);
 raw.noise.isolation=403;const bad=evaluateIO(raw);
 assert.ok(!bad.refinement.accepted&&!bad.refinement.attempted&&!bad.nativeReady);
 assert.ok(bad.after.issues.some(q=>q.code==='IO_FAST_GAP'));
});
test('isolation retry · exported evidence, exact replay, no fresh native connectivity assumed',()=>{
 const sample=isolationExample(read('bridge-oa.tsv'));
 const artifacts=ioArtifacts(sample),json=JSON.parse(artifacts.files['plan-report.json']);
 assert.deepEqual(JSON.parse(artifacts.files['planning.json']),demo);
 assert.deepEqual(ioArtifacts(demo).files,artifacts.files);
 assert.match(json.refinement.reason,/保守重排/);assert.equal(json.refinement.changes.length,7);
 assert.deepEqual(json.refinement.isolationRetry.ports,['ain_p']);
 assert.equal(json.ready,false);assert.equal(json.nativeReady,true);assert.ok(artifacts.files['connections-template.json']);
});
test('isolation retry · both passes share one comparison and position budget',()=>{
 const base={...initial.after,issues:initial.after.issues.filter(q=>q.code!=='RNET_MISSING')};
 for(const [firstTransitions,firstLocations,re] of [[12000000,1,/1200 万/],[0,159999,/16 万/]]){
  const trial=refineCandidate(demo,base,initial.perimeter,{minimum:402.25,observed:389.75,firstTransitions,firstLocations});
  assert.equal(trial.project,null);assert.match(trial.result.reason,re);assert.deepEqual(trial.result.changes,[]);
 }
});
test('isolation retry · an accepted unmodified first pass stays a one-pass result',()=>{
 for(const mode of ['guarded-fillers','guarded-distance','guarded-tradeoff','protected-tradeoff']){
  const v=evaluateIO(JSON.parse(read(mode+'.json')));
  assert.equal(v.refinement.isolationRetry,undefined);assert.ok(v.refinement.accepted);
 }
});
