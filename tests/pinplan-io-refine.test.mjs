import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { evaluateIO, readWorkspace } from '../tools/pinplan/io-design.mjs';
import { ioArtifacts } from '../tools/pinplan/io-output.mjs';
import { refineLimits } from '../tools/pinplan/io-refine.mjs';
import { demoRingEvidence } from '../tools/pinplan/io-connectivity.mjs';
const read=f=>readFileSync(new URL('../tools/pinplan/examples/'+f,import.meta.url),'utf8');
const basic=JSON.parse(read('domains-missing.json')),initial=evaluateIO(basic);
const opts=(objective,preserveReturn)=>({objective,step:.25,radius:100,preserveReturn,...(objective==='tradeoff'?{fillCost:10}:{})});
const byName=rows=>new Map(rows.map(q=>[q.port,q]));
for(const [mode,guard,units,distance,changed] of [
 ['fillers',true,96,21655.25,13],['tradeoff',true,98,21545.25,13],['distance',true,117,21508.5,13],
 ['fillers',false,93,21635.25,14],['tradeoff',false,95,21430.25,14],['distance',false,116,21381,14]
])test('position pass · '+mode+' · preserve longest return '+guard,()=>{
 const raw={...basic,refine:opts(mode,guard)},backup=structuredClone(raw),v=evaluateIO(raw),x=v.refinement;
 assert.deepEqual(raw,backup);assert.equal(x.accepted,true);assert.equal(v.nativeReady,true);assert.equal(v.ready,false);
 assert.equal(v.after.issues.length,1);assert.equal(v.after.issues[0].code,'RNET_MISSING');
 assert.equal(x.changes.length,changed);assert.equal(x.before.distance,22222.25);assert.equal(x.after.distance,distance);
 assert.equal(x.before.fillers,118);assert.equal(x.after.fillers,units);assert.equal(x.after.crossings,0);
 assert.equal(x.after.isolation,402.25);assert.equal(x.after.longest,x.before.longest);assert.equal(x.after.maxAngle,x.before.maxAngle);
 if(guard){assert.equal(x.after.returnPeak,x.before.returnPeak);assert.deepEqual(JSON.parse(read('guarded-'+mode+'.json')),v.input)}
 else assert.ok(x.after.returnPeak>x.before.returnPeak&&x.after.returnPeak<basic.noise.returnLimit);
 const before=byName(initial.after.rows),after=byName(v.after.rows);
 for(const p of initial.after.project.ports){
  const b=before.get(p.name),a=after.get(p.name);
  assert.equal(a.pin,b.pin);assert.equal(a.side,b.side);assert.equal(a.cell,b.cell);assert.ok(a.distance<=b.distance);
  if(p.locked||['ground','power'].includes(p.kind))assert.deepEqual([a.x,a.y],[b.x,b.y]);
 }
 const pair=table=>table.get('ain_p').x-table.get('ain_n').x;
 assert.equal(pair(before),pair(after));assert.equal(v.geometry.summary.components,3);assert.equal(v.geometry.summary.tapped,7);
 assert.equal(v.perimeter.summary.residual,0);assert.equal(v.native.rows.length,33+units);
});
for(const [objective,units,distance,wire] of [
 ['fillers',109,22007.25,25082.255207],['tradeoff',112,21859.75,25048.753539],['distance',122,21826,25043.497612]
])for(const guard of [true,false])test('per-wire length guard · '+objective+' · preserve return '+guard,()=>{
 const raw={...basic,refine:{...opts(objective,guard),preserveBond:true}},v=evaluateIO(raw),x=v.refinement;
 assert.ok(x.accepted&&v.nativeReady&&!v.ready);assert.equal(x.changes.length,6);
 assert.equal(x.after.fillers,units);assert.equal(x.after.distance,distance);
 assert.ok(Math.abs(x.before.bondTotal-25125.436532)<1e-6);assert.ok(Math.abs(x.after.bondTotal-wire)<1e-6);
 const old=byName(initial.after.rows),leads=new Map(initial.after.project.asic.leads.map(q=>[q.pin,q]));
 let count=0,total=0;
 for(const row of v.after.rows){
  const b=old.get(row.port),at=leads.get(row.pin);
  const squared=q=>(Math.round(q.x*1000)-Math.round(at.x*1000))**2+(Math.round(q.y*1000)-Math.round(at.y*1000))**2;
  assert.equal(b.pin,row.pin);assert.ok(squared(b)>=squared(row));
  if(squared(b)>squared(row))count++;
  total+=Math.sqrt(squared(row))/1000;
 }
 assert.equal(count,6);assert.ok(Math.abs(total-x.after.bondTotal)<1e-7);
 assert.ok(x.changes.every(q=>q.bondBefore>q.bondAfter));
 if(guard&&objective==='tradeoff'){
  assert.deepEqual(JSON.parse(read('protected-tradeoff.json')),v.input);
  const {files}=ioArtifacts(raw);
  assert.match(files['shifted-pads.csv'],/bondBefore,bondAfter/);
  assert.deepEqual(JSON.parse(files['refine.json']),raw.refine);
 }
});
test('per-wire length guard · a stable maximum can mask individual increases',()=>{
 const raw={...basic,refine:opts('tradeoff',true)},x=evaluateIO(raw).refinement;
 assert.equal(x.after.longest,x.before.longest);
 assert.ok(x.after.bondTotal>x.before.bondTotal);
 assert.ok(x.changes.some(q=>q.bondAfter>q.bondBefore+1e-8));
 for(const preserveBond of [1,'true',null,[]])assert.throws(()=>refineLimits({...raw.refine,preserveBond}),/preserveBond/);
});
test('position pass · old extraction rejected and explicit blank template on the new geometry',()=>{
 const w=readWorkspace({input:read('domains32.json'),refine:read('refine.json')});
 const {files,report}=ioArtifacts(w);
 assert.equal(report.ready,false);assert.equal(report.nativeReady,false);assert.equal(files['create-metal-test.il'],undefined);
 assert.ok(report.connectivity.issues.some(q=>q.code==='RNET_STALE'));
 const t=JSON.parse(files['connections-template.json']);assert.equal(t.instances.length,126);assert.equal(t.segments.length,252);
 const fresh=readWorkspace({connections:'null'},w),v=evaluateIO(fresh);
 assert.equal(v.ready,false);assert.equal(v.nativeReady,true);
 fresh.connections=demoRingEvidence(v.after.project,v.native.rows,fresh.domains);
 assert.ok(evaluateIO(fresh).ready);assert.ok(evaluateIO(fresh).connectivity.summary.synthetic);
});
test('position pass · reproducible export and explicit clearing of tuning options',()=>{
 const out=ioArtifacts(JSON.parse(read('domains-compact.json')));
 assert.equal(out.report.refinement.after.fillers,93);assert.equal(out.report.metal.planned.shapes,274);
 assert.equal(out.files['shifted-pads.csv'].trim().split('\n').length,15);
 assert.ok(out.files['create-metal-test.il']);assert.deepEqual(ioArtifacts(JSON.parse(out.files['planning.json'])).files,out.files);
 const cleared=readWorkspace({input:out.files['planning.json'],refine:'null'});
 assert.deepEqual(evaluateIO(cleared).after.project,initial.after.project);
});
test('position pass · protect manual and imported centres and locked member of a pair',()=>{
 const copy=structuredClone(basic);copy.project=structuredClone(initial.after.project);
 for(const t of copy.project.asic.pads)if(t.pad==='PAD_2'||t.pad==='PAD_3')t.source=t.pad==='PAD_2'?'imported':'manual';
 copy.project.ports.find(t=>t.name==='ain_p').locked=true;
 const original=evaluateIO(copy);copy.refine=opts('distance',true);const v=evaluateIO(copy);
 const fixed=new Set(['PAD_2','PAD_3','PAD_27','PAD_28']);
 assert.ok(!v.refinement.changes.some(q=>fixed.has(q.pad)));
 assert.deepEqual(v.after.project.asic.pads.filter(q=>fixed.has(q.pad)),original.after.project.asic.pads.filter(q=>fixed.has(q.pad)));
});
test('position pass · exact fill and fixed origin fallback on an unusable small displacement window',()=>{
 const v=evaluateIO({...basic,refine:{step:.005,radius:.005,objective:'distance'}});
 assert.equal(v.refinement.accepted,false);assert.equal(v.refinement.changes.length,0);assert.deepEqual(v.after.project,initial.after.project);
});
test('position pass · refuse unsafe options without recasting units',()=>{
 for(const bad of [{radius:251},{radius:0},{step:0},{step:.0001},{step:.005,radius:6},{objective:'tradeoff'},
  {objective:'distance',fillCost:1},{preserveReturn:'true'},{anything:0},{objective:'fastest'},{step:null},{radius:'100'}])
  assert.throws(()=>refineLimits({...opts('fillers',true),...bad}));
 assert.throws(()=>refineLimits({...opts('tradeoff',true),fillCost:0}));
 assert.throws(()=>refineLimits({...opts('tradeoff',true),fillCost:NaN}));
});
test('position pass · do not restore an unsafe design by moving locked sites',()=>{
 const bad=structuredClone(basic);bad.noise.returnLimit=100;bad.refine=opts('fillers',true);
 const v=evaluateIO(bad);assert.equal(v.refinement.attempted,false);assert.equal(v.nativeReady,false);
 assert.ok(v.after.issues.some(q=>q.code==='IO_RETURN_FAR'));
});
