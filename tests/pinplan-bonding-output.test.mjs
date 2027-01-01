import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { normalizeProject } from '../tools/pinplan/inputs.mjs';
import { bondExample, example } from '../tools/pinplan/examples.mjs';
import { artifacts, xdcDraft } from '../tools/pinplan/outputs.mjs';
import { parseAsicCSV } from '../tools/pinplan/asic.mjs';
import { readPadLEF } from '../tools/pinplan/lef.mjs';
import { planRing } from '../tools/pinplan/ring.mjs';
import { assessProject, padMatcher, suggest } from '../tools/pinplan/checks.mjs';

const root=new URL('../tools/pinplan/',import.meta.url);
const fixture=async name=>readFile(new URL('examples/'+name,root),'utf8');
const ordered=()=>planRing(bondExample(),{reorder:true}).project;
const run=(...args)=>spawnSync(process.execPath,['cli.mjs',...args],{cwd:fileURLToPath(root),encoding:'utf8'});

test('入门工程的 CSV、JSON 和界面样例相同，源封装与原版本一致',async()=>{
 const p=bondExample();
 assert.deepEqual(normalizeProject(JSON.parse(await fixture('asic32.json'))),p);
 assert.deepEqual(p.pins,example(1).pins);assert.deepEqual(p.ports,example(1).ports);
 for(const key of ['cells','pads','leads'])assert.deepEqual(parseAsicCSV(key,await fixture(key+'.csv')),p.asic[key]);
});
test('交叉项与键合表、脚号、SVG 标记同步，报告保留规则和长度单位',()=>{
 const files=artifacts(bondExample()),report=JSON.parse(files['report.json']);
 assert.equal(report.issues.length,1);assert.equal(report.issues[0].code,'WIRE_CROSS');
 assert.equal(report.bonding.summary.crossings,1);
 assert.equal(report.bonding.rules.maxAngle,47);assert.match(report.bonding.units,/µm/);
 assert.equal(report.bonding.wires.filter(w=>w.crossings===1).length,2);
 assert.equal(files['bonding.csv'].split('\n').filter(l=>l.includes('WIRE_CROSS')).length,2);
 assert.match(files['bonding.svg'],/stroke="#d94139"/);
 assert.doesNotMatch(files['bonding.svg'],/data-bond=|onload=|href=/i);
});
test('重排后保留资料来源，脚号与端口不变，两个关键边界可独立计算',()=>{
 const files=artifacts(ordered()),report=JSON.parse(files['report.json']);
 assert.deepEqual(report.issues,[]);
 const {wires,summary}=report.bonding;
 const worst=Math.sqrt(760**2+729.75**2);
 assert.ok(Math.abs(summary.longest-worst)<1e-8);
 assert.ok(Math.abs(summary.maxAngle-Math.atan(729.75/760)*180/Math.PI)<1e-8);
 assert.equal(summary.complete,26);assert.equal(wires.length,26);
 assert.deepEqual(wires.find(w=>w.pin==='2').ports,['test_en']);
 assert.deepEqual(wires.find(w=>w.pin==='3').ports,['irq']);
 assert.equal(wires.find(w=>w.pin==='2').y1,510);
 assert.match(files['bonding.svg'],/示例 \+ 候选/);assert.doesNotMatch(files['bonding.svg'],/stroke="#d94139"/);
 assert.deepEqual(artifacts(JSON.parse(files['project.json'])),files);
});
test('ASIC 工程单独交付十份文件，未附加 ASIC 的数字旧工程仍导出 XDC',()=>{
 const p=ordered();assert.equal(Object.keys(artifacts(p)).length,10);
 assert.equal(artifacts(p)['draft.xdc'],undefined);assert.ok(xdcDraft(p).reason);
 delete p.asic;assert.equal(artifacts(p)['bonding.svg'],undefined);
 assert.ok(artifacts(p)['draft.xdc'].includes('PACKAGE_PIN'));
});
test('自动分配和筛选均核对封装脚后实际引用的库单元，不能落在地单元或空引用上',()=>{
 const p=ordered(),port=p.ports[0],pin=p.pins[0],pad=p.asic.pads[0];
 port.pin='';
 for(const wrong of ['GND0','BAD','']){
  pad.cell=wrong;
  assert.equal(padMatcher(p)(port,pin),false);
  assert.equal(suggest(p).ports[0].pin,'');
 }
 pad.cell='DIO18';
 assert.equal(padMatcher(p)(port,pin),true);
 assert.equal(suggest(p).ports[0].pin,'1');
});
test('交叉明细放不下时每个受影响的管脚都能在图和表追溯',()=>{
 const io={kind:'io',direction:'inout',voltage:'1.8',standards:'LVCMOS18',maxDrive:'8'};
 const p={name:'stress',ports:[],pins:[],asic:{dieWidth:4800,dieHeight:200,packageWidth:5200,packageHeight:500,
  minPitch:0,minGap:0,maxAngle:90,maxLength:4800,cells:[{cell:'IO',...io,width:0.5,depth:5}],pads:[],leads:[]}};
 for(let i=0;i<102;i++){
  const pin=String(i+1),pad='P'+pin,x=i-51;
  p.pins.push({pin,pad,bank:'0',...io});p.ports.push({pin,name:'s'+i,kind:'io',direction:'input',standard:'LVCMOS18',voltage:'1.8'});
  p.asic.pads.push({pad,side:'N',cell:'IO',x,y:80});p.asic.leads.push({pin,x:-x,y:200});
 }
 const files=artifacts(p),report=JSON.parse(files['report.json']);
 assert.equal(report.bonding.summary.crossings,5151);
 assert.equal(report.summary.errors,5151);
 assert.ok(report.bonding.summary.omitted>0);
 assert.equal(files['bonding.csv'].split('\n').filter(l=>l.includes('WIRE_CROSS')).length,102);
 assert.doesNotMatch(files['bonding.svg'],/stroke="#128975"/);
 assert.equal(files['pinout.csv'].split('\n').filter(l=>l.includes('"error"')).length,102);
});
test('名称中的 XML 特殊字符安全显示，未知量不生成假数据或 SVG 非数',()=>{
 const p=ordered(),custom='P<in>&"1';
 p.name='chip </title><script>1</script>';
 p.pins[0].pad=custom;p.asic.pads[0].pad=custom;p.asic.leads[0].x=null;
 const files=artifacts(p),svg=files['bonding.svg'],report=JSON.parse(files['report.json']);
 assert.doesNotMatch(svg,/<script>|NaN|Infinity|<in>/);
 assert.match(svg,/P&lt;in&gt;&amp;&quot;1/);assert.match(svg,/&lt;script&gt;/);
 assert.equal(report.bonding.summary.complete,25);assert.equal(report.bonding.wires.find(r=>r.pin==='1').length,null);
 assert.ok(report.issues.some(i=>i.code==='LEAD_POSITION'));
});
test('合成 LEF 仅合并外围 PAD 尺寸，跳过 spacer，不改变电压和方向',async()=>{
 const initial=bondExample().asic.cells;
 const merged=readPadLEF(await fixture('io-demo.lef'),initial);
 assert.equal(merged.cells.length,initial.length);
 assert.deepEqual(merged.cells[0],{...initial[0],width:98,depth:140});
 assert.match(merged.notes.join(' '),/更新同名 3/);
});
test('从空几何生成四边候选时，六个模拟和供电单元的缺口独立保留',()=>{
 const p=bondExample();p.asic.pads=[];p.asic.leads=[];
 const result=planRing(p,{generateLeads:true}).project;
 const {issues,geometry}=assessProject(result);
 assert.equal(geometry.summary.complete,26);
 assert.ok(result.asic.pads.every(x=>x.source==='candidate'));
 assert.equal(issues.filter(i=>i.code==='CELL_MISSING').length,6);
 assert.equal(issues.filter(i=>i.code==='PAD_SIZE').length,6);
});
test('CLI 默认只查当前方案，显式重排才产生候选，错用选项须报错',()=>{
 const opts=['--project','examples/asic32.json'];
 const base=run(...opts);assert.equal(base.status,2);assert.match(base.stdout,/WIRE_CROSS/);
 const missing=run(...opts,'--reorder');assert.equal(missing.status,1);
 const good=run(...opts,'--plan-ring','--reorder','--cells','examples/cells.csv','--pads','examples/pads.csv','--leads','examples/leads.csv','--lef','examples/io-demo.lef');
 assert.equal(good.status,0,good.stderr);assert.match(good.stdout,/完整投影 26\/26 · 交叉或接触 0/);
 assert.match(good.stdout,/更新同名 3/);
});
