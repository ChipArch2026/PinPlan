import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { oaExample } from '../tools/pinplan/examples.mjs';
import { parseOASnapshot, oaSnapshotTSV } from '../tools/pinplan/oa-input.mjs';
import { inspectOA } from '../tools/pinplan/oa-audit.mjs';
import { attachOA, oaInventory, planOAPads, suggestOABindings } from '../tools/pinplan/oa-plan.mjs';

const file=new URL('../tools/pinplan/examples/bridge-oa.tsv',import.meta.url);
const snapshot=readFileSync(file,'utf8');
const example=oaExample(snapshot);
const fixture=()=>structuredClone(example);
const pad=(p,n)=>p.asic.pads.find(r=>r.pad==='PAD_'+n);
const pin=(p,n)=>p.pins.find(r=>r.pin===String(n));
const port=(p,n)=>p.ports.find(r=>r.pin===String(n));
const inst=(p,n)=>p.oa.instances.find(r=>r.name==='X_PAD_'+n);
const binding=(p,n)=>p.oa.bindings.find(r=>r.pad==='PAD_'+n);
const term=(p,name,view='layout')=>p.oa.terms.find(t=>t.name===name&&t.view===view);
const coords=(p,n)=>[pad(p,n).x,pad(p,n).y];
const change=(result,n)=>result.changes.find(r=>r.pin===String(n));
const named=(list,n)=>list.find(r=>r.pad==='PAD_'+n);
const unbound=()=>{const p=fixture();p.oa.bindings=[];return p};
function freeze(value){
  if(value&&typeof value==='object'){
    for(const child of Object.values(value))freeze(child);
    Object.freeze(value);
  }
  return value;
}
function blockedAt2(mutate){
  const p=fixture();mutate(p);
  const before=structuredClone(p);
  const result=planOAPads(p);
  assert.equal(change(result,2),undefined);
  assert.ok(result.blocked.some(r=>r.port==='test_en'&&r.reason));
  assert.deepEqual(pad(result.project,2),pad(before,2));
  assert.deepEqual(p,before);
  return result;
}

test('OA 候选 · 示例按实例外框中心校正互换的两脚，仅在结果中写入坐标和锁',()=>{
  const p=freeze(fixture()),original=oaSnapshotTSV(p.oa);
  const result=planOAPads(p),q=result.project;
  assert.deepEqual(result.blocked,[]);
  assert.deepEqual(result.changes.filter(r=>r.moved).map(r=>[r.port,r.instance,r.before,r.after]),[
    ['test_en','X_PAD_2',[-890,306],[-890,510]],
    ['irq','X_PAD_3',[-890,510],[-890,306]]
  ]);
  assert.equal(result.changes.filter(r=>!r.moved).length,19);
  assert.ok(q.asic.pads.every(r=>r.locked));
  assert.deepEqual(pad(q,2),{...pad(p,2),y:510,source:'imported',locked:true});
  assert.deepEqual(pad(q,3),{...pad(p,3),y:306,source:'imported',locked:true});
  assert.deepEqual({...q,asic:{...q.asic,pads:p.asic.pads}},p);
  assert.deepEqual(inspectOA(q).issues,[]);
  assert.equal(oaSnapshotTSV(q.oa),original);
  assert.equal(readFileSync(file,'utf8'),snapshot);
  assert.deepEqual(p,example);
});
test('OA 候选 · 原工程和快照可还原，复跑不产生新变更，返回工程与输入相互独立',()=>{
  const p=fixture(),backup=JSON.stringify(p);
  const a=planOAPads(p),b=planOAPads(a.project);
  assert.deepEqual(b.changes,[]);assert.deepEqual(b.blocked,[]);
  assert.deepEqual(b.project,a.project);
  assert.deepEqual(planOAPads(JSON.parse(backup)),a);
  pad(a.project,2).x=0;inst(a.project,2).links[0].net='changed';
  assert.deepEqual(p,JSON.parse(backup));
  assert.deepEqual(coords(b.project,2),[-890,510]);
  assert.equal(inst(b.project,2).links[0].net,'test_en');
});
test('OA 候选 · 原点平移可为负，父视图外框不再随朝向旋转',()=>{
  const p=fixture();
  p.oa.originX-=3000;p.oa.originY-=1250;
  for(const i of p.oa.instances){
    i.x1-=3000;i.x2-=3000;i.y1-=1250;i.y2-=1250;i.orient='MYR90';
  }
  const q=planOAPads(p).project;
  assert.deepEqual(coords(q,2),[-890,510]);
  assert.deepEqual(coords(q,3),[-890,306]);
  assert.deepEqual(inspectOA(q).issues,[]);
});
test('OA 候选 · 映射锁在读入后生效，未要求上锁时保留已有位置锁',()=>{
  const p=fixture();p.oa.bindings.forEach(b=>b.locked=false);
  const a=planOAPads(p);
  assert.equal(a.changes.length,2);
  assert.deepEqual(coords(a.project,2),[-890,510]);
  assert.equal(pad(a.project,2).locked,false);
  assert.equal(pad(a.project,14).locked,true);
  binding(p,2).locked=true;
  const b=planOAPads(p);
  assert.equal(change(b,2).moved,true);assert.equal(pad(b.project,2).locked,true);
  assert.equal(pad(b.project,3).locked,false);
});
test('OA 候选 · 原端口锁与 PAD 锁分别阻止移动，映射锁开关均不可绕过',()=>{
  for(const locked of [false,true])for(const field of [pad,port]){
    const r=blockedAt2(p=>{field(p,2).locked=true;binding(p,2).locked=locked});
    assert.equal(change(r,3).moved,true);
    assert.ok(r.notes.length);
  }
});
test('OA 候选 · 已锁端口可初始化全空坐标，部分坐标或 PAD 锁仍阻止覆盖',()=>{
  const p=fixture();port(p,2).locked=true;
  Object.assign(pad(p,2),{x:null,y:null});binding(p,2).locked=false;
  const r=planOAPads(p);
  assert.deepEqual(coords(r.project,2),[-890,510]);assert.equal(pad(r.project,2).locked,true);
  assert.deepEqual(r.project.ports,p.ports);
  blockedAt2(p=>{port(p,2).locked=true;pad(p,2).x=null});
  blockedAt2(p=>Object.assign(pad(p,2),{locked:true,x:null,y:null}));
});
test('OA 候选 · 已命名但无计划记录的 PAD 仅在各项证据完整时新增',()=>{
  const p=fixture();p.asic.pads=p.asic.pads.filter(r=>r.pad!=='PAD_2');
  const a=planOAPads(p);
  assert.equal(change(a,2).before,null);
  assert.deepEqual(pad(a.project,2),{pad:'PAD_2',cell:'DIO18',side:'W',x:-890,y:510,locked:true,source:'imported'});
  assert.deepEqual(a.project.pins,p.pins);
  inst(p,2).links=[];
  assert.equal(pad(planOAPads(p).project,2),undefined);
});
test('OA 候选 · 无 ASIC、视图、尺寸、完整原点或容差均返回无变更结果',()=>{
  for(const mutate of [
    p=>delete p.oa,p=>delete p.asic,
    p=>{p.oa.schematic=false;p.oa.terms=p.oa.terms.filter(t=>t.view==='layout')},
    p=>{p.oa.layout=false;p.oa.terms=p.oa.terms.filter(t=>t.view==='schematic');p.oa.instances=[]},
    ...['originX','originY','tolerance'].map(k=>p=>p.oa[k]=null),
    ...['dieWidth','dieHeight'].map(k=>p=>p.asic[k]=null)
  ]){
    const p=fixture();mutate(p);
    const r=planOAPads(p);
    assert.deepEqual(r.changes,[]);assert.deepEqual(r.project,p);assert.ok(r.notes.length);
  }
});
test('OA 候选 · 不使用缺失或互相矛盾的端口、网名、焊点、实例和主单元',()=>{
  for(const mutate of [
    p=>term(p,'test_en').net='',p=>term(p,'test_en','schematic').direction='',
    p=>term(p,'test_en').direction='output',p=>term(p,'test_en','schematic').name='another',
    p=>inst(p,2).links=[],p=>inst(p,2).links[0].terminal='CORE',p=>inst(p,2).links[0].net='irq',
    p=>inst(p,2).lib='different',p=>inst(p,2).cell='DIO33',
    p=>binding(p,2).instance='absent',p=>binding(p,2).side='N',
    p=>p.oa.bindings=p.oa.bindings.filter(b=>b.pad!=='PAD_2'),
    p=>p.oa.masters.find(m=>m.cell==='DIO18').padTerm='',
    p=>p.asic.cells=p.asic.cells.filter(m=>m.cell!=='DIO18')
  ])blockedAt2(mutate);
});
test('OA 候选 · 中心在裸片之外时不裁剪或部分写入',()=>{
  for(const axis of ['x','y'])for(const delta of [2400,-2400]){
    blockedAt2(p=>{const i=inst(p,2);i[axis+'1']+=delta;i[axis+'2']+=delta});
  }
});
test('OA 候选 · 明确的位号和等序总线可导入，异序范围不得凭位次猜网',()=>{
  const p=fixture();
  p.oa.terms=p.oa.terms.filter(t=>t.view!=='layout'||!t.name.startsWith('din<'));
  p.oa.terms.push({view:'layout',name:'din<7:0>',net:'external[7:0]',direction:'input'});
  for(let n=5;n<=12;n++)inst(p,n).links[0].net='external<'+(n-5)+'>';
  pad(p,5).y=0;
  const good=planOAPads(p);
  assert.equal(change(good,5).port,'din[0]');
  assert.deepEqual(coords(good.project,5),[-890,-102]);
  term(p,'din<7:0>').net='external[0:7]';
  const bad=planOAPads(p);
  assert.equal(change(bad,5),undefined);
  assert.equal(bad.blocked.filter(r=>r.port.startsWith('din[')).length,8);
});
test('OA 候选 · 相同顶层可沿用已确认设置，换库或换单元不继承旧关联',()=>{
  const p=freeze(fixture()),raw=parseOASnapshot(snapshot);
  assert.deepEqual(attachOA(p,raw),p);
  const revised=attachOA(p,raw,{originX:-123,bindings:[],tolerance:0});
  assert.equal(revised.oa.originX,-123);assert.equal(revised.oa.tolerance,0);
  assert.deepEqual(revised.oa.bindings,[]);assert.deepEqual(revised.oa.masters,p.oa.masters);
  for(const k of ['lib','cell']){
    const other=attachOA(p,{...raw,[k]:'Another'});
    assert.deepEqual(other.oa.bindings,[]);assert.deepEqual(other.oa.masters,[]);
    for(const key of ['originX','originY','tolerance'])assert.equal(other.oa[key],null);
  }
  assert.deepEqual(p,example);
});
test('OA 建议 · 按唯一顶层网匹配位号，与实例名、顺序及位置无关，建议不自动生效',()=>{
  const p=unbound();
  const i=inst(p,5);i.name='random';i.links[0].net='external[0]';
  i.x1=0;i.x2=1;i.y1=0;i.y2=1;
  term(p,'din<0>').net='external<0>';
  p.oa.instances.reverse();p.oa.terms.reverse();
  const before=structuredClone(p),suggested=suggestOABindings(freeze(p));
  assert.equal(suggested.length,26);
  assert.deepEqual(named(suggested,5),{instance:'random',pad:'PAD_5',side:'W',locked:true});
  assert.deepEqual(p,before);
  const attached=attachOA(p,parseOASnapshot(oaSnapshotTSV(p.oa)),{bindings:suggested});
  assert.deepEqual(suggestOABindings(attached),[]);
});
test('OA 建议 · 区分同名单元的库，保留普通内部实例及所有非外部端连接',()=>{
  const p=unbound(),base=inst(p,2);
  base.links.push({terminal:'CORE',net:'irq'});
  p.oa.instances.push({...structuredClone(base),name:'internal',lib:'core'});
  const groups=oaInventory(p.oa);
  const io=groups.find(g=>g.lib==='PP_DEMO'&&g.cell==='DIO18');
  const internal=groups.find(g=>g.lib==='core');
  assert.equal(io.count,11);assert.deepEqual(new Set(io.terminals),new Set(['PAD','CORE']));
  assert.equal(internal.count,1);assert.equal(internal.ioCell,'');assert.equal(internal.padTerm,'');
  const suggestions=suggestOABindings(p);
  assert.equal(suggestions.length,26);assert.equal(named(suggestions,2).instance,'X_PAD_2');
  assert.equal(suggestions.some(r=>r.instance==='internal'),false);
  p.oa.bindings=suggestions;
  const q=planOAPads(p).project;
  assert.deepEqual(q.oa.instances,p.oa.instances);
  assert.deepEqual(inspectOA(q).issues,[]);
});
test('OA 建议 · 已用 PAD 和已用实例都不能再推荐，空白主单元表不自动识别',()=>{
  const p=unbound();p.oa.bindings=[{instance:'X_PAD_2',pad:'PAD_3',side:'W',locked:false}];
  const a=suggestOABindings(p);
  assert.equal(a.length,24);assert.equal(named(a,2),undefined);assert.equal(named(a,3),undefined);
  p.oa.masters=[];assert.deepEqual(suggestOABindings(p),[]);
  delete p.oa;assert.deepEqual(suggestOABindings(p),[]);
});
test('OA 建议 · 主单元、指定焊点、计划边或顶层网缺少时不以端口名和坐标代替',()=>{
  for(const mutate of [
    p=>inst(p,2).lib='core',p=>inst(p,2).cell='DIO33',
    p=>p.oa.masters.find(m=>m.cell==='DIO18').padTerm='',
    p=>inst(p,2).links=[],p=>inst(p,2).links[0].terminal='CORE',
    p=>term(p,'test_en').net='',p=>term(p,'test_en').net='unmatched',
    p=>pad(p,2).side='',p=>pin(p,2).pad='',p=>port(p,2).pin=''
  ]){
    const p=unbound();mutate(p);assert.equal(named(suggestOABindings(p),2),undefined);
  }
});
test('OA 建议 · 拒绝多个实例、工程端口或封装脚争用同一候选',()=>{
  for(const mutate of [
    p=>p.oa.instances.push({...structuredClone(inst(p,2)),name:'another'}),
    p=>term(p,'irq').net='test_en',p=>port(p,3).pin='2',p=>pin(p,3).pad='PAD_2'
  ]){
    const p=unbound();mutate(p);assert.equal(named(suggestOABindings(p),2),undefined);
  }
});
test('OA 建议 · 工程外的额外顶层端口也参与版图网名唯一性判断',()=>{
  const p=unbound();p.oa.terms.push({view:'layout',name:'EXTRA_TOP',direction:'input',net:'test_en'});
  assert.equal(named(suggestOABindings(p),2),undefined);
});
test('OA 建议 · 组合网名和未逐位展开的范围网不能提供唯一标量证据',()=>{
  for(const net of ['mix<1:0>','c,d']){
    const p=unbound();inst(p,2).links[0].net=term(p,'test_en').net=net;
    assert.equal(named(suggestOABindings(p),2),undefined);
  }
});
test('OA 建议 · 指定焊点支持明确位号别名，遇到范围、组合端名和重复位号时不建议',()=>{
  const p=unbound(),m=p.oa.masters.find(m=>m.cell==='DIO18'),i=inst(p,2);
  m.padTerm='EXT<3>';i.links[0].terminal='EXT[3]';
  assert.equal(named(suggestOABindings(p),2).instance,'X_PAD_2');
  i.links.push({terminal:'EXT<3>',net:'irq'});
  assert.equal(named(suggestOABindings(p),2),undefined);
  i.links.pop();
  for(const name of ['EXT<3:0>','EXT,ALT']){
    m.padTerm=i.links[0].terminal=name;
    assert.equal(named(suggestOABindings(p),2),undefined);
  }
});
test('OA 建议 · 方向明确冲突或额外组合网占用位号时拒绝对应候选',()=>{
  const p=unbound();term(p,'test_en').direction='output';
  p.oa.terms.push({view:'layout',name:'diag',direction:'input',net:'din<3:0>,debug'});
  const a=suggestOABindings(p);
  assert.equal(named(a,2),undefined);assert.equal(named(a,5),undefined);
  assert.equal(named(a,3).instance,'X_PAD_3');
});
test('OA 建议 · 范围和单独位号重复声明时不建议歧义位，继续处理其他信号',()=>{
  const p=unbound();p.oa.terms.push({view:'layout',name:'din<7:0>',direction:'input',net:'din<7:0>'});
  const a=suggestOABindings(p);
  for(let n=5;n<=12;n++)assert.equal(named(a,n),undefined);
  assert.equal(named(a,2).instance,'X_PAD_2');
});
test('OA 候选 · 重复实例、PAD 映射或实例映射由输入边界拒绝，不污染工程',()=>{
  for(const mutate of [
    p=>p.oa.instances.push(structuredClone(inst(p,2))),
    p=>binding(p,3).instance='X_PAD_2',p=>binding(p,3).pad='PAD_2'
  ]){
    const p=fixture();mutate(p);const before=structuredClone(p);
    assert.throws(()=>planOAPads(p),/重复/);
    assert.deepEqual(p,before);
  }
});
