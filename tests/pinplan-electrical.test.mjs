import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { prepareLevels, auditLevels, levelsExample } from '../tools/pinplan/io-levels.mjs';
import { selectionExample, trialPeer, plannerExample, domainExample, electricalExample, evaluateIO, readWorkspace } from '../tools/pinplan/io-design.mjs';
import { ioArtifacts } from '../tools/pinplan/io-output.mjs';

const root=fileURLToPath(new URL('../tools/pinplan/',import.meta.url));
const file=k=>readFileSync(join(root,'examples',k),'utf8');
const make=k=>electricalExample(file('bridge-oa.tsv'),k);
const ref=evaluateIO(make()).after;
const base=ref.project;
const port=name=>base.ports.find(t=>t.name===name);
const run=(name,spec,change={})=>auditLevels({...base,ports:[{...port(name),...change}]},
 {rows:ref.rows.filter(r=>r.port===name)},spec);
function cut(name,mode){
 const q=levelsExample(),c=ref.rows.find(r=>r.port===name).cell;
 q.corners=q.corners.filter(r=>r.id==='S85');
 q.ratings=q.ratings.filter(t=>t.cell===c&&t.corner==='S85'&&t.mode===mode);
 q.links=q.links.filter(t=>t.ports.includes(name)&&t.corner==='S85'&&t.mode===mode);
 q.links[0].ports=[name];
 return q;
}
test('从独立规划输入往返电气资料，三类表和旧工程输出彼此独立',()=>{
 const w=make(),frozen=structuredClone(w),{files,report:r}=ioArtifacts(w);
 assert.deepEqual(w,frozen);assert.ok(r.ready&&r.nativeReady);
 const e=r.electrical;
 assert.deepEqual(e.summary,{status:'ok',errors:0,unknown:0,synthetic:true});
 assert.equal(e.levels.summary.ports,20);assert.equal(e.levels.summary.checks,40);
 assert.deepEqual(['lowSlackMv','highSlackMv','sinkSlackUa','sourceSlackUa','capSlackFf'].map(k=>e.levels.summary[k]),[95,50,190,188,800]);
 assert.equal(e.rails.rows.find(t=>t.net==='VSS').peakMa,132);
 assert.equal(e.esd.summary.verified,22);
 for(const [name,count] of [['interface-margins',40],['rail-budget',3],['rail-modes',9],['esd-loops',22]]){
  assert.equal(files[name+'.csv'].trim().split('\r\n').length,count+1);
 }
 for(const name of ['create-ring.il','create-metal-test.il','pad-ring.def','io-constraints.tcl'])assert.ok(files[name],name);
 assert.deepEqual(JSON.parse(files['plan-report.json']).electrical,JSON.parse(files['electrical-audit.json']));
 const old=domainExample(file('bridge-oa.tsv'));
 const wired=readWorkspace({electrical:files['electrical.json']},old);
 assert.deepEqual(evaluateIO(wired).electrical,e);
 const plain=readWorkspace({electrical:'null'},wired);
 assert.deepEqual(plain,evaluateIO(old).input);
 assert.equal(ioArtifacts(plain).files['electrical.json'],undefined);
 assert.ok(ioArtifacts(plain).report.ready);
});
test('演练候选严格区分明确冲突、脚数不足和待核，旧提取不得误配',()=>{
 for(const [variant,errors,unknown,both] of [['faults',9,0,21],['reserve',6,0,22],['missing',0,4,10]]){
  const w=make(variant),{files,report:r}=ioArtifacts(w),e=r.electrical;
  assert.equal(r.after.summary.errors,errors);assert.equal(r.after.summary.unknown,unknown);assert.equal(e.esd.summary.verified,both);
  assert.ok(!r.ready&&!r.nativeReady);
  assert.ok(!Object.keys(files).some(s=>s.match(/\.(il|def|tcl)$|^pad-placement/)));
  assert.ok(files['electrical-audit.json']);assert.ok(files['pad-ring.svg']);
  if(variant==='faults'){
   const bad=e.levels.rows.find(t=>t.port==='dout[0]'&&t.corner==='S85');
   assert.deepEqual([bad.highSlackMv,bad.capSlackFf],[-30,-300]);
   assert.deepEqual(bad.codes,['LEVEL_HIGH','LEVEL_CAP']);
   assert.equal(r.after.rows.find(t=>t.port===bad.port).status,'error');
  }
  if(variant==='reserve')assert.deepEqual([e.rails.summary.required,e.rails.summary.missing],[12,5]);
  if(variant==='missing')assert.equal(e.levels.summary.ignored,1);
 }
 const w=make();
 w.connections.ports[0].pin='X999';
 const v=evaluateIO(w);
 assert.equal(v.nativeReady,false);assert.equal(v.electrical.esd.summary.verified,0);
 assert.ok(v.electrical.esd.rows.every(r=>!r.positivePath.length&&!r.negativePath.length));
});
test('发送与接收两种方向，五项余量各自取 −1、0、+1 的全部组合',()=>{
 const fields=['lowSlackMv','highSlackMv','sinkSlackUa','sourceSlackUa','capSlackFf'];
 const codes=['LEVEL_LOW','LEVEL_HIGH','LEVEL_SINK','LEVEL_SOURCE_CURRENT','LEVEL_CAP'];
 for(const [name,mode] of [['reset_n','input'],['dout[0]','output']]){
  const spec=cut(name,mode),pad=spec.ratings[0],link=spec.links[0];
  const [send,receive]=mode==='input'?[link,pad]:[pad,link];
  for(let i=0;i<243;i++){
   const v=fields.map((_,j)=>Math.floor(i/3**j)%3-1);
   Object.assign(receive,{vilMaxMv:send.volMaxMv+link.noiseLowMv+link.reserveMv+v[0],
    vihMinMv:send.vohMinMv-link.noiseHighMv-link.reserveMv-v[1],
    iilUa:send.iolUa-v[2],iihUa:send.iohUa-v[3],inputFf:send.maxLoadFf-link.traceFf-v[4]});
   const r=run(name,spec).rows[0];
   assert.deepEqual(fields.map(k=>r[k]),v);
   assert.deepEqual(r.codes,codes.filter((k,j)=>v[j]<0));assert.equal(r.status,v.includes(-1)?'error':'ok');
  }
 }
});
test('方向与档位、温度和资料范围必须完整，查不到时不换工况',()=>{
 const name='dout[0]',s=cut(name,'output');
 for(const [k,v] of [['driveUa',4001],['standard','OTHER'],['nominalMv',3400],['supplyMv',3299],['scope','model'],['scope','internal-pin']]){
  const q=structuredClone(s);q.ratings[0][k]=v;
  const r=run(name,q).rows[0];assert.equal(r.status,'unknown');assert.ok(r.codes.includes('LEVEL_RATING'));
 }
 for(const [k,x] of [['drive',''],['standard',''],['voltage','']])assert.equal(run(name,s,{[k]:x}).summary.status,'unknown');
 for(const [k,f] of [['corners','temperatureC'],['corners','process'],['ratings','source'],['links','source'],['links','reserveMv']]){
  const q=structuredClone(s);delete q[k][0][f];assert.equal(run(name,q).summary.status,'unknown');
 }
 const p=run(name,s,{direction:'inout'});
 assert.deepEqual(p.rows.map(r=>[r.mode,r.status]),[['input','unknown'],['output','ok']]);
 const a=cut('reset_n','input');
 a.ratings[0].cell='DIO33';Object.assign(a.ratings[0],{standard:'LVCMOS33',nominalMv:3300,supplyMv:3135});
 Object.assign(a.links[0],{ports:[name],supplyMv:3135});
 s.ratings.push(a.ratings[0]);s.links.push(a.links[0]);
 assert.equal(run(name,s,{direction:'inout'}).summary.matched,2);
});
test('资料不全时已知上界仍保留确定错误，禁止将缺项按零填补',()=>{
 const n='dout[0]',q=cut(n,'output'),l=q.links[0];delete l.reserveMv;delete l.traceFf;
 Object.assign(l,{vilMaxMv:250,vihMinMv:2750,inputFf:13000});
 const r=run(n,q).rows[0];
 assert.deepEqual([r.lowSlackMv,r.highSlackMv,r.capSlackFf],[null,null,null]);
 assert.deepEqual([r.lowUpperMv,r.highUpperMv,r.capUpperFf],[-170,-160,-1000]);
 assert.deepEqual(r.codes,['LEVEL_INCOMPLETE','LEVEL_LOW','LEVEL_HIGH','LEVEL_CAP']);
 assert.equal(r.status,'error');assert.equal(prepareLevels(base,q).rank(port(n),'DIO33'),2);
});
test('非法数值、重复条件、错误方向或不属于工程的资料不得进入选型',()=>{
 for(const change of [
  q=>q.corners.push(q.corners[0]),q=>q.ratings.push(q.ratings[0]),q=>q.links.push(q.links[0]),
  q=>q.links[0].ports.push('unknownIO'),q=>q.links[0].ports.push('irq'),q=>q.ratings[0].cell='missing',
  q=>q.ratings[0].scope='io',q=>q.links[0].mode='inout',q=>q.links[0].reserveMv=-1,
  q=>q.links[0].traceFf=0.1,q=>q.links[0].source='=A5',q=>q.ratings[0].driveUa=2000,
  q=>q.corners[0].temperatureC=600,q=>q.links[0].volMaxMv=1999,q=>q.ratings[0].typo=1
 ]){
  const q=cut('reset_n','input');change(q);assert.throws(()=>prepareLevels(base,q));
 }
});
function alternatives(wide=false){
 const w=plannerExample();if(!wide)Object.assign(w.modules.find(t=>t.name==='TX'),{x:900,y:900});
 w.project=evaluateIO(w).after.project;
 const levels=levelsExample(),base=w.project.asic.cells.find(c=>c.cell==='DIO33'),m=w.masters.find(c=>c.cell==='DIO33');
 for(const [cell,width,depth] of (wide?[['DIO33B',195,80],['DIO33C',105,155]]:[['DIO33B',155,155]])){
  w.project.asic.cells.push({...base,cell,width,depth});w.masters.push({...m,cell,master:cell});
  levels.ratings.push(...levels.ratings.filter(t=>t.cell===base.cell).map(t=>({...t,cell})));
 }
 levels.ratings.find(t=>t.cell==='DIO33'&&t.corner==='S85').vohMinMv=2500;
 w.electrical={schema:'pinplan-electrical/1',levels};return w;
}
test('电气条件改善允许更长的内部距离，面积优先失败时按沿边宽度重试，尊重指定和锁定',()=>{
 for(const wide of [false,true]){
  const w=alternatives(wide),original=structuredClone(w),v=evaluateIO(w);
  assert.deepEqual(w,original);assert.equal(v.electrical.levels.summary.errors,0);
  assert.ok(v.after.rows.filter(r=>r.port.startsWith('dout')).every(r=>r.cell===(wide?'DIO33C':'DIO33B')));
  assert.equal(v.ready,false);assert.equal(v.nativeReady,false);
  if(wide)assert.ok(v.after.notes.some(n=>n.includes('较窄单元')));
  else assert.ok(v.after.summary.weightedDistance>v.before.summary.weightedDistance);
  const target=w.project.ports.find(t=>t.name==='dout[0]');
  target.locked=true;w.links.find(t=>t.port==='dout[1]').cell='DIO33';
  const after=evaluateIO(w).after;
  assert.ok(after.rows.filter(t=>['dout[0]','dout[1]'].includes(t.port)).every(t=>t.cell==='DIO33'));
 }
});
test('改选演练区分四个超限输出与四个已达标输出，保持脚位和其他组',()=>{
 const w=selectionExample(),v=evaluateIO(w),s=v.electrical.selection;
 assert.ok(v.ready&&v.nativeReady);assert.equal(s.summary.newBindings,0);
 assert.equal(s.summary.corrected,4);assert.equal(s.summary.reselected,4);assert.equal(s.summary.regressed,0);
 const changed=s.rows.filter(t=>t.beforeCell!==t.cell);
 assert.equal(changed.length,8);assert.ok(changed.every(t=>/^dout\[[0-3]\]$/.test(t.port)&&t.cell==='DIO33_PLUS'&&t.beforePin===t.pin));
 for(const r of changed.filter(t=>t.corner==='S85')){
  assert.deepEqual([r.beforeHighSlackMv,r.highSlackMv,r.beforeCapSlackFf,r.capSlackFf],[-50,50,-200,1300]);
 }
 assert.deepEqual(evaluateIO(readWorkspace({input:file('electrical-selection.json')})).electrical.selection,s);
 const f=ioArtifacts(w).files;assert.equal(f['pad-choice.csv'].trim().split('\r\n').length,41);
 const fresh=evaluateIO(make()).electrical.selection.summary;
 assert.deepEqual([fresh.reselected,fresh.corrected,fresh.newBindings],[0,0,20]);
});
test('对端试算隔离单端口及工况，未声明新来源时不得复用旧证据',()=>{
 const w=selectionExample(),backup=structuredClone(w),p={port:'dout[2]',mode:'output',corner:'S85'};
 const a=trialPeer(w,p,{inputFf:9600}),b=trialPeer(w,p,{inputFf:9600,source:'PP_DEMO 合成接收规格'}),c=trialPeer(w,p,{inputFf:13300,source:'PP_DEMO 合成接收规格'});
 const find=r=>r.electrical.levels.rows.find(t=>t.port===p.port&&t.corner===p.corner);
 assert.deepEqual(backup,w);assert.equal(a.nativeReady,false);assert.equal(find(a).peer,null);assert.ok(find(a).codes.includes('LEVEL_SOURCE'));
 assert.equal(find(b).capSlackFf,1200);assert.equal(b.nativeReady,true);// Both cells fail at 15500 fF. The original DIO33 is retained at equal rank.
 assert.equal(find(c).cell,'DIO33');assert.equal(find(c).capSlackFf,11500-13300-2200);assert.equal(c.nativeReady,false);
 const others=v=>v.electrical.levels.rows.filter(t=>t.port!==p.port||t.corner!==p.corner);
 assert.deepEqual(others(b),others(evaluateIO(w)));
 assert.throws(()=>trialPeer(w,p,{driveUa:12}));assert.throws(()=>trialPeer(w,p,{inputFf:-1}));
 assert.throws(()=>trialPeer(w,{...p,corner:'no'},{traceFf:1}));
});
test('CLI 完整工程与分表输入的退出码、输出目录保护与接口故障',()=>{
 const dir=mkdtempSync(join(tmpdir(),'pinplan-elec-'));
 try{
  const cli=(parts,out)=>spawnSync(process.execPath,['io-cli.mjs',...parts,'--out',join(dir,out)],{cwd:root,encoding:'utf8'});
  for(const [name,status] of [['electrical',0],['electrical-missing',3],['electrical-faults',2]]){
   const parts=['--input','examples/'+name+'.json'],r=cli(parts,name);
   assert.equal(r.status,status,r.stderr);assert.ok(existsSync(join(dir,name,'interface-margins.csv')));
   assert.equal(existsSync(join(dir,name,'create-ring.il')),status===0);
  }
  const input=['--input','examples/electrical.json','--electrical','examples/electrical-rules.json'];
  assert.equal(cli(input,'split').status,0);assert.equal(cli(input,'split').status,1);
 }finally{rmSync(dir,{recursive:true,force:true})}
});
