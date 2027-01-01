import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { reviewChipDomains } from '../tools/pinplan/io-chip-review.mjs';
import { compareIOSites } from '../tools/pinplan/io-plan.mjs';
import { auditProbeFiles } from '../tools/pinplan/io-probes.mjs';

const read=f=>readFileSync(new URL('../tools/pinplan/'+f,import.meta.url));
const json=f=>JSON.parse(read('examples/'+f+'.json'));
const layout=json('caravel-domains'),profiles=json('caravel-instances');
const files=name=>['request','report'].map(kind=>read('gds/examples/'+name+'.'+kind+'.json'));
const edit=(o,fn)=>{const copy=structuredClone(o);fn(copy);return copy};
const run=(fn,change)=>reviewChipDomains(fn?edit(layout,fn):layout,change?edit(profiles,change):profiles);
test('Caravel · no cross-level component join and no template used for selection',()=>{
 const c=run(),s=c.summary;
 assert.ok(c.consistent);assert.equal(s.rails,14);assert.equal(s.localConnected,10);assert.equal(s.topConnected,14);
 assert.equal(s.expected,6504);assert.equal(s.covered,6504);assert.equal(s.topTested,6490);assert.equal(s.unmatchedPorts,4);
 assert.equal(s.coreMatched,392);assert.equal(s.core,395);assert.equal(s.boundaries,3);assert.equal(s.separated,6);
 assert.equal(s.profiles,38);assert.equal(s.placed,38);assert.equal(s.gateMatches,38);assert.equal(s.differingDevices,38);assert.equal(s.changedBits,115);
 assert.equal(s.bits,494);assert.equal(s.selected,0);assert.equal(s.confirmed,304);assert.equal(s.unprobed,76);
 assert.ok(c.devices.every(q=>q.contacts.length===8&&!q.selected&&q.position));
 assert.deepEqual(c.networks.filter(q=>q.local==='split').map(q=>q.net),['vccd1','vssd1','vccd2','vssd2']);
 assert.deepEqual(c.cuts.filter(q=>q.side==='N').map(q=>q.gaps.find(g=>g.layer===72).gap),[4365,4670]);
 assert.ok(c.findings.every(t=>t.level==='unknown'));
});
test('Caravel · ambiguous projects, changed stages, stale probes and duplicate terminal rows fail',()=>{
 assert.throws(()=>run(null,a=>a.revision='other'));
 assert.throws(()=>run(null,a=>a.stage='active'));
 assert.throws(()=>run(d=>d.units='um'));
 assert.throws(()=>run(d=>d.nets[0].probes.push(d.nets[0].probes[0])));
 assert.throws(()=>run(d=>d.isolationProbes[0][5]++));
 assert.throws(()=>run(null,a=>a.rows[1].ball=a.rows[0].ball));
});
test('Caravel · a mismatched point does not inherit neighbouring component status',()=>{
 for(const bad of [
  run(d=>d.isolation[0].cuts[0].from.x++),
  run(d=>d.isolation[0].cuts[0].gaps[0].gap++),
  run(d=>d.nets[0].integrated.components[0]=d.nets[1].integrated.components[0]),
  run(null,a=>a.rows[0].x+=0.001),run(null,a=>a.rows[0].rails.VDDA='vdda2'),
  run(null,a=>a.rows[0].changedBits.pop()),run(null,a=>a.rows[1].gateProfile='13h0801')
 ])assert.equal(bad.consistent,false);
});
test('TT02 · separate reference areas retain the geometric trade without changing the whole-chip peak',()=>{
 const a=compareIOSites(json('tt02-domain'));
 assert.equal(a.total,75);assert.equal(a.locked,69);assert.equal(a.changed,2);assert.equal(a.original,234206.21);assert.equal(a.candidate,a.original);
 assert.equal(a.movablePeakBefore,5933.84);assert.equal(a.movablePeakAfter,5866.82);
 assert.equal(Math.max(...a.rows.map(q=>q.distance)),Math.max(...a.rows.map(q=>q.originalDistance)));
 assert.equal(Math.max(...a.rows.map(q=>q.distance)),5938.9);
});
for(const [name,state,points,nets,parts] of [
 ['native','ok',22,3,3],['caravel-chip','open',12,4,8],['caravel-full','ok',12,4,4],
 ['demo-short','short',6,2,1],['demo-missing','unknown',6,2,4]
])test('GDS · reclassify '+name,async()=>{
 const a=await auditProbeFiles(...files(name));assert.equal(a.status,state);assert.equal(a.summary.points,points);assert.equal(a.summary.nets,nets);
 assert.equal(a.summary.components,parts);
 if(state==='short'){assert.equal(a.summary.connected,nets);assert.equal(a.summary.short,1)}
 if(state==='unknown'){assert.equal(a.summary.unknown,nets);assert.equal(a.summary.unchecked,1)}
});
test('GDS · request digest binds the original bytes including line endings',async()=>{
 const [q,r]=files('caravel-chip');
 await assert.rejects(auditProbeFiles(Buffer.concat([q,Buffer.from('\n')]),r),/SHA/);
 await assert.rejects(auditProbeFiles(q,files('caravel-full')[1]),/SHA/);
 await assert.rejects(auditProbeFiles(new Uint8Array([0xfe]),r));
});
test('GDS · detect altered layer and via mapping, fabricated net totals and moved probes',async()=>{
 const [input,raw]=files('caravel-chip');
 for(const change of [r=>r.points[0].x++,r=>r.points[0].component=999,r=>r.layers.reverse(),r=>r.vias[0].lower='bad',r=>r.components[0].points++,
  r=>r.summary.open=0,r=>r.isolation[0].status='short',r=>r.nets[0].status='connected',r=>r.sha256='f'.repeat(64),r=>r.dbu*=10]){
  await assert.rejects(auditProbeFiles(input,JSON.stringify(edit(JSON.parse(raw),change))));
 }
});
test('GDS · forged request approval cannot repeat a terminal sample to create coverage',async()=>{
 const [input,raw]=files('caravel-chip'),q=JSON.parse(input),r=JSON.parse(raw);
 q.points[1]={...q.points[0],id:q.points[1].id};r.points[1]={...r.points[0],id:r.points[1].id};
 const data=JSON.stringify(q);r.requestSha256=createHash('sha256').update(data).digest('hex');
 await assert.rejects(auditProbeFiles(data,JSON.stringify(r)),/探点/);
});
