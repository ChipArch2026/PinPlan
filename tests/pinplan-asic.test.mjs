import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeAsic, parseAsicCSV, asicCSV, inspectCells } from '../tools/pinplan/asic.mjs';

const io = {cell:'io18',kind:'io',direction:'inout',voltage:'1.8',standards:'A|B',maxDrive:'8',width:75,depth:100};
const pad = {pad:'P1',cell:'io18',x:-420.5,y:0,side:'W',locked:true,source:'manual'};
const lead = {pin:'A1',x:-900.75,y:1.55,source:'candidate'};
const port = {name:'data[0]',kind:'io',pin:'A1',direction:'output',standard:'B',voltage:'1.8',drive:'8'};
function fixture(cell={},signal={}) {
  return {ports:[{...port,...signal}],pins:[{pin:'A1',pad:'P1'}],
    asic:normalizeAsic({cells:[{...io,...cell}],pads:[pad],leads:[lead]})};
}
const codes=project=>inspectCells(project).map(i=>i.code);

test('旧工程不受影响，初始 ASIC 工程不补填工艺参数',()=>{
  assert.deepEqual(inspectCells({}),[]);
  const a=normalizeAsic({});
  for(const key of ['cells','pads','leads'])assert.deepEqual(a[key],[]);
  const nums=Object.keys(a).filter(k=>!Array.isArray(a[k]));
  assert.equal(nums.length,11);
  for(const key of nums)assert.equal(a[key],null);
  const sparse=normalizeAsic({pads:[{pad:'焊盘 1'}],cells:[{cell:'IO01'}],leads:[{pin:'b1'}]});
  assert.deepEqual(sparse.pads[0],{pad:'焊盘 1',cell:'',side:'',x:null,y:null,locked:false,source:'imported'});
  assert.equal(sparse.cells[0].kind,'');
  assert.equal(sparse.cells[0].width,null);
  assert.equal(sparse.cells[0].voltage,'');
  assert.equal(sparse.leads[0].pin,'B1');
});

test('规则和坐标以 µm、度读取，零值保留，宽度与深度均为数字',()=>{
  const a=normalizeAsic({dieWidth:'2000 µm',dieHeight:2000,packageWidth:3500,packageHeight:'3500um',
    minGap:0,minPitch:'0',maxAngle:'45°',inset:0,leadInset:' 50 μm ',maxLength:1000,isolation:'60',
    cells:[{...io,width:'75um',depth:'100µm'}],pads:[{...pad,x:'-420.50',y:'0'}],leads:[lead]});
  assert.deepEqual(a.cells,[io]);assert.deepEqual(a.pads,[pad]);assert.deepEqual(a.leads,[lead]);
  assert.equal(a.dieWidth,2000);assert.equal(a.maxAngle,45);assert.equal(a.minGap,0);
  assert.equal(a.leadInset,50);assert.equal(a.inset,0);assert.equal(a.isolation,60);
  assert.deepEqual(normalizeAsic(a),a);
});

test('拒绝越界、不完整的数值表达式以及索引字段中的公式',()=>{
  for (const raw of [
    {dieWidth:0},{packageHeight:-1},{maxLength:0},{maxAngle:90.01},{minGap:-0.01},{inset:NaN},
    {leadInset:true},{isolation:'0x23'},{dieWidth:Infinity},{minPitch:'1e-500'},{dieHeight:'1e+90'},
    {pads:[{pad:'p',x:1e8}]},{leads:[{pin:'B1',y:'-1*2'}]},{cells:[{cell:'IO',width:-1}]},
    {cells:[{cell:'IO',voltage:'-5+2'}]},{cells:[{cell:'IO',maxDrive:0}]},{cells:[{cell:'IO',maxDrive:'1.0000001'}]},
    {pads:[{pad:'=HYPERLINK()'}]},{pads:[{pad:'　＠x'}]},{pads:[{pad:'A\u202EB'}]},{cells:[{cell:'<tag>'}]}
  ]) assert.throws(()=>normalizeAsic(raw));
  assert.equal(normalizeAsic({maxAngle:0}).maxAngle,0);assert.equal(normalizeAsic({maxAngle:90}).maxAngle,90);
  assert.throws(()=>asicCSV('pads',[{pad:'-foo'}]));
});

test('对象、枚举、表头和唯一性检查',()=>{
  for (const raw of [
    undefined,null,[],{die:4},{rows:[]},{cells:null},{cells:[{}]},{pads:[null]},{leads:[{pin:'A1',z:'100'}]},
    {pads:[{pad:'P',side:'east'}]},{pads:[{pad:'P',locked:'maybe'}]},{leads:[{pin:'A1',source:'unknown'}]},
    {cells:[{cell:'c',direction:'out1'}]},{cells:[{cell:'c',kind:'digi'}]},{cells:[{cell:'c',standards:'A||B'}]},
    {leads:[{pin:'A1'},{pin:'a1'}]},{pads:[{pad:'p'},{pad:' p '}]},{cells:[io,io]},
    {pads:new Array(4097)},JSON.parse('{"__proto__":{}}')
  ]) assert.throws(()=>normalizeAsic(raw));
  assert.throws(()=>parseAsicCSV('__proto__','a'),/表名/);
  assert.throws(()=>asicCSV('foo',[]),/表名/);
  for(const s of ['','pad,x,x\nA,0,1','pad,anUnknown\nP1,0','padd\nA','pad,x\nA','pad,x\nA,0,1','pad\n"foo','pad\n"foo"bar','pad\nfoo"bar']) {
    assert.throws(()=>parseAsicCSV('pads',s));
  }
  assert.throws(()=>parseAsicCSV('leads','pin\nA1\n\na1'),/4 行.*2 行.*重复/);
});

test('三张 CSV 表均可逐字段往返，PAD 名保留逗号、双引号与中文',()=>{
  const a=normalizeAsic({cells:[io,{cell:'VSS',kind:'ground',voltage:0}],
    pads:[{...pad,pad:'IO, "焊盘" 03'}, {pad:'P2',source:'demo'}],
    leads:[lead,{pin:5,x:-2.5e-8,y:0}]});
  for(const key of ['cells','pads','leads']){
    assert.deepEqual(parseAsicCSV(key,'\ufeff'+asicCSV(key,a[key])),a[key]);
    assert.deepEqual(parseAsicCSV(key,asicCSV(key,[])),[]);
  }
});

test('中文列名、制表符、大小写、单位和值域归一化',()=>{
  const text='\ufeff"IO单元"\t类型\t方向\t电压(V)\t允许标准\t最大驱动(mA)\t宽度(µm)\t深度\nio18\t数字\t双向\t1.800 V\ta | B | a\t8 mA\t75\t100';
  assert.deepEqual(parseAsicCSV('cells',text),[io]);
  assert.deepEqual(parseAsicCSV('pads','焊盘名,单元名,X坐标,Y坐标,所在边,锁定,来源\nP1,io18,-420.5,0,w,是,manual'),[pad]);
  assert.deepEqual(parseAsicCSV('leads','引脚号,x,y,坐标来源\na1,-900.75,1.55,candidate'),[lead]);
});

test('严格的负电源与坐标可安全往返，混入公式或无效 UTF-8 则拒绝',()=>{
  const a=parseAsicCSV('cells','cell,kind,voltage\nVNEG,power,-1.80V');
  assert.equal(a[0].voltage,'-1.8');
  assert.ok(asicCSV('cells',a).includes(',-1.8,'));
  for(const v of ['=1+2','+SUM(1)','-1+2','1v2','-2e5','@SUM','\uFFFD','\0']){
    assert.throws(()=>parseAsicCSV('cells','cell,voltage\nIO,'+v));
  }
  assert.throws(()=>parseAsicCSV('pads',' '.repeat(4194305)),/4 Mi/);
  assert.throws(()=>parseAsicCSV('pads','pad\n'+'a'.repeat(16385)),/过长/);
});

test('最大行数往返不丢行，超出 4096 条拒绝导入',()=>{
  const data=Array.from({length:4096},(_,i)=>({pin:'A'+i,x:0,y:-i,source:'imported'}));
  const serial=asicCSV('leads',data), parsed=parseAsicCSV('leads',serial);
  assert.equal(parsed.length,4096);assert.deepEqual(parsed.at(-1),data.at(-1));
  assert.throws(()=>parseAsicCSV('leads',serial+'A4096,0,0,imported'),/4096/);
});

test('正常 IO 库匹配使用端口要求，inout 支持单向、标准用精确成员匹配、驱动边界包含等号',()=>{
  const p=fixture(), before=structuredClone(p);
  assert.deepEqual(inspectCells(p),[]);assert.deepEqual(p,before);
  assert.deepEqual(codes(fixture({standards:'AB|BA'})),['CELL_STANDARD']);
  assert.deepEqual(codes(fixture({direction:'input'},{direction:'inout'})),['CELL_DIRECTION']);
  assert.deepEqual(codes(fixture({direction:'input'},{direction:'input',drive:''})),[]);
  assert.deepEqual(codes(fixture({maxDrive:'7.999'})),['CELL_DRIVE']);
  assert.deepEqual(codes(fixture({maxDrive:''},{drive:''})),[]);
  assert.deepEqual(codes(fixture({width:null,depth:null})),[]); // geometry pass
});

test('明确冲突附带端口、管脚与 PAD 标识',()=>{
  const issues=inspectCells(fixture({kind:'clock',direction:'input',voltage:'3.3',standards:'A',maxDrive:'4'}));
  assert.deepEqual(issues.map(i=>i.code),['CELL_KIND','CELL_VOLTAGE','CELL_DIRECTION','CELL_STANDARD','CELL_DRIVE']);
  for (const i of issues){
    assert.equal(i.level,'error');assert.deepEqual(i.ports,['data[0]']);assert.deepEqual(i.pins,['A1']);assert.deepEqual(i.pads,['P1']);
    assert.ok(i.message.includes('io18'));
  }
});

test('缺少电气属性、遗漏引用和未知单元区分处理',()=>{
  const p=fixture({kind:'',voltage:'',standards:'',maxDrive:'',direction:''});
  const issues=inspectCells(p);
  assert.deepEqual(issues.map(i=>i.code),['CELL_KIND_MISSING','CELL_VOLTAGE_MISSING','CELL_DIRECTION_MISSING','CELL_STANDARDS_MISSING','CELL_DRIVE_MISSING']);
  assert.ok(issues.every(i=>i.level==='unknown'));
  p.asic.pads[0].cell='IO18';assert.deepEqual(codes(p),['CELL_NOT_FOUND']);assert.equal(inspectCells(p)[0].level,'error');
  p.asic.cells=[];assert.deepEqual(codes(p),['CELL_LIBRARY_MISSING']);
  p.asic.pads[0].cell='';assert.deepEqual(codes(p),['CELL_MISSING']);
  p.asic.pads=[];assert.deepEqual(codes(p),[]); // missing location is a geometry diagnostic
});

test('模拟、电源和地均不依赖数字标准，地需要明示 0 V',()=>{
  for (const [kind,voltage] of [['analog','1.8'],['ground','0'],['power','-1.8']]){
    const cell={kind,voltage,direction:kind==='analog'?'input':'',standards:'',maxDrive:''};
    const signal={kind,voltage,direction:cell.direction,standard:'',drive:''};
    assert.deepEqual(codes(fixture(cell,signal)),[]);
    assert.deepEqual(codes(fixture({...cell,voltage:''},signal)),['CELL_VOLTAGE_MISSING']);
    assert.deepEqual(codes(fixture({...cell,voltage:'1.2'},signal)),['CELL_VOLTAGE']);
  }
  assert.deepEqual(codes(fixture({kind:'analog',direction:'output'},{kind:'analog',direction:'input'})),['CELL_DIRECTION']);
});

test('错误只与使用该 PAD 的端口关联，引用重复或空闲项不扩大范围',()=>{
  const p=fixture({maxDrive:4});p.ports.push({...port,name:'data[1]',drive:'2'},{...port,name:'loose',pin:''});
  p.asic.pads.push({...pad,pad:'P2',cell:'UNKNOWN'});p.pins.push({pin:'B2',pad:'P2'});
  const found=inspectCells(p);assert.equal(found.length,1);assert.deepEqual(found[0].ports,['data[0]']);
});
