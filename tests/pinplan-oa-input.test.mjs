import test from 'node:test';
import assert from 'node:assert/strict';
import {parseOASnapshot, normalizeOA, oaSnapshotTSV, oaMapCSV, parseOAMap} from '../tools/pinplan/oa-input.mjs';

const header='PINPLAN_OA\t1\tDemoLib\tDemoTop\tum\nVIEW\tschematic\tpresent\nVIEW\tlayout\tpresent\n';
const empty=header+'END\t0\t0\t0\n';
const inst='INST\tFRAME/U<0>\tIO_LIB\tDIO18\tMXR90\t-1.25\t0\t1.05e2\t55.5';
const link='LINK\tFRAME/U<0>\tPAD\tVDD!';
const term='TERM\tschematic\tbus<7:0>\tinputOutput\tcore/data<7:0>';
const raw=header+[link,term,'TERM\tlayout\tbus<7:0>\tinput\t',inst,'LINK\tFRAME/U<0>\tA<0>\ttop/n:2','END\t2\t1\t2'].join('\n')+'\n';
const read=()=>parseOASnapshot(raw);
const master={lib:'IO_LIB',cell:'DIO18',ioCell:'io18',padTerm:'PAD'};
const binding={instance:'FRAME/U<0>',pad:'PAD_1',side:'S',locked:true};
const mapHeader={masters:'lib,cell,ioCell,padTerm\n',bindings:'instance,pad,side,locked\n'};

test('OA · 任意顺序的 LINK、TERM、INST 均保留，视图同名端口互不覆盖',()=>{
  const a=read();
  assert.equal(a.lib,'DemoLib');assert.equal(a.cell,'DemoTop');
  assert.equal(a.schematic,true);assert.equal(a.layout,true);
  assert.deepEqual(a.terms,[
    {view:'schematic',name:'bus<7:0>',direction:'inout',net:'core/data<7:0>'},
    {view:'layout',name:'bus<7:0>',direction:'input',net:''}
  ]);
  assert.deepEqual(a.instances,[{name:'FRAME/U<0>',lib:'IO_LIB',cell:'DIO18',orient:'MXR90',
    x1:-1.25,y1:0,x2:105,y2:55.5,links:[{terminal:'PAD',net:'VDD!'},{terminal:'A<0>',net:'top/n:2'}]}]);
  assert.deepEqual(a.bindings,[]);assert.deepEqual(a.masters,[]);
  assert.equal(a.originX,null);assert.equal(a.originY,null);assert.equal(a.tolerance,null);
});

test('OA · 支持初始 BOM、CRLF、无末尾换行，在规范化后的 TSV 中严格往返',()=>{
  const a=read(), canonical=oaSnapshotTSV(a);
  for (const text of [raw,raw.trimEnd(),'\uFEFF'+raw.replaceAll('\n','\r\n'),canonical]){
    assert.deepEqual(parseOASnapshot(text),a);
    assert.equal(oaSnapshotTSV(parseOASnapshot(text)),canonical);
  }
  assert.match(canonical,/END\t2\t1\t2\n$/);
});

test('OA · 缺失视图、已打开的空视图和两视图均缺失保持不同状态',()=>{
  for (const schematic of [true,false]) for (const layout of [true,false]) {
    const text=empty.replace('schematic\tpresent','schematic\t'+(schematic?'present':'missing'))
      .replace('layout\tpresent','layout\t'+(layout?'present':'missing'));
    const a=parseOASnapshot(text);
    assert.equal(a.schematic,schematic);assert.equal(a.layout,layout);
    assert.deepEqual(a.terms,[]);assert.deepEqual(a.instances,[]);
    assert.equal(oaSnapshotTSV(a),text);
  }
  assert.throws(()=>parseOASnapshot(raw.replace('layout\tpresent','layout\tmissing')),/视图/);
  assert.throws(()=>parseOASnapshot(raw.replace('schematic\tpresent','schematic\tmissing')),/视图/);
  assert.throws(()=>normalizeOA({...read(),terms:[],layout:false}),/layout/);
});

test('OA · 常用方向归一，未识别值不变成确定方向，原名字和网络继续保留',()=>{
  for (const [source,dir] of [['inputOutput','inout'],['inout','inout'],['IN/OUT','inout'],['I/O','inout'],
    ['output','output'],['OUTPUT','output'],['out','output'],['in','input'],['input','input'],['',''],['jumper',''],['nil','']]) {
    const a=parseOASnapshot(raw.replace('inputOutput',source));
    assert.deepEqual(a.terms[0],{view:'schematic',name:'bus<7:0>',net:'core/data<7:0>',direction:dir});
  }
  for(const name of ['VDD!','D<0>','A<7:0:2>','DATA[0]','PAD_A:9','top/IO<3>/psub!','node.X_2','vdd_数字','/core/U0']){
    const a=parseOASnapshot(raw.replaceAll('bus<7:0>',name));
    assert.equal(a.terms[0].name,name);
  }
});

test('OA · 可选坐标规则保持零值和负偏移，映射独立保存，不写入原始 TSV',()=>{
  const source={...read(),originX:-800.25,originY:0,tolerance:'0',masters:[master],bindings:[binding]};
  const before=structuredClone(source),normalized=normalizeOA(source);
  assert.deepEqual(source,before);assert.deepEqual(normalized,{...before,tolerance:0});
  assert.equal(oaSnapshotTSV(normalized),oaSnapshotTSV(read()));
  normalized.instances[0].links[0].net='changed';normalized.masters[0].cell='changed';
  assert.deepEqual(source,before);
});

test('OA · 数字必须有限且在范围内，矩形需要非零正宽深',()=>{
  for(const change of [{x1:null},{y1:''},{x1:'1um'},{y2:undefined},{x2:'Infinity'},{x2:Infinity},
    {x1:false},{y2:'1e-500'},{y1:'-1*2'},{x2:'0x10'},{x1:1e8},{x2:-1.25},{x2:-2},{y2:0},{y2:-1},
    {x1:-6000000,x2:6000000},{orient:'sideways'}]){
    const a=read();Object.assign(a.instances[0],change);
    assert.throws(()=>normalizeOA(a),/INST/);
    assert.throws(()=>oaSnapshotTSV(a),/INST/);
  }
  for(const change of [{tolerance:-1},{tolerance:'NaN'},{tolerance:Infinity},{originX:' '},{originY:1e8},{originY:true}]){
    assert.throws(()=>normalizeOA({...read(),...change}));
  }
});

test('OA · 八种旋转镜像朝向均可往返',()=>{
  for(const orient of ['R0','R90','R180','R270','MX','MY','MXR90','MYR90']){
    const a=parseOASnapshot(raw.replace('MXR90',orient));
    assert.equal(a.instances[0].orient,orient);
    assert.deepEqual(parseOASnapshot(oaSnapshotTSV(a)),a);
  }
});

test('OA · 拒绝错误格式版本、单位、列数、视图声明、额外记录和不明命令',()=>{
  for(const input of [
    '',raw.replace('PINPLAN_OA','PINPLAN'),raw.replace('\t1\tDemoLib','\t2\tDemoLib'),
    raw.replace('\tum\n','\tnm\n'),raw.replace('schematic\tpresent','layout\tpresent'),
    raw.replace('layout\tpresent','layout\topen'),raw.replace('VIEW\tlayout\tpresent\n',''),
    raw.replace('TERM\tschematic','TERM\tother'),raw.replace('TERM\tlayout','BAD\tlayout'),
    raw.replace('inputOutput\t',''),raw.replace(inst,inst+'\tignored'),raw.replace(link,link+'\tother'),
    raw.replace('A<0>\t',''),raw.replace('\nEND','\n\nEND'),raw+'\n',raw+'LINK\tI\tP\tN\n',raw+'END\t2\t1\t2',
    raw.replace('VDD!','SS\rEN'),'\uFFFD'+raw,raw.replace('VDD!','\0')
  ]) assert.throws(()=>parseOASnapshot(input));
});

test('OA · 截断、伪造计数与实例外部的 LINK 均明确失败',()=>{
  for(const input of [header,raw.slice(0,raw.indexOf('END')),raw.slice(0,-2),
    raw.replace('END\t2\t1\t2','END\t1\t1\t2'),raw.replace('END\t2\t1\t2','END\t2\t0\t2'),
    raw.replace('END\t2\t1\t2','END\t2\t1\t0'),raw.replace('END\t2\t1\t2','END\t2\t1\t02')])
    assert.throws(()=>parseOASnapshot(input),/END/);
  assert.throws(()=>parseOASnapshot(raw.replace('LINK\tFRAME/U<0>','LINK\tUnknown')),/找不到/);
  assert.throws(()=>parseOASnapshot(raw.replace('\tVDD!\n','\t\n')),/net/);
});

test('OA · 同视图端口、实例名、同实例端子均不能重复，多实例同端名允许',()=>{
  assert.throws(()=>parseOASnapshot(raw.replace('TERM\tlayout','TERM\tschematic')),/重复/);
  assert.throws(()=>parseOASnapshot(raw.replace(inst,inst+'\n'+inst)),/重复/);
  assert.throws(()=>parseOASnapshot(raw.replace('A<0>','PAD')),/重复/);
  const a=read();a.instances.push(structuredClone(a.instances[0]));
  assert.throws(()=>normalizeOA(a),/重复/);
  a.instances[1].name='other';
  assert.equal(parseOASnapshot(oaSnapshotTSV(a)).instances.length,2);
  a.instances[1].links.push({terminal:'PAD',net:'VDD!'});assert.throws(()=>normalizeOA(a),/重复/);
});

test('OA · 工程输入拒绝非法结构和越界子表，不能丢弃未知对象属性',()=>{
  for(const bad of [{schematic:'yes'},{layout:0},{terms:null},{instances:{}},{lib:3},{cell:''},
    {masters:null},{bindings:5},{originZ:0},{terms:new Array(16385)},{instances:new Array(16385)},
    {terms:[{view:'layout',name:'A',direction:'input',net:'A',extra:1}]},
    {instances:[{...read().instances[0],links:undefined}]},{instances:[{...read().instances[0],links:new Array(65537)}]}])
    assert.throws(()=>normalizeOA({...read(),...bad}));
  for(const obj of [[],null,{},'string',JSON.parse('{"__proto__":{"bad":1}}')])assert.throws(()=>normalizeOA(obj));
});

test('OA · 名称不允许代码、公式、控制符、双向字符和无效 Unicode 伪装',()=>{
  for(const unsafe of ['=SUM(A1)','-A1','+1','@name','＝HYPERLINK','x;exit','eval(1)','x<script>',
    'A\tB',' \t','A\u202EB','a\ud800b','A\uFEFFB','a\nb','x{a}','a'.repeat(513),' side ','A<img>']){
    const a=read();a.terms[0].name=unsafe;
    assert.throws(()=>oaSnapshotTSV(a));
    assert.throws(()=>normalizeOA({...read(),lib:unsafe}));
  }
  assert.throws(()=>parseOASnapshot(raw.replace('inputOutput','eval()')));
  assert.throws(()=>parseOASnapshot(raw.replace('VDD!','=1+1')));
});

test('OA · 两张映射表按主键去重，默认锁定，允许缺少 padTerm，保留 PAD 中引号和逗号',()=>{
  const data=normalizeOA({...read(),masters:[{lib:'A',cell:'B',ioCell:'IO'},master],
    bindings:[{instance:'M[0]',pad:'IO, "焊盘" 03',side:'n'},{...binding,locked:false}]});
  assert.equal(data.masters[0].padTerm,'');assert.equal(data.bindings[0].locked,true);
  assert.equal(data.bindings[0].side,'N');assert.equal(data.bindings[1].locked,false);
  for(const key of ['masters','bindings']){
    const csv=oaMapCSV(key,data[key]);
    assert.deepEqual(parseOAMap(key,'\ufeff'+csv),data[key]);
    assert.deepEqual(parseOAMap(key,oaMapCSV(key,[])),[]);
  }
  assert.deepEqual(parseOAMap('bindings','pad\tinstance\tlocked\tside\nPAD_1\tFRAME/U<0>\t\tS'),[binding]);
  assert.deepEqual(parseOAMap('masters','ioCell,cell,padTerm,lib\nio18,DIO18,PAD,IO_LIB'),[master]);
  assert.throws(()=>oaMapCSV('masters',[master,{...master,ioCell:'IO33'}]),/重复/);
  assert.throws(()=>oaMapCSV('bindings',[binding,{...binding,pad:'B2'}]),/重复/);
  assert.throws(()=>oaMapCSV('bindings',[binding,{...binding,instance:'X2'}]),/重复/);
  assert.equal(parseOAMap('masters',oaMapCSV('masters',[master,{...master,lib:'OTHER'}])).length,2);
});

test('OA · 映射表解析严格检查表头、条数、引号、必填字段、枚举与注入',()=>{
  for(const text of ['', 'instance,pad,side,lock','instance,pad,side,side',mapHeader.bindings+'I,P,N',
    mapHeader.bindings+'I,P,N,maybe',mapHeader.bindings+'I,P,NE,true',mapHeader.bindings+'I,P,,true',
    mapHeader.bindings+'I,,N,true',mapHeader.bindings+'I,=E2,N,true',mapHeader.bindings+'I,"A"B,N,true',
    mapHeader.bindings+'I,"A,N,true',mapHeader.bindings+'I,P,N,true,no',mapHeader.bindings+'I,P,N,true\n\n'])
    assert.throws(()=>parseOAMap('bindings',text));
  assert.throws(()=>parseOAMap('masters',mapHeader.masters+'LIB,FOO,,TERM'));
  assert.throws(()=>parseOAMap('masters',mapHeader.masters+'LIB,FOO,X,=A0'));
  assert.throws(()=>oaMapCSV('bindings',[{...binding,locked:null}]));
  assert.throws(()=>oaMapCSV('masters',[{...master,ioCell:'foo()',x:1}]));
  assert.throws(()=>oaMapCSV('bindings',new Array(4097)),/4096/);
  for(const key of ['unknown','__proto__','constructor'])assert.throws(()=>parseOAMap(key,'bad'),/映射类型/);
});

test('OA · 限制以 UTF-8 字节计算，避免超大行和异常载荷',()=>{
  assert.throws(()=>parseOASnapshot('A'.repeat(32*1024*1024+1)),/32 MiB/);
  assert.throws(()=>parseOAMap('masters','界'.repeat(3*1024*1024)),/8 MiB/);
  assert.throws(()=>parseOASnapshot(header+'A'.repeat(4097)+'\nEND\t0\t0\t0'),/过长/);
});

test('OA · 16384 TERM、16384 INST 和 65536 LINK 同时到达上限仍逐条可回读',()=>{
  const n=16384;
  const terms=Array.from({length:n},(_,i)=>({view:'layout',name:'p<'+i+'>',net:'n'+i,direction:'inout'}));
  const instances=Array.from({length:n},(_,i)=>({name:'I'+i,lib:'IO',cell:'CELL',orient:'R0',x1:i,y1:0,x2:i+1,y2:2,
    links:Array.from({length:4},(_,j)=>({terminal:'T'+j,net:'net'+i+'_'+j}))}));
  const text=oaSnapshotTSV({...read(),terms,instances}),loaded=parseOASnapshot(text);
  assert.match(text,/END\t16384\t16384\t65536\n$/);
  assert.deepEqual(loaded.terms,terms);assert.deepEqual(loaded.instances,instances);
});
