import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync,mkdtempSync,rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { windowExample,oaExample } from '../tools/pinplan/examples.mjs';
import { normalizeProject } from '../tools/pinplan/inputs.mjs';
import { artifacts } from '../tools/pinplan/outputs.mjs';
import { assessProject } from '../tools/pinplan/checks.mjs';
import { planOAPads } from '../tools/pinplan/oa-plan.mjs';
import { parseOAMap } from '../tools/pinplan/oa-input.mjs';

const cwd=fileURLToPath(new URL('../tools/pinplan/',import.meta.url));
const file=name=>readFileSync(join(cwd,'examples',name),'utf8');
const sample=()=>windowExample(file('bridge-window.tsv'),file('windows.csv'));
const applied=()=>planOAPads(sample()).project;
test('26 个实例的 OA 焊窗中心与宽高逐一对照原生 dbTransformBBox',()=>{
 const p=sample(),{geometry}=assessProject(p);
 assert.deepEqual(JSON.parse(file('window32.json')),p);
 const refs=file('window-reference.csv').trim().split(/\r?\n/).slice(1);
 assert.equal(refs.length,26);
 const seen=new Set(),modes=new Set();
 for(const line of refs){
  const [inst,orient,x,y,wx,wy,width,height]=line.split(',');
  assert.ok(!seen.has(inst));seen.add(inst);modes.add(orient);
  const win=geometry.wires.find(w=>w.window?.instance===inst).window;
  assert.equal(win.code,'');assert.equal(win.orient,orient);
  assert.deepEqual([win.actualX+p.oa.originX,win.actualY+p.oa.originY,win.width,win.height],[+wx,+wy,+width,+height]);
  assert.deepEqual([win.offsetX,win.offsetY],[wx-x,wy-y]);
 }
 assert.equal(modes.size,8);
});
test('生成候选只移动外框占位，焊窗随动一次，快照和焊窗定义保持原样',()=>{
 const p=sample(),q=applied();
 const before=assessProject(p),after=assessProject(q);
 const w=b=>b.geometry.wires.find(r=>r.pin==='2');
 assert.equal(before.geometry.summary.crossings,1);assert.equal(after.geometry.summary.crossings,0);
 assert.deepEqual([w(before).x1,w(before).y1,w(after).x1,w(after).y1],[-911,313,-911,517]);
 assert.deepEqual(q.oa,p.oa);assert.deepEqual(q.asic.leads,p.asic.leads);
 assert.equal(q.asic.pads.find(r=>r.pad==='PAD_2').x,-890);
 assert.deepEqual(after.issues,[]);assert.equal(planOAPads(q).changes.length,0);
});
test('相同位置与 44 度示范限值下，按焊窗复算检出六处外框估算未报的投影偏角',()=>{
 const p=applied();p.asic.maxAngle=44;
 const a=assessProject(p);
 assert.deepEqual(a.issues.filter(i=>i.code==='WIRE_ANGLE').flatMap(i=>i.pins).map(Number).sort((a,b)=>a-b),[1,8,9,17,24,25]);
 delete p.oa.windows;
 assert.equal(assessProject(p).issues.length,0);
});
test('未识别 DIO18 焊窗时 11 根线待核，不输出虚假坐标或投影',()=>{
 const p=applied();p.oa.windows=p.oa.windows.filter(r=>r.cell!=='DIO18');
 const f=artifacts(p),report=JSON.parse(f['report.json']);
 assert.equal(report.summary.unknowns,11);assert.equal(report.bonding.summary.complete,15);
 assert.ok(report.bonding.wires.filter(r=>r.window.cell==='DIO18').every(r=>r.length===null&&r.x1===null&&r.angle===null&&r.window.code==='WINDOW_MISSING'));
 assert.equal(f['bonding.svg'].match(/焊窗\s*待核对/g)?.length,11);
 assert.equal(f['window-centers.csv'].match(/WINDOW_MISSING/g).length,11);
 assert.doesNotMatch(f['bonding.svg'],/NaN|undefined|Infinity/);
});
test('焊窗模式导出 19 份文件，保留 PAD 与线起点的独立坐标，表与工程可回读',()=>{
 const p=applied(),f=artifacts(p);assert.equal(Object.keys(f).length,19);
 assert.deepEqual(normalizeProject(JSON.parse(f['project.json'])),p);
 assert.deepEqual(parseOAMap('windows',f['windows.csv']),p.oa.windows);
 const [header,,row]=f['bonding.csv'].split('\r\n').map(x=>x.split(','));
 for(const [k,v] of Object.entries({padX_um:-890,padY_um:510,windowX_um:-911,windowY_um:517}))assert.equal(+row[header.indexOf(k)],v);
 assert.equal(row[header.indexOf('windowStatus')],'"OK"');
 const angle=assessProject(p).geometry.wires.find(r=>r.pin==='2').angle;
 assert.equal(+row[header.indexOf('angle_deg')],Number(angle.toFixed(12)));
 assert.equal(JSON.parse(f['report.json']).bonding.wires.find(r=>r.pin==='2').angle,+row[header.indexOf('angle_deg')]);
 assert.match(f['bonding.svg'],/计划焊窗中心/);
 assert.equal(JSON.parse(f['report.json']).bonding.start,'window-center');
 assert.equal(f['window-centers.csv'].trim().split(/\r?\n/).length,27);
 const old=artifacts(oaExample(file('bridge-oa.tsv')));
 assert.equal(Object.keys(old).length,17);assert.ok(!old['windows.csv']);
 assert.equal(JSON.parse(old['report.json']).bonding.start,'pad-center-estimate');
});
test('CLI 从旧 ASIC 工程重建带窗计划，拒绝无快照与错误表头',()=>{
 const tmp=mkdtempSync(join(tmpdir(),'pinplan-win-')),out=join(tmp,'out');
 const run=(...argv)=>spawnSync(process.execPath,['cli.mjs','--project','examples/asic32.json',...argv],{cwd,encoding:'utf8'});
 const args=['--oa','examples/bridge-window.tsv','--masters','examples/masters.csv','--bindings','examples/bindings.csv','--origin-x','1000','--origin-y','1000','--tolerance','1'];
 try{
  assert.equal(run('--windows','examples/windows.csv').status,1);
  assert.equal(run(...args,'--windows','examples/pads.csv').status,1);
  const result=run(...args,'--windows','examples/windows.csv','--use-oa-pads','--out',out);
  assert.equal(result.status,0,result.stderr);assert.match(result.stdout,/可定位 26\/26/);
  const read=JSON.parse(readFileSync(join(out,'project.json'),'utf8'));
  assert.deepEqual(read.oa,applied().oa);assert.deepEqual(read.asic,applied().asic);
 }finally{rmSync(tmp,{recursive:true,force:true})}
});
