import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { loadPCBData } from '../tools/pinplan/io-pcb-data.mjs';
import { verifyPCBData, pcbReference, pcbReferenceFiles, pcbCopperFiles } from '../tools/pinplan/io-pcb-reference.mjs';
import { resolvePCBSignals, reviewPCBPorts, parsePCBTable, pcbFanout } from '../tools/pinplan/io-pcb-io.mjs';

const data=await loadPCBData();
for(const [k,n,e,u,changed] of [
 ['qfn22',30,0,0,0],['wlcspA2',30,0,0,0],['swap',28,2,0,0],['qfn32',0,59,0,109],
 ['oc21',21,0,0,0],['oc20',15,0,0,0],['ocReplace',13,6,6,62],['ocOpen',20,0,1,0]
]){
 test('Board case with revision and independent goal replay · '+k,()=>{
  const r=pcbReference(k,data),a=r.after.summary,files=pcbReferenceFiles(r);
  assert.deepEqual([a.passed,a.errors,a.unknown,r.change.changes.length],[n,e,u,changed]);
  assert.equal(a.physicalVerified,false);assert.equal(r.after.approved,false);
  assert.deepEqual(reviewPCBPorts(JSON.parse(files['pcb.json']),parsePCBTable(files['pcb-assignments.csv'],'assignments')),r.after);
  assert.deepEqual(parsePCBTable(files['pcb-targets.csv'],'targets'),r.pcb.rows);
  const blind=resolvePCBSignals(r.pcb);
  if(!e&&!u||k==='swap'){
   assert.deepEqual(blind.signals,r.original);
   assert.deepEqual(parsePCBTable(files['pcb-derived-signals.csv'],'assignments'),r.original);
  }else assert.equal(files['pcb-derived-signals.csv'],undefined);
  assert.equal(Object.keys(files).some(f=>/\.(def|il|tcl)$/.test(f)),false);
 });
}
test('Bridge board GPIO swap is a closed two-pin cycle, with no automatic approval',()=>{
 const r=pcbReference('swap',data);
 const a=resolvePCBSignals(r.pcb,r.entries);
 assert.equal(a.approved,false);assert.equal(a.loops.length,1);
 assert.deepEqual(a.loops[0].map(t=>[t.port,t.originalPin,t.derivedPin]),[['inputs[1]','62','60'],['inputs[3]','60','62']]);
 assert.equal(r.after.rows.filter(t=>t.status==='error').length,2);
});
test('Both faces of USB-C and two distinct resistor pins are required',()=>{
 const r=pcbReference('oc21',data);
 const d=r.after.rows.find(t=>t.port==='usb_d_p');
 assert.deepEqual([d.pin,d.target.pin,d.also[0].target.pin,d.path[0].from.ref,d.path[0].ohm],['N1','A6','B6','R21',20]);
 r.pcb.boards[0].contacts.find(t=>t.ref==='J3'&&t.pin==='B6').net='unrelated';
 const fault=reviewPCBPorts(r.pcb,r.entries);
 assert.equal(fault.summary.passed,20);assert.equal(fault.issues[0].code,'PCB_FANOUT_NET');
 assert.ok(r.scope.includes('DNP'));assert.equal(data.orange.boards[1].footprintMatch,false);
 assert.equal(pcbFanout(r.pcb.boards[0].contacts,'U3').rows.length,285);
});
test('Copper references · endpoints exist in extracted nets, land geometry and contact evidence',()=>{
 const rows=Object.entries(data.copper.boards).flatMap(([k,b])=>b.rows.map(t=>[k,t]));
 assert.equal(rows.length,152);
 const byName=Object.fromEntries(Object.entries(data.tt.boards).map(([k,b])=>[k,new Map(b.contacts.map(t=>[t.ref+'.'+t.pin,t.net]))]));
 for(const [k,t] of rows){
  assert.equal(t.connected,true);assert.equal(t.route.length,t.segments);assert.equal(t.viaPoints.length,t.vias);
  assert.equal(byName[k].get(t.start),t.net);assert.equal(byName[k].get(t.end),t.net);
  for(const name of [t.start,t.end])assert.ok(data.lands.boards[k][name].width>0);
  assert.ok(t.route.every(([i,x,y,a,b,w])=>[0,1].includes(i)&&w>0&&[x,y,a,b,w].every(Number.isInteger)));
  assert.ok(Math.abs(t.route.reduce((sum,[,x,y,a,b])=>sum+Math.hypot(a-x,b-y),0)-t.copperLengthNm)<=1);
 }
 const demo=data.copper.boards.demo;
 assert.equal(demo.rows.reduce((s,t)=>s+t.terminals.length,0),107);assert.equal(demo.rows.reduce((s,t)=>s+t.bridges.length,0),16);
 assert.equal(demo.rows.find(t=>t.gpio===22).endFunction,'GPIO15');
 assert.equal(demo.rows.find(t=>t.gpio===29).end,'U4.12');
 assert.equal(data.copper.approved,false);
 assert.equal(pcbCopperFiles(data.copper)['pcb-copper.csv'].trim().split('\n').length,153);
});
test('A changed embedded reference is refused before review',async()=>{
 const sha=s=>createHash('sha256').update(s).digest('hex');
 for(const k of Object.keys(data))await assert.rejects(verifyPCBData({...data,[k]:{...data[k],altered:1}},sha),/样本数据/);
 assert.throws(()=>pcbReference('other',data));
});
