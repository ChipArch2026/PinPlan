import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { normalizeProject } from '../tools/pinplan/inputs.mjs';
import { parseAsicCSV } from '../tools/pinplan/asic.mjs';
import { parseOASnapshot,parseOAMap } from '../tools/pinplan/oa-input.mjs';
import { parsePlannerCSV,plannerCSV,normalizePlannerRows,auditIOLibrary } from '../tools/pinplan/io-library.mjs';

const read=file=>readFileSync(new URL('../tools/pinplan/examples/'+file,import.meta.url),'utf8');
const lib=()=>parseAsicCSV('cells',read('cells.csv'));
const map=cell=>({cell,lib:'PP_DEMO',master:cell,west:'R90',south:'R180',east:'R270',north:'R0'});
const macros=(name,x=105,y=155)=>'MACRO '+name+'\n CLASS PAD OUTPUT ;\n SIZE '+x+' BY '+y+' ;\nEND '+name+'\n';
const audit=(c={},options={},m=map('DIO18'))=>auditIOLibrary([{...lib()[0],...c}],[m],options);
const missing={width:null,depth:null};
const run=(key,s)=>parsePlannerCSV(key,s);
const oa=()=>parseOASnapshot(read('bridge-oa.tsv'));

test('模块表 · 支持以裸片中心为原点的负数、单位、带引号的中文层次名及制表符',()=>{
  const text='\uFEFF模块名,X坐标(µm),Y坐标\r\n"顶层/A,区 1",−15,2e1\r\n';
  assert.throws(()=>run('modules',text),/坐标/);
  const a=run('modules',text.replace('−15','-15.5 微米'));
  assert.deepEqual(a,[{name:'顶层/A,区 1',x:-15.5,y:20}]);
  assert.deepEqual(run('modules',plannerCSV('modules',a)),a);
  assert.deepEqual(run('modules','模块\tx\ty\nA\t+10um\t-0\n'),[{name:'A',x:10,y:0}]);
  for(const s of ['name,x\nA,1','name,x,y\nA,,1','name,x,y\nA,1e-500,1','name,x,y\nA,0,10000001'])
    assert.throws(()=>run('modules',s));
});

test('约束表 · 总线位名归一化、默认权重、可选手选单元与未绑定模块',()=>{
  const rows=run('links','端口,模块,权重,指定边,指定单元\ndin<2>,A,2.25,e,DIO18\nrst_n,,,,\nclk$en,top/A,,W,\n');
  assert.deepEqual(rows,[{port:'din[2]',module:'A',weight:2.25,side:'E',cell:'DIO18'},
    {port:'rst_n',module:'',weight:1,side:'',cell:''},{port:'clk$en',module:'top/A',weight:1,side:'W',cell:''}]);
  assert.deepEqual(run('links',plannerCSV('links',rows)),rows);
  assert.throws(()=>run('links','port\ndin[2]\ndin<2>\n'),/重复/);
  for(const port of ['din[2:0]','din<3:0>','d[01]','d[-1]','data[1][2]','@test','1pin','d <2>'])
    assert.throws(()=>normalizePlannerRows('links',[{port}]));
  for(const weight of [0,-5,Infinity,NaN,'1um','1e-500','1E99',true])
    assert.throws(()=>normalizePlannerRows('links',[{port:'x',weight}]),/权重/);
  assert.throws(()=>normalizePlannerRows('links',[{port:'x',side:'WS'}]),/side/);
});

test('原生映射 · 八种 OA 朝向可往返，允许空白，原生标识拒绝路径及表达式',()=>{
  const rows=run('masters','逻辑单元,库名,主单元,W,S,E,N\nDIO18,lib.1,IO$18,r90,r180,r270,r0\nA,L,A,MXR90,MY,MYR90,MX');
  assert.deepEqual(rows[1],{cell:'A',lib:'L',master:'A',west:'MXR90',south:'MY',east:'MYR90',north:'MX'});
  assert.deepEqual(run('masters',plannerCSV('masters',rows)),rows);
  assert.equal(run('masters','cell,lib,master\nA,PDK,ANA')[0].north,'');
  for(const bad of [{north:'R45'},{lib:'../db'},{master:'a/b'},{master:'a()'},{lib:'x y'},{lib:''},{master:'x"'}])
    assert.throws(()=>normalizePlannerRows('masters',[{...map('X'),...bad}]));
});

test('三类表统一校验 · 重复列、未知列、公式和控制符均被拒绝',()=>{
  for(const key of ['__proto__','bad','constructor',null])assert.throws(()=>normalizePlannerRows(key,[]),/规划表名/);
  for(const text of ['port,端口\nA,B','port,invalid\nA,2','port,weight\nA,1,2','port,weight\nA',
    'port\n"B"x','port\n"X','port\nX\x00','port\nA\nA','port,module\nX,＋1','port,module\nX,\u200Bfoo'])
    assert.throws(()=>run('links',text));
  assert.throws(()=>normalizePlannerRows('masters',[{cell:'A',unknown:1}]),/未知/);
  assert.throws(()=>run('modules','name,x,y\nA,0,0\nA,1,1'),/重复/);
  assert.throws(()=>normalizePlannerRows('links',Array(4097)),/4096/);
  assert.throws(()=>run('links','port\n'+'电'.repeat(1400000)),/4 MiB/);
  for(const key of ['links','modules','masters'])assert.deepEqual(run(key,plannerCSV(key,[])),[]);
});

test('IO 库核对 · 7 种电气声明与 26 个 OA 实例一致，TSV 与对象接口结果相同',()=>{
  const cells=lib(),masters=cells.map(c=>map(c.cell)),snapshot=oa();
  const old=structuredClone({cells,masters,snapshot});
  const result=auditIOLibrary(cells,masters,{oa:snapshot});
  assert.deepEqual(result,auditIOLibrary(cells,masters,{oa:read('bridge-oa.tsv')}));
  assert.deepEqual(result.cells,cells);assert.deepEqual(result.issues,[]);
  assert.equal(result.rows.reduce((n,r)=>n+r.instances,0),26);
  for(const row of result.rows){
    assert.equal(row.status,'ok');assert.equal(row.usable,true);
    assert.deepEqual(row.nativeSides,['W','S','E','N']);
    assert.deepEqual(row.sources,{width:'cells',depth:'cells'});
    assert.deepEqual(row.evidence.map(t=>t.source),['cells','OA']);
  }
  const p=JSON.parse(read('asic32.json'));p.asic.cells=result.cells;
  assert.deepEqual(normalizeProject(p).asic.cells,cells);
  assert.deepEqual({cells,masters,snapshot},old);
});

test('IO 库核对 · LEF 尺寸与 OA 一致时按缺项补齐，类型和方向仅取声明',()=>{
  const opts={lef:macros('DIO18'),oa:oa()};
  const a=audit({width:null,direction:'input',maxDrive:''},opts);
  assert.deepEqual(a.issues,[]);assert.deepEqual(a.rows[0].sources,{width:'LEF',depth:'cells'});
  assert.equal(a.cells[0].width,105);assert.equal(a.cells[0].direction,'input');
  assert.equal(a.cells[0].maxDrive,'');
  const b=audit({...missing,kind:'',voltage:'',standards:'',maxDrive:'',direction:''},opts);
  assert.equal(b.cells[0].kind,'');assert.equal(b.cells[0].voltage,'');
  assert.equal(b.cells[0].direction,'');assert.equal(b.rows[0].usable,false);
  assert.ok(b.issues.some(t=>t.code==='IO_KIND_MISSING'));
  assert.deepEqual(auditIOLibrary([],[],{lef:opts.lef}).cells,[]);
});

test('IO 库核对 · 外部尺寸相互冲突不能填空，既有尺寸冲突不能覆盖或自动选用',()=>{
  const opts={lef:read('io-demo.lef'),oa:oa()},cells=lib(),masters=cells.map(c=>map(c.cell));
  const result=auditIOLibrary(cells,masters,opts);
  assert.deepEqual(result.cells,cells);assert.equal(result.issues.length,6);
  assert.deepEqual(result.rows.filter(t=>!t.usable).map(t=>t.cell),['DIO18','CLK18','DIO33']);
  assert.ok(result.issues.every(i=>i.level==='error'&&i.code.endsWith('_CONFLICT')));
  const blank=audit(missing,opts);
  assert.equal(blank.cells[0].width,null);assert.equal(blank.cells[0].depth,null);
  assert.deepEqual(blank.rows[0].nativeSides,[]);
});

test('IO 库核对 · 真实 master 名称优先，其他库同名实例或逻辑别名不足以提供物理尺寸',()=>{
  const m={...map('DIO18'),lib:'MY_LIB',master:'P18'};
  const a=audit(missing,{lef:macros('DIO18'),oa:oa()},m);
  assert.equal(a.cells[0].width,null);assert.equal(a.rows[0].instances,0);assert.equal(a.rows[0].usable,false);
  const b=audit(missing,{lef:macros('P18',11,20)+macros('DIO18',50,60)},m);
  assert.equal(b.cells[0].width,11);assert.equal(b.cells[0].depth,20);assert.equal(b.rows[0].usable,true);
  const other=audit(missing,{oa:oa()},{...map('DIO18'),lib:'OTHER'});
  assert.equal(other.cells[0].width,null);assert.equal(other.rows[0].instances,0);
});

test('IO 库核对 · 反算镜像与转向外框，支持主单元 Y 为沿边方向',()=>{
  const s=oa();
  s.instances=s.instances.filter(t=>t.cell==='DIO18');
  for(const i of s.instances)i.orient=i.orient==='R90'?'MXR90':'MY';
  const b=audit(missing,{oa:s});
  assert.equal(b.cells[0].width,105);assert.equal(b.cells[0].depth,155);
  assert.deepEqual(b.rows[0].sources,{width:'OA',depth:'OA'});assert.deepEqual(b.issues,[]);
  const m={...map('DIO18'),west:'MX',south:'R90',east:'MY',north:'MXR90'};
  const c=audit(missing,{lef:macros('DIO18',155,105)},m);
  assert.equal(c.cells[0].width,105);assert.equal(c.cells[0].depth,155);assert.deepEqual(c.issues,[]);
  const d=audit({}, {},{...map('DIO18'),north:'R90'});
  assert.equal(d.rows[0].usable,false);assert.equal(d.issues[0].code,'IO_AXIS_CONFLICT');
  assert.equal(audit({width:155},{},{...map('DIO18'),north:'R90'}).rows[0].usable,true);
});

test('IO 库核对 · 对同一个 master 的不同实例进行交叉核对，绑定朝向和逻辑别名冲突可追踪',()=>{
  const s=oa();
  s.instances[0].x2+=2;
  const a=audit(missing,{oa:s});
  assert.ok(a.issues.some(t=>t.code==='IO_OA_EXTENT'));assert.equal(a.cells[0].width,null);
  const bound=oa();bound.bindings=parseOAMap('bindings',read('bindings.csv'));
  bound.instances[0].orient='MX';
  const b=audit({},{oa:bound});
  assert.ok(b.issues.some(t=>t.code==='IO_OA_ORIENTATION'));assert.equal(b.rows[0].usable,false);
  const wrong=oa();wrong.masters=parseOAMap('masters',read('masters.csv'));
  wrong.masters[0].ioCell='DIO33';
  const mismatch=audit(missing,{oa:wrong});
  assert.ok(mismatch.issues.some(t=>t.code==='IO_OA_ALIAS'));
  assert.equal(mismatch.cells[0].width,null);
  const genuine=oa();genuine.masters=parseOAMap('masters',read('masters.csv'));
  const c=auditIOLibrary([{...lib()[0],...missing}],[],{oa:genuine});
  assert.equal(c.rows[0].sources.width,'OA');assert.deepEqual(c.rows[0].nativeSides,[]);
  const boundVertical=oa();boundVertical.instances=[boundVertical.instances[0]];
  boundVertical.masters=genuine.masters;
  boundVertical.bindings=[{instance:boundVertical.instances[0].name,pad:'PAD_X',side:'W',locked:true}];
  const d=auditIOLibrary([{...lib()[0],...missing}],[],{oa:boundVertical});
  assert.equal(d.cells[0].width,155);assert.equal(d.cells[0].depth,105);
});

test('IO 库核对 · 逻辑候选独立于原生朝向，禁止保留或不完整单元参与自动选型',()=>{
  const fullyDeclared=auditIOLibrary(lib());
  assert.equal(fullyDeclared.issues.length,0);assert.ok(fullyDeclared.rows.every(r=>r.usable&&!r.nativeSides.length));
  const partial=audit({}, {},{cell:'DIO18',lib:'PP_DEMO',master:'DIO18',west:'R90'});
  assert.deepEqual(partial.rows[0].nativeSides,['W']);
  for(const [changes,code] of [[{direction:''},'IO_DIRECTION_MISSING'],[{kind:''},'IO_KIND_MISSING'],
      [{voltage:''},'IO_VOLTAGE_MISSING'],[{standards:''},'IO_STANDARDS_MISSING'],[{maxDrive:''},'IO_DRIVE_MISSING'],
      [{voltage:'0'},'IO_VOLTAGE_CONFLICT'],[{kind:'ground',voltage:'1.8'},'IO_VOLTAGE_CONFLICT'],
      [{depth:null},'IO_DEPTH_MISSING'],[{width:null},'IO_WIDTH_MISSING']]){
    const r=audit(changes);
    assert.ok(r.rows[0].codes.includes(code));assert.equal(r.rows[0].usable,false);
    assert.deepEqual(r.rows[0].nativeSides,[]);
  }
  assert.equal(audit({kind:'reserved'}).rows[0].usable,false);
  assert.equal(audit({kind:'power',voltage:'-1.8'}).rows[0].usable,true);
  assert.equal(audit({kind:'analog',maxDrive:'',standards:''}).rows[0].usable,true);
  assert.equal(auditIOLibrary(lib(),[map('absent')]).issues[0].code,'IO_MASTER_UNDECLARED');
});

test('IO 库核对 · 无效快照和 LEF 不能静默降级成声明表核对',()=>{
  assert.throws(()=>audit({}, {oa:'PINPLAN_OA\t1\tBROKEN'}),/OA/);
  assert.throws(()=>audit({}, {oa:{instances:[]}}),/OA/);
  assert.throws(()=>audit({}, {lef:'MACRO DIO18 CLASS PAD ; SIZE 10 BY 20 ;'}),/LEF/);
  assert.throws(()=>audit({}, {lef:false}),/LEF/);
  assert.throws(()=>auditIOLibrary([lib()[0],lib()[0]]),/重复/);
});
