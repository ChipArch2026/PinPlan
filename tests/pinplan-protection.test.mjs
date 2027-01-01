import test from 'node:test';
import assert from 'node:assert/strict';
import { inspectProtection } from '../tools/pinplan/protection.mjs';

const path={port:'din',clamp:'u_pad/u_clamp',supply:'VDDIO',ground:'VSS'};
function base() {
  const ports=[
    {name:'din',kind:'io',pin:'1',voltage:'1.80'},
    {name:'vdd',kind:'power',pin:'2',voltage:'1.8'},
    {name:'vss',kind:'ground',pin:'3',voltage:'0'}
  ];
  return {ports,pins:ports.map(({kind,pin,voltage})=>({kind,pin,voltage,pad:'PAD'+pin})),policy:{
    rails:[{net:'VDDIO',kind:'power',voltage:'1.8',ports:['vdd']},
      {net:'VSS',kind:'ground',voltage:'0.00',ports:['vss']}],
    paths:[{...path}]
  }};
}
function addPort(data,name,kind='io',voltage='1.8') {
  const pin=String(data.pins.length+1);
  data.ports.push({name,kind,pin,voltage});
  data.pins.push({pin,pad:'PAD'+pin,kind,voltage});
}
function assertIssue(data,code,level='error',index=0) {
  const found=inspectProtection(data).issues.find(i=>i.code==='ESD_'+code && i.pathIndex===index);
  assert.ok(found,'expected '+code+' at '+index);
  assert.equal(found.level,level);
  assert.ok(found.message && Array.isArray(found.ports) && Array.isArray(found.pins));
  return found;
}

test('未启用保护声明时不报漏项，也不校验无关的供电规则',()=>{
  const data=base();
  data.policy.paths=[];
  data.policy.rails[0].ports=['NOT_PRESENT'];
  assert.deepEqual(inspectProtection(data),{issues:[],rows:[]});
  delete data.policy;
  assert.deepEqual(inspectProtection(data),{issues:[],rows:[]});
});

test('同域允许共用实例，同端口可有不同路径，输出仍保持顺序和输入不变',()=>{
  const data=base();
  addPort(data,'clk','clock');addPort(data,'ain','analog');
  data.policy.paths.push({...path,port:'clk'},{...path,port:'ain'},{...path,clamp:'secondary'});
  const before=structuredClone(data),{issues,rows}=inspectProtection(data);
  assert.deepEqual(before,data);assert.deepEqual(issues,[]);
  assert.deepEqual(rows.map(r=>r.pin),['1','4','5','1']);
  assert.deepEqual(rows.map(r=>r.port),['din','clk','ain','din']);
  assert.deepEqual(rows.map(r=>r.pathIndex),[0,1,2,3]);
  assert.ok(rows.every(r=>r.status==='consistent'&&r.issueCount===0));
  assert.equal(rows[3].clamp,'secondary');
});

test('确有声明时未覆盖的数字 IO、时钟、模拟端口各标记一次待定，电源地端口除外',()=>{
  const data=base();
  addPort(data,'rst');addPort(data,'clk','clock');addPort(data,'ain','analog');
  const {issues,rows}=inspectProtection(data);
  assert.equal(rows.length,1);
  assert.deepEqual(issues.map(i=>i.ports[0]),['rst','clk','ain']);
  assert.ok(issues.every(i=>i.code==='ESD_UNDECLARED'&&i.pathIndex===-1&&i.level==='unknown'));
});

test('缺少实例或供电名称是待定，显式引用不存在或类型不符为冲突',()=>{
  for (const [k,v,code,level] of [
    ['port','','PORT_MISSING','unknown'],['clamp','','CLAMP_MISSING','unknown'],
    ['supply','','RAIL_MISSING','unknown'],['ground','','RAIL_MISSING','unknown'],
    ['port','other','PORT_UNKNOWN'],['port','vdd','PORT_KIND'],
    ['supply','vdd','RAIL_UNKNOWN'],['ground','NO_GND','RAIL_UNKNOWN'],
    ['supply','VSS','RAIL_KIND'],['ground','VDDIO','RAIL_KIND']
  ]) {
    const data=base();data.policy.paths[0][k]=v;
    assertIssue(data,code,level);
  }
});

test('信号端口需要存在、类型吻合且唯一绑定的封装脚',()=>{
  const data=base();
  data.ports[0].pin='';assertIssue(data,'UNBOUND','unknown');
  data.ports[0].pin='A9';assertIssue(data,'PIN_UNKNOWN');
  data.ports[0].pin='1';data.pins[0].kind='reserved';assertIssue(data,'PIN_KIND');
  data.pins[0].kind='';assertIssue(data,'PIN_KIND_MISSING','unknown');
  data.pins[0].kind='io';data.pins[0].pad='PAD2';assertIssue(data,'PAD_SHARED');
  data.ports[0].pin='2';assertIssue(data,'PIN_SHARED');
});

test('网络成员存在、类型、占用和未绑定分别可定位',()=>{
  const data=base(),rail=data.policy.rails[0];
  rail.ports=[];assertIssue(data,'RAIL_EMPTY','unknown');
  rail.ports=['missing'];assertIssue(data,'RAIL_PORT_UNKNOWN');
  rail.ports=['din'];assertIssue(data,'RAIL_PORT_KIND');
  rail.ports=['vdd'];data.ports[1].pin='';assertIssue(data,'RAIL_UNBOUND','unknown');
  data.ports[1].pin='A0';assertIssue(data,'RAIL_PIN_UNKNOWN');
  data.ports[1].pin='2';data.pins[1].kind='ground';assertIssue(data,'RAIL_PIN_KIND');
  data.ports[1].pin='3';assertIssue(data,'RAIL_PIN_SHARED');
  data.ports[1].pin='2';data.pins[1].pad='PAD1';assertIssue(data,'RAIL_PAD_SHARED');
});

test('网络电压、信号电压与成员电压空缺时保持待定，0 V 地网不会被当成空字符串',()=>{
  const data=base();
  data.policy.rails[0].voltage='';assertIssue(data,'RAIL_VOLTAGE_MISSING','unknown');
  data.policy.rails[0].voltage='1.800';data.ports[0].voltage='';
  assertIssue(data,'SIGNAL_VOLTAGE_MISSING','unknown');
  data.pins[0].voltage='3.3';assertIssue(data,'DOMAIN_VOLTAGE');
  data.pins[2].voltage='';assertIssue(data,'RAIL_MEMBER_VOLTAGE_MISSING','unknown');
  data.policy.rails[1].voltage='0.5';assertIssue(data,'RAIL_VOLTAGE');
  data.policy.rails[0].voltage='0';assertIssue(data,'RAIL_VOLTAGE');
});

test('独立核对信号与管脚、所引电源网及电源成员的电压声明',()=>{
  const data=base();
  data.pins[0].voltage='3.3';assertIssue(data,'SIGNAL_VOLTAGE');
  data.ports[0].voltage='3.3';assertIssue(data,'DOMAIN_VOLTAGE');
  data.ports[1].voltage='3.3';assertIssue(data,'RAIL_MEMBER_VOLTAGE');
  data.pins[2].voltage='1';assertIssue(data,'RAIL_MEMBER_VOLTAGE');
  const summary=inspectProtection(data);
  assert.equal(summary.rows[0].status,'error');
  assert.equal(summary.rows[0].issueCount,summary.issues.length);
});

test('同名 clamp 的两行均提示显式跨域冲突，等电压的不同网络仍有不同身份',()=>{
  for (const [field,kind,voltage] of [['supply','power','1.8'],['ground','ground','0']]) {
    const data=base();
    addPort(data,'OTHER',kind,voltage);
    data.policy.rails.push({net:'OTHER_NET',kind,voltage,ports:['OTHER']});
    data.policy.paths.push({...path,[field]:'OTHER_NET'});
    const {issues}=inspectProtection(data);
    assert.deepEqual(issues.map(f=>f.code),['ESD_CLAMP_DOMAIN','ESD_CLAMP_DOMAIN']);
    assert.deepEqual(issues.map(f=>f.pathIndex),[0,1]);
    data.policy.paths[1].clamp='otherClamp';
    assert.deepEqual(inspectProtection(data).issues,[]);
  }
});

test('不完整路径不构造假冲突，已知的另一条路径不能覆盖待定',()=>{
  const data=base();data.policy.paths.push({...path,supply:''});
  const {issues,rows}=inspectProtection(data);
  assert.deepEqual(issues.map(f=>f.code),['ESD_RAIL_MISSING']);
  assert.equal(rows[0].status,'consistent');assert.equal(rows[1].status,'unknown');
});

test('共享电源与地的上游缺口只各报告一次，22 行均保留状态及原始索引',()=>{
  const data=base();data.ports[1].pin='';data.ports[2].pin='';
  for(let i=1;i<22;i++) {
    addPort(data,'q'+i);
    data.policy.paths.push({...path,port:'q'+i});
  }
  const {issues,rows}=inspectProtection(data);
  assert.equal(issues.length,2);
  assert.ok(rows.every(r=>r.status==='unknown'&&r.issueCount===2));
  for (const issue of issues) {
    assert.equal(issue.code,'ESD_RAIL_UNBOUND');assert.equal(issue.pathIndex,0);
    assert.deepEqual(issue.pathIndices,Array.from({length:22},(_,i)=>i));
    assert.equal(issue.ports.length,2);
    assert.match(issue.message,/影响 22 条/);
  }
});

test('共享网络不合并信号自身错误，声明顺序和严重度保留',()=>{
  const data=base();
  addPort(data,'q');addPort(data,'q2');addPort(data,'q3');
  data.policy.paths.push({...path,port:'q',clamp:'q',ground:'other'},
    {...path,port:'q2'},{...path,port:'q3'});
  data.ports[2].pin='';data.ports[0].pin='';data.ports[4].pin='AA';
  const {issues,rows}=inspectProtection(data);
  assert.equal(issues.length,4);
  const shared=issues.find(i=>i.code==='ESD_RAIL_UNBOUND');
  assert.deepEqual(shared.pathIndices,[0,2,3]);
  assert.deepEqual(rows.map(r=>r.issueCount),[2,1,2,1]);
  assert.deepEqual(rows.map(r=>r.status),['unknown','error','error','unknown']);
  assert.equal(issues.filter(i=>i.code==='ESD_UNBOUND').length,1);
  assert.equal(issues.filter(i=>i.code==='ESD_PIN_UNKNOWN').length,1);
});

test('网络存在其他有效端点时保留该网缺口，问题定位到实际缺失的成员',()=>{
  const data=base();addPort(data,'g2','ground','0');
  data.policy.rails[1].ports.push('g2');
  data.ports[3].pin='';
  const finding=assertIssue(data,'RAIL_UNBOUND','unknown');
  assert.deepEqual(finding.ports,['din','g2']);assert.match(finding.message,/匹配绑定 1 个/);
});

test('共享网的 4094 条路径只存一次索引序列，控制关联信息规模',()=>{
  const data=base();data.ports[1].pin='';
  for(let i=1;i<4094;i++){
    const name='bus['+i+']';addPort(data,name);
    data.policy.paths.push({...path,port:name});
  }
  const {issues,rows}=inspectProtection(data);
  assert.equal(issues.length,1);assert.equal(issues[0].pathIndices.length,4094);
  assert.equal(issues[0].pathIndices.at(-1),4093);assert.equal(rows.length,4094);
  assert.ok(rows.every(row=>row.status==='unknown'&&row.issueCount===1));
  assert.ok(JSON.stringify(issues).length<25000);
});
