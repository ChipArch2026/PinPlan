import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { evaluateIO, normalizeWorkspace, plannerExample, readWorkspace } from '../tools/pinplan/io-design.mjs';
import { ioArtifacts, ioDiagram } from '../tools/pinplan/io-output.mjs';

const cli=fileURLToPath(new URL('../tools/pinplan/io-cli.mjs',import.meta.url));
const protectedFiles=['pad-placement.csv','verify-saved.il','create-ring.il','pad-ring.def','io-constraints.tcl'];
const rtl='module top(input [2:0] data, output ack); endmodule';
const codes=r=>new Set(r.issues.map(t=>t.code));
function noPlacement(files){
 for(const name of protectedFiles)assert.equal(Object.hasOwn(files,name),false,name);
 for(const name of ['plan-report.json','candidate.json','planning.json','io-bindings.csv','pad-ring.svg'])assert.ok(files[name],name);
}
function readback(rows){
 const fields=['pad','lib','master','view','orient','x','y','width','height'];
 return ['PINPLAN_RING\t1\tPP_TEST_fixture\tPP_RING_read\tum',fields.join('\t'),
  ...rows.map(r=>fields.map(k=>r[k]).join('\t')),'END\t'+rows.length,''].join('\n');
}

test('IO 工作区 · 29 口示例保留原工程，双端约束及最终长度按实际 PAD 中心复算',()=>{
 const w=plannerExample(),saved=structuredClone(w),v=evaluateIO(w);
 assert.deepEqual(w,saved);assert.equal(v.ready,true);assert.equal(v.nativeReady,true);
 assert.deepEqual(v.after.issues,[]);assert.deepEqual(v.native.issues,[]);
 const {before,after}=v;
 assert.equal(before.summary.distance,33704);assert.equal(after.summary.distance,21768);
 assert.equal(after.summary.changed,17);assert.equal(after.summary.weightedDistance,after.summary.distance);
 for(const k of ['bound','measured','selected','total'])assert.equal(after.summary[k],29,k);
 assert.equal(after.bonding.complete,29);assert.equal(after.bonding.crossings,0);
 assert.equal(after.rails.length,3);assert.ok(after.rails.every(t=>t.status==='ok'));
 assert.equal(after.returns.length,22);assert.equal(after.isolation.length,9);
 assert.equal(new Set(after.rows.map(t=>t.pin)).size,29);
 const pins=new Map(after.project.pins.map(t=>[t.pin,t])),rows=new Map(after.rows.map(t=>[t.port,t]));
 for(const r of after.rows){
  const m=w.modules.find(t=>t.name===r.module);
  assert.equal(r.distance,Math.abs(m.x-r.x)+Math.abs(m.y-r.y));
  const port=w.project.ports.find(t=>t.name===r.port);
  if(port.locked)assert.equal(r.pin,port.pin);
  if(port.pair)assert.equal(pins.get(r.pin).polarity,port.polarity);
 }
 assert.equal(pins.get(rows.get('ain_p').pin).pair,pins.get(rows.get('ain_n').pin).pair);
});

test('IO 工作区 · 清空绑定、PAD 与实测引线后生成 29 个新位置并通过 DEF 整数网格检查',()=>{
 const w=plannerExample(),p=w.project;
 p.asic.pads=[];p.asic.leads=[];w.generateLeads=true;
 for(const t of p.ports){t.pin='';t.locked=false}
 for(const t of p.pins)t.pad='';
 const {report,files}=ioArtifacts(w);
 assert.equal(report.before.summary.bound,0);assert.equal(report.before.summary.distance,null);
 assert.equal(report.after.summary.bound,29);assert.equal(report.after.summary.selected,29);
 assert.deepEqual(report.after.issues,[]);assert.deepEqual(report.backend.issues,[]);
 assert.equal(report.native.rows.length,29);assert.equal(report.nativeReady,true);
 assert.match(files['pad-ring.def'],/COMPONENTS 29 ;/);
 assert.equal(p.asic.pads.length,0);assert.ok(p.ports.every(t=>!t.pin));
});

test('IO 工作区 · 空表及普通旧工程不继承示例资料，待核时仅交付可复查的工程和报告',()=>{
 const w=readWorkspace({ports:'name,direction\n',pins:'pin,bank\n',modules:'name,x,y\n',links:'port,module,weight,side,cell\n'});
 const {report,files}=ioArtifacts(w);
 assert.equal(report.ready,false);assert.equal(report.nativeReady,false);noPlacement(files);
 assert.equal(report.after.summary.total,0);assert.equal(report.after.summary.distance,null);
 assert.ok(codes(report.after).has('IO_EMPTY'));assert.ok(codes(report.after).has('IO_GEOMETRY'));
 assert.doesNotMatch(files['pad-ring.svg'],/NaN|Infinity|undefined/);
 const plain=readWorkspace({input:'\uFEFF'+JSON.stringify(plannerExample().project)});
 for(const k of ['modules','links','masters'])assert.deepEqual(plain[k],[]);
 assert.deepEqual(plain.noise,{fast:null,isolation:null,returnLimit:null});
 const q=evaluateIO(plain);assert.equal(q.ready,false);assert.equal(q.after.summary.measured,0);
 assert.ok(codes(q.after).has('IO_MODULE_MISSING'));
});

test('IO 工作区 · 顶层 RTL 按位展开，可与端口表合并，方向、缺口和多余端口严格核对',()=>{
 const bare=readWorkspace({rtl,top:'top'}),p=bare.project.ports;
 assert.deepEqual(p.map(r=>r.name),['data[2]','data[1]','data[0]','ack']);
 assert.deepEqual(p.map(r=>r.direction),['input','input','input','output']);
 assert.equal(evaluateIO(bare).ready,false);
 const text='module X(input a); endmodule';
 const ports='name,direction,kind,voltage,standard\na,,io,1.8,LVCMOS18\n';
 const joined=readWorkspace({rtl:text,top:'X',ports});
 assert.equal(joined.project.ports[0].direction,'input');assert.equal(joined.project.ports[0].standard,'LVCMOS18');
 assert.throws(()=>readWorkspace({ports,top:'X'}),/Verilog/);
 assert.throws(()=>readWorkspace({rtl:text,ports:ports.replace('a,,','a,output,')}),/方向/);
 assert.throws(()=>readWorkspace({rtl:text,ports:ports.replace('a,,','b,,')}),/缺失/);
 assert.throws(()=>readWorkspace({rtl:'module X(input a,input b); endmodule',ports}),/缺少顶层端口/);
});

test('IO 工作区 · 独立 CSV 与 JSON 重建候选，输入文件覆盖优先且不污染提供的基线',()=>{
 const w=plannerExample(),{files}=ioArtifacts(w),parts={name:'Replay'};
 for(const k of ['ports','pins','cells','pads','leads','modules','links','masters','paths','zones','rails'])parts[k]=files[k+'.csv'];
 for(const k of ['noise','dimensions'])parts[k]=files[k+'.json'];
 const rebuilt=readWorkspace(parts),r=evaluateIO(rebuilt);
 assert.equal(r.ready,true);assert.equal(r.nativeReady,true);assert.equal(r.after.summary.changed,0);
 assert.deepEqual(rebuilt.project,{...JSON.parse(files['candidate.json']),name:'Replay'});
 const edited=readWorkspace({noise:'{"fast":[]}',dimensions:'{"minGap":50}',generateLeads:true},w);
 assert.equal(edited.noise.isolation,null);assert.equal(edited.generateLeads,true);
 assert.equal(edited.project.asic.minGap,50);assert.equal(edited.project.asic.dieWidth,w.project.asic.dieWidth);
 assert.equal(w.noise.isolation,300);assert.equal(w.generateLeads,false);
 assert.throws(()=>readWorkspace({dimensions:'{"dieWidth":2200,"width":200}'}),/未知字段/);
 assert.throws(()=>normalizeWorkspace({...w,extra:true}),/未知字段/);
 assert.throws(()=>normalizeWorkspace({...w,noise:{fast:['irq','irq']}}),/fast/);
 assert.throws(()=>normalizeWorkspace({...w,noise:{returnLimit:0}}),/正数/);
});

test('IO 预检 · 高速表缺失、明确空表与非法模拟选项分别处理，时钟始终纳入隔离检查',()=>{
 const w=plannerExample();w.noise={};
 const q=evaluateIO(w),issues=codes(q.after);
 for(const code of ['IO_FAST_LIST','IO_ISOLATION_LIMIT','IO_RETURN_LIMIT'])assert.ok(issues.has(code),code);
 assert.equal(q.after.summary.errors,0);assert.equal(q.ready,false);
 w.noise={fast:[],isolation:300,returnLimit:1500};
 const clock=evaluateIO(w);assert.equal(clock.ready,true);
 assert.deepEqual(clock.after.isolation.map(t=>t.fast),['clk_in']);
 w.noise.fast=['ain_n'];assert.ok(codes(evaluateIO(w).after).has('IO_FAST_PORT'));
 w.noise.fast=['dout[0]'];w.noise.isolation=10000;
 assert.ok(codes(evaluateIO(w).after).has('IO_FAST_GAP'));
});

test('IO 预检 · 隔离和回流取欧氏最近距离，限值恰好相等通过，缺同网地不借用其他网',()=>{
 const w=plannerExample(),a=evaluateIO(w).after;
 const d=(x,y)=>Math.hypot(x.x-y.x,x.y-y.y),rows=new Map(a.rows.map(t=>[t.port,t]));
 const analog=w.project.ports.filter(t=>t.kind==='analog').map(t=>rows.get(t.name));
 const grounds=w.project.policy.rails.find(t=>t.kind==='ground').ports.map(t=>rows.get(t));
 for(const q of a.isolation)assert.equal(q.distance,Math.min(...analog.map(t=>d(t,rows.get(q.fast)))));
 for(const q of a.returns)assert.equal(q.distance,Math.min(...grounds.map(t=>d(t,rows.get(q.port)))));
 w.noise.returnLimit=Math.max(...a.returns.map(t=>t.distance));
 w.noise.isolation=Math.min(...a.isolation.map(t=>t.distance));
 assert.equal(evaluateIO(w).ready,true);
 w.noise.returnLimit-=0.001;w.noise.isolation+=0.001;
 const flags=codes(evaluateIO(w).after);assert.ok(flags.has('IO_RETURN_FAR'));assert.ok(flags.has('IO_FAST_GAP'));
 const missing=plannerExample(),port=missing.project.policy.paths[0].port;
 missing.project.policy.paths[0].ground='';
 const q=evaluateIO(missing).after;
 for(const id of ['IO_ESD_PATH','IO_RETURN_POINT'])assert.ok(q.issues.some(i=>i.port===port&&i.code===id));
 assert.equal(q.returns.some(t=>t.port===port),false);
 delete missing.project.policy;
 const noPolicy=codes(evaluateIO(missing).after);
 for(const id of ['IO_RAILS','IO_ZONES','IO_ESD_PATH','IO_RETURN_POINT'])assert.ok(noPolicy.has(id),id);
});

test('IO 导出 · 工程、报告、独立数据及静态 SVG 可复核，交互属性仅在预览启用',()=>{
 const w=plannerExample(),v=evaluateIO(w),{files,report}=ioArtifacts(w);
 assert.deepEqual(JSON.parse(files['planning.json']),v.input);
 assert.deepEqual(JSON.parse(files['candidate.json']),v.after.project);
 assert.deepEqual(JSON.parse(files['plan-report.json']),report);
 assert.equal(Object.keys(files).length,25);
 assert.match(files['verify-saved.il'],/ppRingVerifySaved/);
 for(const k of protectedFiles)assert.ok(files[k],k);
 assert.match(files['pad-ring.def'],/UNITS DISTANCE MICRONS 1000/);
 assert.match(files['create-ring.il'],/ppRingCreateTest/);
 assert.equal(files['io-bindings.csv'].trim().split('\n').length,30);
 assert.notEqual(files['original.svg'],files['pad-ring.svg']);
 assert.doesNotMatch(files['pad-ring.svg'],/data-a=|onclick=|<script|NaN|Infinity/);
 const svg=ioDiagram(v.after,w.modules,'reset_n',true);
 assert.equal((svg.match(/data-a="ioPick"/g)||[]).length,29);
 assert.match(svg,/aria-label="reset_n"/);
 const label=ioDiagram(v.after,[{name:'a<&"b',x:10,y:15}]);
 assert.ok(label.includes('a&lt;&amp;&quot;b'));
});

test('IO 导出 · 电气待核、噪声冲突和映射缺失关闭原生输出，DEF 独立拒绝离格裸片',()=>{
 for(const mode of ['missing','conflict','mapping']){
  const w=plannerExample();
  if(mode==='missing')w.links=[];
  if(mode==='conflict')w.noise.returnLimit=1;
  if(mode==='mapping')w.masters=[];
  const {files,report}=ioArtifacts(w);
  assert.equal(report.ready,mode==='mapping');assert.equal(report.nativeReady,false);noPlacement(files);
  if(mode==='mapping')assert.ok(report.native.issues.length);
  else assert.ok(report.after.issues.length);
 }
 const w=plannerExample();w.project.asic.dieWidth=2000.0001;
 const {files,report}=ioArtifacts(w);
 assert.equal(report.nativeReady,true);assert.ok(files['create-ring.il']);assert.ok(files['io-constraints.tcl']);
 assert.equal(files['pad-ring.def'],undefined);assert.ok(codes(report.backend).has('DEF_GRID'));
 assert.equal(JSON.parse(files['candidate.json']).asic.dieWidth,2000.0001);
});

test('IO 导出 · 合成原生 TSV 逐行比对，差异字段和异常回读单独出具报告',()=>{
 const w=plannerExample(),rows=evaluateIO(w).native.rows;
 const valid=ioArtifacts(w,readback(rows));
 assert.equal(valid.report.readback.ok,true);assert.equal(valid.report.readback.rows.length,29);
 assert.deepEqual(JSON.parse(valid.files['readback-report.json']),valid.report.readback);
 rows[0].x+=0.001;
 const invalid=ioArtifacts(w,readback(rows));
 assert.equal(invalid.report.readback.ok,false);assert.ok(codes(invalid.report.readback).has('RING_MISMATCH'));
 assert.deepEqual(invalid.report.readback.rows[0].differences,['x']);
 assert.equal(ioArtifacts(w,'').report.readback.ok,false);
});

async function setupIO(t,files){
 const root=await realpath(tmpdir()),dir=await mkdtemp(path.join(root,'pinplan-io-cli-'));
 t.after(async()=>{
  assert.equal(await realpath(dir),dir);assert.equal(path.dirname(dir),root);
  assert.match(path.basename(dir),/^pinplan-io-cli-[A-Za-z0-9]+$/);
  await rm(dir,{recursive:true,force:true});
 });
 for(const [name,data] of Object.entries(files))await writeFile(path.join(dir,name),data,{flag:'wx'});
 function run(status,...args){
  const r=spawnSync(process.execPath,[cli,...args],{cwd:dir,encoding:'utf8',timeout:20000,windowsHide:true});
  assert.ifError(r.error);assert.equal(r.status,status,r.stderr+r.stdout);return r;
 }
 const read=name=>readFile(path.join(dir,name),'utf8');
 const list=async(name='')=>(await readdir(path.join(dir,name))).sort();
 return {dir,run,read,list};
}

test('IO CLI · 中文路径及 BOM 输入与 API 输出逐字一致，拒绝覆盖目录、输入文件和已有内容',async t=>{
 const w=plannerExample(),data='\uFEFF'+JSON.stringify(w),source='规划 工程.json',out='新 候选';
 const {dir,run,read,list}=await setupIO(t,{[source]:data}),args=['--input',source,'--out'];
 const success=run(0,...args,out),{files}=ioArtifacts(w);
 assert.match(success.stdout,/29\/29/);assert.deepEqual(await list(out),Object.keys(files).sort());
 for(const [file,text] of Object.entries(files))assert.equal(await read(out+'/'+file),text,file);
 await writeFile(path.join(dir,out,'candidate.json'),'保留原始数据');
 run(1,...args,out);assert.equal(await read(out+'/candidate.json'),'保留原始数据');
 run(1,...args,source);assert.equal(await read(source),data);
 run(1,...args,'.');assert.deepEqual(await list(),[out,source].sort());
});

test('IO CLI · 退出码区分输入错误、冲突、缺项与回读不符，失败前不创建输出目录',async t=>{
 const w=plannerExample(),base='planning.json';
 const {run,list,read}=await setupIO(t,{[base]:JSON.stringify(w),'top.v':rtl,'noise.json':'{"fast":["ain_n"]}',
  'bad.tsv':'bad readback','broken.csv':Buffer.from([0xff,0xff])});
 assert.match(run(0,'--help').stdout,/--generate-leads/);
 run(1,'--input',base,'--input',base,'--out','dup');
 run(1,'--top','top','--input',base,'--out','missing');
 run(1,'--ports','broken.csv','--out','utf8');
 run(1,'--input',base,'--out','absent/out');run(1,'--input',base);
 assert.deepEqual(await list(),['bad.tsv','broken.csv','noise.json',base,'top.v'].sort());
 run(3,'--rtl','top.v','--top','top','--out','partial');
 const partial=JSON.parse(await read('partial/plan-report.json'));
 assert.equal(partial.after.summary.total,4);assert.ok(partial.after.summary.unknown>0);
 assert.equal((await list('partial')).includes('create-ring.il'),false);
 run(2,'--input',base,'--noise','noise.json','--out','conflict');
 const conflict=JSON.parse(await read('conflict/plan-report.json'));
 assert.ok(codes(conflict.after).has('IO_FAST_PORT'));assert.equal(conflict.nativeReady,false);
 run(2,'--input',base,'--readback','bad.tsv','--out','mismatch');
 assert.equal(JSON.parse(await read('mismatch/readback-report.json')).ok,false);
});
