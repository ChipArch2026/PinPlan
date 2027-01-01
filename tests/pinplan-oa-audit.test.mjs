import test from 'node:test';
import assert from 'node:assert/strict';
import { inspectOA,oaPortName } from '../tools/pinplan/oa-audit.mjs';

// Independent snapshots. Schematic internal nets and extracted layout nets
// intentionally use unrelated names. Both aliases of each bit are exercised.
function fixture(n=2) {
  const ports=[],pins=[],pads=[],terms=[],instances=[],bindings=[];
  for(let i=0;i<n;i++) {
    const name='bus['+i+']',pin=String(i+1),pad='P'+i,instance='I'+i,x=i*100,y=720;
    ports.push({name,pin,kind:'io',direction:'input'});
    pins.push({pin,pad,kind:'io'});
    pads.push({pad,cell:'DIG',x,y,side:'N'});
    terms.push({view:'schematic',name:'bus<'+i+'>',net:'internal_'+i,direction:'input'},
      {view:'layout',name,net:'EXT<'+i+'>',direction:'input'});
    bindings.push({pad,instance,side:'N',locked:true});
    instances.push({name:instance,lib:'io',cell:'DIN',orient:'MX',
      x1:x-1000-30,x2:x-1000+30,y1:y+500-40,y2:y+500+40,
      links:[{terminal:'CORE',net:'internal_'+i},{terminal:'PAD',net:'EXT['+i+']'}]});
  }
  return {name:'synthetic',ports,pins,asic:{cells:[{cell:'DIG',kind:'io'}],pads},
    oa:{lib:'test',cell:'top',schematic:true,layout:true,originX:-1000,originY:500,tolerance:1,
      masters:[{lib:'io',cell:'DIN',ioCell:'DIG',padTerm:'PAD'}],terms,instances,bindings}};
}
const first=p=>inspectOA(p).rows[0];
function finding(p,code,level) {
  const issues=inspectOA(p).issues;
  const item=issues.find(i=>i.code===code);
  assert.ok(item,code+' missing, got '+issues.map(i=>i.code));
  assert.equal(item.level,level);
  assert.ok(item.message&&Array.isArray(item.ports)&&Array.isArray(item.pins));
  return item;
}

test('OA · 单位名称只归一化普通、精确的顶层总线位',()=>{
  assert.equal(oaPortName('bus<3>'),'bus[3]');
  assert.equal(oaPortName('N$1<0>'),'N$1[0]');
  for(const name of ['Data[0]','VDD!','in','X<4:1>','D<2,1>','A<03>','B<3><2>','\\bus<1>']) {
    assert.equal(oaPortName(name),name);
  }
});
test('OA · 旧工程、无可用端口、未识别内部实例均有明确边界',()=>{
  const p=fixture();
  const old={...p};delete old.oa;assert.deepEqual(inspectOA(old),{issues:[],rows:[]});
  const empty=fixture(0);finding(empty,'OA_NO_PORTS','unknown');
  p.oa.instances.push({...p.oa.instances[0],name:'internal',lib:'core'});
  assert.deepEqual(inspectOA(p).issues,[]);
});
test('OA · 实际中心减去带符号原点，主单元和外部焊点精确对应，保持输入不变',()=>{
  const p=fixture(), before=structuredClone(p);
  const x=inspectOA(p);
  assert.deepEqual(x.issues,[]);
  assert.deepEqual(x.rows[0],{port:'bus[0]',pin:'1',pad:'P0',instance:'I0',master:'io/DIN',
    schematic:'input',layout:'input',net:'EXT[0]',actualX:0,actualY:720,dx:0,dy:0,distance:0,status:'consistent'});
  assert.deepEqual(p,before);
});
test('OA · 仅在布局视图缺证据时待定，不从另一视图或端口名补全',()=>{
  const p=fixture();
  p.oa.terms[1].net='';
  p.oa.terms[0].net='other_net';
  p.oa.instances[0].links[1].net='bus[0]';
  assert.equal(first(p).status,'unknown');
  finding(p,'OA_NET_MISSING','unknown');
  assert.equal(inspectOA(p).issues.some(i=>i.code==='OA_NET'),false);
});
test('OA · 未连接或未抽取的实例不能以唯一别的端子代替 PAD',()=>{
  for (const change of [p=>p.oa.instances[0].links.pop(),p=>p.oa.instances[0].links=[],
             p=>p.oa.instances[0].links[1].net='',p=>p.oa.instances[0].links[1].terminal='pad']) {
    const p=fixture();change(p);
    finding(p,'OA_NET_MISSING','unknown');assert.equal(first(p).net,'');
  }
  const p=fixture();p.oa.masters[0].padTerm='';
  finding(p,'OA_PAD_TERM_MISSING','unknown');
});
test('OA · 明确顶层网与指定外部端不符即定位到端口、管脚和实例',()=>{
  const p=fixture();p.oa.instances[0].links[1].net='EXT[1]';
  const i=finding(p,'OA_NET','error');
  assert.deepEqual(i.ports,['bus[0]']);assert.deepEqual(i.pins,['1']);assert.equal(i.instance,'I0');
  assert.equal(first(p).status,'error');
  assert.equal(inspectOA(p).rows[1].status,'consistent');
});
test('OA · 顶层位向下或向上展开，网名和方向按显式同序位对应',()=>{
  for(const indices of ['0:1','1:0']){
    const p=fixture();p.oa.terms=[
      {view:'layout',name:'bus<'+indices+'>',net:'EXT['+indices+']',direction:'input'},
      {view:'schematic',name:'bus['+indices+']',net:'',direction:'input'}
    ];
    const x=inspectOA(p);assert.deepEqual(x.issues,[]);
    assert.deepEqual(x.rows.map(r=>r.port),['bus[0]','bus[1]']);
  }
});
test('OA · 范围网顺序或索引不对应时不自动翻转位号',()=>{
  for(const net of ['EXT[0:1]','EXT<3:2>','EXT','EXT<1>','EXT<1,0>','']) {
    const p=fixture();
    p.oa.terms=p.oa.terms.filter(t=>t.view==='schematic');
    p.oa.terms.push({view:'layout',name:'bus<1:0>',net,direction:'input'});
    const x=inspectOA(p);
    assert.ok(x.rows.every(r=>r.status==='unknown'));
    assert.ok(x.issues.every(i=>i.code==='OA_NET_MISSING'));
  }
});
test('OA · 不支持的位列表、步长和过大范围不误报具体某一位丢失',()=>{
  for(const name of ['bus<1,0>','bus<1:0:1>','bus<999999999999999999999:0>','bus<65535:0>']) {
    const p=fixture();p.oa.terms=p.oa.terms.filter(t=>t.view==='layout');
    p.oa.terms.push({view:'schematic',name,net:'',direction:'input'});
    const x=inspectOA(p);
    assert.ok(x.rows.length<=3);assert.ok(x.rows.every(r=>r.status==='unknown'));
    assert.ok(x.issues.every(i=>i.level==='unknown'));
    finding(p,'OA_BUS_UNRESOLVED','unknown');
  }
});
test('OA · 多端口组合和组合网名保持待定，不能误作单个信号或报告成员丢失',()=>{
  const p=fixture();
  p.ports[1].name='ctrl';
  p.oa.terms=p.oa.terms.filter(t=>t.view==='layout');
  p.oa.terms[1].name='ctrl';
  p.oa.terms.push({view:'schematic',name:'ctrl,bus<0>',direction:'input',net:''});
  p.oa.terms[0].net='EXT,OTHER';
  const x=inspectOA(p);
  assert.equal(oaPortName('ctrl,bus<0>'),'ctrl,bus<0>');
  assert.ok(x.rows.every(r=>r.status==='unknown'));
  assert.ok(x.issues.every(i=>i.level==='unknown'));
  finding(p,'OA_BUS_UNRESOLVED','unknown');
  finding(p,'OA_NET_MISSING','unknown');
});
test('OA · 同位别名重复时不以字典最后一项判定连接',()=>{
  const p=fixture();p.oa.terms.push({view:'layout',name:'bus<0>',direction:'output',net:'misleading'});
  finding(p,'OA_TERM_AMBIGUOUS','unknown');
  assert.equal(first(p).layout,'?');assert.equal(first(p).status,'unknown');
  assert.equal(inspectOA(p).issues.some(i=>i.code==='OA_NET'),false);
});
test('OA · 缺视图及空提取输出均保持待定，窗口中无虚构位置数据',()=>{
  for(const absent of ['schematic','layout']) {
    const p=fixture();p.oa[absent]=false;p.oa.terms=p.oa.terms.filter(t=>t.view!==absent);
    if(absent==='layout')p.oa.instances=[];
    assert.ok(inspectOA(p).rows.every(r=>r.status==='unknown'&&r[absent]===''));
    finding(p,'OA_VIEW_MISSING','unknown');
    if(absent==='layout')assert.equal(first(p).actualX,null);
    p.oa[absent]=true;
    finding(p,'OA_NO_TERMS','unknown');
  }
});
test('OA · 非空快照的确切缺失端口与额外端口单列，额外行排在项目行后',()=>{
  const p=fixture();p.oa.terms[0].name='OTHER';
  const x=inspectOA(p);
  assert.deepEqual(x.rows.map(r=>r.port),['bus[0]','bus[1]','OTHER']);
  assert.equal(x.rows[0].status,'error');assert.equal(x.rows[2].status,'error');
  finding(p,'OA_TERM_MISSING','error');finding(p,'OA_EXTRA_PORT','error');
});
test('OA · 方向未知与不一致分开处理，地和供电端口允许未声明项目方向',()=>{
  const p=fixture();p.oa.terms[0].direction='';
  assert.equal(first(p).schematic,'?');finding(p,'OA_DIRECTION_MISSING','unknown');
  p.oa.terms[0].direction='output';finding(p,'OA_DIRECTION','error');
  p.oa.terms[0].direction='input';p.ports[0].direction='';
  finding(p,'OA_DIRECTION_MISSING','unknown');
  for(const kind of ['power','ground']){
    p.ports[0].kind=kind;
    assert.equal(first(p).status,'consistent');
    p.oa.terms[0].direction='output';finding(p,'OA_DIRECTION','error');p.oa.terms[0].direction='input';
  }
});
test('OA · 无封装脚、无 PAD、无映射、无实例时不按名字猜测',()=>{
  for(const [code,edit] of [
    ['OA_PIN_UNBOUND',p=>p.ports[0].pin=''],
    ['OA_PAD_UNBOUND',p=>p.pins[0].pad=''],
    ['OA_PAD_MISSING',p=>p.asic.pads.shift()],
    ['OA_BINDING_MISSING',p=>p.oa.bindings.shift()],
    ['OA_INSTANCE_MISSING',p=>p.oa.instances.shift()],
    ['OA_MASTER_MISSING',p=>p.oa.masters[0].lib='another_lib'],
    ['OA_CELL_LIBRARY',p=>p.asic.cells=[]]
  ]) {
    const p=fixture();edit(p);
    finding(p,code,'unknown');assert.equal(first(p).status,'unknown');
  }
});
test('OA · 同库同主单元标识才能比对计划单元，边位按映射显式声明',()=>{
  const p=fixture();
  p.oa.instances[0].lib='foreign';
  p.oa.masters.push({...p.oa.masters[0],lib:'foreign',ioCell:'OTHER'});
  p.oa.bindings[0].side='E';
  assert.equal(first(p).master,'foreign/DIN');
  finding(p,'OA_CELL','error');finding(p,'OA_SIDE','error');
  assert.equal(inspectOA(p).rows[1].status,'consistent');
});
test('OA · 已识别但未映射的 IO 实例提醒，缺少计划的多余映射不静默丢弃',()=>{
  const p=fixture();p.oa.instances.push({...p.oa.instances[0],name:'UNBOUND'});
  const i=finding(p,'OA_INSTANCE_UNBOUND','unknown');assert.equal(i.instance,'UNBOUND');
  p.oa.bindings.push({instance:'UNBOUND',pad:'ABSENT',side:'S',locked:true});
  finding(p,'OA_BINDING_ORPHAN','unknown');
});
test('OA · 所需输入有空值时不假设零容差或中心在 (0,0)',()=>{
  const p=fixture();delete p.oa.originX;delete p.oa.originY;delete p.oa.tolerance;
  const r=first(p);
  for(const field of ['actualX','actualY','dx','dy','distance'])assert.equal(r[field],null);
  finding(p,'OA_POSITION_MISSING','unknown');finding(p,'OA_TOLERANCE_MISSING','unknown');
  p.oa.originY=500;
  assert.equal(first(p).dy,0);assert.equal(first(p).dx,null);assert.equal(first(p).distance,null);
});
test('OA · 3-4-5 偏差取欧氏距离，恰等于容差允许，超出则冲突',()=>{
  const p=fixture();const i=p.oa.instances[0];
  i.x1-=3;i.x2-=3;i.y1+=4;i.y2+=4;
  p.oa.tolerance=5;
  const r=first(p);
  assert.deepEqual([r.actualX,r.actualY,r.dx,r.dy,r.distance],[-3,724,-3,4,5]);
  assert.equal(r.status,'consistent');
  p.oa.tolerance=4.999999;finding(p,'OA_POSITION','error');
  p.oa.tolerance=null;assert.equal(first(p).distance,5);assert.equal(first(p).status,'unknown');
});
test('OA · 共享管脚和共享 PAD 不能获得一致结果',()=>{
  const p=fixture();p.ports[1].pin='1';finding(p,'OA_PIN_SHARED','error');
  p.ports[1].pin='2';p.pins[1].pad='P0';finding(p,'OA_PAD_SHARED','error');
});
test('OA · 大型位向量加内部实例，保持线性规模和逐位方向',()=>{
  const p=fixture(4096);
  p.oa.terms=['schematic','layout'].map(view=>({view,name:'bus<4095:0>',direction:'input',net:'EXT<4095:0>'}));
  for(let i=0;i<12288;i++)p.oa.instances.push({name:'internal_'+i,lib:'core',cell:'MOS',links:[]});
  const x=inspectOA(p);
  assert.equal(x.rows.length,4096);assert.equal(x.rows[4095].actualX,409500);assert.deepEqual(x.issues,[]);
});
