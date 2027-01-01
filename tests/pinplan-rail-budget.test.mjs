import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { evaluateIO } from '../tools/pinplan/io-design.mjs';
import { measureIO } from '../tools/pinplan/io-plan.mjs';
import { auditRailBudget, railBudgetExample } from '../tools/pinplan/io-rail-budget.mjs';

const raw=JSON.parse(readFileSync(new URL('../tools/pinplan/examples/domains32.json',import.meta.url)));
const base=evaluateIO(raw).after;
const check=(spec=railBudgetExample(),plan=base)=>auditRailBudget(plan.project,plan,spec);
const rail=(result,net='VDD18')=>result.rows.find(t=>t.net===net);
const clone=t=>structuredClone(t);
function changed(edit){
 const project=clone(base.project);
 edit(project);
 return measureIO(project,raw.modules,raw.links);
}

test('budget · simultaneous loads, independent maxima and a shared return from the actual planned ring',()=>{
 const spec=railBudgetExample(),snapshot=clone({spec,base}),v=check(spec);
 assert.deepEqual({spec,base},snapshot);
 assert.deepEqual(v,check(railBudgetExample()));
 assert.deepEqual(JSON.parse(JSON.stringify(v)),v);
 assert.deepEqual(v.issues,[]);
 assert.deepEqual(v.summary,{status:'ok',rails:3,modes:3,loads:4,assigned:7,required:7,missing:0,errors:0,unknown:0,nMinusOne:false,marginPct:10,deratePct:90});
 assert.deepEqual(v.rows.map(t=>t.modes.map(m=>m.loadMa)),[[78,47,73],[32,60,59],[110,107,132]]);
 assert.deepEqual(v.rows.map(t=>t.worstModes),[['接收'],['发送'],['并发']]);
 assert.deepEqual(v.rows.map(t=>[t.net,t.peakMa,t.policyLoadMa,t.budgetMa,t.limitMa,t.capacityMa,t.headroomMa]),[
  ['VDD18',78,72,85.8,45,90,4.2],['VDD33',60,56,66,34.2,68.4,2.4],['VSS',132,128,145.2,49.5,148.5,3.3]
 ]);
 assert.deepEqual(v.rows.map(t=>t.bottlenecks),[['键合','工程限值'],['封装'],['PAD']]);
 assert.deepEqual(v.rows.map(t=>t.pins),[['4','15'],['17','29'],['13','26','30']]);
 assert.deepEqual(v.rows.map(t=>t.sides),['WS','EN','SN']);
 assert.ok(v.rows.every(t=>t.status==='ok'&&t.missing===0&&t.source.includes('合成')));
 assert.ok(v.notes.some(t=>t.includes('均流'))&&v.notes.some(t=>t.includes('EM/IR')));
 assert.equal(v.rows[0].peakMa+v.rows[1].peakMa,138);
 assert.equal(rail(v,'VSS').peakMa,132);
});
test('budget · parsing by explicit name, including tied maxima and correctly specified zero',()=>{
 const spec=railBudgetExample();
 spec.ratings.reverse();spec.loads.reverse();
 spec.modes.push({name:'额外',currents:{AFE:0,DSP:78,RX:0,TX:54}});
 const v=check(spec);
 assert.deepEqual(v.rows.map(t=>t.worstModes),[['接收','额外'],['发送'],['并发','额外']]);
 assert.deepEqual(v.rows.map(t=>t.modes.at(-1).loadMa),[78,54,132]);
 assert.deepEqual(v.issues,[]);
});
test('budget · one failure still preserves current capacity, minimum count and every named side',()=>{
 const spec={...railBudgetExample(),nMinusOne:true},v=check(spec);
 assert.deepEqual([v.summary.status,v.summary.assigned,v.summary.required,v.summary.missing],['error',7,12,5]);
 assert.deepEqual(v.rows.map(t=>[t.usable,t.currentPins,t.required,t.missing,t.missingSides,t.headroomMa]),[
  [1,2,4,2,'WS',-40.8],[1,2,4,2,'EN',-31.8],[2,3,4,1,'S',-46.2]
 ]);
 assert.deepEqual(v.rows[2].sideDeficits,{W:0,S:1,E:0,N:0});
 assert.deepEqual(v.rows[2].sideCounts,{W:0,S:1,E:0,N:2});
 assert.equal(v.issues.filter(i=>i.code==='RB_SIDES').length,3);
 assert.equal(v.issues.filter(i=>i.code==='RB_COUNT').length,3);
 const p=changed(q=>{for(const t of q.policy.rails)t.sides='';q.policy.rails[0].minPins=4});
 assert.deepEqual(check(spec,p).rows.map(t=>t.required),[5,3,4]);
});
test('budget · absence on one required side cannot be masked by a surplus on another',()=>{
 const plan=changed(p=>p.policy.rails[2].sides='SEN'),v=check(undefined,plan),g=rail(v,'VSS');
 assert.deepEqual([g.assigned,g.required,g.sides,g.missingSides,g.missing],[3,3,'SN','E',1]);
 assert.equal(g.sideDeficits.E,1);assert.equal(v.summary.missing,1);
 assert.deepEqual(v.issues.map(t=>t.code),['RB_SIDES']);
});
test('budget · explicit project load and already derated limit remain binding, aggregate flags do not erase contacts',()=>{
 const plan=changed(p=>Object.assign(p.policy.rails[1],{limit:30,load:109}));
 const t=rail(check(undefined,plan),'VDD33');
 assert.deepEqual([t.policyLoadMa,t.peakMa,t.budgetMa,t.limitMa,t.currentPins,t.required,t.assigned,t.missing],[109,60,119.9,30,4,4,2,2]);
 assert.deepEqual(t.bottlenecks,['工程限值']);
 assert.equal(t.headroomMa,-59.9);
});
test('budget · split returns at the same voltage stay distinct and loads are not double counted',()=>{
 const plan=clone(base),g=plan.project.policy.rails[2];
 Object.assign(g,{ports:['VSS1','VSS2'],minPins:1,load:null});
 plan.project.policy.rails.push({...g,net:'VSSA',ports:['VSS3'],sides:'N',slots:[]});
 const spec=railBudgetExample();spec.loads.find(t=>t.name==='AFE').ground='VSSA';
 spec.ratings.push({...spec.ratings[2],net:'VSSA'});
 const v=check(spec,plan);
 assert.deepEqual(rail(v,'VSS').modes.map(t=>t.loadMa),[98,95,118]);
 assert.deepEqual(rail(v,'VSSA').modes.map(t=>t.loadMa),[12,12,14]);
 assert.deepEqual(rail(v,'VSSA').pins,['30']);
 assert.equal(rail(v,'VSS').missing,1);
});
test('budget · loss of a source reference is unknown, not an implicit rating',()=>{
 const spec=railBudgetExample();delete spec.ratings[0].source;spec.ratings[1].source='   ';
 const v=check(spec);
 assert.equal(v.summary.status,'unknown');assert.equal(v.summary.errors,0);
 assert.deepEqual(v.issues.map(t=>t.code),['RB_SOURCE_MISSING','RB_SOURCE_MISSING']);
 assert.deepEqual(v.rows.map(t=>t.status),['unknown','unknown','ok']);
});
test('budget · partial current evidence propagates only to the participating power and return nets',()=>{
 for(const select of [r=>delete r.RX,r=>r.RX=null]){
  const spec=railBudgetExample();select(spec.modes[0].currents);
  const v=check(spec);
  assert.equal(v.summary.status,'unknown');assert.equal(v.summary.required,null);assert.equal(v.summary.missing,null);
  assert.deepEqual(v.rows.map(t=>t.status),['unknown','ok','unknown']);
  assert.deepEqual(v.rows.map(t=>t.modes[0].knownMa),[30,32,62]);
  for(const t of [v.rows[0],v.rows[2]]){
   assert.deepEqual(t.worstModes,[]);assert.equal(t.modes[0].complete,false);
   for(const n of ['peakMa','budgetMa','headroomMa','currentPins','required','missing'])assert.equal(t[n],null);
   assert.equal(t.modes[0].loadMa,null);
  }
  assert.equal(v.rows[1].limitMa,34.2);assert.equal(v.rows[0].peakFloorMa,73);
 }
});
test('budget · missing nominal capacity cannot be inferred from package or drive settings',()=>{
 const spec=railBudgetExample();delete spec.ratings[0].bondMa;spec.ratings[2].padMa=null;
 const v=check(spec);
 assert.equal(v.summary.status,'unknown');assert.deepEqual(v.rows.map(t=>t.limitMa),[null,34.2,null]);
 assert.deepEqual(v.rows.map(t=>t.limitCeilingMa),[45,34.2,50]);
 assert.deepEqual(v.rows[0].bottlenecks,[]);assert.equal(v.rows[0].capacityMa,null);
 assert.equal(v.rows[0].headroomMa,null);assert.equal(v.rows[0].required,null);
 // Even with incomplete data, a tighter known ceiling can prove insufficiency.
 spec.ratings[0].packageMa=12;
 const u=check(spec);
 assert.equal(u.rows[0].requiredFloor,8);assert.equal(u.rows[0].missingFloor,6);
 assert.equal(u.rows[0].status,'error');assert.equal(u.summary.status,'error');assert.ok(u.summary.unknown>0);
});
test('budget · unspecified routing, no modes, undeclared rails and unmapped power pins remain unresolved',()=>{
 const a=railBudgetExample();a.loads[0].ground=null;
 const v=check(a);assert.deepEqual(v.rows.map(t=>t.status),['ok','ok','unknown']);
 assert.ok(v.issues.some(t=>t.code==='RB_UNMAPPED'));assert.equal(v.rows[2].peakMa,null);
 const b=railBudgetExample();b.modes=[];
 const w=check(b);assert.ok(w.rows.every(t=>t.required===null&&t.status==='unknown'));
 const c=railBudgetExample();c.loads=[];c.modes=[{name:'idle',currents:{}}];c.ratings=[];
 assert.ok(check(c).rows.every(t=>t.source===''&&t.status==='unknown'));
 const plan=clone(base);delete plan.project.policy;
 const blank=check(c,plan);assert.equal(blank.summary.status,'unknown');assert.equal(blank.summary.rails,0);
 assert.ok(blank.issues.some(t=>t.code==='RB_NO_RAILS'));
 const p=clone(base);p.project.policy.rails[2].ports.pop();
 assert.ok(check(undefined,p).issues.some(i=>i.code==='RAIL_NOT_COVERED'));
});
test('budget · a primary lead without evidence is not credited or promoted to an electrical failure',()=>{
 const p=changed(q=>q.asic.leads=q.asic.leads.filter(t=>t.pin!=='30')),v=check(undefined,p);
 const g=rail(v,'VSS');
 assert.deepEqual([g.status,g.assigned,g.uncertain,g.missing,g.headroomMa],['unknown',2,1,1,-46.2]);
 assert.deepEqual(g.pins,['13','26']);
 assert.ok(v.issues.some(i=>i.code==='RAIL_EVIDENCE'&&i.level==='unknown'));
 assert.ok(v.issues.some(i=>i.code==='RB_COUNT'&&i.level==='unknown'));
 assert.equal(v.summary.errors,0);
});
test('budget · stale, duplicate, non-compliant and incomplete plan rows never certify a contact',()=>{
 for(const patch of [
  (p,t)=>t.side='E',(p,t)=>t.x+=0.25,(p,t)=>t.pad='OTHER',(p,t)=>t.cell='GND0',(p,t)=>t.pin='4',
  (p,t)=>p.rows.push({...t}),(p,t)=>t.status='error',
  (p,t)=>p.issues.push({level:'error',pins:[t.pin],code:'BOND_CROSS'}),
  (p,t)=>p.issues.push({level:'error',pads:[t.pad],code:'PAD_OVERLAP'})
 ]){
  const plan=clone(base),t=plan.rows.find(q=>q.port==='VDD18_B');patch(plan,t);
  const v=check(undefined,plan);assert.equal(v.summary.status,'error');
  assert.deepEqual(v.rows[0].pins,['4']);assert.ok(v.issues.some(i=>i.code==='RB_BINDING'));
 }
 const p=clone(base);p.rows=p.rows.filter(t=>t.port!=='VDD18_B');
 const v=check(undefined,p);assert.equal(v.rows[0].assigned,1);assert.equal(v.rows[0].status,'unknown');
 const bad=changed(q=>q.policy.rails[0].voltage='3.3');
 assert.equal(rail(check(undefined,bad)).assigned,0);
 const duplicate=clone(base);duplicate.project.ports.find(t=>t.name==='VDD18_B').pin='4';
 assert.equal(rail(check(undefined,duplicate)).assigned,0);
});

function tiny(){
 const spec=railBudgetExample(),plan=clone(base);
 spec.marginPct=0;spec.deratePct=100;
 for(const t of plan.project.policy.rails)Object.assign(t,{minPins:null,sides:'',limit:null,load:null});
 spec.modes=[{name:'idle',currents:{RX:0.1,DSP:0.2,TX:0,AFE:0}}];
 for(const r of spec.ratings)Object.assign(r,{padMa:0.1,bondMa:0.1,packageMa:0.1});
 return {spec,plan};
}
test('budget · absent plan evidence does not establish a contradiction or count as a usable contact',()=>{
 for(const field of ['status','pin','pad','cell','side','x','y']){
  const plan=clone(base),row=plan.rows.find(t=>t.port==='VDD18_B');
  delete row[field];
  const v=check(undefined,plan),s=rail(v);
  assert.deepEqual([s.status,s.assigned,s.uncertain,v.summary.errors],['unknown',1,1,0],field);
  assert.ok(v.issues.some(t=>t.code==='RB_BINDING'&&t.level==='unknown'));
 }
});
test('budget · nonzero demand still requires a path if all capacity evidence is absent',()=>{
 for(const reserve of [false,true]){
  const {spec,plan}=tiny();spec.nMinusOne=reserve;spec.ratings=[];
  const v=check(spec,plan);
  assert.deepEqual(v.rows.map(t=>t.requiredFloor),[1+Number(reserve),0,1+Number(reserve)]);
  assert.ok(v.rows.every(t=>t.required===null&&t.limitCeilingMa===null&&t.currentPins===null));
  assert.deepEqual(v.rows.map(t=>t.status),['unknown','unknown','unknown']);
 }
});
test('budget · exact decimal thresholds and one nA increments use integer arithmetic',()=>{
 const {spec,plan}=tiny(),i=spec.modes[0].currents;
 let v=check(spec,plan);
 assert.deepEqual(v.rows.map(t=>[t.peakMa,t.currentPins,t.required,t.missing]),[[0.3,3,3,1],[0,0,0,0],[0.3,3,3,0]]);
 i.DSP=0.200001;assert.equal(rail(check(spec,plan)).currentPins,4);
 i.RX=0.07;i.DSP=0;
 spec.ratings[0].bondMa=0.01;
 assert.equal(rail(check(spec,plan)).currentPins,7);
 i.RX=0.070001;assert.equal(rail(check(spec,plan)).currentPins,8);
 i.RX=0.000001;spec.ratings[0].bondMa=0.000001;spec.deratePct=0.01;spec.marginPct=0.01;
 v=check(spec,plan);assert.equal(v.rows[0].currentPins,10001);
 assert.equal(v.rows[0].limitMa,1e-10);assert.equal(v.rows[0].budgetMa,0.0000010001);
});
test('budget · independently enumerate feasible counts at percentage and current boundaries',()=>{
 const {spec,plan}=tiny(),row=spec.ratings[0],flow=spec.modes[0].currents;
 flow.DSP=0;
 let checks=0;
 for(const derate of [2500,7999,9000,10000])for(const margin of [0,1,1000,2500]){
  spec.deratePct=derate/100;spec.marginPct=margin/100;
  const unit=10000+margin;
  row.padMa=unit/1e6;
  for(const n of [1,2,7])for(const delta of [-1,0,1]){
   const nanoamps=n*derate+delta;
   flow.RX=nanoamps/1e6;
   let expected=0;
   // Direct inequality with small exact integers, independent of ceil division.
   while(expected*unit*derate<nanoamps*(10000+margin))expected++;
   const v=rail(check(spec,plan));assert.equal(v.currentPins,expected);
   assert.equal(v.missing,Math.max(0,expected-2));checks++;
  }
 }
 assert.equal(checks,144);
});
test('budget · extreme ratios are not rounded to safe-looking pin counts',()=>{
 const {spec,plan}=tiny();
 spec.modes[0].currents.RX=1e6;spec.modes[0].currents.DSP=0;
 spec.ratings[0].bondMa=0.000001;spec.deratePct=0.01;
 const v=check(spec,plan);
 assert.ok(v.issues.some(i=>i.code==='RB_RANGE'));
 assert.equal(v.rows[0].currentPins,null);assert.equal(v.rows[0].required,null);
 assert.equal(v.rows[0].requiredFloor,Number.MAX_SAFE_INTEGER);
 assert.equal(v.rows[0].status,'error');assert.equal(v.summary.status,'error');
 assert.ok(v.issues.some(i=>i.code==='RB_COUNT'&&i.level==='error'&&i.net==='VDD18'));
 assert.deepEqual(JSON.parse(JSON.stringify(v)),v);
});
test('budget · no cross-rail or cross-mode influence from iteration order',()=>{
 const spec=railBudgetExample(),baseline=check(spec);
 const p=clone(base);
 p.project.policy.rails.reverse();p.rows.reverse();
 spec.loads.reverse();spec.ratings.reverse();spec.modes.reverse();
 const v=check(spec,p);
 assert.deepEqual(v.summary,baseline.summary);assert.equal(v.issues.length,0);
 for(const t of v.rows)assert.deepEqual({...t,modes:t.modes.slice().reverse()},rail(baseline,t.net));
});
test('budget · malformed references, duplicate IDs, unsafe names, unit errors and invalid shapes are rejected',()=>{
 const changes=[
  q=>q.schema='other',q=>q.marginPct=-1,q=>q.marginPct=100.01,q=>q.marginPct=0.005,q=>q.deratePct=0,
  q=>q.deratePct=101,q=>q.deratePct=12.345,q=>q.deratePct='90',q=>q.nMinusOne=1,q=>q.nMinusOne=null,
  q=>q.extra='error',q=>q.ratings.push(q.ratings[0]),q=>q.loads.push(q.loads[0]),q=>q.modes.push(q.modes[0]),
  q=>q.loads[0].name='constructor',q=>q.loads[0].name='__proto__',q=>q.loads[0].name='  ',
  q=>q.loads[0].ground='VDD18',q=>q.loads[0].power='VSS',q=>q.loads[0].power='VDD',
  q=>q.loads[0].ma=1,q=>q.modes[0].loadMa=0,q=>q.ratings[0].source='x'.repeat(513),
  q=>q.ratings[0].net='VCC',q=>q.ratings[0].padMa=Infinity,q=>q.ratings[0].bondMa=0,
  q=>q.ratings[0].packageMa=0.0000001,q=>q.ratings[0].maxDrive=4,
  q=>q.modes[0].currents.WRONG=1,q=>q.modes[0].currents.TX='0',q=>q.modes[0].currents.AFE=-0.1,
  q=>q.modes[0].currents.RX=1e6+1,q=>q.modes[0].currents.DSP=NaN,q=>q.modes[0].currents.RX=1e-7,
  q=>q.modes[0].currents=JSON.parse('{"__proto__":1}'),q=>q.modes[0].currents=[],
  q=>q.modes[0].currents=new Date(),q=>q.loads={},q=>q.ratings=null,q=>q.modes[0]=null,
  q=>q.modes=new Array(65).fill(q.modes[0]),q=>q.loads=new Array(4097).fill(null)
 ];
 for(const change of changes){
  const q=railBudgetExample();change(q);const old=clone(q);
  assert.throws(()=>check(q),/供电预算/,String(change));assert.deepEqual(q,old);
 }
 assert.throws(()=>auditRailBudget(base.project,null,railBudgetExample()),/规范化工程/);
 assert.throws(()=>check(null),/供电预算/);
});
