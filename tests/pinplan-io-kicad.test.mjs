import test from 'node:test';
import assert from 'node:assert/strict';
import { parseKiCadPCB as read } from '../tools/pinplan/io-kicad.mjs';

const pad=(pin='01',net='(net 1 "N1")',kind='smd',layers='F.Cu F.Paste')=>
 `(pad "${pin}" ${kind} rect (at 0 0) (size 1 1) (layers ${layers}) ${net})`;
const fp=(ref='U1',pads=pad(),extra='')=>
 `(footprint "Analog:QFN" (property "Reference" "${ref}" (at 0 0) (layer "F.SilkS")) ${pads} ${extra})`;
const nets='(net 0 "") (net 1 "N1") (net 2 "n1")';
const pcb=(parts=fp(),table=nets,version='20240108')=>
 `(kicad_pcb (version ${version}) (generator "pcbnew") ${table} ${parts})`;
const node=(ref='U1',pin='01',extra='')=>`(node (ref ${ref}) (pin "${pin}") ${extra})`;
const wire=(code='1',name='N1',nodes=node())=>`(net (code "${code}") (name "${name}") ${nodes})`;
const netlist=(list=wire(),catalog='(components (comp (ref U1)) (comp (ref J1)))',v='E')=>
 `(export (version "${v}") ${catalog} (nets ${list}))`;
const pins=a=>a.contacts.map(t=>[t.ref,t.pin,t.net]);
const reject=(s,options)=>assert.throws(()=>read(s,options),/KiCad/);
const count=a=>assert.equal(a.stats.padCount,a.contacts.length+a.stats.ignoredPads+a.stats.mergedPads+a.stats.excludedContacts);

test('KiCad 5 · module、非引号网名、引号内括号与隐藏的旧式位号',()=>{
 const board=`(kicad_pcb (version 20171130) (host pcbnew 5.1.5)
 (net 0 "") (net 1 +3V3) (net 2 "Net-(U3-PadA01)")
 (module Lib:IC (layer F.Cu) (fp_text reference U3 (at 1 2) (layer F.SilkS) hide)
   (pad A01 thru_hole circle locked (layers *.Cu) (net 2 "Net-(U3-PadA01)"))
   (pad A1 smd roundrect (layers F.Cu) (net 1 +3V3))
   (pad 007 smd rect (layers B.Cu) (net 0 ""))))`;
 const a=read('\uFEFF'+board.replaceAll('\n','\r\n'));
 assert.equal(a.version,'20171130');assert.equal(a.format,'kicad_pcb');
 assert.deepEqual(pins(a),[['U3','A01','Net-(U3-PadA01)'],['U3','A1','+3V3'],['U3','007',null]]);
 assert.equal(a.stats.unconnected,1);count(a);
});
test('KiCad 6 至 9 · 保留大小写和前导零，按编号核对名称，折叠同网焊盘',()=>{
 const a=read(pcb(fp('U01',pad()+pad()+pad('1','(net 2 "n1")'))+fp('u01',pad('A3',''))));
 assert.deepEqual(pins(a),[['U01','01','N1'],['U01','1','n1'],['u01','A3',null]]);
 assert.equal(a.stats.mergedPads,1);assert.equal(a.stats.netCount,2);count(a);
 for(const bad of ['(net 1 "n1")','(net 1)','(net "N1")','(net 01 "N1")','(net 3 "N1")','(net 1 "")',
   '(net 0 "N1")','(net 1 N1 N1)','(net 1 N1) (net 1 N1)','(net "1" N1)'])reject(pcb(fp('U1',pad('01',bad))));
 for(const extra of ['(net 1 "Other")','(net 3 "N1")','(net 0 "")','(net -1 "X")','(net 3 "")'])reject(pcb(fp(),nets+extra));
});
test('KiCad 10 · 直接网名、数字引号名、中文、转义与省略网络',()=>{
 const value=String.raw`/控制器/CLK (A) \"B\" \\ 线`;
 const body=fp('J1',pad('P1',`(net "${value}")`)+pad('P2','(net "005")')+pad('P3',''),'(jumper_pad_groups ("P1" "P3"))');
 const a=read(pcb(body,'','20260206'));
 assert.deepEqual(pins(a),[['J1','P1','/控制器/CLK (A) "B" \\ 线'],['J1','P2','005'],['J1','P3',null]]);
 for(const bad of ['(net "")','(net 5)','(net GND)','(net "ABC" "P")'])reject(pcb(fp('J1',pad('A',bad)),'','20260206'));
 reject(pcb(body,nets,'20260206'));count(a);
});
test('KiCad · 不将无铜、机械、无编号和无连接标记误作可用网',()=>{
 const a=read(pcb(fp('MCU',pad('01','')+pad('02','(net 3 "unconnected-(U1-Pad02)")')+
   pad('03','(net 2 n1) (pintype "passive+no_connect")')+pad('','', 'np_thru_hole')+
   pad('','', 'smd','F.Paste')+pad('05','(net 0 "")')+pad('07')),nets+' (net 3 "unconnected-(U1-Pad02)")'));
 assert.equal(a.stats.ignoredPads,2);assert.equal(a.stats.unconnected,4);assert.equal(a.stats.netCount,1);
 assert.deepEqual(pins(a).map(t=>t[2]),[null,null,null,null,'N1']);count(a);
 reject(pcb(fp('U1',pad(''))));reject(pcb(fp('U1',pad('7','(net 1 N1)','smd','F.Paste'))));
 reject(pcb(fp('U1',pad('1','(net 1 N1)','np_thru_hole'))));reject(pcb(fp('U1',pad('1',''))+fp('U1',pad('2'))));
});
test('KiCad · 重复位号和差异网络拒绝，指定器件不掩盖原文件矛盾',()=>{
 const good=pcb(fp('J1')+fp('U1',pad()+pad()+pad('1','')));
 const a=read(good,{refs:['U1']});
 assert.deepEqual(pins(a),[['U1','01','N1'],['U1','1',null]]);count(a);
 assert.equal(a.stats.excludedComponents,1);assert.equal(a.stats.excludedContacts,1);
 for(const refs of [[],['U1','U1'],['u1'],[null],['J1','U9'],[' U1'],['J1','']])reject(good,{refs});
 reject(good,{pins:['U1']});reject(good,null);
 for(const bad of [fp()+fp(),fp('U1',pad()+pad('01','(net 2 n1)')),fp('U1',pad()+pad('01','')),
   fp('U1',pad(),'(fp_text reference U1)'),fp('U1',pad(),'(property "Reference" "U2")'),fp('REF**'),fp('U?'),fp(''),fp('U 1')]){
  reject(pcb(bad+fp('J1')),{refs:['J1']});
 }
});
test('KiCad · 接地缝合过孔只排除明确 board_only 的非器件单孔图案',()=>{
 const via=`(footprint "lib:StitchingVia-0.3mm" (property "Reference" "STITCH1")
 (attr through_hole board_only exclude_from_pos_files exclude_from_bom)
 ${pad('1','(net 3 "GND")','thru_hole')})`;
 const table=nets+' (net 3 "GND")',a=read(pcb(via+via+fp(),table));
 assert.deepEqual(pins(a),[['U1','01','N1']]);assert.equal(a.stats.stitchingVias,2);assert.equal(a.stats.ignoredFootprints,2);count(a);
 for(const edit of [via.replace('board_only',''),via.replace('STITCH1','U1'),via.replace('thru_hole','smd'),via.replace('(net 3 "GND")','(net 1 N1)')]){
  reject(pcb(edit+edit+fp('U2'),table));
 }
 reject(pcb(via+fp('STITCH1'),table));reject(pcb(fp('STITCH1')+via,table));
});
test('KiCad 网表 · D / E 版本按器件与网络归组，仅读取 nets/node',()=>{
 for(const version of ['D','E']){
  const sample=netlist(wire('1','CLK',node()+node()+node('J1','A7'))+wire('2','N/C',node('U1','1','(pintype "no_connect")')),undefined,version);
  const a=read(sample.replace('(nets','(libparts (libpart (pins (pin (num "98"))))) (nets'));
  assert.equal(a.format,'kicad_net');assert.equal(a.version,version);assert.equal(a.stats.mergedPads,1);
  assert.deepEqual(pins(a),[['U1','01','CLK'],['U1','1',null],['J1','A7','CLK']]);count(a);
 }
 const small='(export (version D) (nets (net (code 1) (name GND) (node (ref R1)(pin 01)))))';
 assert.deepEqual(pins(read(small)),[['R1','01','GND']]);
});
test('KiCad 网表 · 悬空位号、漏脚号、重复电气声明和错版均拒绝',()=>{
 for(const input of [netlist(wire('1','N',node('R1'))),netlist(wire('1','N','(node (ref U1))')),
  netlist(wire('1','N',node('U1','1','(ref J1)'))),netlist(wire('1','N','')),
  netlist(wire()+wire('2','N2')),netlist(wire()+wire('2','N1',node('J1'))),
  netlist(wire()+wire('1','N2',node('J1'))),netlist(wire(),'(components (comp (ref U1)) (comp (ref U1)))'),
  netlist().replace('(version "E")','(version "C")'),netlist().replace('(nets','(nets (net (code 0))) (nets')])reject(input);
});
test('KiCad · 完整表达式和字符边界，截断和引号内伪造字段均不误读',()=>{
 const raw=pcb(fp('U1',pad(),String.raw`(fp_text user "(pad \"FAKE\" smd circle (net 2 n1))")`));
 assert.deepEqual(pins(read(raw)),[['U1','01','N1']]);
 for(let i=0;i<raw.length;i++)reject(raw.slice(0,i));
 for(const bad of [raw+raw,raw+'extra',')'+raw,raw+')',raw.slice(0,-1)+'(foo "bad\\)',raw.replace('U1','U\uFFFD1'),raw.replace('N1','\uD800'),
  raw.replace('U1','U\u200B1'),raw.replace('U1','U\u00001'),raw.replace('U1','U\\n1'),raw.replace('U1','U\\q1'),
  raw.replace('U1','U1"J1'),raw.replace('U1','U1" "J1'),raw.replace('U1',' U1'),raw.replace('(generator','(x '.repeat(130)+')'.repeat(130)+'(generator'),
  pcb(fp()+pad('5')),pcb(fp('U1',pad(),'(net 2 n1)')),pcb(fp('U1',pad('02','','smd',''))),
  pcb(fp('U1',pad('1','(pintype "no_connect ")'))),pcb(fp('U1',pad(),'(property "text" "'+'\\\\'.repeat(32769)+'")')),
  netlist(node()+wire()),netlist().replace('(nets','(net (code 2)) (nets'),netlist().replace('(comp (ref J1))',node('J1')),
  '(kicad_sch (version 20240108))','<export version="E"></export>',null,0,{}])reject(bad);
});
test('KiCad · 特殊属性名不污染对象，位号和网络是分开的标识符',()=>{
 const raw=pcb(fp('__proto__',pad('a:b','(net 3 constructor)'))+fp('a:b',pad('__proto__','(net 2 n1)')),nets+' (net 3 constructor)');
 const a=read(raw);assert.equal(a.contacts.length,2);
 assert.deepEqual(pins(a),[['__proto__','a:b','constructor'],['a:b','__proto__','n1']]);
 assert.equal(Object.prototype.pin,undefined);count(a);
});
