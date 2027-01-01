import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync,mkdtempSync,rmSync,readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { multiExample } from '../tools/pinplan/examples.mjs';
import { normalizeProject } from '../tools/pinplan/inputs.mjs';
import { parseOAMap } from '../tools/pinplan/oa-input.mjs';
import { resolveOpenings } from '../tools/pinplan/multi.mjs';
import { assessProject } from '../tools/pinplan/checks.mjs';
import { artifacts } from '../tools/pinplan/outputs.mjs';
import { swapLandings,seedWires } from '../tools/pinplan/wire-plan.mjs';

const cwd=fileURLToPath(new URL('../tools/pinplan/',import.meta.url));
const file=name=>readFileSync(join(cwd,'examples',name),'utf8');
const sample=(fanout=false)=>multiExample(file('bridge-multi.tsv'),file('openings.csv'),fanout);
const swap=p=>swapLandings(p,'B04A','B04B');
const byWire=(rows,id)=>rows.find(r=>r.wire===id);
// Only the synthetic fixture columns tested below are comma-free.
function fixtureRows(text){
 const [head,...lines]=text.trim().split(/\r?\n/),keys=head.split(',');
 return lines.map(line=>{
  const cells=line.split(',').map(s=>s.replace(/^"(.*)"$/,'$1'));
  assert.equal(cells.length,keys.length);
  return Object.fromEntries(keys.map((key,i)=>[key,cells[i]]));
 });
}

test('两份随包多线工程可按原生快照重建，主脚、焊窗及线号不丢失',()=>{
 for(const fanout of [false,true]){
  const p=sample(fanout),saved=JSON.parse(file(fanout?'fanout32.json':'multi32.json'));
  assert.deepEqual(p,saved);assert.deepEqual(normalizeProject(saved),saved);
  assert.equal(p.oa.openings.length,10);
  assert.equal(new Set(p.oa.wires.map(w=>w.wire)).size,30);
  assert.equal(new Set(p.oa.wires.map(w=>w.pad)).size,26);
  assert.deepEqual(parseOAMap('openings',file('openings.csv')),p.oa.openings);
  if(!fanout)assert.deepEqual(parseOAMap('wires',file('wires.csv')),p.oa.wires);
 }
});

test('分接图中密集脚号留出间距，实际两线的落点保持原坐标',()=>{
 const p=sample(true),before=structuredClone(p);
 const out=artifacts(p),svg=out['bonding.svg'];
 const labelX=id=>Number(svg.match(new RegExp('<text x="([0-9.]+)"[^>]*>'+id+'</text>'))?.[1]);
 assert.ok(labelX(15)-labelX(13)>=24);
 const rows=fixtureRows(out['bonding.csv']);
 assert.equal(+byWire(rows,'B13A').leadX_um,246.25);
 assert.equal(+byWire(rows,'B13B').leadX_um,183.25);
 assert.deepEqual(p,before);
});

test('逐实例和窗号对照 dbTransformBBox 的 30 组原生参考，覆盖全部八种朝向',()=>{
 const p=sample(),native=fixtureRows(file('multi-reference.csv'));
 const rows=resolveOpenings(p);
 assert.equal(rows.length,30);assert.equal(native.length,30);
 const seen=new Set(),modes=new Set();
 for(const ref of native){
  const key=ref.instance+'/'+ref.window;
  assert.ok(!seen.has(key),key);seen.add(key);modes.add(ref.orient);
  const win=rows.find(w=>w.instance===ref.instance&&w.windowId===ref.window);
  assert.ok(win,key);assert.equal(win.code,'');assert.equal(win.orient,ref.orient);
  assert.deepEqual([win.actualX+p.oa.originX,win.actualY+p.oa.originY,win.width,win.height],
    [+ref.windowX,+ref.windowY,+ref.width,+ref.height],key);
  assert.deepEqual([win.x,win.y],[win.actualX,win.actualY],key);
  assert.deepEqual([win.offsetX,win.offsetY],[ref.windowX-ref.centerX,ref.windowY-ref.centerY],key);
 }
 assert.deepEqual([...modes].sort(),['MX','MXR90','MY','MYR90','R0','R180','R270','R90']);
});

test('B04A 和 B04B 只交换封装偏移，所有原始坐标、线号、位置锁和绑定保持原样',()=>{
 const p=sample(),before=structuredClone(p),q=swap(p);
 assert.deepEqual(p,before);
 const expected=structuredClone(before);
 byWire(expected.oa.wires,'B04A').dy=-23;
 byWire(expected.oa.wires,'B04B').dy=23;
 assert.deepEqual(q,expected);
 assert.deepEqual(swap(q),before);
 const a=assessProject(p),b=assessProject(q);
 assert.deepEqual(a.issues.map(i=>[i.code,i.wires.slice().sort(),i.pins]),[['WIRE_CROSS',['B04A','B04B'],['4']]]);
 assert.equal(a.geometry.summary.crossings,1);
 assert.equal(b.geometry.summary.complete,30);
 assert.equal(b.geometry.summary.crossings,0);assert.deepEqual(b.issues,[]);
 const ends=g=>g.wires.filter(w=>w.pin==='4').map(w=>[w.wire,w.windowId,w.x1,w.y1,w.x2,w.y2,w.crossings]);
 assert.deepEqual(ends(a.geometry),[['B04A','W1',-910,79,-1650,229.25,1],['B04B','W2',-910,125,-1650,183.25,1]]);
 assert.deepEqual(ends(b.geometry),[['B04A','W1',-910,79,-1650,183.25,0],['B04B','W2',-910,125,-1650,229.25,0]]);
});

test('20 份多线输出可回读，交叉项与逐线 CSV、焊窗中心、SVG 及报告同步',()=>{
 for(const [p,cross] of [[sample(),1],[swap(sample()),0]]){
  const f=artifacts(p),report=JSON.parse(f['report.json']);
  assert.equal(Object.keys(f).length,20);assert.equal(f['windows.csv'],undefined);
  assert.deepEqual(normalizeProject(JSON.parse(f['project.json'])),p);
  for(const key of ['wires','openings']){
   assert.deepEqual(parseOAMap(key,f[key+'.csv']),p.oa[key]);
   assert.deepEqual(report.oa[key],p.oa[key]);
  }
  assert.equal(report.bonding.start,'explicit-wire');assert.equal(report.bonding.summary.crossings,cross);
  assert.equal(report.bonding.wires.length,30);assert.equal(report.summary.errors,cross);
  const rows=fixtureRows(f['bonding.csv']),centers=fixtureRows(f['window-centers.csv']);
  assert.equal(rows.length,30);assert.equal(centers.length,30);
  assert.deepEqual(rows.filter(r=>r.issueCodes.includes('WIRE_CROSS')).map(r=>r.wire),cross?['B04A','B04B']:[]);
  for(const w of report.bonding.wires){
   const row=byWire(rows,w.wire),win=centers.find(r=>r.pad===w.pad&&r.windowId===w.windowId);
   assert.ok(win);assert.equal(row.pin,w.pin);assert.equal(row.primaryPin,w.primaryPin);
   assert.equal(row.window,w.windowId);assert.equal(row.orient,w.window.orient);
   assert.deepEqual([+row.windowX_um,+row.windowY_um,+row.leadX_um,+row.leadY_um],[w.x1,w.y1,w.x2,w.y2]);
   assert.deepEqual([+row.leadDx_um,+row.leadDy_um],[w.leadDx,w.leadDy]);
   assert.deepEqual([+win.x,+win.y],[w.x1,w.y1]);
   assert.deepEqual([+row.length2D_um,+row.angle_deg,+row.crossings],[w.length,w.angle,w.crossings]);
   assert.ok(f['bonding.svg'].includes(w.wire+' · '+w.windowId));
  }
  assert.equal(f['bonding.svg'].includes('stroke="#d94139"'),!!cross);
  assert.doesNotMatch(f['bonding.svg'],/NaN|Infinity|undefined|data-bond=/);
 }
});

test('备用地脚 15 单独标为 wire-only，不增加 VSS 的独立供电接点数',()=>{
 const p=sample(true),f=artifacts(p),report=JSON.parse(f['report.json']);
 assert.equal(Object.keys(f).length,25);assert.deepEqual(report.issues,[]);
 assert.equal(report.bonding.summary.complete,30);
 const vss=report.planning.rails.find(r=>r.net==='VSS');
 assert.equal(vss.assigned,2);assert.equal(vss.required,2);assert.deepEqual(vss.pins,['13','26']);
 const claim=byWire(report.bonding.wires,'B13A');
 assert.deepEqual([claim.pad,claim.primaryPin,claim.pin,claim.ports,claim.x2,claim.y2],['PAD_13','13','15',['VSS1'],246.25,-1650]);
 assert.ok(!p.ports.some(port=>port.pin==='15'));
 const pinout=fixtureRows(f['pinout.csv']);
 assert.equal(pinout.find(q=>q.pin==='13').status,'mapped');
 assert.equal(pinout.find(q=>q.pin==='15').status,'wire-only');
 assert.equal(pinout.filter(q=>q.status==='wire-only').length,1);
});

test('删除主脚线后，附加地脚无法冒充主脚或产生虚假投影',()=>{
 const p=sample(true);p.oa.wires=p.oa.wires.filter(r=>r.wire!=='B13B');
 const f=artifacts(p),report=JSON.parse(f['report.json']);
 const issue=report.issues.find(i=>i.code==='WIRE_PRIMARY_MISSING');
 assert.equal(issue.level,'unknown');assert.deepEqual(issue.wires,['B13A']);
 assert.ok(issue.pins.includes('13'));assert.deepEqual(issue.ports,['VSS1']);
 assert.equal(report.bonding.summary.total,29);assert.equal(report.bonding.summary.complete,28);
 const row=byWire(report.bonding.wires,'B13A');
 assert.equal(row.length,null);assert.equal(row.angle,null);
 const csv=byWire(fixtureRows(f['bonding.csv']),'B13A');
 assert.equal(csv.length2D_um,'');assert.match(csv.issueCodes,/WIRE_PRIMARY_MISSING/);
});

test('自动补线仅处理 22 个单窗 PAD，双窗选择与无效交换必须显式处理',()=>{
 const p=sample();
 assert.deepEqual(seedWires(p),[]);
 for(const pair of [['B04A','B04A'],['B04A','B13B'],['B04A','unknown']])assert.throws(()=>swapLandings(p,...pair));
 assert.throws(()=>swapLandings(sample(true),'B13A','B13B'));
 p.oa.wires=[];const rows=seedWires(p);
 assert.equal(rows.length,22);assert.equal(new Set(rows.map(r=>r.wire)).size,22);
 assert.ok(rows.every(r=>!['4','13','17','26'].includes(r.pin)&&r.window==='W1'));
 assert.equal(p.oa.wires.length,0);
 p.oa.wires=rows;
 assert.deepEqual(assessProject(p).issues.filter(i=>i.code==='WIRE_PRIMARY_MISSING').flatMap(i=>i.pins).sort(),['13','17','26','4']);
});

const cli=(...args)=>spawnSync(process.execPath,['cli.mjs',...args],{cwd,encoding:'utf8'});
const direct=['--project','examples/multi32.json'];
const split=['--project','examples/asic32.json','--oa','examples/bridge-multi.tsv',
 '--masters','examples/masters.csv','--bindings','examples/bindings.csv','--openings','examples/openings.csv',
 '--wires','examples/wires.csv','--origin-x','1000','--origin-y','1000','--tolerance','1','--use-oa-pads'];
for(const [label,args] of [['完整工程',direct],['独立快照和分表',split]]){
 test('CLI 从'+label+'交换两个落点，保存的逐线资料与同一候选逐项相同',()=>{
  const tmp=mkdtempSync(join(tmpdir(),'pinplan-multi-integration-')),out=join(tmp,'out');
  try{
   assert.equal(cli(...args).status,2);
   const child=cli(...args,'--swap-landings','B04A,B04B','--out',out);
   assert.equal(child.status,0,child.stderr);assert.match(child.stdout,/30\/30/);
   const expected=swap(sample());
   if(args===split)expected.name=JSON.parse(file('asic32.json')).name;
   const files=artifacts(expected);
   assert.deepEqual(readdirSync(out).sort(),Object.keys(files).sort());
   for(const [name,text] of Object.entries(files))assert.ok(readFileSync(join(out,name),'utf8')===text,name);
   assert.equal(cli('--project',join(out,'project.json')).status,0);
  }finally{rmSync(tmp,{recursive:true,force:true})}
 });
}
test('CLI 拒绝跨脚、重复线号、无效格式和混用单窗与多窗资料',()=>{
 for(const pair of ['B04A,B13B','B04A,B04A','B04A','B04A,B04B,B01']){
  assert.equal(cli(...direct,'--swap-landings',pair).status,1,pair);
 }
 assert.equal(cli(...split,'--windows','examples/windows.csv').status,1);
});
