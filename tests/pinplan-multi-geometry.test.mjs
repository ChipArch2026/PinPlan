import test from 'node:test';
import assert from 'node:assert/strict';
import { inspectBonds } from '../tools/pinplan/bondcheck.mjs';
import { resolveOpenings } from '../tools/pinplan/multi.mjs';
import { inspectRails } from '../tools/pinplan/rails.mjs';

function fixture(){
 const p={
  ports:[{name:'AVDD',pin:'1',kind:'power',voltage:'1.8'}],
  pins:[{pin:'1',pad:'PA',kind:'power',voltage:'1.8'},{pin:'2',pad:'PB',kind:'power',voltage:'1.8'}],
  asic:{
   dieWidth:200,dieHeight:200,packageWidth:500,packageHeight:500,maxLength:200,maxAngle:60,
   minPitch:40,minGap:8,cells:[{cell:'SUP',width:32,depth:38,kind:'power',voltage:'1.8'}],
   pads:[{pad:'PA',cell:'SUP',side:'N',x:0,y:80}],
   leads:[{pin:'1',x:0,y:200},{pin:'2',x:40,y:200}]
  },
  oa:{
   layout:true,originX:120,originY:60,
   bindings:[{pad:'PA',instance:'A',side:'N'}],
   masters:[{lib:'L',cell:'BASE',ioCell:'SUP',padTerm:'PAD'}],
   instances:[{name:'A',lib:'L',cell:'BASE',orient:'R0',x1:104,x2:136,y1:121,y2:159}],
   openings:[-8,8].map((dx,i)=>({lib:'L',cell:'BASE',window:'W'+(i+1),dx,dy:6,width:8,height:14,layer:'OPEN',purpose:'drawing'})),
   wires:[-15,15].map((dx,i)=>({wire:'B'+(i+1),pad:'PA',window:'W'+(i+1),pin:'1',dx,dy:0}))
  }
 };
 return p;
}
function fanout(){
 const p=fixture();
 p.policy={rails:[{net:'ANA',kind:'power',voltage:'1.80',ports:['AVDD'],slots:['2'],minPins:2}]};
 Object.assign(p.oa.wires[1],{pin:'2',dx:0});
 return p;
}
const has=(r,code)=>r.issues.some(i=>i.code===code);
const ids=(r,code)=>r.issues.find(i=>i.code===code)?.wires;
test('two independent wires on one lead keep stable IDs, coordinates and unique physical contacts',()=>{
 const p=fixture(),original=structuredClone(p);
 const r=inspectBonds(p);
 assert.deepEqual(r.issues,[]);
 assert.equal(r.summary.total,2);assert.equal(r.summary.complete,2);assert.equal(r.summary.crossings,0);
 assert.equal(r.summary.longest,Math.hypot(7,114));
 assert.equal(r.summary.maxAngle,Math.atan2(7,114)*180/Math.PI);
 assert.deepEqual(r.wires.map(w=>[w.wire,w.pad,w.primaryPin,w.pin,w.ports,w.windowId,w.x1,w.y1,w.x2,w.y2,w.leadDx,w.leadDy]),[
  ['B1','PA','1','1',['AVDD'],'W1',-8,86,-15,200,-15,0],
  ['B2','PA','1','1',['AVDD'],'W2',8,86,15,200,15,0]
 ]);
 assert.deepEqual(r.wires.map(w=>w.window),resolveOpenings(p));
 assert.deepEqual(p,original);
});
test('rotated and mirrored offsets affect only the starts, even when the plan differs from OA',()=>{
 const p=fixture();p.asic.pads[0].x=5;p.oa.instances[0].orient='MY';
 const r=inspectBonds(p);
 assert.equal(r.summary.crossings,1);
 assert.deepEqual(r.wires.map(w=>[w.window.actualX,w.window.actualY,w.x1,w.y1,w.x2,w.y2,w.crossings]),[
  [8,86,13,86,-15,200,1],[-8,86,-3,86,15,200,1]
 ]);
 assert.deepEqual(ids(r,'WIRE_CROSS').sort(),['B1','B2']);
 assert.deepEqual(r.issues[0].pins,['1']);
 assert.deepEqual(r.issues[0].ports,['AVDD']);
});
test('an explicit empty table cannot manufacture legacy center wires',()=>{
 const p=fixture();p.oa.wires=[];
 const r=inspectBonds(p);
 assert.deepEqual(r.wires,[]);assert.equal(r.summary.total,0);assert.equal(r.summary.complete,0);
 assert.deepEqual(r.issues.map(i=>[i.level,i.code,i.pins,i.ports]),[['unknown','WIRE_PRIMARY_MISSING',['1'],['AVDD']]]);
 delete p.oa.openings;delete p.oa.wires;
 assert.deepEqual(resolveOpenings(p),[]);assert.equal(inspectBonds(p).summary.complete,1);
});
test('the same lead endpoint or opening cannot be claimed twice, regardless of row order',()=>{
 for(const [code,field] of [['WIRE_WINDOW_REUSE','window'],['WIRE_LEAD_REUSE','dx']]){
  for(const reverse of [true,false]){
   const p=fixture();p.oa.wires[1][field]=p.oa.wires[0][field];
   if(reverse)p.oa.wires.reverse();
   const r=inspectBonds(p);
   assert.deepEqual(ids(r,code).sort(),['B1','B2']);
   assert.equal(r.summary.complete,0);assert.equal(r.summary.crossings,0);
   assert.ok(r.wires.every(w=>w.length===null&&w.angle===null));
  }
 }
});
test('unknown opening, missing evidence and illegal endpoint suppress only the affected line',()=>{
 for(const [code,mutate] of [
  ['WINDOW_MISSING',p=>p.oa.wires[1].window='unlisted'],
  ['WINDOW_MISSING',p=>p.oa.openings[1].lib='elsewhere'],
  ['WINDOW_BOUNDARY',p=>p.oa.openings[1].dx=14],
  ['WIRE_LEAD_BOUNDARY',p=>p.oa.wires[1].dy=51],
  ['WIRE_LEAD_ON_DIE',p=>p.oa.wires[1].dy=-100],
  ['WIRE_PIN_MISSING',p=>p.oa.wires[1].pin='X'],
  ['WIRE_PAD_MISSING',p=>p.oa.wires[1].pad='other']
 ]){
  const p=fixture();mutate(p);
  const r=inspectBonds(p);
  assert.deepEqual(ids(r,code),['B2'],code);
  assert.equal(r.summary.complete,1,code);assert.equal(r.wires[1].length,null);
  assert.equal(r.wires[0].length,Math.hypot(7,114));
 }
});
test('adjacent, touching and overlapping open rectangles are distinguished in R0',()=>{
 for(const [offset,complete] of [[0,0],[-0.001,0],[0.001,2]]){
  const p=fixture();
  p.oa.openings[1].dx=offset;
  const r=inspectBonds(p);
  assert.equal(r.summary.complete,complete);
  assert.equal(has(r,'WINDOW_OVERLAP'),!complete);
 }
});
test('a signal may select either opening, but never wire both',()=>{
 const p=fixture();
 for(const x of [p.ports[0],p.pins[0],p.asic.cells[0]])x.kind='io';
 const r=inspectBonds(p);assert.deepEqual(ids(r,'WIRE_SIGNAL_PARALLEL'),['B1','B2']);
 assert.equal(r.summary.complete,0);p.oa.wires.shift();
 const single=inspectBonds(p);assert.deepEqual(single.issues,[]);assert.equal(single.wires[0].x1,8);
});
test('additional lead is allowed only on a matching explicitly named spare and does not increase supply count',()=>{
 const p=fanout(),r=inspectBonds(p);
 assert.deepEqual(r.issues,[]);
 assert.equal(r.summary.complete,2);
 assert.deepEqual(r.wires.map(w=>[w.primaryPin,w.pin,w.x2,w.ports]),[['1','1',-15,['AVDD']],['1','2',40,['AVDD']]]);
 assert.equal(inspectRails(p).rows[0].assigned,1);
 assert.equal(inspectRails(p).rows[0].required,2);
 const ground=fanout();
 for(const item of [...ground.ports,...ground.pins,...ground.asic.cells,...ground.policy.rails])Object.assign(item,{kind:'ground',voltage:'0'});
 assert.deepEqual(inspectBonds(ground).issues,[]);
});
test('matching voltage is not a net declaration; competing claims and occupied spare sites are blocked',()=>{
 for(const [code,mutate] of [
  ['WIRE_SLOT_NET',p=>delete p.policy],
  ['WIRE_SLOT_NET',p=>p.policy.rails[0].slots=[]],
  ['WIRE_SLOT_NET',p=>p.policy.rails.push({...p.policy.rails[0],net:'other',ports:['other']})],
  ['WIRE_SLOT_NET',p=>p.policy.rails[0].ports=['other']],
  ['WIRE_SLOT_BUSY',p=>p.ports.push({name:'other',pin:'2',kind:'power',voltage:'1.8'})],
  ['WIRE_SLOT_BUSY',p=>p.oa.bindings.push({instance:'B',pad:'PB',side:'N'})],
  ['WIRE_SUPPLY_KIND',p=>p.pins[1].kind='ground'],
  ['WIRE_SUPPLY_VOLTAGE',p=>p.pins[1].voltage='3.3'],
  ['WIRE_SUPPLY_DATA',p=>p.policy.rails[0].voltage=''],
  ['WIRE_SUPPLY_VOLTAGE',p=>p.policy.rails[0].voltage='0']
 ]){
  const p=fanout();mutate(p);
  const r=inspectBonds(p);
  assert.deepEqual(ids(r,code),['B2'],code);assert.equal(r.summary.complete,1);
  assert.equal(r.wires[1].length,null);
 }
});
test('the primary lead remains mandatory when a supplementary wire exists',()=>{
 const p=fanout();p.oa.wires.shift();
 const r=inspectBonds(p);
 assert.equal(r.summary.complete,0);assert.deepEqual(ids(r,'WIRE_PRIMARY_MISSING'),['B2']);
 assert.deepEqual(r.issues[0].ports,['AVDD']);
});
test('different pin names with the same physical end are a collision',()=>{
 const p=fanout();p.oa.wires[1].dx=-55;
 const r=inspectBonds(p);
 assert.deepEqual(ids(r,'WIRE_LEAD_REUSE'),['B1','B2']);
 assert.equal(r.summary.complete,0);
});
test('one spare cannot be claimed by two different pads, even with separate physical endpoints',()=>{
 const p=fanout();
 p.ports.push({name:'AVDD2',kind:'power',pin:'3',voltage:'1.8'});
 p.pins.push({pin:'3',pad:'PC',kind:'power',voltage:'1.8'});
 p.asic.pads.push({...p.asic.pads[0],x:50,pad:'PC'});
 p.asic.leads.push({pin:'3',x:60,y:200});
 p.oa.bindings.push({pad:'PC',instance:'C',side:'N'});
 p.oa.instances.push({...p.oa.instances[0],name:'C',x1:154,x2:186});
 p.oa.wires.push({wire:'C1',pad:'PC',window:'W1',pin:'2',dx:5,dy:0},
                 {wire:'C2',pad:'PC',window:'W2',pin:'3',dx:0,dy:0});
 p.policy.rails[0].ports.push('AVDD2');
 const r=inspectBonds(p);
 assert.deepEqual(ids(r,'WIRE_TARGET_SHARED'),['B2','C1']);
 assert.equal(r.summary.complete,2);
 assert.deepEqual(r.wires.filter(w=>w.length!==null).map(w=>w.wire),['B1','C2']);
});
test('a source with ambiguous owners never silently selects one of the ports',()=>{
 const p=fixture();
 p.ports.push({name:'DVDD',pin:'1',kind:'power',voltage:'1.8'});
 const r=inspectBonds(p);
 assert.deepEqual(ids(r,'WIRE_SOURCE'),['B1','B2']);
 assert.equal(r.summary.complete,0);
 assert.deepEqual(r.issues.find(i=>i.code==='WIRE_SOURCE').ports,['AVDD','DVDD']);
 assert.deepEqual(r.wires.map(w=>w.ports),[[],[]]);
});
test('per-wire length, angle and inward diagnostics carry the wire identity',()=>{
 const p=fixture();p.asic.maxLength=116;p.asic.maxAngle=10;p.oa.wires[1].dx=110;
 const r=inspectBonds(p);
 assert.deepEqual(ids(r,'WIRE_LENGTH'),['B2']);assert.deepEqual(ids(r,'WIRE_ANGLE'),['B2']);
 p.oa.wires[1].dy=-200;
 const inward=inspectBonds(p);
 assert.deepEqual(ids(inward,'WIRE_INWARD'),['B2']);assert.deepEqual(ids(inward,'WIRE_ANGLE'),['B2']);
});
test('truncated crossing diagnostics retain all affected wire identities',()=>{
 const p=fixture(),n=24;
 p.oa.openings=[];p.oa.wires=[];
 for(let i=0;i<n;i++){
  const dx=i-11.5;
  p.oa.openings.push({lib:'L',cell:'BASE',window:'T'+i,dx,dy:6,width:0.5,height:7,layer:'OPEN',purpose:'drawing'});
  p.oa.wires.push({wire:'N'+i,pad:'PA',window:'T'+i,pin:'1',dx:-dx,dy:0});
 }
 const r=inspectBonds(p);
 assert.equal(r.summary.complete,n);assert.equal(r.summary.crossings,n*(n-1)/2);
 const cross=r.issues.filter(i=>(i.originalCode||i.code)==='WIRE_CROSS');
 assert.equal(cross.reduce((t,i)=>t+(i.count||1),0),r.summary.crossings);
 assert.equal(new Set(cross.flatMap(i=>i.wires)).size,n);
 assert.ok(cross.some(i=>i.code==='BOND_TRUNCATED'&&i.wires.length>1));
});
