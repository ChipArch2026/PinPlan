import test from 'node:test';
import assert from 'node:assert/strict';
import { planRing } from '../tools/pinplan/ring.mjs';
import { bondExample } from '../tools/pinplan/examples.mjs';
import { normalizeProject } from '../tools/pinplan/inputs.mjs';
import { inspectBonds } from '../tools/pinplan/bondcheck.mjs';

const io=(extra={})=>({kind:'io',direction:'inout',voltage:'1.8',standards:'LVCMOS18',maxDrive:'8',...extra});
const cell=(extra={})=>io({cell:'D18',width:100,depth:160,...extra});
const anchor=(n,x,y,extra={})=>({pad:'P'+n,cell:'D18',x,y,side:'W',locked:false,source:'imported',...extra});
function fixture(ids=[1,2,3],n=8){
  return normalizeProject({
    name:'synthetic',
    pins:Array.from({length:n},(_,i)=>io({pin:String(i+1),pad:'P'+(i+1),bank:'0'})),
    ports:ids.map(i=>({pin:String(i),name:'sig'+i,kind:'io',direction:'output',standard:'LVCMOS18',voltage:'1.8',drive:'4'})),
    asic:{dieWidth:2000,dieHeight:2000,inset:110,packageWidth:4000,packageHeight:4000,leadInset:350,
      minPitch:150,minGap:24,maxLength:1160,maxAngle:47,isolation:300,cells:[cell()],pads:[],leads:[]}
  });
}
const generated=p=>planRing(p,{generateLeads:true});
const reorder=p=>planRing(p,{reorder:true,generateLeads:true});
const row=(p,id)=>p.asic.pads.find(r=>r.pad===id);
const all=n=>Array.from({length:n},(_,i)=>i+1);

test('独立 32 脚样例仅重排倒置的两个 PAD，并由独立几何检查复核',()=>{
  const base=bondExample(), snapshot=structuredClone(base);
  assert.equal(inspectBonds(base).summary.crossings,1);
  assert.deepEqual(planRing(base).project,base);
  const {project}=planRing(base,{reorder:true});
  assert.deepEqual(base,snapshot);
  assert.deepEqual(project.ports,base.ports);assert.deepEqual(project.pins,base.pins);
  assert.deepEqual(project.asic.leads,base.asic.leads);
  assert.deepEqual(project.asic.pads.filter(r=>r.source==='candidate').map(r=>r.pad).sort(),['PAD_2','PAD_3']);
  assert.deepEqual(inspectBonds(project).issues,[]);
  assert.equal(inspectBonds(project).summary.crossings,0);
  assert.deepEqual(planRing(project,{reorder:true}).project,project);
});
test('无 ASIC 或内缩尺寸不足时不改原工程',()=>{
  const a=fixture();
  for(const inset of [null,1000,1200,-1]) {
    a.asic.inset=inset;
    assert.deepEqual(generated(a).project,a);
  }
  delete a.asic;
  const {project,notes}=generated(a);
  assert.deepEqual(project,a);assert.notEqual(project,a);assert.ok(notes.length);
});
test('未明确允许推排时不生成引线或 PAD',()=>{
  const base=fixture();
  const x=planRing(base);
  assert.deepEqual(x.project,base);assert.match(x.notes.join(' '),/落点/);
});
test('完整 QFN 顶视方向、四边顺序、中心内缩和候选来源',()=>{
  const p=fixture(all(8));
  const {project}=generated(p);
  assert.deepEqual(project.asic.leads.map(l=>[l.x,l.y]),[
    [-1650,825],[-1650,-825],[-825,-1650],[825,-1650],
    [1650,-825],[1650,825],[825,1650],[-825,1650]
  ]);
  assert.equal(project.asic.pads.length,8);
  assert.deepEqual(project.pins.map(i=>row(project,i.pad).side),[...'WWSSEENN']);
  for (const r of project.asic.pads) {
    assert.equal(r.source,'candidate');assert.equal(r.cell,'D18');
    assert.equal(Math.max(Math.abs(r.x),Math.abs(r.y)),890);
  }
  assert.deepEqual(inspectBonds(project).issues,[]);
  assert.deepEqual(normalizeProject(project),project);
});
test('只规划被引用的管脚，按编号而非输入行号选边',()=>{
  const p=fixture([1,4,8]);p.pins.reverse();
  const {project}=generated(p);
  assert.deepEqual(project.asic.leads.map(l=>l.pin),['1','4','8']);
  assert.equal(row(project,'P1').side,'W');
  assert.equal(row(project,'P4').side,'S');
  assert.equal(row(project,'P8').side,'N');
});
test('拒绝从 BGA、跳号、前导零或不能四等分的脚号猜测内引线',()=>{
  for(const bad of ['A1','9','01']) {
    const p=fixture();p.pins[7].pin=bad;
    assert.deepEqual(generated(p).project,p);
  }
  assert.deepEqual(generated(fixture([1],7)).project,fixture([1],7));
});
test('缺少引线内缩值或落点只能位于裸片内时不生成',()=>{
  const p=fixture();
  for(const x of [null,1000,2200]) {
    p.asic.leadInset=x;
    assert.deepEqual(generated(p).project,p);
  }
});
test('BGA 仍可以使用独立提供的内引线坐标，拒绝角部歧义',()=>{
  const p=fixture([1,2,3]);
  p.ports[0].pin=p.pins[0].pin='B3';
  const leads=[{pin:'B3',x:-120,y:1500,source:'imported'},{pin:'2',x:-1600,y:1600,source:'imported'},
    {pin:'3',x:10,y:15,source:'imported'}];
  p.asic.leads=leads;
  const {project}=generated(p);
  assert.deepEqual(project.asic.leads,leads);
  assert.equal(project.asic.pads.length,1);assert.equal(row(project,'P1').side,'N');
});
test('生成其余引线时不覆盖已导入的点或部分填写的记录',()=>{
  const p=fixture([1,2,3]);p.asic.leads=[
    {pin:'1',x:-1700,y:830,source:'imported'},{pin:'2',x:1380,y:null,source:'manual'}
  ];
  const {project}=generated(p);
  assert.deepEqual(project.asic.leads.slice(0,2),p.asic.leads);
  assert.equal(project.asic.leads.length,3);assert.equal(row(project,'P2'),undefined);
});
test('物理锁定行、逻辑锁定端口及无名的锁定端口不能被偷偷修改',()=>{
  const p=fixture([1,2,3,4]);
  p.asic.pads=[anchor(1,-890,420,{locked:true}),anchor(2,-890,-460)];
  p.ports[1].locked=p.ports[2].locked=p.ports[3].locked=true;
  p.pins[2].pad='';
  const {project}=reorder(p);
  assert.deepEqual(project.ports,p.ports);assert.deepEqual(project.pins,p.pins);
  assert.deepEqual(project.asic.pads.slice(0,2),p.asic.pads);
  assert.equal(project.asic.pads.length,3);
  assert.ok(row(project,'P4'));
});
test('空坐标但已物理锁定的 PAD 不自动补齐，已有部分坐标保留',()=>{
  const p=fixture([1,2]);
  p.asic.pads=[anchor(1,null,null,{locked:true}),anchor(2,-888,null)];
  assert.deepEqual(generated(p).project.asic.pads,p.asic.pads);
});
test('无名 PAD 避开已有脚号与孤立 PAD 名，保留其余记录',()=>{
  const p=fixture([1]);p.pins[0].pad='';p.pins[5].pad='PAD_1';
  p.asic.pads=[anchor('orphan',890,440,{side:'E',pad:'PAD_1_1'})];
  const {project,notes}=generated(p);
  assert.equal(project.pins[0].pad,'PAD_1_2');assert.match(notes.join(' '),/PAD_1_2/);
  assert.ok(row(project,'PAD_1_2'));assert.deepEqual(project.asic.pads[0],p.asic.pads[0]);
});
test('有冲突或保留的管脚不补 PAD 名',()=>{
  const p=fixture([1,2,3,4]);
  p.pins[0].kind='reserved';p.pins[3].pad='P3';p.ports[3].pin='2';
  const {project}=generated(p);
  assert.equal(project.asic.pads.length,0);
});
test('IO 单元只在名称唯一且电气能力可核实时自动匹配',()=>{
  const p=fixture([1]);
  p.asic.cells.push(cell({cell:'weak',maxDrive:'2'}),cell({cell:'inputOnly',direction:'input'}),
    cell({cell:'wrongV',voltage:'3.3'}),cell({cell:'wrongStd',standards:'LVCMOS33'}));
  assert.equal(row(generated(p).project,'P1').cell,'D18');
  p.asic.cells.push(cell({cell:'other'}));
  assert.equal(row(generated(p).project,'P1').cell,'');
  p.asic.cells.pop();p.ports[0].standard='';
  assert.equal(row(generated(p).project,'P1').cell,'');
});
test('模拟、电源和地均不根据唯一单元猜测电源域',()=>{
  for (const kind of ['analog','power','ground']) {
    const p=fixture([1]);
    p.asic.cells[0].kind=p.ports[0].kind=p.pins[0].kind=kind;
    assert.equal(row(generated(p).project,'P1').cell,'');
  }
});
test('已导入的坐标仅补唯一电气匹配单元，不更换坐标来源或锁定单元',()=>{
  const p=fixture([1,2,3]);
  p.asic.pads=[anchor(1,-890,456,{cell:''}),anchor(2,-890,-456,{cell:'',locked:true}),
    anchor(3,-460,-890,{cell:'',side:'S'})];
  p.ports[2].locked=true;
  const {project,notes}=planRing(p);
  assert.deepEqual(row(project,'P1'),{...row(p,'P1'),cell:'D18'});
  assert.deepEqual(row(project,'P2'),row(p,'P2'));
  assert.deepEqual(row(project,'P3'),row(p,'P3'));
  assert.match(notes.join(' '),/P1 → D18/);
});
test('输入端口误填驱动时不自动选择单元',()=>{
  const p=fixture([1]);
  p.ports[0].direction='input';
  assert.equal(row(generated(p).project,'P1').cell,'');
});
test('落点顺序优先于原 PAD 表序，补空时避开固定点',()=>{
  const p=fixture([1,2,3],12);
  p.asic.pads=[anchor(2,-890,80)];
  const {project}=generated(p);
  assert.ok(row(project,'P1').y>=230);
  assert.ok(row(project,'P3').y<=-70);
  assert.deepEqual(row(project,'P2'),p.asic.pads[0]);
});
test('无足够边长或单元深度超出裸片时不输出该边的虚假位置',()=>{
  const p=fixture([1,2]);
  p.asic.minPitch=1800;
  assert.equal(generated(p).project.asic.pads.length,0);
  p.asic.minPitch=150;p.asic.cells[0].depth=250;
  assert.equal(generated(p).project.asic.pads.length,0);
});
test('不同宽度及模拟数字隔离可跨越中间电源点生效',()=>{
  const p=fixture([1,2,3],12);p.asic.isolation=1200;
  p.asic.cells.push(cell({cell:'ANA',kind:'analog',width:250}),cell({cell:'PWR',kind:'power'}));
  p.ports[0].kind=p.pins[0].kind='analog';p.ports[1].kind=p.pins[1].kind='power';
  p.asic.pads=[anchor(1,null,null,{cell:'ANA'}),anchor(2,null,null,{cell:'PWR'})];
  const {project}=generated(p);
  assert.ok(row(project,'P1').y-row(project,'P3').y>=1200-epsilonForTest);
  assert.ok(row(project,'P1').y-row(project,'P2').y>=199-epsilonForTest);
});
const epsilonForTest=1e-6;
test('投影限制不可满足时保留复核提示，几何模块独立验出超限',()=>{
  const p=fixture([1]);p.asic.maxLength=200;
  const {project,notes}=generated(p);
  assert.match(notes.join(' '),/投影长度/);
  assert.ok(inspectBonds(project).issues.some(i=>i.level==='error'));
});
test('缺库、缺规则保留待定信息，重复规划结果稳定',()=>{
  const p=fixture([1,2,3]);p.asic.cells=[];p.asic.minGap=null;p.asic.maxLength=null;
  const {project,notes}=generated(p);
  assert.match(notes.join(' '),/minGap/);assert.match(notes.join(' '),/完整单元尺寸/);
  assert.deepEqual(reorder(project).project,project);
});
