import test from 'node:test';
import assert from 'node:assert/strict';
import { auditCapabilities } from '../tools/pinplan/io-capability.mjs';
import { normalizeAsic } from '../tools/pinplan/asic.mjs';
import { auditIOLibrary } from '../tools/pinplan/io-library.mjs';

const schema='pinplan-capabilities/v1';
const table=(records=[])=>({schema,records});
const record=(field,value,scope='pad',cell='A')=>({cell,field,value,scope,source:'TEST synthetic data',ref:'Sheet 2'});
const properties=(values,cell='A')=>Object.entries(values).map(([field,value])=>record(field,value,'pad',cell));
const full={kind:'io',direction:'inout',voltage:1.8,standards:'TEST_A|TEST_B',maxDrive:8};
const cell={cell:'A',width:80,depth:200};
const audit=(records,decl=cell)=>auditCapabilities([decl],table(records));

test('能力表可导入 JSON/BOM，应用后仍为标准单元表，输入不被改写',()=>{
  const input={...cell},ev=table(properties({...full,driveOptions:[8,2,4]})),before=structuredClone(ev);
  const a=auditCapabilities([input],'\uFEFF'+JSON.stringify(ev)),b=auditCapabilities([input],ev);
  assert.deepEqual(a,b);assert.deepEqual(input,cell);assert.deepEqual(ev,before);
  assert.deepEqual(a.issues,[]);
  assert.deepEqual(a.cells,normalizeAsic({cells:[{...cell,...full}]}).cells);
  assert.deepEqual(a.rows[0].driveOptions,[2,4,8]);assert.equal(a.rows[0].usable,true);
  assert.equal(auditIOLibrary(a.cells,[]).rows[0].usable,true);
  assert.deepEqual(a.rows[0].missing,[]);
});
test('证据核对与外框核对独立，不能用前者代替后者',()=>{
  const a=audit(properties(full),{cell:'A'});
  assert.equal(a.rows[0].usable,true);assert.equal(a.cells[0].width,null);
  assert.equal(auditIOLibrary(a.cells,[]).rows[0].usable,false);
});
test('已有明细也必须有相应 PAD 证据，内部引脚角色不得充当 PAD 方向',()=>{
  const a=audit([...properties(full).filter(r=>r.field!=='direction'),record('direction','output','internal-pin')],{...cell,...full});
  assert.equal(a.rows[0].usable,false);assert.equal(a.rows[0].status,'unknown');
  assert.equal(a.cells[0].direction,'inout');assert.deepEqual(a.rows[0].missing,['direction']);
  assert.ok(!a.rows[0].confirmed.includes('direction'));assert.equal(a.issues[0].code,'CAP_UNPROVEN');
});
test('供电工况、条件化电流与配置模式不转为标称电压、驱动或标准',()=>{
  const records=[record('kind','io'),record('direction','inout'),record('voltage',3.3,'operating-condition'),
    record('maxDrive',10,'operating-condition'),record('driveOptions','DM[2:0]','configuration'),record('standards','TEST','note')];
  const a=audit(records);assert.deepEqual(a.rows[0].confirmed,['kind','direction']);
  assert.deepEqual(a.rows[0].driveOptions,[]);assert.equal(a.rows[0].evidence.length,records.length);
  assert.deepEqual(a.rows[0].missing,['voltage','standards','maxDrive']);
  for(const k of a.rows[0].missing)assert.equal(a.cells[0][k],'');
});
test('双向和输出要有明确上限，档位表不能单独推出上限',()=>{
  for(const direction of ['output','inout']){
    const a=audit([...properties({...full,direction}).filter(r=>r.field!=='maxDrive'),record('driveOptions',[2,4])]);
    assert.deepEqual(a.rows[0].missing,['maxDrive']);assert.equal(a.rows[0].usable,false);
  }
  const b=audit(properties(full));
  assert.deepEqual(b.rows[0].driveOptions,[]);assert.equal(b.rows[0].usable,true);
});
test('不同用途各自要求证据，保留单元永不自动选用',()=>{
  for(const [kind,direction,voltage,standards] of [['io','input',1.8,'TEST'],['clock','input',1.8,'TEST'],['analog','inout',1.2],['ground',null,0],['power',null,-1.2]]){
    const values={kind,voltage,...(direction?{direction}:{}),...(standards?{standards}:{})};
    const a=audit(properties(values));
    assert.deepEqual(a.issues,[]);assert.ok(a.rows[0].usable);
  }
  assert.equal(audit([record('kind','reserved')]).rows[0].usable,false);
});
test('声明与证据冲突不择一覆盖，无关外框不受影响',()=>{
  const a=audit(properties(full),{...cell,voltage:'3.3',standards:'TEST_C'});
  assert.equal(a.rows[0].status,'error');assert.equal(a.rows[0].usable,false);
  assert.deepEqual(a.issues.map(r=>r.field),['voltage','standards']);assert.ok(a.issues.every(r=>r.code==='CAP_CONFLICT'));
  assert.equal(a.cells[0].voltage,'');assert.equal(a.cells[0].standards,'');assert.equal(a.cells[0].width,80);
});
test('引用标准可收窄，大小写、单位和集合顺序规范化，不扩展原声明',()=>{
  const records=[...properties(full),record('standards','test_b|test_a'),record('maxDrive','8 mA'),record('voltage','1.80 V')];
  const a=audit(records,{...cell,standards:'test_b'});assert.deepEqual(a.issues,[]);
  assert.equal(a.cells[0].standards,'TEST_B');assert.equal(a.rows[0].evidence.length,records.length);
});
test('不同 PAD 证据冲突保持不确定，结果与证据次序无关',()=>{
  const list=[...properties(full),record('voltage',2.5),record('driveOptions',[2,4]),record('driveOptions',[4,8])];
  for(const records of [list,list.toReversed()]){
    const a=audit(records);assert.equal(a.rows[0].status,'error');
    assert.equal(a.cells[0].voltage,'');assert.deepEqual(a.rows[0].driveOptions,[]);
    assert.equal(a.rows[0].confirmed.includes('voltage'),false);
  }
});
test('输入单元标注输出电流、超上限档位或用途电压矛盾均阻断',()=>{
  for(const values of [{...full,direction:'input'},{...full,driveOptions:[2,12]},{kind:'ground',voltage:1.8},
    {kind:'power',voltage:0},{...full,voltage:-1.8}]){
    const a=audit(properties(values));assert.equal(a.rows[0].usable,false);
    assert.ok(a.issues.some(r=>r.code==='CAP_CONFLICT'&&r.level==='error'));
  }
});
test('单元名精确匹配，未声明的同名变体和 EF 包装器不会继承 FD 能力',()=>{
  const a=auditCapabilities([{cell:'gpio'},{cell:'ef__gpio_wrapped'}],table(properties(full,'GPIO')));
  assert.ok(a.rows.every(r=>!r.usable&&r.confirmed.length===0));
  assert.ok(a.issues.some(r=>r.code==='CAP_UNDECLARED'&&r.cell==='GPIO'));
  assert.equal(auditCapabilities([],table()).issues[0].code,'CAP_LIBRARY_EMPTY');
});
test('证据标注和表结构严格检查，拒绝无来源、未知作用域、旁路字段和公式前缀',()=>{
  const r=record('kind','io');
  for(const invalid of [{...r,source:''},{...r,source:'=HYPERLINK()'},{...r,ref:'bad\nline'},{...r,scope:'liberty'},
    {...r,field:'width'},{...r,field:'toString'},{...r,unknown:true},{...r,value:null},{...r,field:'__proto__'},
    {...r,ref:'x'.repeat(513)},{...r,scope:'note',value:{nested:true}},{...r,field:'cell',value:'OTHER'}])
    assert.throws(()=>audit([invalid]));
  for(const invalid of [null,{},[],{schema,records:[],extra:1},{schema:'2',records:[]},'not JSON',table(new Array(32769)), 'x'.repeat(4*1024*1024+1)])
    assert.throws(()=>auditCapabilities([cell],invalid));
});
test('明确档位必须为无重复的有限正数，单位 mA',()=>{
  for(const invalid of [[],[1,1],[0.001,-1],[0],['2'],[null],[NaN],[Infinity],[1e-8],Array(129).fill(1),'2|4'])
    assert.throws(()=>audit([record('driveOptions',invalid)]));
});
