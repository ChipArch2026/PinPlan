import test from 'node:test';
import assert from 'node:assert/strict';
import { inspectRails } from '../tools/pinplan/rails.mjs';

// Independent, synthetic rail declarations. All sites and names are distinct.
function board(n=2,options={}) {
  const ports=[], pins=[], pads=[], leads=[], cells=[];
  for (let i=0;i<n;i++) {
    const pin=String(i+1),pad='PAD_'+pin,cell='CELL_'+pin;
    const elec={kind:'power',voltage:'1.8'};
    ports.push({name:'V'+pin,pin,...elec});
    pins.push({pin,pad,maxDrive:'900',...elec});
    pads.push({pad,cell,x:100+i,y:100-i,side:'WSEN'[i%4]});
    leads.push({pin,x:200+i,y:300-i});
    cells.push({cell,width:10,depth:10,maxDrive:'999',...elec});
  }
  const rail={net:'VDD',kind:'power',voltage:'1.8',ports:ports.map(p=>p.name),
    load:null,limit:null,minPins:1,sides:'',slots:[],...options};
  return {ports,pins,asic:{cells,pads,leads},policy:{rails:[rail]}};
}
const row=p=>inspectRails(p).rows[0];
const issue=(p,code)=>inspectRails(p).issues.find(i=>i.code===code);
function setRail(p,i,kind,voltage) {
  for (const list of [p.ports,p.pins,p.asic.cells]) Object.assign(list[i],{kind,voltage});
}
test('旧工程未启用策略时保持兼容',()=>{
  const p=board();delete p.policy;
  assert.deepEqual(inspectRails(p),{rows:[],issues:[]});
});
test('启用策略后核对未纳入网络的电源地端口，不自动按同压合并',()=>{
  const p=board(3);p.policy.rails=[];setRail(p,1,'ground','0');p.ports[2].kind='io';
  const {rows,issues}=inspectRails(p);
  assert.equal(rows.length,0);assert.equal(issues.length,2);
  assert.deepEqual(issues.map(i=>i.ports[0]),['V1','V2']);
  for (const i of issues) {
    assert.equal(i.code,'RAIL_NOT_COVERED');assert.equal(i.level,'unknown');assert.equal(i.net,'');
  }
});
test('独立的 0 V 地网按端口名分开计数，声明顺序不变',()=>{
  const p=board(3);
  setRail(p,1,'ground','0');setRail(p,2,'ground','0');
  p.policy.rails[0].ports=['V1'];
  const g={kind:'ground',voltage:'0',minPins:1,load:null,limit:null,sides:''};
  p.policy.rails.push({...g,net:'DGND',ports:['V3']},{...g,net:'AGND',ports:['V2'],minPins:2});
  const {rows,issues}=inspectRails(p);
  assert.deepEqual(rows.map(r=>[r.net,r.assigned,r.pins]),[['VDD',1,['1']],['DGND',1,['3']],['AGND',1,['2']]]);
  assert.equal(issues.length,1);assert.equal(issues[0].net,'AGND');assert.equal(issues[0].level,'error');
});
test('纯数量规则可独立核实，已有绑定不受空闲 slots 列表限制',()=>{
  const p=board(2,{minPins:2,slots:['19','22']});const snapshot=structuredClone(p);
  const x=inspectRails(p);
  assert.deepEqual(x.issues,[]);assert.equal(x.rows[0].status,'ok');assert.equal(x.rows[0].required,2);
  assert.equal(x.rows[0].missing,0);assert.deepEqual(p,snapshot);
});
test('预算或每脚限值缺项时不从单元驱动推断另一半',()=>{
  for (const input of [{load:100},{limit:4}]) {
    const p=board(2,{minPins:null,...input});
    assert.equal(issue(p,'RAIL_BUDGET_PARTIAL').level,'unknown');
    assert.equal(row(p).required,null);assert.equal(row(p).missing,null);assert.equal(row(p).loadPins,null);
    p.policy.rails[0].minPins=2;
    assert.equal(row(p).required,2);assert.equal(row(p).missing,0);assert.equal(row(p).status,'unknown');
  }
});
test('零负载可以明确给出，没有任何规则则不表示通过',()=>{
  const p=board(1,{load:0,limit:10,minPins:null});
  assert.equal(row(p).required,0);assert.deepEqual(inspectRails(p).issues,[]);
  p.policy.rails[0].load=p.policy.rails[0].limit=null;
  assert.equal(issue(p,'RAIL_RULE_MISSING').level,'unknown');assert.equal(row(p).required,null);
});
test('小数边界按十进制整数换算，上取整不多算或吞掉真实超限',()=>{
  for (const [load,limit,n] of [[.07,.01,7],[.070001,.01,8],[.069999,.01,7],[.1+.2,.1,3],
      [1e-6,1e6,1],[1e6,1e-6,1e12],[999999.999999,333333.333333,3],[1e6,333333.333333,4]]) {
    const p=board(7,{load,limit,minPins:null});
    assert.equal(row(p).loadPins,n);assert.equal(row(p).required,n);
    assert.equal(row(p).missing,Math.max(0,n-7));
  }
});
test('负电源按显式非零电压核对，计数取预算、显式规则和分边数量的最大下限',()=>{
  const p=board(3,{load:15,limit:8,minPins:3,sides:'WSEN',voltage:'-1.8'});
  for (let i=0;i<3;i++) setRail(p,i,'power','-1.8');
  assert.equal(row(p).required,4);assert.equal(row(p).assigned,3);assert.equal(row(p).missing,1);
  assert.equal(row(p).sides,'WSE');assert.equal(row(p).missingSides,'N');
  assert.equal(issue(p,'RAIL_COUNT').level,'error');assert.equal(issue(p,'RAIL_SIDES').level,'error');
});
test('总数满足仍须独立检查每条要求边',()=>{
  const p=board(2,{sides:'WS',minPins:null});p.asic.pads[1].side='W';
  assert.equal(row(p).missing,0);assert.equal(row(p).missingSides,'S');
  assert.equal(issue(p,'RAIL_SIDES').level,'error');
  p.asic.pads[1].side='';
  assert.equal(row(p).assigned,2);assert.equal(issue(p,'RAIL_SIDES').level,'unknown');
  assert.equal(issue(p,'RAIL_SIDE_MISSING').level,'unknown');
});
test('一个未知侧别最多覆盖一个必选边',()=>{
  const p=board(3,{sides:'WSN'});p.asic.pads[2].side='';p.asic.pads[1].side='W';
  assert.equal(row(p).missingSides,'SN');assert.equal(issue(p,'RAIL_SIDES').level,'error');
});
test('补齐资料仍可能满足时，缺少 ASIC 表、单元或端点不能判为确定欠配',()=>{
  for(const mutate of [p=>delete p.asic,p=>p.asic.cells.pop(),p=>p.asic.leads.pop(),
                       p=>p.asic.pads[1].x=null,p=>p.asic.leads[1].y=null,p=>p.pins[1].pad='',
                       p=>p.ports[1].voltage='',p=>p.asic.cells[1].kind='']) {
    const p=board(2,{minPins:2,sides:'WS'});mutate(p);
    const {rows:[r],issues}=inspectRails(p);
    assert.ok(r.assigned<2);assert.ok(r.uncertain.length>0);
    assert.ok(r.unbound.includes('V2'));assert.equal(r.status,'unknown');
    assert.ok(issues.every(i=>i.level==='unknown'));
  }
});
test('缺少证据不能掩盖即使补齐仍确定不足的根数',()=>{
  const p=board(2,{minPins:3});p.asic.leads.pop();
  assert.equal(row(p).assigned,1);assert.equal(row(p).missing,2);
  assert.equal(issue(p,'RAIL_COUNT').level,'error');
});
test('空绑定与不存在的端口或管脚不占有效根数',()=>{
  const p=board(2,{minPins:2});p.ports[0].pin='';p.ports[1].pin='unused';
  p.policy.rails[0].ports.push('extra');
  const r=row(p);assert.equal(r.assigned,0);assert.deepEqual(r.unbound,['V1','V2','extra']);
  assert.equal(issue(p,'RAIL_UNBOUND').level,'unknown');
  assert.equal(issue(p,'RAIL_PIN_MISSING').level,'error');
  assert.equal(issue(p,'RAIL_PORT_MISSING').level,'error');
});
test('冲突类型或错误电压不折算为有效资源',()=>{
  for (const key of ['ports','pins','cells']) {
    const p=board(2,{minPins:2}),list=p[key]||p.asic[key];
    list[1].kind='io';assert.equal(row(p).assigned,1);
    assert.equal(issue(p,'RAIL_KIND').level,'error');
    list[1].kind='power';list[1].voltage='3.3';assert.equal(row(p).assigned,1);
    assert.equal(issue(p,'RAIL_VOLTAGE').level,'error');
  }
});
test('未声明网络电压不会自动填写，混用不同电压仍明确报告',()=>{
  const p=board(2,{voltage:''});
  assert.equal(row(p).status,'unknown');assert.equal(row(p).assigned,0);
  setRail(p,1,'power','3.3');
  assert.equal(issue(p,'RAIL_VOLTAGE_MIXED').level,'error');
});
test('对共用管脚、PAD、起点或落点的绑定全部排除，不重复计算容量',()=>{
  for(const mutate of [p=>p.ports[1].pin='1',p=>p.pins[1].pad='PAD_1',
    p=>Object.assign(p.asic.pads[1],{x:100,y:100}),p=>Object.assign(p.asic.leads[1],{x:200,y:300})]) {
    const p=board(3);mutate(p);
    assert.equal(row(p).assigned,1);assert.deepEqual(row(p).pins,['3']);
    assert.equal(issue(p,'RAIL_RESOURCE_SHARED').level,'error');
  }
});
test('其他类型的端口争用同一脚也会影响供电脚',()=>{
  const p=board(2);p.ports.push({name:'OUT',kind:'io',pin:'1',voltage:'1.8'});
  assert.deepEqual(row(p).pins,['2']);assert.equal(issue(p,'RAIL_RESOURCE_SHARED').level,'error');
});
test('所有诊断具有可定位的网络、端口与管脚列表',()=>{
  const p=board(3,{load:500,limit:100,sides:'N'});p.ports[0].pin='';
  p.asic.leads[1].x=null;p.asic.pads[2].side='';
  const {issues}=inspectRails(p);assert.ok(issues.length>0);
  for (const i of issues) {
    assert.equal(i.net,'VDD');assert.ok(Array.isArray(i.ports)&&Array.isArray(i.pins));
    assert.ok(i.message&&i.code.startsWith('RAIL_'));assert.ok(['error','unknown'].includes(i.level));
  }
});
