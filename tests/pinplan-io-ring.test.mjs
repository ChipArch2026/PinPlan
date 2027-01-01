import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ringExample, plannerExample, evaluateIO, readWorkspace } from '../tools/pinplan/io-design.mjs';
import { ioArtifacts } from '../tools/pinplan/io-output.mjs';
import { auditCapabilities } from '../tools/pinplan/io-capability.mjs';

const read=name=>readFileSync(new URL('../tools/pinplan/examples/'+name,import.meta.url),'utf8');
const make=mode=>ringExample(read('bridge-oa.tsv'),mode);
const unavailable=files=>{for(const key of ['create-ring.il','pad-ring.def','io-constraints.tcl','pad-placement.csv'])assert.equal(files[key],undefined,key)};
const columns=['pad','lib','master','view','orient','x','y','width','height'];
const tsv=rows=>['PINPLAN_RING\t1\tPP_TEST_offline\tPP_RING_ring32\tum',columns.join('\t'),...rows.map(r=>columns.map(k=>r[k]).join('\t')),'END\t'+rows.length].join('\n');

test('完整外圈从原始声明起算，跨四种后端输出核对实例数量',()=>{
 const w=make(),saved=structuredClone(w),{files,report:r}=ioArtifacts(w);
 assert.deepEqual(w,saved);
 assert.equal(r.tool,'PinPlan 2.7.0');assert.ok(r.ready&&r.nativeReady&&!r.placementOnly);
 assert.deepEqual(r.perimeter.summary,{pads:29,corners:4,fillers:118,residual:0});
 assert.equal(r.perimeter.gaps.length,33);assert.ok(r.perimeter.gaps.every(g=>g.residual===0));
 assert.equal(r.connectivity.summary.closed,3);assert.equal(r.connectivity.summary.verified,22);
 assert.equal(r.connectivity.summary.segments,453);assert.equal(r.connectivity.summary.synthetic,true);
 assert.equal(r.native.rows.length,151);assert.equal(Object.keys(files).length,33);
 assert.match(files['verify-saved.il'],/ppRingVerifySaved/);
 assert.equal(files['pad-placement.csv'].trim().split('\n').length,152);
 assert.equal(files['pad-ring.def'].match(/\+ FIXED/g).length,151);
 assert.equal(files['io-constraints.tcl'].match(/dict set ::pinplan_io pads /g).length,151);
 assert.equal(files['create-ring.il'].match(/^    list\("/gm).length,151);
 assert.equal(JSON.parse(files['candidate.json']).asic.pads.length,29);
 assert.deepEqual(JSON.parse(files['plan-report.json']),r);
 assert.match(files['pad-ring.svg'],/PP_CORNER_SW/);assert.match(files['pad-ring.svg'],/PP_FILL_E_1/);
 assert.doesNotMatch(files['original.svg'],/PP_CORNER_SW/);
 const applied=evaluateIO({...w,project:JSON.parse(files['candidate.json'])});
 assert.ok(applied.ready);assert.equal(applied.after.summary.changed,0);
 assert.deepEqual(applied.native.rows,r.native.rows);
});
test('缺证据可独立放置，空模板不生成虚假连接且完整计数保留',()=>{
 const w=make('missing'),{files,report:r}=ioArtifacts(w);
 assert.equal(r.ready,false);assert.equal(r.nativeReady,true);assert.equal(r.placementOnly,true);
 assert.equal(r.after.summary.unknown,1);assert.equal(r.connectivity.summary.closed,0);
 const t=JSON.parse(files['connections-template.json']);
 assert.equal(t.synthetic,false);assert.equal(t.source,'');
 assert.ok(t.segments.every(s=>s.through===null&&s.joined===null&&!s.inNode&&!s.outNode));
 const blank=evaluateIO({...w,connections:t});
 assert.equal(blank.ready,false);assert.ok(blank.after.summary.unknown>65);
 assert.equal(blank.after.summary.unknown,blank.connectivity.summary.unknown);
 assert.ok(blank.after.issues.length<=65);
});
test('显式断路、跨网短接、结构错版和不支持的能力档位均阻断原生和后端放置',()=>{
 for(const [name,mutate] of [
  ['断路',w=>w.connections.segments[0].joined=false],
  ['短接',w=>w.connections.segments[0].inNode='DEMO.R.VSS'],
  ['旧版实例',w=>w.connections.instances[1].x+=0.001],
  ['旧版绑定',w=>w.connections.ports[0].pin='4'],
  ['超过上限的档位',w=>w.capabilities.records.find(t=>t.field==='driveOptions').value=[4,8,15]]
 ]){
  const w=make();mutate(w);
  const {files,report}=ioArtifacts(w);assert.ok(report.after.summary.errors>0,name);
  assert.ok(!report.ready&&!report.nativeReady,name);unavailable(files);
 }
 const w=make('broken'),v=evaluateIO(w);
 assert.equal(v.connectivity.summary.closed,2);assert.equal(v.connectivity.summary.verified,10);
 assert.equal(v.perimeter.summary.residual,0);assert.equal(v.after.issues[0].code,'RNET_OPEN');
});
test('受支持的 PAD 档位必须精确匹配，已经锁定的端口也不能绕开',()=>{
 const w=make(),v=evaluateIO(w);w.project=v.after.project;
 const p=w.project.ports.find(t=>t.name==='irq');p.locked=true;p.drive='6';
 const {files,report}=ioArtifacts(w);
 assert.ok(report.after.issues.some(r=>r.code==='IO_DRIVE_STEP'&&r.port==='irq'));unavailable(files);
});
test('缺少关键填充规格时保留余量，拒绝无缝放置脚本和不完整模板',()=>{
 const w=make('missing');w.kit.fillers=w.kit.fillers.filter(t=>t.width>=1);
 const {files,report}=ioArtifacts(w);
 assert.ok(report.perimeter.summary.residual>0);assert.equal(report.connectivity,null);
 assert.ok(files['ring-gaps.csv']);assert.equal(files['connections-template.json'],undefined);unavailable(files);
});
test('分表导入与完整文件同结果，清除过期证据不会篡改原工程，旧版未启用新模式',()=>{
 const {files}=ioArtifacts(make());
 const parts={input:read('planner-empty.json'),name:'Bridge_Ring32',...Object.fromEntries(['kit','connections','capabilities'].map(k=>[k,files[k+'.json']]))};
 const w=readWorkspace(parts);assert.deepEqual(ioArtifacts(w).files,files);
 const fresh=readWorkspace({connections:'null'},w);assert.equal(fresh.connections,undefined);assert.ok(w.connections);
 assert.ok(evaluateIO(fresh).nativeReady&&!evaluateIO(fresh).ready);
 assert.throws(()=>readWorkspace({connections:parts.connections},plannerExample()));
 const old=ioArtifacts(plannerExample());assert.ok(old.report.ready);assert.equal(Object.keys(old.files).length,25);
 assert.match(old.files['verify-saved.il'],/ppRingVerifySaved/);
});
test('回读明确覆盖辅助实例，填充单元偏移 1 nm 或缺角时拒绝',()=>{
 const w=make(),rows=evaluateIO(w).native.rows;
 const r=ioArtifacts(w,tsv(rows)).report.readback;
 assert.ok(r.ok);assert.equal(r.rows.filter(t=>t.role==='filler').length,118);
 const bad=structuredClone(rows);bad.find(t=>t.role==='filler').x+=0.001;
 assert.equal(ioArtifacts(w,tsv(bad)).report.readback.ok,false);
 assert.equal(ioArtifacts(w,tsv(rows.filter(t=>t.side!=='NW'))).report.readback.ok,false);
});
test('固定 SKY130A 资料只确认有明文证据的字段',()=>{
 const result=auditCapabilities(JSON.parse(read('sky130-cells.json')),JSON.parse(read('sky130-evidence.json')));
 assert.equal(result.rows.length,7);assert.equal(result.rows.filter(t=>t.usable).length,0);
 assert.equal(result.rows.flatMap(t=>t.confirmed).length,9);
 assert.equal(result.rows.flatMap(t=>t.evidence).length,29);
 assert.equal(result.rows.find(t=>t.cell.endsWith('top_xres4v2')).confirmed.length,0);
});
import { compareRingGaps } from '../tools/pinplan/io-perimeter.mjs';
test('Caravel 实际间隙固定锚点，原有特殊填充只参与宽度比较',()=>{
 const data=JSON.parse(read('caravel-gaps.json')),saved=structuredClone(data),r=compareRingGaps(data);
 assert.deepEqual(data,saved);
 assert.equal(r.intervals,142);assert.equal(r.nonempty,81);assert.equal(r.total,9536);
 assert.equal(r.original,669);assert.equal(r.candidate,665);assert.equal(r.changed,3);
 assert.equal(r.locked,3);assert.equal(r.retained,669);assert.equal(r.retainedChanged,0);
 for(const t of r.rows)assert.deepEqual(t.protectedPlan,t.original);
 assert.deepEqual(r.rows.filter(t=>t.saved).map(t=>t.width).sort((a,b)=>a-b),[141,150,172]);
 for(const t of r.rows){
  assert.equal(t.proposed.reduce((a,b)=>a+b,0),t.width);
  if(!t.saved)assert.deepEqual(t.original,t.proposed);
  else assert.match(t.from+t.to,/disconnect_vdda/);
 }
});
test('宽度对照拒绝伪造基线、重复间隙、非网格长度，支持空隙为零和非贪心组合',()=>{
 const input={name:'Unit',widths:[0.001,0.003,0.004],gaps:[{side:'W',from:'a',to:'b',width:0.006,original:[0.004,0.001,0.001]}]};
 assert.deepEqual(compareRingGaps(input).rows[0].proposed,[0.003,0.003]);
 assert.throws(()=>compareRingGaps({...input,gaps:[...input.gaps,...input.gaps]}));
 for(const bad of [{side:'SW'},{width:0.007},{width:0.0061},{original:[0.006]}])assert.throws(()=>compareRingGaps({...input,gaps:[{...input.gaps[0],...bad}]}));
 const zero={...input,gaps:[{side:'N',from:'b',to:'c',width:0,original:[]}]};
 assert.equal(compareRingGaps(zero).candidate,0);
});
test('锁定项保持绝对位置，即使左侧组合减少件数也不能平移',()=>{
 const g={side:'N',from:'A',to:'B',width:15,original:[2,2,2,1,2,2,2,2],locks:[{index:3,instance:'X'}]};
 const run=gap=>compareRingGaps({name:'locks',widths:[1,2,4,6],gaps:[gap]});
 const t=run(g).rows[0];assert.deepEqual(t.protectedPlan,[6,1,6,2]);
 assert.equal(t.protectedSaved,4);
 for(const locks of [[{index:8,instance:'X'}],[{index:3,instance:'X'},{index:3,instance:'Y'}],[{index:1,instance:'X'},{index:4,instance:'X'}]])
   assert.throws(()=>run({...g,locks}));
});
