import test from 'node:test';
import assert from 'node:assert/strict';
import { powerExample, bondExample } from '../tools/pinplan/examples.mjs';
import { planSupplies } from '../tools/pinplan/supply.mjs';
import { nativeRing } from '../tools/pinplan/io-native.mjs';
import { inspectRingNets, ringEvidenceTemplate, demoRingEvidence } from '../tools/pinplan/io-connectivity.mjs';

const orients={west:'R90',south:'R180',east:'R270',north:'R0'};
const maps=p=>p.asic.cells.map(({cell})=>({cell,lib:'PP_DEMO',master:cell,...orients}));
const kit={edge:32.5,depth:155,corners:['SW','SE','NE','NW'].map((corner,i)=>({corner,lib:'PP_EDGE',master:'CORNER155',orient:'R'+90*i})),
 fillers:[100,50,25,10,5,2,1,0.5,0.25].map(width=>({lib:'PP_EDGE',master:'FILL_'+width*1000,width,...orients}))};
const p0=planSupplies(powerExample()).project;
const ring=nativeRing(p0,maps(p0),kit);
assert.deepEqual(ring.issues,[]);
const initial={p:p0,rows:ring.rows,e:demoRingEvidence(p0,ring.rows)};
const base=()=>structuredClone(initial);
const run=({p,rows,e})=>inspectRingNets(p,rows,e);
const has=(report,code,level='error')=>{
 assert.equal(report.ok,false);
 assert.ok(report.issues.some(t=>t.code==='RNET_'+code&&t.level===level&&t.message),JSON.stringify(report.issues.slice(0,4)));
 assert.ok(report.issues.length<=65);
};
const rail=(r,n)=>r.rails.find(q=>q.net===n);
const path=(r,n)=>r.paths.find(q=>q.port===n);

test('空白模板只带期望关系，不把齐整几何、同名网络或合成数据当作实测',()=>{
 const {p,rows}=base(),e=ringEvidenceTemplate(p,rows);
 assert.equal(e.schema,'pinplan-ring-nets/1');assert.equal(e.synthetic,false);assert.equal(e.source,'');
 assert.equal(e.segments.length,3*rows.length);
 assert.ok(e.segments.every(q=>q.through===null&&q.joined===null&&!q.inNode&&!q.outNode&&!q.inPin&&!q.outPin));
 assert.ok(e.ports.every(q=>q.pin&&q.pad&&!q.terminal&&!q.node));
 assert.ok(e.paths.every(q=>!q.instance&&!q.signalNode&&!q.groundNode&&!q.supplyNode));
 for(const missing of [undefined,null,{}]){
  const r=inspectRingNets(p,rows,missing);has(r,'MISSING','unknown');
  assert.equal(r.issues.length,1);assert.equal(r.summary.closed,0);assert.equal(r.summary.verified,0);
 }
 const blank=inspectRingNets(p,rows,e);assert.equal(blank.summary.errors,0);assert.equal(blank.summary.closed,0);
 assert.ok(blank.summary.unknown>64);assert.equal(blank.issues.length,65);has(blank,'LIMIT','unknown');
 assert.ok(blank.rails.every(q=>q.status==='unknown'&&!q.closed));assert.ok(blank.paths.every(q=>q.status==='unknown'));
});

test('实际行序和 JSON 表顺序互相独立，三张网络各自经过全部角、填充及 PAD，22 条保护路径有据',()=>{
 const x=base(),{p,rows,e}=x,original=structuredClone(x);
 const a=run(x);
 assert.deepEqual(x,original);assert.equal(a.ok,true);assert.deepEqual(a.issues,[]);
 assert.deepEqual([a.summary.closed,a.summary.verified,a.summary.ports,a.summary.segments],[3,22,29,rows.length*3]);
 assert.ok(a.summary.synthetic&&a.notes.some(s=>s.includes('合成')));
 assert.equal(new Set(a.rails.map(q=>q.node)).size,3);
 assert.deepEqual(a.rails.map(q=>[q.net,q.members,q.connected]),[['VDD18',2,2],['VDD33',2,2],['VSS',3,3]]);
 assert.ok(rows.some(t=>t.role==='filler'));assert.equal(rows.filter(t=>t.role==='corner').length,4);
 for(const r of a.rails){
  const adj=new Map(e.segments.filter(q=>q.net===r.net).map(q=>[q.pad,q.next]));
  const first=rows[0].pad,visited=new Set();let name=first;
  while(!visited.has(name)){visited.add(name);name=adj.get(name)}
  assert.equal(name,first);assert.equal(visited.size,rows.length);
 }
 for(const key of ['instances','ports','paths','segments'])e[key].reverse();
 rows.reverse();
 assert.deepEqual(run(x),a);
 assert.deepEqual(demoRingEvidence(p,rows),original.e);
});

test('外部报告格式可使用独立分量号，环网名可以不同，缺来源或改标合成证据均不能通过',()=>{
 const x=base(),e=x.e;
 e.source='extraction / fixture-A, run 4';e.synthetic=false;
 has(run(x),'SYNTHETIC');
 const ids=new Map();
 for(const q of [...e.segments,...e.ports,...e.paths])for(const field of Object.keys(q).filter(k=>/node$/i.test(k))){
  if(!ids.has(q[field]))ids.set(q[field],'C'+(ids.size+1));q[field]=ids.get(q[field]);
 }
 const a=run(x);assert.deepEqual(a.issues,[]);assert.ok(a.ok&&!a.summary.synthetic);
 assert.ok(a.rails.every(q=>q.net!==q.node));
 e.source='';has(run(x),'SOURCE','unknown');assert.equal(run(x).summary.closed,0);
 e.source='run\nB';has(run(x),'SOURCE');
});

test('同一提取分量也可能是断开的环，逐段检查内部贯通、相邻接点和最后一段回边',()=>{
 for(const key of ['through','joined']){
  const x=base(),seg=x.e.segments.filter(q=>q.net==='VDD18').at(-1);
  assert.equal(seg.next,x.e.segments[0].pad);
  seg[key]=false;
  const r=run(x);has(r,'OPEN');
  assert.equal(r.summary.closed,2);assert.equal(r.summary.verified,10);
  assert.equal(rail(r,'VDD18').status,'error');assert.equal(rail(r,'VDD33').status,'ok');
  assert.ok(r.paths.filter(q=>q.supply==='VDD18').every(q=>q.status==='error'));
  seg[key]=null;const pending=run(x);has(pending,'WITNESS','unknown');
  assert.equal(pending.summary.errors,0);assert.equal(rail(pending,'VDD18').status,'unknown');
  seg[key]='true';has(run(x),'FORMAT');
 }
 const x=base(),corner=x.rows.find(q=>q.side==='SW'),q=x.e.segments.find(t=>t.pad===corner.pad);
 q.next=q.pad;has(run(x),'ADJACENCY');
 x.e.segments.splice(x.e.segments.indexOf(q),1);has(run(x),'SEGMENT','unknown');
});

test('供电孤岛、环间短接、信号短接与同端子多分量均不允许',()=>{
 const x=base(),r=x.e.segments[0];
 r.inNode=r.outNode='isolated';has(run(x),'ISLAND');has(run(x),'OPEN');
 const y=base();
 for(const q of y.e.segments.filter(t=>t.net==='VDD33'))q.inNode=q.outNode=y.e.segments[0].inNode;
 const shorted=run(y);has(shorted,'SHORT');
 assert.equal(rail(shorted,'VDD33').status,'error');assert.equal(rail(shorted,'VDD18').status,'error');
 const z=base();z.e.ports.find(t=>t.port==='VSS1').node='FLOATING';
 const local=run(z);has(local,'ISLAND');assert.equal(local.summary.verified,0);assert.equal(rail(local,'VSS').connected,2);
 const sig=base();sig.e.ports[0].node=sig.e.ports[1].node;has(run(sig),'SHORT');
 const terminal=base(),q=terminal.e.ports.find(t=>t.port==='reset_n');
 q.terminal=terminal.e.segments.find(t=>t.pad===q.pad).inPin;has(run(terminal),'CONTACT');
});

test('钳位信号、供电与回流须分别匹配对应实际分量和实例，缺一项只标待核',()=>{
 for(const [field,code] of [['signalNode','PATH_SIGNAL'],['supplyNode','PATH_SUPPLY'],['groundNode','PATH_GROUND'],['instance','CLAMP']]){
  const x=base();x.e.paths[0][field]='wrong';
  const r=run(x);has(r,code);assert.equal(path(r,'reset_n').status,'error');
  x.e.paths[0][field]='';const pending=run(x);has(pending,'INCOMPLETE','unknown');
  assert.equal(pending.summary.verified,21);assert.equal(pending.summary.closed,3);assert.equal(pending.summary.errors,0);
 }
 const x=base();x.e.paths[0].groundNode=x.e.paths[0].supplyNode;has(run(x),'SHORT');
 const shared=base();shared.e.paths.findLast(t=>t.clamp==='CL_D18').supplyNode='other';
 const check=run(shared);has(check,'CONTACT');assert.ok(check.paths.filter(t=>t.clamp==='CL_D18').every(t=>t.status==='error'));
 const y=base();y.e.paths.shift();has(run(y),'PATH','unknown');
 const z=base();z.p.policy.paths.shift();z.e.paths.shift();has(run(z),'NO_PATH','unknown');
 const bad=base();bad.p.policy.paths[0].supply='VDD33';bad.e.paths[0].supply='VDD33';
 bad.e.paths[0].supplyNode=rail(run(initial),'VDD33').node;
 assert.ok(run(bad).issues.some(i=>i.code==='RNET_ESD_DOMAIN_VOLTAGE'));
});

test('旧快照不能复用到改绑、坐标、实例增删、主单元、朝向或设计更名后的候选',()=>{
 const changes=[
  x=>{const [a,b]=x.p.ports;[a.pin,b.pin]=[b.pin,a.pin]},
  x=>x.rows[0].x+=0.001,x=>x.p.asic.pads[0].y+=0.001,x=>x.rows.pop(),x=>x.rows[0].master='ALT',
  x=>x.rows[0].orient='MXR90',x=>x.p.name='other',x=>x.e.instances[0].lib='ALT',x=>x.e.instances[0].width+=0.001,
  x=>x.e.ports[0].pad=x.e.ports[1].pad,x=>x.p.asic.pads.pop(),x=>x.p.asic.cells[0].depth+=0.001
 ];
 for(const change of changes){
  const x=base();change(x);const r=run(x);
  assert.equal(r.ok,false);assert.ok(r.issues.some(q=>['RNET_STALE','RNET_PLACEMENT','RNET_DESIGN'].includes(q.code)&&q.level==='error'));
 }
});

test('重复行、陌生记录、畸形结构与超过容量的证据都被拒绝，截断明细仍保留错误等级',()=>{
 for(const key of ['instances','segments','ports','paths']){
  const x=base(),t=x.e[key];t.push(t[0]);has(run(x),'DUPLICATE');
  t.pop();t.push(null);has(run(x),'FORMAT');
  t.pop();t[0].extra='unknown';has(run(x),'FORMAT');
 }
 const x=base();x.e.ports[0].port='new_signal';has(run(x),'STALE');
 const q=base();q.e.segments=Array(65537).fill({});has(run(q),'TABLE');
 const invalid=base();invalid.e.paths={};has(run(invalid),'TABLE');
 const blank=base();blank.e=ringEvidenceTemplate(blank.p,blank.rows);blank.e.segments.at(-1).joined=false;
 const r=run(blank);has(r,'OPEN');assert.equal(r.issues.length,65);assert.ok(r.summary.errors>0);
});

test('2.0 旧工程可以保留无角色 PAD 资料，未声明电网时不虚构连通结论',()=>{
 const rows=nativeRing(p0,maps(p0)).rows;
 assert.ok(rows.every(t=>!t.role));assert.ok(inspectRingNets(p0,rows,demoRingEvidence(p0,rows)).ok);
 const p=bondExample(),pads=nativeRing(p,maps(p)).rows,r=inspectRingNets(p,pads,undefined);
 has(r,'NO_RAILS','unknown');assert.equal(r.summary.closed,0);assert.equal(r.summary.verified,0);
 assert.ok(r.issues.every(q=>q.level==='unknown'));
});
