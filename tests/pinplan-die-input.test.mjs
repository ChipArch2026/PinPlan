import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, writeFileSync, realpathSync, rmSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { normalizeProject } from '../tools/pinplan/inputs.mjs';
import { normalizeDie, parseDieCSV, dieCSV, parseLandingCSV, landingCSV } from '../tools/pinplan/landing-input.mjs';
import { oaMapCSV, parseOAMap } from '../tools/pinplan/oa-input.mjs';
import { dualExample } from '../tools/pinplan/examples.mjs';
import { regionCSV } from '../tools/pinplan/region-input.mjs';

const header='wire,dx,dy,diameter,minEdge,minGap';
const row={wire:'B04b',dx:-3.5,dy:0,diameter:18.25,minEdge:3,minGap:0};
const missing={wire:row.wire,dx:null,dy:null,diameter:null,minEdge:null,minGap:null};
const oa={lib:'DEMO',cell:'IO',schematic:false,layout:false,terms:[],instances:[],openings:[],wires:[]};
const base={name:'Dual',pins:[],ports:[],asic:{},landing:[],oa};

test('裸片输入 · 需要封装规则和多焊窗逐线表，明确区分未启用与空表',()=>{
  const legacy=normalizeProject(base);
  assert.ok(!Object.hasOwn(legacy,'die'));
  const p=normalizeProject({...base,die:[]});
  assert.deepEqual(p,{...legacy,die:[]});
  assert.deepEqual(normalizeProject(JSON.parse(JSON.stringify(p))),p);
  const {landing,...noLanding}=base,{oa:ignored,...noOA}=base;
  assert.throws(()=>normalizeProject({...noLanding,die:[]}),/landing/);
  assert.throws(()=>normalizeProject({...noOA,die:[]}),/openings.*wires/);
  const {openings,wires,...single}=oa;
  assert.throws(()=>normalizeProject({...base,oa:{...single,windows:[]},die:[]}),/openings.*wires/);
  assert.throws(()=>normalizeProject({...base,oa:{...single,openings},die:[]}),/openings.*wires/);
  assert.throws(()=>normalizeProject({...base,oa:{...single,wires},die:[]}),/openings.*wires/);
  assert.throws(()=>normalizeProject({...base,die:null}),/数组/);
  const source={...base,die:[{...row}]},copy=structuredClone(source);
  const q=normalizeProject(source);
  assert.deepEqual(q.die,[row]); // An unmatched wire remains available for diagnostics.
  q.die[0].dy=0.25;
  assert.deepEqual(source,copy);
});

test('裸片输入 · 空白与缺列保留 null，显式零偏移和零净距不丢失',()=>{
  assert.deepEqual(normalizeDie([{wire:row.wire}]),[missing]);
  assert.deepEqual(normalizeDie([{...missing,dx:' ',dy:'',diameter:undefined}]),[missing]);
  assert.deepEqual(parseDieCSV('wire\n'+row.wire),[missing]);
  assert.deepEqual(parseDieCSV('wire,minGap,dx\nB04b,0,-0'),[{...missing,dx:0,minGap:0}]);
  assert.deepEqual(parseDieCSV(header+'\nB04b,,,,,'),[missing]);
  assert.equal(dieCSV([missing]),header+'\r\nB04b,,,,,\r\n');
  assert.equal(dieCSV([]),header+'\r\n');
  assert.deepEqual(parseDieCSV(header),[]);
});

test('裸片输入 · 中文列、单位、带引号的 TSV 和规范 CSV 双向转换',()=>{
  const tsv='\uFEFF键合线号\t全局偏移Y(µm)\t焊点直径（μm）\t偏移X_um\t最小边缘净距\t最小球间净距\r\n'+
    '"B04b"\t-0 µm\t1.825e1微米\t"-3.50um"\t+3μm\t0';
  assert.deepEqual(parseDieCSV(tsv),[row]);
  assert.equal(dieCSV([row]),header+'\r\nB04b,-3.5,0,18.25,3,0\r\n');
  assert.deepEqual(parseDieCSV(dieCSV([row])),[row]);
  assert.deepEqual(parseDieCSV('线号,中心偏移X,中心偏移Y,球径,最小边距,最小球间距\nB04b,-3.5,0,18.25,3,0'),[row]);
  assert.throws(()=>parseLandingCSV(dieCSV([row])),/未知列/);
  assert.throws(()=>parseDieCSV(landingCSV([{pin:'4'}])),/列数|未知列/);
});

test('裸片输入 · 与 oa.wires 相同的区分大小写线号，拒绝非法空白、公式和精确重复',()=>{
  const identifiers=['B04B','B04b','a:b/2_X-1.0','线A/1','e\u0301','_W0','3','W'.repeat(128)];
  const wires=identifiers.map(wire=>({wire,pad:'PAD_4',window:'W1',pin:'4',dx:0,dy:0}));
  const entries=identifiers.map(wire=>({...row,wire}));
  assert.deepEqual(parseDieCSV(dieCSV(entries)).map(r=>r.wire),
    parseOAMap('wires',oaMapCSV('wires',wires)).map(r=>r.wire));
  for(const wire of ['',null,false,3,{},[],'=A1','+1','-1','＠A','@X','Y\n',' W','W ','W X','W\t','W\u200B','A,B','A\uFFFD','A'.repeat(129)]){
    assert.throws(()=>normalizeDie([{wire}]),/wire/);
    assert.throws(()=>oaMapCSV('wires',[{...wires[0],wire}]),/wire/);
  }
  for(const wire of [' W','"W "','W '])assert.throws(()=>parseDieCSV('wire\n'+wire),/wire/);
  assert.throws(()=>normalizeDie([row,row]),/重复线号/);
  assert.throws(()=>parseDieCSV('\n线号\nB04b\n\nB04b'),/第 5 行.*第 3 行.*重复/);
});

test('裸片输入 · 仅允许给定六列，拒绝畸形 CSV、错表及非对象数据',()=>{
  for(const v of [undefined,null,true,{},'A',new Array(1),[null],[[]],[{}],[{...row,pin:'4'}],[{...row,width:20}],
    [Object.create({wire:'A'})],[JSON.parse('{"wire":"B01","__proto__":1}')]]){
    assert.throws(()=>normalizeDie(v));
    assert.throws(()=>dieCSV(v));
  }
  for(const s of ['',' \n','dx,dy','线号,wire','wire,宽度','wire,height','wire,d_x,中心偏移X','wire,minEdge,最小边距',
    'wire,unknown','wire,__proto__','wire,','wire,dx\nW','wire,dx\nW,1,2','wire,dx\n,0','wire\n"W','wire,dx\nW,"2"0',
    'wire,dx\nW,"0,8"','wire\n"X""Y"','wire\n"W\nY"','wire\nW\0','wire\n�','wire,dx\nW,2\t3','wire\nW\uFEFF1'])
    assert.throws(()=>parseDieCSV(s),s);
  assert.throws(()=>parseDieCSV('wire,dy\n\nW,XX'),/第 3 行 dy/);
  assert.throws(()=>parseDieCSV('wire\n'+'W'.repeat(16385)),/过长/);
});

test('裸片输入 · 有符号全局偏移、严格正球径和非负净距均执行 µm 数值检查',()=>{
  const limits={wire:'W',dx:-1e7,dy:1e7,diameter:1e7,minEdge:0,minGap:1e7};
  assert.deepEqual(parseDieCSV(dieCSV([limits])),[limits]);
  for(const key of Object.keys(row).slice(1)){
    const invalid=['NaN','-Infinity','1e-999','1e999','0x10','1_000','1mm','1nm','1+2','=1','1\t2','\n','01'.repeat(51),
      false,true,[],{},NaN,Infinity,-Infinity,10000001,-10000001];
    if(!['dx','dy'].includes(key))invalid.push(-0.2,'-.25');
    if(key==='diameter')invalid.push(0,-0,'-0','0.000');
    for(const value of invalid)assert.throws(()=>normalizeDie([{...row,[key]:value}]),new RegExp(key));
  }
});

test('裸片输入 · 4096 行可回读，超额与超过 4 MiB 的 UTF-8 拒绝',()=>{
  const rows=Array.from({length:4096},(_,i)=>({...row,wire:'W'+i}));
  const csv=dieCSV(rows);
  assert.deepEqual(parseDieCSV(csv),rows);
  assert.throws(()=>parseDieCSV(csv+'extra,,,,,'),/4096/);
  assert.throws(()=>dieCSV([...rows,row]),/4096/);
  assert.throws(()=>parseDieCSV('A'.repeat(4*1024*1024+1)),/4 MiB/);
  assert.throws(()=>parseDieCSV('线'.repeat(Math.ceil(4*1024*1024/3))),/4 MiB/);
});

const dir=fileURLToPath(new URL('../tools/pinplan/',import.meta.url));
const source=['bridge-multi.tsv','openings.csv'].map(f=>readFileSync(join(dir,'examples',f),'utf8'));
const sample=mode=>dualExample(...source,mode);
function fixture(t){
  const root=realpathSync(tmpdir()),work=mkdtempSync(join(root,'pinplan-die-'));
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

test('双端 CLI · 缺前提、非法编码、重复参数或同时请求两种调整均不写输出',t=>{
  const {run,put,work}=fixture(t),help=run(0,'--help').stdout;
  assert.match(help,/--die/);assert.match(help,/--fit-dual/);
  const {die,...p}=sample(),{landing,regions,...noLanding}=p;
  const {openings,wires,...noWires}=p.oa;
  put('no-landing.json',JSON.stringify(noLanding));
  put('no-wires.json',JSON.stringify({...p,oa:noWires}));
  put('input.json',JSON.stringify(p));
  put('die.csv',dieCSV(die));
  put('bad.csv',Buffer.from([0xc3,0x28]));
  put('zero.csv','wire,diameter\nB04B,0');
  const before=readdirSync(work);
  const check=(name,...args)=>run(1,'--project',name,'--out','blocked',...args).stderr;
  assert.match(check('no-landing.json','--die','die.csv'),/--landing/);
  assert.match(check('no-wires.json','--die','die.csv'),/--openings.*--wires/);
  assert.match(check('input.json','--die','bad.csv'),/UTF-8/);
  assert.match(check('input.json','--die','zero.csv'),/diameter/);
  assert.match(check('input.json','--die','die.csv','--die','die.csv'),/重复/);
  assert.match(check('input.json','--fit-dual','B04B'),/--die/);
  assert.match(check('input.json','--fit-dual','B04B','--fit-landing','B04B'),/不能同时/);
  assert.match(check('input.json','--die','die.csv','--fit-dual','b04b'),/逐线|线号/);
  assert.deepEqual(readdirSync(work),before);
});

test('双端 CLI · 首次同时载入焊窗、逐线和两端规则，单线调整后可直接复查',t=>{
  const {put,read,run}=fixture(t),p=sample('edge');
  const {die,oa,landing,regions,...other}=p,{openings,wires,...prior}=oa;
  const input=JSON.stringify({...other,oa:prior});
  put('input.json',input);
  put('裸片 A.csv','\uFEFF'+dieCSV(die));
  put('landing.csv',landingCSV(landing));
  put('openings.csv',oaMapCSV('openings',openings));
  put('wires.csv',oaMapCSV('wires',wires));
  const args=['--project','input.json','--die','裸片 A.csv','--wires','wires.csv','--openings','openings.csv','--landing','landing.csv'];
  for(const key of ['shapes','keepouts','balls']){
    put(key+'.csv',regionCSV(key,regions[key]));
    args.push('--'+key,key+'.csv');
  }
  const conflict=run(2,...args,'--out','edge').stdout;
  assert.match(conflict,/封装落点 · 通过 29\/30 · 冲突 1 · 待定 0/);
  assert.match(conflict,/裸片落点 · 通过 29\/30 · 冲突 1 · 待定 0 · 最小边缘余量 -3 µm.*435\/435 对/);
  assert.match(conflict,/双端联检 · 通过 29\/30 · 冲突 1 · 待定 0 · 最小已知余量 -6\.3108/);
  assert.deepEqual(JSON.parse(read('edge/project.json')),p);
  assert.deepEqual(parseDieCSV(read('edge/die.csv')),die);
  const fixed=run(0,...args,'--fit-dual','B04B','--out','fixed').stdout;
  assert.match(fixed,/已调整双端落点 · B04B/);
  assert.match(fixed,/裸片落点 · 通过 30\/30 · 冲突 0 · 待定 0/);
  assert.match(fixed,/双端联检 · 通过 30\/30 · 冲突 0 · 待定 0/);
  assert.deepEqual(JSON.parse(read('fixed/project.json')),sample('ok'));
  assert.match(run(0,'--project','fixed/project.json').stdout,/双端联检 · 通过 30\/30/);
  assert.equal(read('input.json'),input);
  assert.equal(read('裸片 A.csv'),'\uFEFF'+dieCSV(die));
});

test('双端 CLI · 单独替换裸片规则不改封装资料，缺直径的 29 对保留待定',t=>{
  const {put,read,run}=fixture(t),p=sample('ok'),missing=sample('missing').die;
  put('input.json',JSON.stringify(p));
  put('missing.csv',dieCSV(missing));
  const args=['--project','input.json','--die','missing.csv'];
  const result=run(3,...args,'--out','partial').stdout;
  assert.match(result,/裸片落点 · 通过 29\/30 · 冲突 0 · 待定 1 .*406\/435 对/);
  assert.match(result,/封装落点 · 通过 30\/30 · 冲突 0 · 待定 0/);
  assert.match(result,/双端联检 · 通过 29\/30 · 冲突 0 · 待定 1/);
  assert.deepEqual(JSON.parse(read('partial/project.json')),{...p,die:missing});
  assert.deepEqual(parseDieCSV(read('partial/die.csv')),missing);
  assert.match(run(1,...args,'--fit-dual','B04B').stderr,/完整|没有可调整/);
  put('empty.csv',header);
  assert.match(run(3,'--project','input.json','--die','empty.csv').stdout,/裸片落点 · 通过 0\/30 · 冲突 0 · 待定 30/);
});
