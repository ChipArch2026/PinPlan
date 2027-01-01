import test from 'node:test';
import assert from 'node:assert/strict';
import { powerExample } from '../tools/pinplan/examples.mjs';
import { planSupplies } from '../tools/pinplan/supply.mjs';
import { assessProject } from '../tools/pinplan/checks.mjs';

const port=(p,name)=>p.ports.find(r=>r.name===name);
const pad=(p,id)=>p.asic.pads.find(r=>r.pad==='PAD_'+id);
const pin=(p,id)=>p.pins.find(r=>r.pin===id);
const lead=(p,id)=>p.asic.leads.find(r=>r.pin===id);
const rail=(p,net='VDD18')=>p.policy.rails.find(r=>r.net===net);
const budget=(p,net='VDD18')=>assessProject(p).planning.rails.rows.find(r=>r.net===net);

// Proposals can change only the named unbound ports' pin fields. Preserve
// all the imported coordinates, locks, cell choices and existing bindings.
function propose(input) {
  const snapshot=structuredClone(input);
  const x=planSupplies(input);
  assert.deepEqual(input,snapshot);
  const names=new Set(),ids=new Set();
  for (const change of x.changes) {
    const target=port(snapshot,change.port), rule=rail(snapshot,change.net);
    assert.ok(rule.ports.includes(target.name));
    assert.ok(rule.slots.includes(change.pin));
    assert.equal(target.pin,'');assert.equal(target.locked,false);
    assert.equal(pad(snapshot,change.pin).locked,false);
    assert.ok(!ids.has(change.pin)&&!names.has(change.port));
    assert.ok(!snapshot.ports.some(p=>p.pin===change.pin));
    ids.add(change.pin);names.add(change.port);
    target.pin=change.pin;
  }
  assert.deepEqual(x.project,snapshot);
  return x;
}
function no18(p) {
  const x=propose(p);
  assert.ok(!x.changes.some(c=>c.net==='VDD18'));
  assert.ok(!port(x.project,'VDD18_B').pin);
  return x;
}
function extraSite(p) {
  Object.assign(pin(p,'31'),{kind:'power',voltage:'1.8',standards:'',maxDrive:'',bank:'',direction:''});
  p.asic.pads.push({...pad(p,'15'),pad:'PAD_31',side:'N',x:-510,y:890});
  rail(p).slots.push('31');
}

test('电源补脚 · 示例仅增加三个明确批准的接点；重复运行不再改动',()=>{
  const base=powerExample(),{project,changes}=propose(base);
  assert.deepEqual(changes.map(r=>[r.net,r.port,r.pin,r.side]),[
    ['VDD18','VDD18_B','15','S'],['VDD33','VDD33_B','29','N'],['VSS','VSS3','30','N']
  ]);
  assert.equal(assessProject(project).issues.length,0);
  assert.deepEqual(assessProject(project).planning.rails.rows.map(r=>r.assigned),[2,2,3]);
  const again=propose(project);
  assert.deepEqual(again.changes,[]);assert.ok(again.notes.length);
});
test('电源补脚 · 缺少策略或 ASIC 时明确停止，不动原工程',()=>{
  for (const k of ['policy','asic']) {
    const p=powerExample();delete p[k];
    const x=propose(p);assert.deepEqual(x.changes,[]);assert.ok(x.notes.length);
  }
  const p=powerExample();p.policy.rails=[];assert.deepEqual(propose(p).changes,[]);
});
test('电源补脚 · 有空位但未按网授权、空白白名单或未知脚号均不能补入',()=>{
  for(const slots of [[],['UNLISTED'],['4'],['16'],['32']]) {
    const p=powerExample();rail(p).slots=slots;
    const x=no18(p);assert.ok(x.notes.length);
    assert.deepEqual(x.changes.map(c=>c.pin),['29','30']);
  }
});
test('电源补脚 · 独立的同压电源网不能借用另一网的空端口',()=>{
  const p=powerExample();
  rail(p).ports=['VDD18'];
  p.policy.rails.push({...structuredClone(rail(p)),net:'VDD18_AUX',ports:['VDD18_B'],slots:[]});
  const x=no18(p);
  assert.equal(budget(x.project,'VDD18_AUX').assigned,0);
});
test('电源补脚 · 逻辑锁和 PAD 锁分别阻止填入',()=>{
  for (const lock of [p=>port(p,'VDD18_B').locked=true,p=>pad(p,'15').locked=true]) {
    const p=powerExample();lock(p);no18(p);
  }
});
test('电源补脚 · 端口、网络、管脚或库中任一处电压不明或矛盾都不可分配',()=>{
  for (const value of ['','3.3']) {
    for(const select of [p=>port(p,'VDD18_B'),p=>rail(p),p=>pin(p,'15'),
      p=>p.asic.cells.find(c=>c.cell==='SUP18')]) {
      const p=powerExample();select(p).voltage=value;no18(p);
    }
  }
});
test('电源补脚 · 端口和管脚类型矛盾不靠网名猜测',()=>{
  for (const select of [p=>port(p,'VDD18_B'),p=>pin(p,'15'),p=>p.asic.cells.find(c=>c.cell==='SUP18')]) {
    const p=powerExample();select(p).kind='analog';no18(p);
  }
});
test('电源补脚 · 缺单元、缺尺寸、缺边、缺 PAD 或内引线端点一律不选',()=>{
  const mutations=[
    p=>pad(p,'15').cell='',p=>pad(p,'15').cell='UNKNOWN',
    p=>p.asic.cells.find(c=>c.cell==='SUP18').depth=null,
    p=>p.asic.cells.find(c=>c.cell==='SUP18').width=null,
    p=>pad(p,'15').side='',p=>pad(p,'15').y=null,p=>lead(p,'15').x=null,
    p=>p.asic.pads=p.asic.pads.filter(r=>r.pad!=='PAD_15'),
    p=>p.asic.leads=p.asic.leads.filter(r=>r.pin!=='15')
  ];
  for (const change of mutations) {const p=powerExample();change(p);no18(p);}
});
test('电源补脚 · 被其他端口占用的白名单资源不允许挪用',()=>{
  const p=powerExample();
  p.ports.push({...port(p,'VDD18_B'),name:'AUX',pin:'15'});
  const x=no18(p);
  assert.equal(port(x.project,'AUX').pin,'15');
});
test('电源补脚 · 有问题但已绑定的端口保持原值，即便其属于同一网络',()=>{
  const p=powerExample();
  port(p,'VDD18_B').pin='16';
  const x=propose(p);
  assert.equal(port(x.project,'VDD18_B').pin,'16');
  assert.ok(!x.changes.some(c=>c.net==='VDD18'));
  assert.equal(budget(x.project).missing,1);
});
test('电源补脚 · 缺口指定边优先于白名单顺序，不额外消耗备用脚',()=>{
  const p=powerExample();extraSite(p);
  rail(p).sides='WN';
  const {project}=propose(p);
  assert.equal(port(project,'VDD18_B').pin,'31');
  assert.equal(budget(project).missingSides,'');
  assert.ok(!project.ports.some(p=>p.pin==='15'));
});
test('电源补脚 · 电流数量已够，分边仍有缺口时只填要求边',()=>{
  const p=powerExample();Object.assign(rail(p),{load:22,sides:'S'});
  assert.equal(budget(p).missing,0);assert.equal(budget(p).missingSides,'S');
  const x=propose(p);assert.equal(port(x.project,'VDD18_B').pin,'15');
  assert.equal(budget(x.project).missingSides,'');
});
test('电源补脚 · 数量已够、仅缺东侧且只有南侧备用脚时不能白占端口',()=>{
  const p=powerExample();Object.assign(rail(p),{load:22,sides:'E'});
  assert.equal(budget(p).missing,0);assert.equal(budget(p).missingSides,'E');
  const x=no18(p);
  assert.equal(budget(x.project).missingSides,'E');
  assert.ok(x.notes.some(text=>text.includes('VDD18')));
});
test('电源补脚 · 根数及分边均满足时即使有空闲同网端口也保持不动',()=>{
  const p=powerExample();Object.assign(rail(p),{load:22,sides:'W'});
  const x=no18(p);
  assert.equal(budget(x.project).missing,0);
});
test('电源补脚 · 允许局部改善，真实缺口继续保留并说明',()=>{
  const p=powerExample();Object.assign(rail(p),{load:110,sides:'WSN'});
  const x=propose(p);
  assert.equal(port(x.project,'VDD18_B').pin,'15');
  assert.equal(budget(x.project).missing,1);
  assert.equal(budget(x.project).missingSides,'N');
  assert.ok(x.notes.some(text=>text.includes('VDD18')));
});
test('电源补脚 · 两条候选相交则同时剔除，不影响另一条正常连接',()=>{
  const p=powerExample(),u=lead(p,'29'),v=lead(p,'30');
  [u.x,v.x]=[v.x,u.x];
  const x=propose(p);
  assert.deepEqual(x.changes.map(c=>c.pin),['15']);
  assert.ok(!port(x.project,'VDD33_B').pin);assert.ok(!port(x.project,'VSS3').pin);
  assert.equal(assessProject(x.project).geometry.summary.crossings,0);
  assert.ok(x.notes.length>=2);
});
test('电源补脚 · 错向、超长和重叠候选需通过实际复核',()=>{
  for(const change of [p=>pad(p,'15').side='E',p=>lead(p,'15').y=-2200,
    p=>Object.assign(pad(p,'15'),{x:pad(p,'14').x,y:pad(p,'14').y})]) {
    const p=powerExample();change(p);no18(p);
  }
});
test('电源补脚 · 一个槽位不能同时授权两个网，拒收后保留原始资料',()=>{
  const p=powerExample();rail(p,'VDD33').slots.push('15');
  const snapshot=structuredClone(p);
  assert.throws(()=>planSupplies(p),/重复/);
  assert.deepEqual(p,snapshot);
});
test('电源补脚 · 投影全局限值未提供时预览明确保留资料缺口',()=>{
  const p=powerExample();p.asic.maxLength=null;p.asic.maxAngle=null;
  const x=propose(p);
  assert.ok(x.notes.some(t=>t.includes('投影长度')&&t.includes('偏角')));
  const {issues}=assessProject(x.project);
  assert.ok(issues.some(i=>i.code==='BOND_RULES'&&i.level==='unknown'));
});
test('电源补脚 · 分边策略可独立执行，半份电流预算仍为待定',()=>{
  const p=powerExample();Object.assign(rail(p),{limit:null,sides:'S'});
  const x=propose(p);
  assert.equal(port(x.project,'VDD18_B').pin,'15');
  assert.equal(budget(x.project).missingSides,'');
  assert.equal(budget(x.project).loadPins,null);
  assert.equal(budget(x.project).status,'unknown');
});
