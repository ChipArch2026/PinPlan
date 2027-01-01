import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, writeFileSync, realpathSync, rmSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { toleranceExample, dualExample } from '../tools/pinplan/examples.mjs';
import { normalizeProject } from '../tools/pinplan/inputs.mjs';
import { normalizeDie,dieCSV } from '../tools/pinplan/landing-input.mjs';
import { normalizeTolerances,parseToleranceCSV,toleranceCSV } from '../tools/pinplan/tolerance-input.mjs';

const header='wire,diePosition,dieDiameterPlus,landPosition,landDiameterPlus,source';
const row={wire:'B04b',diePosition:.25,dieDiameterPlus:1,landPosition:0,landDiameterPlus:2,source:'公差表 Rev A'};
const empty={wire:row.wire,diePosition:null,dieDiameterPlus:null,landPosition:null,landDiameterPlus:null,source:''};
const base={name:'Bounds',pins:[],ports:[],asic:{},landing:[],oa:{
  lib:'DEMO',cell:'IO',schematic:false,layout:false,terms:[],instances:[],openings:[],wires:[],tolerance:2
}};

test('公差输入 · 需要裸片规则，不混用 OA 中心位置容差、未启用状态和已启用空表',()=>{
  assert.throws(()=>normalizeProject({...base,tolerances:[]}),/die/);
  const legacy=normalizeProject({...base,die:[]});
  assert.ok(!Object.hasOwn(legacy,'tolerances'));
  const p=normalizeProject({...legacy,tolerances:[]});
  assert.deepEqual(p,{...legacy,tolerances:[]});
  assert.throws(()=>normalizeProject({...p,tolerances:null}),/数组/);
  const original={...p,tolerances:[{...row}]};
  const q=normalizeProject(JSON.parse(JSON.stringify(original)));
  assert.equal(q.oa.tolerance,2);
  assert.deepEqual(q,original);
  const copy=normalizeProject(original);
  copy.tolerances[0].diePosition=9;
  assert.deepEqual(original,q);
});

test('公差输入 · 四项上限独立保留 null 或显式零，不补直径、半径或位移',()=>{
  assert.deepEqual(normalizeTolerances([{wire:row.wire}]),[empty]);
  assert.deepEqual(normalizeTolerances([{...empty,landPosition:' ',source:null}]),[empty]);
  assert.deepEqual(parseToleranceCSV('wire\nB04b'),[empty]);
  assert.deepEqual(parseToleranceCSV('wire,dieDiameterPlus,landPosition\nB04b,0,-0'),[{...empty,dieDiameterPlus:0,landPosition:0}]);
  assert.deepEqual(parseToleranceCSV(header+'\nB04b,,,,,'),[empty]);
  assert.equal(toleranceCSV([empty]),header+'\r\nB04b,,,,,\r\n');
  assert.deepEqual(parseToleranceCSV(header),[]);
  assert.equal(toleranceCSV([]),header+'\r\n');
});

test('公差输入 · 单位、换序中文表头、带引号的 TSV 和逗号引号来源可回读',()=>{
  const text='\uFEFF限值来源\t封装端直径正公差(μm)\t裸片中心位移\t键合线号\t裸片端球径正公差\t封装位置公差_um\r\n'+
    '"公差表 Rev A"\t+2 µm\t.25um\t"B04b"\t1e0微米\t0';
  assert.deepEqual(parseToleranceCSV(text),[row]);
  assert.equal(toleranceCSV([row]),header+'\r\nB04b,0.25,1,0,2,公差表 Rev A\r\n');
  const data=['工艺表  Rev 2.1 / 第 4 节','资料 A, "样片"（测试）','[流程 3] 权限版 + 1','来源 A · 1 ± 0.1 µm','甲'.repeat(128)]
    .map((source,i)=>({...row,wire:'W'+i,source}));
  assert.deepEqual(parseToleranceCSV(toleranceCSV(data)),data);
  assert.match(toleranceCSV(data),/"资料 A, ""样片""（测试）"/);
  assert.deepEqual(parseToleranceCSV('source,wire\n"资料,表1",B04b'),[{...empty,source:'资料,表1'}]);
});

test('公差输入 · 标识符沿用逐线限定，保留大小写和原始行号，不接受重复线号',()=>{
  const keys=['B04B','B04b','a:b/2_X-1.0','线A/1','e\u0301','_W0','3','W'.repeat(128)];
  const data=keys.map(wire=>({...row,wire}));
  assert.deepEqual(parseToleranceCSV(toleranceCSV(data)).map(r=>r.wire),normalizeDie(keys.map(wire=>({wire}))).map(r=>r.wire));
  for(const wire of ['',null,false,3,{},[],'=A1','+1','-1','＠A','@X','Y\n',' W','W ','W X','W\t','W\u200B','A,B','A\uFFFD','A'.repeat(129)]){
    assert.throws(()=>normalizeTolerances([{wire}]),/wire/);
    assert.throws(()=>normalizeDie([{wire}]),/wire/);
  }
  assert.throws(()=>parseToleranceCSV('\n线号\nB04b\n\nB04b'),/第 5 行.*第 3 行.*重复/);
  assert.throws(()=>toleranceCSV([row,row]),/重复线号/);
});

test('公差输入 · CSV 与 JSON 来源均拒绝伪装公式、控制字符、非法类型和过长文本',()=>{
  for(const source of ['=1+1',' +7','-2','@A',' ＝SUM(1)','\u3000＋7','−3','＠cmd','\u200B=1','\uFEFF=1',
    '\tX','版本\r\n1','A\u202EB','A\uFFFD','A\uD800','<b>来源</b>','A'.repeat(129),false,5,{},[]]){
    assert.throws(()=>normalizeTolerances([{...row,source}]),/source/);
    assert.throws(()=>toleranceCSV([{...row,source}]),/source/);
    if(typeof source==='string')assert.throws(()=>parseToleranceCSV('wire,source\nB04B,"'+source+'"'));
  }
});

test('公差输入 · 最大 1e7 µm，拒绝负值、溢出、下溢和非十进制量',()=>{
  for(const key of Object.keys(row).slice(1,-1)){
    const r={...row,[key]:1e7};
    assert.deepEqual(parseToleranceCSV(toleranceCSV([r])),[r]);
    for(const v of [-1,'-.25','0x10','1nm','1mm','1e-999','1e999','1_000','1+2','=1','1\t2','\n','01'.repeat(51),
      false,true,[],{},NaN,Infinity,-Infinity,10000001]){
      assert.throws(()=>normalizeTolerances([{...row,[key]:v}]),new RegExp(key));
    }
  }
});

test('公差输入 · 严格校验字段、CSV 表头、列数、引号和数据行',()=>{
  for(const v of [undefined,null,true,{},'A',new Array(1),[null],[[]],[{}],[{...row,pin:'4'}],
    [Object.create({wire:'A'})],[JSON.parse('{"wire":"B01","__proto__":1}')]]){
    assert.throws(()=>normalizeTolerances(v));
    assert.throws(()=>toleranceCSV(v));
  }
  for(const text of ['',' \n','diePosition','wire,线号','wire,来源,source','wire,die_position,裸片中心位移',
    'wire,width','wire,__proto__','wire,','wire,source\nW','wire,source\nW,1,2','wire,source\n,0',
    'wire\n"W','wire,source\nW,"2"0','wire\n"X""Y"','wire,source\nW,"A\nB"','wire\nW\0','wire\n�','wire\nW\uFEFF1'])
    assert.throws(()=>parseToleranceCSV(text),text);
  assert.throws(()=>parseToleranceCSV('wire,diePosition\n\nW,XX'),/第 3 行 diePosition/);
  assert.throws(()=>parseToleranceCSV('wire\n'+'W'.repeat(16385)),/过长/);
});

test('公差输入 · 4096 行可往返，读写拒绝越界与超过 4 MiB 的 UTF-8 输入',()=>{
  const rows=Array.from({length:4096},(_,i)=>({...row,wire:'线'+i,source:'测'.repeat(128)}));
  const csv=toleranceCSV(rows);
  assert.deepEqual(parseToleranceCSV(csv),rows);
  assert.throws(()=>parseToleranceCSV(csv+'extra,,,,,'),/4096/);
  assert.throws(()=>toleranceCSV([...rows,row]),/4096/);
  assert.throws(()=>parseToleranceCSV('A'.repeat(4*1024*1024+1)),/4 MiB/);
  assert.throws(()=>parseToleranceCSV('线'.repeat(Math.ceil(4*1024*1024/3))),/4 MiB/);
});

const dir=fileURLToPath(new URL('../tools/pinplan/',import.meta.url));
const source=['bridge-multi.tsv','openings.csv'].map(f=>readFileSync(join(dir,'examples',f),'utf8'));
const sample=mode=>toleranceExample(...source,mode);
function fixture(t){
  const root=realpathSync(tmpdir()),work=mkdtempSync(join(root,'pinplan-tolerance-'));
  t.after(()=>{
    assert.equal(realpathSync(work),work);assert.equal(dirname(work),root);
    rmSync(work,{recursive:true,force:true});
  });
  const put=(name,data)=>writeFileSync(join(work,name),data);
  const read=name=>readFileSync(join(work,name),'utf8');
  const run=(expected,...args)=>{
    const ret=spawnSync(process.execPath,[join(dir,'cli.mjs'),...args],{cwd:work,encoding:'utf8',timeout:30000});
    assert.ifError(ret.error);assert.equal(ret.status,expected,ret.stderr+ret.stdout);return ret;
  };
  return {run,put,read,work};
}

test('公差 CLI · 缺前提、非法输入、错误线号、重复或互斥参数均不创建目录',t=>{
  const {run,put,work}=fixture(t),help=run(0,'--help').stdout;
  assert.match(help,/--tolerances/);assert.match(help,/--fit-tolerance/);
  const {tolerances,...dual}=sample(),{die,...prior}=dual;
  put('prior.json',JSON.stringify(prior));
  put('dual.json',JSON.stringify(dual));
  put('bounds.csv',toleranceCSV(tolerances));
  put('bad.csv',Buffer.from([0xc3,0x28]));
  put('negative.csv','wire,diePosition\nB04B,-1');
  put('formula.csv','wire,source\nB04B,"  ＋99"');
  const before=readdirSync(work);
  const check=(...args)=>run(1,'--project','dual.json','--out','blocked',...args).stderr;
  assert.match(run(1,'--project','prior.json','--tolerances','bounds.csv','--out','blocked').stderr,/--die/);
  assert.match(check('--tolerances','bad.csv'),/UTF-8/);
  assert.match(check('--tolerances','negative.csv'),/diePosition/);
  assert.match(check('--tolerances','formula.csv'),/source/);
  assert.match(check('--tolerances','bounds.csv','--tolerances','bounds.csv'),/重复/);
  assert.match(check('--fit-tolerance','B04B'),/--tolerances/);
  assert.match(check('--tolerances','bounds.csv','--fit-tolerance','b04b'),/线号/);
  for(const other of ['--fit-dual','--fit-landing'])assert.match(check('--fit-tolerance','B04B',other,'B04B'),/不能同时/);
  assert.deepEqual(readdirSync(work),before);
});

test('公差 CLI · 同时导入裸片规则和公差，OA 容差独立，标称通过仍以公差冲突退出 2',t=>{
  const {put,read,run}=fixture(t),p=sample('edge'),{die,tolerances,...prior}=p;
  const original=JSON.stringify(prior);
  put('prior.json',original);put('die.csv',dieCSV(die));
  put('公差 A.csv','\uFEFF'+toleranceCSV(tolerances));
  const args=['--project','prior.json','--tolerances','公差 A.csv','--die','die.csv','--tolerance','2'];
  const result=run(2,...args,'--out','edge').stdout;
  assert.match(result,/双端联检 · 通过 30\/30 · 冲突 0 · 待定 0/);
  assert.match(result,/公差联检 · 通过 29\/30 · 冲突 1 · 待定 0 · 最小已知余量 -1\.38268.*新增冲突 1/);
  assert.match(result,/裸片球间规则覆盖 435\/435 对 · 封装球间规则覆盖 435\/435 对/);
  assert.deepEqual(JSON.parse(read('edge/project.json')),{...p,oa:{...p.oa,tolerance:2}});
  const fixed=run(0,'--project','edge/project.json','--fit-tolerance','B04B','--out','fixed').stdout;
  assert.match(fixed,/已调整公差落点 · B04B/);
  assert.match(fixed,/公差联检 · 通过 30\/30 · 冲突 0 · 待定 0 .*新增冲突 0/);
  assert.equal(read('fixed/tolerances.csv'),read('edge/tolerances.csv'));
  assert.match(run(0,'--project','fixed/project.json').stdout,/公差联检 · 通过 30\/30/);
  assert.equal(read('prior.json'),original);
  assert.equal(read('公差 A.csv'),'\uFEFF'+toleranceCSV(tolerances));
});

test('公差 CLI · 替换公差仅改变对应表，两端规则覆盖分开统计，空表保持启用',t=>{
  const {put,read,run}=fixture(t),p=sample('ok'),missing=sample('missing').tolerances;
  put('input.json',JSON.stringify(p));put('missing.csv',toleranceCSV(missing));
  const args=['--project','input.json','--tolerances'];
  const result=run(3,...args,'missing.csv','--out','partial').stdout;
  assert.match(result,/公差联检 · 通过 29\/30 · 冲突 0 · 待定 1 .*新增冲突 0/);
  assert.match(result,/裸片球间规则覆盖 406\/435 对 · 封装球间规则覆盖 435\/435 对/);
  assert.deepEqual(JSON.parse(read('partial/project.json')),{...p,tolerances:missing});
  put('empty.csv',header);
  assert.match(run(3,...args,'empty.csv').stdout,/公差联检 · 通过 0\/30 · 冲突 0 · 待定 30 · 最小已知余量 —/);
});

test('公差 CLI · 0.9 默认工程的原有标称冲突不会重计为新增冲突',t=>{
  const {put,read,run}=fixture(t),p=dualExample(...source),tolerances=sample('edge').tolerances;
  put('old.json',JSON.stringify(p));put('tolerances.csv',toleranceCSV(tolerances));
  assert.doesNotMatch(run(2,'--project','old.json').stdout,/公差联检/);
  const result=run(2,'--project','old.json','--tolerances','tolerances.csv','--out','with-bounds').stdout;
  assert.match(result,/公差联检 · 通过 29\/30 · 冲突 1 · 待定 0 .*新增冲突 0/);
  assert.deepEqual(JSON.parse(read('with-bounds/project.json')),{...p,tolerances});
});
