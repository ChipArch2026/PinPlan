import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, writeFileSync, realpathSync, rmSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { normalizeProject } from '../tools/pinplan/inputs.mjs';
import { normalizeLanding, parseLandingCSV, landingCSV } from '../tools/pinplan/landing-input.mjs';

const header='pin,dx,dy,width,height,diameter,minEdge,minGap';
const row={pin:'A1',dx:-3.5,dy:0,width:72,height:90,diameter:25.5,minEdge:3,minGap:0};
const basic={name:'Landing',ports:[],pins:[{pin:'A1'}],asic:{}};

test('落点输入 · JSON 不影响老工程，未启用与已启用空表可区分，无 ASIC 资料拒绝启用',()=>{
  const legacy=normalizeProject(basic);
  assert.ok(!Object.hasOwn(legacy,'landing'));
  const empty=normalizeProject({...basic,landing:[]});
  assert.deepEqual(empty,{...legacy,landing:[]});
  assert.deepEqual(normalizeProject(JSON.parse(JSON.stringify(empty))),empty);
  assert.throws(()=>normalizeProject({name:'demo',ports:[],pins:[],landing:[]}),/ASIC/);
  const p=normalizeProject({...basic,landing:[row]});
  assert.deepEqual(p.landing,[row]);assert.notEqual(p.landing[0],row);
  assert.deepEqual(normalizeProject(JSON.parse(JSON.stringify(p))),p);
});

test('落点输入 · 逗号、双引号、制表符、中文和单位换序表头等价，偏移允许负值',()=>{
  const expected=header+'\r\nA1,-3.5,0,72,90,25.5,3,0\r\n';
  assert.equal(landingCSV([row]),expected);
  assert.deepEqual(parseLandingCSV('\uFEFF'+expected),[row]);
  assert.deepEqual(parseLandingCSV(' "管脚号" ,偏移X (µm),中心偏移Y,宽度_um,高度（μm）,焊球直径,最小边缘净距,最小球间净距\r\n "a1" , -3.50 µm, -0,7.2e1,90 um,25.5μm,3微米,+0'),[row]);
  const tsv=expected.trim().split('\r\n').map(line=>line.split(',').reverse().join('\t')).join('\r');
  assert.deepEqual(parseLandingCSV(tsv),[row]);
  const precise={...row,dx:1.75e-8,dy:-1e7,minGap:1e7,width:0.1+0.2};
  assert.deepEqual(parseLandingCSV(landingCSV([precise])),[precise]);
  assert.equal(normalizeLanding([{pin:17}])[0].pin,'17');
  assert.equal(normalizeLanding([{pin:'001'}])[0].pin,'001');
});

test('落点输入 · 空字段保留待定，不给任何尺寸、净距或偏移虚设零值',()=>{
  const missing={pin:'A1',dx:null,dy:null,width:null,height:null,diameter:null,minEdge:null,minGap:null};
  assert.deepEqual(parseLandingCSV('pin\na1'),[missing]);
  assert.deepEqual(normalizeLanding([{pin:'A1',minEdge:' ',dy:null}]),[missing]);
  assert.equal(landingCSV([missing]),header+'\r\nA1,,,,,,,\r\n');
  assert.deepEqual(parseLandingCSV(landingCSV([missing])),[missing]);
  assert.deepEqual(parseLandingCSV(header),[]);
  assert.deepEqual(parseLandingCSV('pin\n'),[]);
  assert.deepEqual(parseLandingCSV('pin,dx,minEdge\nA1,0,0'),[{...missing,dx:0,minEdge:0}]);
});

test('落点输入 · CSV 报告缺列、畸形引号、重复管脚或别名表头，并保留原始行号',()=>{
  for(const s of ['',' \n','dx,dy','pin,d_x,中心偏移X','pin,宽度,宽度(µm)','pin,missing','pin,__proto__','pin,',
      'pin,dx\nA1','pin,dx\nA1,0,0','pin,dx\n,1','pin\n"A1','pin,dx\nA1,"7"0','pin,dx\nA1,"0,8"',
      'pin\n"X""Y"','pin\n"X\nY"','pin\nA1\0','pin\n�','pin,dy\nA1,2\t3','pin\nA\uFEFF1']){
    assert.throws(()=>parseLandingCSV(s),s);
  }
  assert.throws(()=>parseLandingCSV('\n管脚号\nA1\n\na1'),/第 5 行.*第 3 行.*重复/);
  assert.throws(()=>parseLandingCSV('pin,dx\n\nA1,XX'),/第 3 行 dx/);
  assert.throws(()=>parseLandingCSV('pin\n'+'A'.repeat(16385)),/过长/);
});

test('落点输入 · 规则行与脚号严格校验，拒绝对象陷阱、公式、控制字符和空行对象',()=>{
  for(const v of [undefined,null,true,{},'A',new Array(1),[null],[[]],[{}],[{pin:'A',oops:4}],[JSON.parse('{"pin":"A","__proto__":1}')]]){
    assert.throws(()=>normalizeLanding(v));
    assert.throws(()=>landingCSV(v));
  }
  for(const pin of ['',null,false,'=A1','＋123','−2','-1','@a','+2','A\t','A\n','A A','1,2','1\u200d','A'.repeat(129),{},[]]){
    assert.throws(()=>normalizeLanding([{pin}]));
  }
  assert.throws(()=>normalizeLanding([{pin:'a-01'},{pin:'A-01'}]),/重复/);
  assert.throws(()=>normalizeLanding([Object.create({pin:'A'})]),/pin/);
});

test('落点输入 · 数值范围、单位与精度，禁止负间隔、零尺寸、格式错误或非有限值',()=>{
  for(const key of Object.keys(row).slice(1)){
    const bad=['0x14','NaN','-Infinity','1e-999','1e999','-1+2','4mm','/','1,2','1_000','123nm',
      '=2+2','+12+2','1\t2','\n','\u200B','01'.repeat(51),false,true,[],{},NaN,Infinity,-Infinity,10000001,-10000001];
    if(!['dx','dy'].includes(key))bad.push(-0.2,'-.25');
    if(['width','height','diameter'].includes(key))bad.push(0,-0,'-0','0.000');
    for(const value of bad)assert.throws(()=>normalizeLanding([{...row,[key]:value}]),new RegExp(key));
  }
  assert.deepEqual(normalizeLanding([{...row,dx:'+.2',dy:'-3e-1'}]),[{...row,dx:.2,dy:-.3}]);
});

test('落点输入 · 4096 行可往返，读写拒绝越界与超过 4 MiB 的 UTF-8 文本',()=>{
  const rows=Array.from({length:4096},(_,i)=>({...row,pin:'P'+i}));
  const text=landingCSV(rows);
  assert.deepEqual(parseLandingCSV(text),rows);
  assert.throws(()=>parseLandingCSV(text+'extra,,,,,,,'),/4096/);
  assert.throws(()=>landingCSV([...rows,{pin:'P4096'}]),/4096/);
  assert.throws(()=>parseLandingCSV('a'.repeat(4*1024*1024+1)),/4 MiB/);
  assert.throws(()=>parseLandingCSV('脚'.repeat(Math.ceil(4*1024*1024/3))),/4 MiB/);
});

const cwd=fileURLToPath(new URL('../tools/pinplan/',import.meta.url));
const js=join(cwd,'cli.mjs');
function setup(t){
  const root=realpathSync(tmpdir()),dir=mkdtempSync(join(root,'pinplan-landing-'));
  t.after(()=>{
    assert.equal(realpathSync(dir),dir);assert.equal(dirname(dir),root);
    rmSync(dir,{recursive:true,force:true});
  });
  const put=(name,data)=>writeFileSync(join(dir,name),data);
  const run=(status,...args)=>{
    const ret=spawnSync(process.execPath,[js,...args],{cwd:dir,encoding:'utf8',timeout:15000});
    assert.ifError(ret.error);assert.equal(ret.status,status,ret.stderr+ret.stdout);return ret;
  };
  return {dir,put,run};
}

test('落点 CLI · --landing 和 --fit-landing 的帮助、重复参数、非 UTF-8、无 ASIC 与非法输入',t=>{
  const {run,put,dir}=setup(t);
  const old=join(cwd,'examples','qfn32.json'),asic=join(cwd,'examples','asic32.json');
  const help=run(0,'--help').stdout;
  assert.match(help,/--landing/);assert.match(help,/--fit-landing/);
  put('empty.csv',header);put('bad.csv',Buffer.from([0xc3,0x28]));put('invalid.csv','pin,minEdge\n4,-1');
  const before=readdirSync(dir);
  assert.match(run(1,'--project',old,'--landing','empty.csv').stderr,/ASIC/);
  assert.match(run(1,'--project',asic,'--landing','empty.csv','--landing','empty.csv').stderr,/重复/);
  assert.match(run(1,'--project',asic,'--landing','bad.csv').stderr,/UTF-8/);
  assert.match(run(1,'--project',asic,'--landing','invalid.csv','--out','blocked').stderr,/minEdge/);
  assert.match(run(1,'--project',asic,'--fit-landing','B04A').stderr,/线号|落点/);
  assert.deepEqual(readdirSync(dir),before);
});

test('落点 CLI · 空规则待定、越界报错、已启用表替换、交换后按线号调整，保留输入',t=>{
  const {run,put,dir}=setup(t);
  const demo=JSON.parse(readFileSync(join(cwd,'examples','multi32.json'),'utf8'));
  const pins=[...new Set(demo.oa.wires.map(w=>w.pin))];
  const rules=pins.map(pin=>({pin,dx:0,dy:0,width:100,height:100,diameter:20,minEdge:10,minGap:10}));
  demo.landing=[];
  demo.oa.wires.find(w=>w.wire==='B04B').dy=-39;
  const source=JSON.stringify(demo);
  put('project.json',source);put('规则 A.csv','\uFEFF'+landingCSV(rules));
  const args=['--project','project.json','--swap-landings','B04A,B04B'];
  assert.match(run(3,...args).stdout,/封装落点 · 通过 0\/30 · 冲突 0 · 待定 30/);
  args.push('--landing','规则 A.csv');
  const bad=run(2,...args).stdout;
  assert.match(bad,/封装落点 · 通过 29\/30 · 冲突 1 · 待定 0/);
  assert.match(bad,/最小边缘余量 -9 µm/);
  const fixed=run(0,...args,'--fit-landing','B04A').stdout;
  assert.match(fixed,/封装落点 · 通过 30\/30 · 冲突 0 · 待定 0/);
  assert.match(fixed,/最小边缘余量 7 µm · 最小球间净距 26 µm/);
  assert.equal(readFileSync(join(dir,'project.json'),'utf8'),source);
  assert.equal(readdirSync(dir).length,2);
});
