import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync,mkdtempSync,existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { bindingExample,plannerExample,readWorkspace,evaluateIO,selectionExample } from '../tools/pinplan/io-design.mjs';
import { ioArtifacts } from '../tools/pinplan/io-output.mjs';
import { prepareBinding } from '../tools/pinplan/io-binding.mjs';
import { reviewBoard,boardFiles } from '../tools/pinplan/io-package.mjs';
const root=fileURLToPath(new URL('../tools/pinplan/',import.meta.url));
const file=k=>join(root,'examples',k+'.json');
const load=k=>JSON.parse(readFileSync(file(k)));
const board=()=>Object.fromEntries(Object.entries({"qfn":"caravel-qfn64","carriers":"tt-carriers","demo":"tt-demo","reset":"mpw7-reset-chain","paths":"gpio-paths","routes":"mpw7-routes","sites":"mpw7-sites","programmed":"mpw7-programmed","expanded":"mpw7-expanded"}).map(([k,v])=>[k,load(v)]));
const revoked=raw=>{
 const {report,files}=ioArtifacts(raw);assert.equal(report.ready,false);assert.equal(report.nativeReady,false);
 for(const k of ['pad-ring.def','create-metal-test.il','create-ring.il','io-constraints.tcl','pad-placement.csv'])assert(!Object.hasOwn(files,k),k);
 return report;
};
test('封装脚约束 · 全表分配与临界值复核，原方案不变',()=>{
 const w=bindingExample(),image=structuredClone(w),{files,report:r}=ioArtifacts(w);
 assert.deepEqual(w,image);assert(r.ready&&r.nativeReady);assert.equal(r.binding.summary.passed,29);
 assert.equal(r.after.summary.distance,29060);assert.equal(r.before.summary.distance,33704);
 const a=r.binding.rows.find(t=>t.port==='dout[2]');assert.equal(a.pin,'22');assert.equal(a.distanceUm,474);assert.equal(a.marginUm,16);
 assert.equal(r.after.summary.changed,8);assert.equal(files['binding-audit.csv'].trim().split('\n').length,30);
 assert.deepEqual(JSON.parse(files['binding.json']),w.binding);
 assert.deepEqual(JSON.parse(files['planning.json']).binding,w.binding);assert.deepEqual(JSON.parse(files['plan-report.json']).binding,r.binding);
 const rec=w.binding.rows.find(t=>t.port==='dout[2]');rec.maxDistanceUm=474;
 assert(evaluateIO(w).ready);rec.maxDistanceUm=473.999;assert(revoked(w).binding.issues.length);
});
test('封装脚约束 · 三抢二与全表缺项按原绑定返回，阻断导出',()=>{
 const a=revoked(bindingExample('shortage'));
 assert.equal(a.binding.shortage.ports.length,3);assert.deepEqual(a.binding.shortage.pins,['22','23']);
 assert.equal(a.after.summary.changed,0);
 const b=revoked(bindingExample('missing'));assert.equal(b.binding.summary.status,'unknown');assert.equal(b.binding.summary.unknown,1);
 assert.equal(b.binding.issues[0].code,'IO_BIND_MISSING');
});
test('封装脚约束 · 工程错版、端口、脚号、锁定和差分极性均不放行',()=>{
 for(const [port,pins,code] of [['ghost',['4'],'PORT'],['irq',['999'],'PIN'],['clk_in',['11'],'DISALLOWED'],['ain_p',['28'],'DISALLOWED']]){
  const w=plannerExample();w.binding={...bindingExample().binding,project:w.project.name,rows:[{port,pins}],scope:'listed'};
  const r=revoked(w);assert(r.binding.issues.some(t=>t.code==='IO_BIND_'+code));
  if(port==='clk_in')assert.equal(r.binding.rows.find(t=>t.port===port).pin,'14');
 }
 const w=bindingExample();w.project.name='Other';assert.equal(revoked(w).binding.issues[0].code,'IO_BIND_PROJECT');
});
test('封装脚约束 · 约束修正即使距离增加仍可选择，普通旧工程可显式撤销规则',()=>{
 const w=bindingExample(),v=evaluateIO(w);w.project=v.after.project;
 for(const r of w.binding.rows){r.pins=[v.before.rows.find(t=>t.port===r.port).pin];delete r.maxDistanceUm}
 const a=evaluateIO(w);assert(a.ready);assert(a.after.summary.distance>a.before.summary.distance);
 const base=plannerExample(),clean=readWorkspace({binding:'null'},w);assert.equal(clean.binding,undefined);assert(evaluateIO(base).ready);
});
test('封装脚约束 · 严格输入，缺失与明确零互相区分',()=>{
 const w=bindingExample(),r=w.binding.rows[0];
 for(const row of [{pins:[]},{pins:[22]},{pins:['1','1']},{pins:['01 ']},{pins:['1'],maxDistanceUm:-1},{maxDistanceUm:0.0001},{maxDistanceUm:null},{maxDistanceUm:'1'},{maxDistanceUm:Infinity},{unknown:true}]){
  assert.throws(()=>prepareBinding({...w.binding,rows:[{...r,...row}]},w.project),/封装脚约束/);
 }
 assert.throws(()=>prepareBinding({...w.binding,rows:[r,r]},w.project));
 const set=prepareBinding({...w.binding,scope:'listed',rows:[{...r,maxDistanceUm:0}]},w.project);
 assert(set.permits(r.port,'1',0));assert(!set.permits(r.port,'1',.001));assert(!set.permits(r.port,'1',null));
 assert(!set.permits(r.port,'01',0));assert(set.permits('other','1',600));
});
test('封装脚约束 · 电气改选仍遵循允许脚号，冲突时不可导出独立脚本',()=>{
 const w=selectionExample();w.binding={...bindingExample().binding,project:w.project.name,rows:w.project.ports.map(t=>({port:t.name,pins:[t.pin]}))};
 const a=evaluateIO(w);assert(a.ready);assert.equal(a.electrical.selection.summary.reselected,4);
 w.binding.rows.find(t=>t.port==='clk_in').pins=['1'];revoked(w);
});
test('实板对照 · 公开资料、触点与真实复位差异逐段核对',async()=>{
 const a=await reviewBoard(board());assert.equal(a.approved,false);assert.equal(a.summary.matched,28);
 assert.equal(a.summary.carrierRenumbered,38);assert.equal(a.chain.length,418);
 assert.equal(a.qfn[18].signal,'N/C');assert.equal(a.qfn[27].signal,'gpio');
 for(const k of ['qfn','wlcsp','m2J1','fixture','archive','j7','qfn22','qfn32'])assert.equal(new Set(a.gpio.map(t=>t[k])).size,38);
 assert.deepEqual(a.conflicts.map(t=>[t.from,t.to,t.fromPin,t.toPin,t.fromJ7,t.toJ7,t.requiredNet,t.actualNet]),[[22,24,60,62,'B20','B24','in1','in3'],[24,22,62,60,'B24','B20','in3','in1']]);
 assert.equal(a.mismatch.length,1);const [x]=a.mismatch;
 assert.deepEqual([x.gpio,x.bit,x.bus,x.gate,x.contact,x.padPin,x.shapes,x.cuts],[29,3,380,1,0,'INP_DIS',25,5]);
 assert.deepEqual(x.entry,[49885,3226000]);assert.deepEqual(x.exit,[158155,3193940]);assert.deepEqual(x.pad,[209765,3099645]);
 assert.equal(a.preserved.wireTotalNm-a.proposal.wireTotalNm,109480);assert.equal(a.proposal.wireRiseNm,245830);
 const files=boardFiles(a);assert.equal(files['reset-chain.csv'].trim().split('\n').length,419);
 assert.equal(files['board-compatibility.csv'].trim().split('\n').length,31);
});
test('实板对照 · 资料篡改与错版参数均拒绝，锁脚与纳米限值生效',async()=>{
 const p=load('exchange');
 for(const key of Object.keys(board())){const d=board();d[key].revision='old';await assert.rejects(reviewBoard(d,p))}
 await assert.rejects(reviewBoard(board(),{...p,revision:'old'}));
 for(const opts of [{holds:[24]},{holds:[22]},{limitNm:245829},{basis:'gpio',limitNm:28979}]){
  const a=await reviewBoard(board(),{...p,...opts});assert.equal(a.summary.matched,30);assert(a.summary.boardCompatible);
  assert(!a.approved&&!a.summary.runtimeVerified);assert.equal(a.preserved.moved,0);
 }
});
test('命令行 · 封装表允许、阻断、原目录保护与公开参考报告',()=>{
 const dir=mkdtempSync(join(tmpdir(),'pinplan-25-'));
 const call=(name,...args)=>spawnSync(process.execPath,[join(root,'io-cli.mjs'),...args,'--out',join(dir,name)],{encoding:'utf8'});
 for(const [key,status] of [['binding',0],['binding-missing',3],['binding-shortage',2]]){
  const r=call(key,'--input',file(key));assert.equal(r.status,status,r.stderr);
  assert.equal(existsSync(join(dir,key,'create-ring.il')),status===0);
 }
 assert.equal(call('binding','--input',file('binding')).status,1);
 assert.equal(call('board','--board',file('exchange')).status,2);assert(existsSync(join(dir,'board','board-review.json')));
 assert(!existsSync(join(dir,'board','pad-ring.def')));
 assert.equal(call('blocked','--input',file('binding'),'--board',file('exchange')).status,1);assert(!existsSync(join(dir,'blocked')));
});
