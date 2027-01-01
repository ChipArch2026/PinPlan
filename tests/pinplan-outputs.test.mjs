import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { parseRTL, normalizeProject, parsePins, parsePorts } from '../tools/pinplan/inputs.mjs';
import { analyze, suggest, disputedBanks } from '../tools/pinplan/checks.mjs';
import { artifacts, compareTop, xdcDraft } from '../tools/pinplan/outputs.mjs';
import { example } from '../tools/pinplan/examples.mjs';

const corrected = () => {
  const raw=example();
  raw.ports.find(p=>p.name==='spi_cs_n').pin='G5';
  return suggest(raw);
};
test('默认样例的冲突和待定可复现，完整保留所有管脚与未绑定行',()=>{
  const files=artifacts(example());
  assert.deepEqual(JSON.parse(files['report.json']).summary,{ports:33,pins:64,assigned:32,errors:1,unknowns:1});
  assert.equal(files['draft.xdc'],undefined);
  const rows=files['pinout.csv'].trim().split('\r\n');
  assert.equal(rows.length,67);
  assert.equal(rows.filter(r=>r.includes('"F5"')&&r.includes('"error"')).length,2);
  assert.equal(rows.filter(r=>r.includes('spi_miso')&&r.includes('unknown')).length,1);
});
test('改绑后重新核对，数字输出含总线、标准、驱动、转换速率和上下拉，排除非数字端口',()=>{
  const files=artifacts(corrected()), xdc=files['draft.xdc'];
  assert.equal(xdc.split('PACKAGE_PIN').length-1,25);
  assert.match(xdc,/PACKAGE_PIN G5 \[get_ports \{spi_cs_n\}\]/);
  assert.match(xdc,/IOSTANDARD LVCMOS18 \[get_ports \{data\[2\]\}\]/);
  assert.match(xdc,/SLEW SLOW \[get_ports \{uart_tx\}\]/);
  assert.match(xdc,/DRIVE 8 \[get_ports \{uart_tx\}\]/);
  assert.match(xdc,/PULLTYPE PULLUP \[get_ports \{rst_n\}\]/);
  assert.doesNotMatch(xdc,/VDD|VSS|ain\[|create_clock/);
  assert.deepEqual(JSON.parse(files['report.json']).issues,[]);
});
test('工程、端口、封装可反复载入，CSV 中的负电源值仍为数值',()=>{
  const data=example(1);
  data.ports.find(p=>p.pin==='4').voltage='-1.8';
  data.pins.find(p=>p.pin==='4').voltage='-1.8';
  const files=artifacts(data);
  assert.deepEqual(parsePins(files['pins.csv']),data.pins);
  assert.deepEqual(parsePorts(files['ports.csv']),data.ports);
  assert.deepEqual(artifacts(JSON.parse(files['project.json'])),files);
  assert.match(files['pinout.csv'],/,"-1.8",/);
});
test('缺少依据、非整数驱动和非白名单标识符不能生成 XDC',()=>{
  for(const delta of [{voltage:''},{pin:'XYZ'},{standard:''},{name:'sig$internal'},{direction:'output',drive:'2.5'}]) {
    const data=example(1);Object.assign(data.ports[0],delta);
    assert.ok(xdcDraft(data).reason);
    assert.equal(artifacts(data)['draft.xdc'],undefined);
  }
  for(const name of ['x}];puts {oops','*','p[0] foo']) {
    const data=example(1);data.ports[0].name=name;
    assert.throws(()=>xdcDraft(data));
  }
});
test('电源和模拟单独复核无问题时仍不输出空 XDC',()=>{
  const data=example(1);
  data.ports=data.ports.filter(p=>['power','ground','analog'].includes(p.kind));
  assert.deepEqual(analyze(data),[]);
  assert.ok(xdcDraft(data).reason);
});
test('明确差分标准无配对资料时不分配、不放行',()=>{
  for(const name of ['LVDS','LVDS_25','DIFF_SSTL18_I','TMDS_33']){
    const data=corrected();
    data.ports.shift();
    const clock=data.ports[0];
    Object.assign(clock,{pair:'',polarity:'',standard:name,locked:false});
    for (const p of data.pins.filter(p=>p.kind==='clock'))p.standards=name;
    assert.ok(analyze(data).some(i=>i.code==='DIFF_GROUP_REQUIRED'));
    assert.equal(artifacts(data)['draft.xdc'],undefined);
    clock.pin='';assert.equal(suggest(data).ports[0].pin,'');
  }
});
test('同一标识符不能同时是标量和位向量，顺序无关',()=>{
  for(const names of [['data[0]','data'],['data','data[1]']]){
    assert.throws(()=>parsePorts('name\n'+names.join('\n')),/标量/);
    assert.throws(()=>normalizeProject({name:'t',ports:names.map(name=>({name})),pins:[]}),/标量/);
  }
});
test('单脚电压冲突时自动分配和匹配筛选共同避开整组',()=>{
  const data=normalizeProject({name:'t',pins:['A1','A2'].map(pin=>({pin,bank:'0',voltage:1.8,direction:'input',standards:'LVCMOS18|LVCMOS33'})),
    ports:[{name:'a',pin:'A1',voltage:3.3,direction:'input',standard:'LVCMOS33'},{name:'b',voltage:1.8,direction:'input',standard:'LVCMOS18'}]});
  assert.deepEqual([...disputedBanks(data)],['0']);
  assert.equal(suggest(data).ports[1].pin,'');
});
test('独立 RTL 对照可定位漏位、冗余端口与方向错误，排除表内模拟和电源端口',()=>{
  const data=example(1),before=structuredClone(data);
  const result=compareTop(data,parseRTL('module top(input [6:0] din, input irq, output extra);endmodule'));
  assert.equal(result.matched,7);
  assert.equal(result.excludedTablePorts.length,6);
  assert.equal(result.differences.find(r=>r.name==='din[7]').code,'TABLE_ONLY');
  assert.equal(result.differences.find(r=>r.name==='extra').code,'RTL_ONLY');
  assert.equal(result.differences.find(r=>r.name==='irq').code,'DIRECTION');
  assert.deepEqual(before,data);
});
test('随包的两个工程、端口/管脚表和顶层 RTL 可离线复核',async()=>{
  const text=name=>readFile(new URL('../tools/pinplan/examples/'+name,import.meta.url),'utf8');
  assert.deepEqual(JSON.parse(await text('sensor-hub.json')),example());
  assert.deepEqual(JSON.parse(await text('qfn32.json')),example(1));
  assert.deepEqual(parsePins(await text('pins.csv')),example().pins);
  assert.deepEqual(parsePorts(await text('ports.csv')),example().ports);
  assert.equal(parseRTL(await text('top.sv')).length,11);
});
