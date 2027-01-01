import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { domainExample, ringExample, evaluateIO, readWorkspace } from '../tools/pinplan/io-design.mjs';
import { ioArtifacts, verifyMetalPair } from '../tools/pinplan/io-output.mjs';
import { demoRingEvidence, ringEvidenceTemplate, inspectRingNets } from '../tools/pinplan/io-connectivity.mjs';
import { routeSupplyTracks, supplyTracks } from '../tools/pinplan/io-domains.mjs';
import { extractMetal, readMetalTSV, inspectSupplyMetal } from '../tools/pinplan/io-metal.mjs';
import { metalNativeScript } from '../tools/pinplan/io-metal-native.mjs';

const read=f=>readFileSync(new URL('../tools/pinplan/examples/'+f,import.meta.url),'utf8');
const oa=read('bridge-oa.tsv'),base=domainExample(oa),v=evaluateIO(base),p=v.after.project,r=v.native.rows,plan=v.metal;
const change=fn=>{const w=structuredClone(base);fn(w);return w};
const reject=(w,reason)=>{
 const {report,files}=ioArtifacts(w);
 assert.equal(report.ready,false);assert.equal(report.nativeReady,false);
 assert.equal(files['create-metal-test.il'],undefined);assert.equal(files['create-ring.il'],undefined);
 assert.ok(report.after.issues.some(q=>q.code.includes(reason)),JSON.stringify(report.after.issues.slice(0,4)));
};
const cols=['pad','lib','master','view','orient','x','y','width','height'];
const place=['PINPLAN_RING\t1\tPP_TEST_domain\tPP_RING_domain\tum',cols.join('\t'),...r.map(q=>cols.map(k=>q[k]).join('\t')),'END\t'+r.length].join('\n');
const tsv=shapes=>['PINPLAN_METAL\t1\tPP_TEST_domain\tPP_RING_domain\tum','kind\tid\tlayer\tnet\tx1\ty1\tx2\ty2',...shapes.map(q=>[q.kind,q.id,q.layer,q.net,...[q.x1,q.y1,q.x2,q.y2].map(n=>(n/1000).toFixed(12))].join('\t')),'END\t'+shapes.length].join('\n');
const observed=tsv(plan.shapes);
test('2.2 · key geometry and explicit topology match, arcs are never reported as closed loops',()=>{
 assert.ok(v.ready&&v.nativeReady);assert.deepEqual(v.topology.summary,{tracks:2,nets:3,arcs:2,loops:1,cuts:2,segments:302});
 assert.deepEqual(v.topology.regions.map(q=>[q.net,q.count,q.loop]),[['VDD33',75,false],['VDD18',76,false],['VSS',151,true]]);
 assert.deepEqual(v.connectivity.rails.map(q=>[q.net,q.verified,q.closed]),[['VDD18',true,false],['VDD33',true,false],['VSS',true,true]]);
 const s=v.connectivity.summary;
 assert.equal(s.isolated,2);assert.equal(s.verifiedRails,3);assert.equal(s.verifiedArcs,2);assert.equal(s.closed,1);assert.equal(s.verified,22);
 assert.equal(s.segments,302);assert.equal(s.synthetic,true);assert.equal(v.native.rows.length,151);
 assert.deepEqual(JSON.parse(read('domains32.json')),base);
 assert.equal(v.geometry.summary.tapped,7);assert.equal(v.geometry.summary.matched,324);
});
test('2.2 · domain template contains no fabricated evidence, split tables reproduce the same plan',()=>{
 const e=ringEvidenceTemplate(p,r,base.domains);
 assert.equal(e.schema,'pinplan-ring-nets/2');assert.equal(e.segments.length,302);
 assert.ok(e.segments.every(q=>q.joined==null&&q.through==null&&!q.inNode&&!q.outNode));
 assert.equal(inspectRingNets(p,r,e,base.domains).ok,false);
 const w=readWorkspace({input:read('domains-missing.json'),domains:read('domains.json'),connections:read('domains-nets.json')});
 assert.deepEqual(ioArtifacts(w).files,ioArtifacts(base).files);
 const clear=readWorkspace({connections:'null',domains:'null'},w);assert.equal(clear.domains,undefined);assert.equal(clear.connections,undefined);
 assert.throws(()=>readWorkspace({domains:'{}'},{project:p}),/填充/);
});
test('2.2 · v1 continuous ring is still accepted but cannot be reused as partition evidence',()=>{
 const old=ringExample(oa);
 assert.equal(evaluateIO(old).connectivity.summary.closed,3);
 reject(change(w=>{w.connections=demoRingEvidence(p,r)}),'FORMAT');
 reject(change(w=>{delete w.domains}),'FORMAT');
});
test('2.2 · changing an offset, cut or assigned segment invalidates the extraction',()=>{
 reject(change(w=>{w.domains.tracks[0].offset=47}),'STALE');
 reject(change(w=>{w.domains.tracks[0].gap=4}),'STALE');
 reject(change(w=>{w.connections.segments[0].net='VDD33'}),'STALE');
 const swapped=change(w=>{w.domains.tracks.reverse();w.domains.tracks[1].regions.reverse()});
 assert.ok(evaluateIO(swapped).ready);
});
test('2.2 · a declared open at a split requires local and globally distinct witnesses',()=>{
 reject(domainExample(oa,'bridged'),'BRIDGE');
 reject(change(w=>{const q=w.connections.segments.find(t=>!t.joined);q.outNode='DEMO.R.VDD33'}),'BRIDGE');
 reject(change(w=>{w.connections.segments.find(t=>t.joined).joined=false}),'OPEN');
 const w=change(w=>{w.connections.segments.find(t=>!t.joined).joined=null});
 const a=evaluateIO(w);assert.equal(a.ready,false);assert.equal(a.connectivity.summary.isolated,1);assert.equal(a.connectivity.summary.verifiedRails,1);
 assert.ok(a.nativeReady);assert.ok(a.after.issues.some(q=>q.code==='RNET_ISOLATION'));
});
test('2.2 · independent tests with no connectivity cannot promote a simulated result',()=>{
 const w=domainExample(oa,'missing'),{files,report}=ioArtifacts(w,place,observed);
 assert.ok(report.metal.observed.ok);assert.equal(report.connectivity.summary.verified,0);assert.equal(report.ready,false);
 assert.equal(report.placementOnly,true);assert.ok(files['create-metal-test.il']);assert.ok(files['connections-template.json']);
});
for(const [title,fn,reason] of [
 ['same-layer collision',t=>t[1].offset=49,'SPACE'],
 ['uncovered declaration',t=>t.splice(1),'OMITTED'],
 ['duplicate rail',t=>t[1].regions[0].net='VDD18','REGION'],
 ['outside domain',t=>t[0].regions[1].start='PAD_19','OUTSIDE'],
 ['unavailable region origin',t=>t[0].regions[0].start='PAD_BAD','REGION'],
 ['unknown field',t=>t[1].extra=0,'TRACK'],
 ['out-of-band track',t=>t[0].offset=153,'SIZE'],
 ['nonzero closed gap',t=>t[1].gap=1,'SIZE'],
 ['degree of precision',t=>t[0].width=4.001,'SIZE'],
 ['unmanufacturable grid',t=>t[0].offset=45.001,'GRID'],
 ['cut consumes first segment',t=>t[0].gap=108,'GAP'],
 ['gap needs space',t=>t[0].gap=0,'SIZE']
])test('2.2 · reject '+title,()=>reject(change(w=>fn(w.domains.tracks)),reason));
test('2.2 · order independent, deterministic plan and verified OA pair',()=>{
 const sorted=routeSupplyTracks(p,supplyTracks(p,[...r].reverse(),base.domains));assert.deepEqual(sorted,plan);
 assert.equal(verifyMetalPair(v,place,observed).ok,true);
 const a=ioArtifacts(base,place,tsv([...plan.shapes].reverse()));
 assert.ok(a.report.ready&&a.report.metal.observed.ok);
 assert.ok(a.files['create-metal-test.il'].startsWith(a.files['create-ring.il']));
 assert.ok(a.files['create-metal-test.il'].endsWith(metalNativeScript(plan.shapes)));
 assert.ok(a.files['metal-plan.svg'].includes('VDD18'));assert.equal(a.report.metal.observed.summary.components,3);
 assert.deepEqual(readMetalTSV(observed).shapes,plan.shapes);
});
test('2.2 · wrong view, stale placement and modified metal suppress export of verified copy',()=>{
 assert.equal(verifyMetalPair(v,place,observed.replace('PP_RING_domain','PP_RING_wrong')).ok,false);
 assert.equal(verifyMetalPair(v,place.replace('PAD_1','PAD_X'),observed).ok,false);
 assert.equal(verifyMetalPair(v,undefined,observed).ok,false);
 const a=ioArtifacts(base,place,observed.replace('818.500000000000','818.501000000000'));
 assert.equal(a.report.ready,false);assert.equal(a.report.nativeReady,false);assert.equal(a.files['create-metal-test.il'],undefined);
 assert.equal(a.report.metal.observed.ok,false);assert.ok(a.files['metal-report.json']);
});
test('2.2 · dropping a section of the ground loop must fail even while the ground stays in one component',()=>{
 const id=plan.probes.find(q=>q.role==='rail'&&q.net==='VSS'&&q.pad.startsWith('PP_FILL_')).ids[0];
 const a=inspectSupplyMetal(plan,plan.shapes.filter(q=>q.id!==id));
 assert.equal(a.summary.components,3);assert.equal(a.ok,false);assert.ok(a.issues.some(q=>q.code==='METAL_COVERAGE'));
});
test('2.2 · an unlabelled bridge across a split is still a physical short',()=>{
 const [x1,y1,x2,y2]=plan.breaks[0].box;
 const a=inspectSupplyMetal(plan,[...plan.shapes,{kind:'RECT',layer:'M5',id:'Extra',net:'IGNORED',x1,y1,x2,y2}].map(({net,...r})=>r));
 assert.equal(a.summary.shorts,1);assert.equal(a.summary.components,2);assert.equal(a.summary.isolated,0);assert.ok(a.issues.some(q=>q.code==='METAL_BRIDGE'));
});
test('2.2 · overlapping different layers need a cut, dangling contacts are identified',()=>{
 const cuts=plan.shapes.filter(q=>q.kind==='VIA');
 const a=inspectSupplyMetal(plan,plan.shapes.filter(q=>q.kind!=='VIA'));assert.equal(a.summary.tapped,0);assert.equal(a.summary.components,10);
 const bad=structuredClone(plan.shapes);bad.find(r=>r.id===cuts[0].id).x1-=5000;
 assert.ok(extractMetal(bad).issues.some(q=>q.code==='METAL_CUT_SIZE'));
 const q=cuts[0];assert.ok(extractMetal([q]).issues.some(q=>q.code==='METAL_VIA_OPEN'));
});
test('2.2 · local taps remain isolated across layers and same-layer point contacts are pending',()=>{
 const q={id:'A',kind:'RECT',layer:'M5',x1:0,y1:0,x2:500,y2:500};
 const r={...q,id:'B',x1:500,x2:800};
 assert.equal(extractMetal([q,r]).components.length,1);
 assert.equal(extractMetal([q,{...r,layer:'M6'}]).components.length,2);
 const a=extractMetal([q,{...r,y1:500,y2:800}]);
 assert.equal(a.components.length,2);assert.equal(a.summary.unknown,1);
});
test('2.2 · ignore net labels for union, never accept renamed or duplicate graphics',()=>{
 const altered=plan.shapes.map(r=>({...r,net:'COMMON'}));
 assert.equal(extractMetal(altered).components.length,3);assert.equal(inspectSupplyMetal(plan,altered).ok,false);
 assert.throws(()=>extractMetal([altered[0],altered[0]]));
 for(const field of ['id','net','layer','kind'])assert.throws(()=>metalNativeScript([{...altered[0],[field]:'bad")'}]));
});
test('2.2 · reject malformed headers, precision loss and missing termination',()=>{
 for(const bad of [observed.replace('\tum','\tnm'),observed.replace('M00002','M00001'),observed.replace('818.500000000000','818.500010'),observed.replace('END\t324','END\t323'),observed.replace('M5','M4'),observed.replace('M00001','M00\n001')])
  assert.throws(()=>readMetalTSV(bad));
});
