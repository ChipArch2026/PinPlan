import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync,mkdtempSync,rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { oaExample,bondExample } from '../tools/pinplan/examples.mjs';
import { normalizeProject } from '../tools/pinplan/inputs.mjs';
import { parseOASnapshot,parseOAMap } from '../tools/pinplan/oa-input.mjs';
import { planOAPads,attachOA } from '../tools/pinplan/oa-plan.mjs';
import { assessProject } from '../tools/pinplan/checks.mjs';
import { artifacts } from '../tools/pinplan/outputs.mjs';

const cwd=fileURLToPath(new URL('../tools/pinplan/',import.meta.url));
const file=s=>readFileSync(join(cwd,s),'utf8');
const sample=()=>oaExample(file('examples/bridge-oa.tsv'));
test('OA 快照使用原生库 PP_DEMO 的 52 个端口记录和 26 个有外端网的实例',()=>{
 const p=sample(),a=assessProject(p);
 assert.equal(p.oa.terms.length,52);
 assert.equal(p.oa.instances.length,26);
 assert.ok(p.oa.instances.every(i=>i.links.length===1&&i.links[0].terminal==='PAD'));
 assert.equal(a.oaAudit.rows.filter(r=>r.status==='consistent').length,24);
 assert.deepEqual(a.oaAudit.rows.filter(r=>r.status==='error').map(r=>[r.port,r.dy]),[['test_en',204],['irq',-204]]);
 assert.equal(a.geometry.summary.crossings,1);
});
test('OA 独立检查单元外框与计划沿边尺寸，不把有差异的实例直接当作可信位置',()=>{
 const p=sample();p.oa.instances.find(i=>i.name==='X_PAD_2').x2+=5;
 assert.ok(assessProject(p).issues.some(i=>i.code==='OA_EXTENT'&&i.instance==='X_PAD_2'));
 assert.ok(planOAPads(p).blocked.some(r=>r.port==='test_en'));
});
test('OA 同顶层刷新保留映射，跨顶层禁用遗留映射与容差',()=>{
 const p=sample(),o=parseOASnapshot(file('examples/bridge-oa.tsv'));
 assert.deepEqual(attachOA(p,o),p);
 const next=attachOA(p,{...o,cell:'OtherTop'});
 assert.equal(next.oa.tolerance,null);assert.equal(next.oa.originX,null);assert.equal(next.oa.originY,null);
 assert.deepEqual(next.oa.bindings,[]);assert.deepEqual(next.oa.masters,[]);
 assert.equal(planOAPads(next).changes.length,0);
});
test('候选导出 17 个文件，重读原始与规范化文本同义，保留实例精度与方向',()=>{
 const proposal=planOAPads(sample()),p=proposal.project,f=artifacts(p);
 assert.equal(Object.keys(f).length,17);
 assert.equal(proposal.changes.filter(r=>r.moved).length,2);
 assert.equal(proposal.changes.filter(r=>!r.moved).length,19);
 assert.equal(JSON.parse(f['report.json']).issues.length,0);
 assert.deepEqual(normalizeProject(JSON.parse(f['project.json'])),p);
 assert.deepEqual(parseOASnapshot(f['oa-snapshot.tsv']),parseOASnapshot(file('examples/bridge-oa.tsv')));
 for(const k of ['bindings','masters'])assert.deepEqual(parseOAMap(k,f[k+'.csv']),p.oa[k]);
 assert.ok(!f['draft.xdc']);assert.match(f['oa-compare.svg'],/^<svg/);
 assert.equal(f['oa-compare.csv'].trim().split('\n').length,27);
 assert.equal(f['oa-ports.csv'].trim().split('\n').length,53);
 assert.equal(f['oa-inventory.csv'].trim().split('\n').length,8);
});
test('未导入 OA 的工程保持原有十个离线输出',()=>{
 const f=artifacts(bondExample());assert.equal(Object.keys(f).length,10);assert.ok(!f['oa-compare.svg']);
});
test('CLI 支持从旧工程叠加三份独立资料，保留原工程，输出可重新加载',()=>{
 const tmp=mkdtempSync(join(tmpdir(),'pinplan-04-')),out=join(tmp,'out');
 const run=(...a)=>spawnSync(process.execPath,['cli.mjs','--project','examples/asic32.json',...a],{cwd,encoding:'utf8'});
 const args=['--oa','examples/bridge-oa.tsv','--masters','examples/masters.csv','--bindings','examples/bindings.csv','--origin-x','1000','--origin-y','1000','--tolerance','1'];
 try{
  assert.equal(run('--use-oa-pads').status,1);assert.equal(run(...args).status,2);
  const c=run(...args,'--use-oa-pads','--out',out);assert.equal(c.status,0,c.stderr);
  const after=JSON.parse(readFileSync(join(out,'project.json'),'utf8'));
  assert.equal(assessProject(after).issues.length,0);
  assert.deepEqual(after.asic.pads,planOAPads(sample()).project.asic.pads);
  assert.equal(run(...args,'--out',out).status,1);
  assert.equal(run('--oa','examples/ports.csv').status,1);
 }finally{rmSync(tmp,{recursive:true,force:true})}
});
test('交付的 SKILL 在只读模式打开视图，不调用建库、绘图、保存、执行命令或退出进程的函数',()=>{
 // 整行注释中包含供用户在 CIW 手动执行的 load 示例。
 const src=file('virtuoso/pinplan.il').replace(/^[ \t]*;[^\n]*/gm,'');
 assert.match(src,/dbOpenCellViewByType\(lib cell view "" "r"\)/);
 assert.match(src,/modifiedButNotSaved/);
 assert.match(src,/isFile\(path\)/);
 assert.doesNotMatch(src,/\b(?:dbSave\w*|dbCreate\w*|dbDelete\w*|dbPurge\w*|ddCreate\w*|system|ipcBeginProcess|exit|geOpen|load)\s*\(/);
});
