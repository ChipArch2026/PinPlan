import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parsePorts, parsePins, parseRTL, normalizeProject, pinsCSV, portsCSV
} from '../tools/pinplan/inputs.mjs';

const names = rows => rows.map(p => p.name);
const empty = {name:'离线 IO',pins:[],ports:[]};

test('空工程及空表头可往返，不将空文件解释成替换工程', () => {
  assert.deepEqual(normalizeProject(empty),empty);
  assert.deepEqual(parsePorts(portsCSV([])),[]);
  assert.deepEqual(parsePins(pinsCSV([])),[]);
  assert.throws(() => parsePorts(''),/表头/);
  assert.throws(() => parsePins('\r\n'),/表头/);
});

test('仅有名称时保持缺失的电气数据，普通管脚统一大写', () => {
  const [p] = parsePorts('name\ncount[2]\n');
  assert.deepEqual(p,{name:'count[2]',direction:'',kind:'io',voltage:'',standard:'',drive:'',slew:'',pull:'',pair:'',polarity:'',pin:'',locked:false});
  assert.deepEqual(parsePins('pin\na02\n12').map(p => p.pin),['A02','12']);
});

test('中文列、可选单位、BOM、方向别名及锁定值可识别', () => {
  const [p] = parsePorts('\uFEFF端口名,方向,类型,电压(V),IO标准,驱动电流(mA),边沿速率,上下拉,管脚号,是否锁定\r\n  sda ,双向,数字,1.80 V,lvcmos18,4 mA,slow,up,c1,是');
  assert.deepEqual(p,{name:'sda',direction:'inout',kind:'io',voltage:'1.8',standard:'LVCMOS18',drive:'4',slew:'SLOW',pull:'UP',pair:'',polarity:'',pin:'C1',locked:true});
  assert.deepEqual(parsePorts('name,direction,locked\none,out,0\ntwo,in,1').map(p => [p.direction,p.locked]),[['output',false],['input',true]]);
});

test('支持制表符、英文表头别名和管脚允许标准列表', () => {
  const pins = parsePins('package_pin\tpad\tIO Bank\tVCCIO\tIO_Standards\tMax Drive (mA)\nD1\tIO_4\tB\t1.8\tlvcmos18 | LVDS | LVCMOS18\t12');
  assert.deepEqual(pins,[{pin:'D1',pad:'IO_4',bank:'B',voltage:'1.8',standards:'LVCMOS18|LVDS',maxDrive:'12',pair:'',polarity:'',kind:'io',direction:''}]);
});

test('带逗号、引号和中文的 PAD 或差分组可往返', () => {
  const pins = parsePins('pin,pad,bank,pair,polarity\n"A4","IO, ""甲""",2,"组, 二",p\n');
  assert.equal(pins[0].pad,'IO, "甲"');
  assert.equal(pins[0].polarity,'P');
  assert.deepEqual(parsePins(pinsCSV(pins)),pins);
  const ports = parsePorts('port,direction,kind,voltage,standard,drive,slew,pull,pair,polarity,pin,locked\nout_p,output,io,2.50,LVDS,8,FAST,NONE,"组, 二",P,a4,TRUE');
  assert.deepEqual(parsePorts(portsCSV(ports)),ports);
});

test('工程导入不修改原始对象，规范化幂等', () => {
  const raw = {name:'  abc  ',pins:[{pin:12,bank:0,voltage:1.8,maxDrive:4}],ports:[{name:'a',pin:12,locked:1}]};
  const fixed = normalizeProject(raw);
  assert.equal(fixed.name,'abc');
  assert.equal(fixed.pins[0].bank,'0');
  assert.equal(fixed.ports[0].locked,true);
  assert.equal(raw.pins[0].pin,12);
  assert.deepEqual(normalizeProject(fixed),fixed);
});

test('输入层保留有证据的负电源、0 V 地、带小数的驱动值', () => {
  const pins = parsePins('pin,kind,voltage,maxDrive\n1,power,-1.80V,\n2,ground,0,\n3,io,.9,.4mA\n4,analog,-0.000001,');
  assert.deepEqual(pins.map(p => p.voltage),['-1.8','0','0.9','-0.000001']);
  assert.equal(pins[2].maxDrive,'0.4');
  assert.deepEqual(parsePins(pinsCSV(pins)),pins);
});

test('未知字段、空必填字段、隐式对象和非法枚举均拒绝', () => {
  for (const raw of [null, [], {}, {...empty,name:''}, {...empty,schemaVersion:1}, {...empty,ports:null},
    {...empty,pins:[{pin:'c',unknown:1}]}, {...empty,ports:[{name:'abc',locked:'maybe'}]},
    {...empty,ports:new Array(1)}, {...empty,pins:[{pin:'a',bank:{}}]}, {...empty,ports:[{name:'abc',voltage:null}]}]) {
    assert.throws(() => normalizeProject(raw));
  }
  for (const [k,v] of [['kind','reserved'],['direction','left'],['slew','fastest'],['pull','yes'],['polarity','X'],['standard','A|B'],['pin','Q*']]) {
    assert.throws(() => parsePorts('name,' + k + '\na,' + v));
  }
  assert.throws(() => parsePins('pin,standards\nA,ABC||DEF'),/标准/);
});

test('不允许重复端口和大小写归一后相同的管脚，多个端口指向同一管脚留给规则引擎', () => {
  assert.throws(() => parsePins('pin\n\na1\nA1'),/4 行.*3 行重复/);
  assert.throws(() => parsePorts('name\nData[0]\nData[0]'),/重复/);
  assert.equal(parsePorts('name,pin\nData,d1\ndata,D1').length,2);
});

test('损坏的 CSV 给出行号和失败原因', () => {
  for (const [source,why] of [['name,garbage\nx,b',/未知列/],['name,port\na,b',/重复表头/],['name,dir\nabc',/列数/],
    ['name,dir\n,input',/缺少 name/],['name\na"b',/引号/],['name\n"unclosed',/未闭合/],['name\n"x"x',/多余字符/],
    ['dir\ninput',/缺少 name/],['name,dir\nx,input,extra',/列数/]]) {
    assert.throws(() => parsePorts(source),why);
  }
  assert.throws(() => parsePorts('name\n仿\uFFFD'),/UTF-8/);
});

test('拒绝 CSV 公式前缀、危险数值、双向字符和无效标识符', () => {
  for (const pad of ['=X','   @cmd','+a','-1+2','＝1+1','\u200B=1','ABC\u202Edef','abc\ndef']) {
    assert.throws(() => pinsCSV([{pin:'A1',pad}]));
  }
  for (const value of ['=1','-1+1','@sum','NaN','Infinity','1e-3','0x12','0.0000001','1.80000000000001','2mV','1000001']) {
    assert.throws(() => parsePins('pin,voltage\nB,' + value));
  }
  for (const value of ['0','-1','1k','3 V']) assert.throws(() => parsePorts('name,drive\na,'+value));
  for (const name of ['a*','a[0:2]','foo[]','a[00]','a;puts','a][','{x}','a|z','@x']) {
    assert.throws(() => portsCSV([{name}]));
  }
});

test('4 Mi 字符、4096 行和字段长度边界明确', () => {
  assert.throws(() => parsePorts(' '.repeat(4194305)),/4 Mi/);
  assert.throws(() => parsePins('pin\n'+'a'.repeat(129)),/过长/);
  assert.throws(() => parsePorts('name\n' + Array.from({length:4097},(_,i) => 'p'+i).join('\n')),/4096/);
  assert.throws(() => normalizeProject({...empty,ports:new Array(4097)}),/4096/);
});

test('ANSI 方向和单维总线继承，保留降序、升序与单个位索引', () => {
  const ports = parseRTL('module top(input wire clk, a, output logic signed [2:1] data, echo, inout tri [0:2] bus, input [0:0] endbit); endmodule');
  assert.deepEqual(names(ports),['clk','a','data[2]','data[1]','echo[2]','echo[1]','bus[0]','bus[1]','bus[2]','endbit[0]']);
  assert.deepEqual(ports.map(p => p.direction),['input','input','output','output','output','output','inout','inout','inout','input']);
  assert.ok(ports.every(p => p.kind === 'io' && !p.voltage && !p.pin && !p.standard && !p.locked));
});

test('RTL 参数列表可以含表达式，未知参数宽度明确拒绝', () => {
  const rtl = 'module automatic t #(parameter N=4, M=(N+1)) (input [3:0] req, output reg ack); endmodule';
  assert.deepEqual(names(parseRTL(rtl)),['req[3]','req[2]','req[1]','req[0]','ack']);
  assert.throws(() => parseRTL(rtl.replace('[3:0]','[N-1:0]')),/参数化/);
});

test('忽略注释、字符串、timescale、default_nettype 和函数内部方向', () => {
  const source = '\x60timescale 1ns / 1ps\r\n\x60default_nettype none\n' +
    '// module wrong(input x); endmodule\n' +
    'module top(input /* ,del */ a, output b);\n' +
    'initial $display("endmodule // module fake (input z); /* ");\n' +
    'function foo; input x; begin foo=x; end endfunction\n' +
    'endmodule\n\x60default_nettype wire\n';
  assert.deepEqual(names(parseRTL(source)),['a','b']);
});

test('非 ANSI 按模块头顺序展开，屏蔽 task 形参', () => {
  const source = 'module t(clk, z, a, io); output [1:0] z,a; inout io; input clk; task local_task; input x; endtask endmodule';
  assert.deepEqual(names(parseRTL(source)),['clk','z[1]','z[0]','a[1]','a[0]','io']);
});

test('多模块必须精确指定顶层名，不导入其他模块的端口', () => {
  const source = 'module sub(input [W-1:0] bus);endmodule\nmodule top(output logic q);endmodule';
  assert.throws(() => parseRTL(source),/指定顶层/);
  assert.throws(() => parseRTL(source,'missing'),/未找到/);
  assert.deepEqual(names(parseRTL(source,'top')),['q']);
  assert.throws(() => parseRTL(source + ' module top(input x);endmodule','top'),/重复模块/);
});

test('RTL 拒绝不完整声明、重复端口和不支持的接口形态，不做部分导入', () => {
  for (const source of [
    'module t(input a);', 'module t(input a);endmodule /*', 'module t(input a);initial $display("oops); endmodule',
    'module t(input a,output a);endmodule','module t(input [1:0] a,a);endmodule',
    'module t(input a); output b; endmodule','module t(a,input b); input a; endmodule',
    'module t(a,b); input a; endmodule','module t(a); input a,b; endmodule','module t(a); input a; output a; endmodule',
    'module t(a,a); input a; endmodule','module t(a); input a endmodule',
    'module t(input a,); endmodule','module t(input a, output foo.bar); endmodule',
    'module t(input [1:0][3:0] a); endmodule','module t(input foo_t a); endmodule',
    'module t(input wire); endmodule','module t(input a[1:0]); endmodule',
    'module t(); endmodule','module t; endmodule','\x60ifdef TEST\nmodule t(input a);endmodule\n\x60endif'
  ]) assert.throws(() => parseRTL(source),undefined,source);
});

test('总线展开前检查数量和索引，不让异常位宽撑爆表格', () => {
  assert.equal(parseRTL('module t(output [0:4095] a);endmodule').length,4096);
  assert.throws(() => parseRTL('module t(input a, output [4095:0] b);endmodule'),/4096/);
  assert.throws(() => parseRTL('module t(input [999999999999999:0] a);endmodule'),/索引/);
});

test('非 ANSI 分离声明的寄存器范围必须与端口一致', () => {
  const valid = 'module m(clk, data); output [2:0] data; input clk; reg signed [2:0] data; wire [N-1:0] intern; endmodule';
  assert.deepEqual(names(parseRTL(valid)),['clk','data[2]','data[1]','data[0]']);
  for (const body of ['output q; reg [7:0] q;', 'output [2:0] q; reg [0:2] q;', 'output q; wire [W-1:0] q;', 'reg [2:0] q; output q;']) {
    assert.throws(() => parseRTL('module m(q); '+body+' endmodule'),/声明/);
  }
});
