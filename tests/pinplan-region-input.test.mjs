import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, writeFileSync, realpathSync, rmSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { normalizeProject } from '../tools/pinplan/inputs.mjs';
import { normalizeRegions, parseRegionCSV, regionCSV } from '../tools/pinplan/region-input.mjs';

const rect=[[-44,-56],[44,-56],[44,56],[-44,56]];
const shape={pin:'A1',angle:-22.5,points:rect};
const keep={pin:'A1',id:'K1',points:[[0,0],[4,0],[4,6]]};
const ball={wire:'B04A',diameter:28};
const regions={shapes:[shape],keepouts:[keep],balls:[ball]};
const json={name:'geometry',ports:[],pins:[{pin:'A1'}],asic:{},landing:[]};
const invalidPoly=points=>assert.throws(()=>normalizeRegions({keepouts:[{...keep,points}]}));

test('封装区域输入 · 原工程不自动启用，三表空缺时保持显式状态，必须已有落点规则',()=>{
  const existing=normalizeProject(json);
  assert.ok(!Object.hasOwn(existing,'regions'));
  assert.deepEqual(normalizeProject({...json,regions:{}}),{...existing,regions:{shapes:[],keepouts:[],balls:[]}});
  const {landing,...noLanding}=json;
  assert.throws(()=>normalizeProject({...noLanding,regions}),/landing/);
  const p=normalizeProject({...json,regions});
  assert.deepEqual(p.regions,regions);assert.notEqual(p.regions.shapes[0].points[0],rect[0]);
  assert.deepEqual(normalizeProject(JSON.parse(JSON.stringify(p))),p);
  for(const raw of [null,1,[],false,'',JSON.parse('{"__proto__":{}}'),{point:[]},{shapes:null},{balls:new Array(2)}])
    assert.throws(()=>normalizeRegions(raw));
});

test('封装区域输入 · CSV 与 TSV、中文列、单位、带引号、显式闭合、负角度和裸矩形往返',()=>{
  const text='pin,angle,points\r\nA1,-22.5,-44 -56|44 -56|44 56|-44 56\r\nB2,360,\r\n';
  const expected=[shape,{pin:'B2',angle:360,points:[]}];
  assert.equal(regionCSV('shapes',expected),text);
  assert.deepEqual(parseRegionCSV('shapes',text),expected);
  assert.deepEqual(parseRegionCSV('shapes','\uFEFF顶点(μm)\t管脚号\t旋转角度(°)\r"-44 -56 |44 -56|44 56|-44 56|-44 -56"\t"a1"\t-22.50°\r\tb2\t360 deg'),expected);
  assert.deepEqual(parseRegionCSV('keepouts','编号,局部顶点（微米）,脚号\nK1,0 0|4 0|4 6,a1'),[keep]);
  assert.deepEqual(parseRegionCSV('balls','直径_um,线号\n28 µm,B04A'),[ball]);
  assert.deepEqual(parseRegionCSV('shapes','pin,angle,points\n001,-360,0 0|1e-2 0|0 +.5'),[{pin:'001',angle:-360,points:[[0,0],[0.01,0],[0,0.5]]}]);
  for(const [key,items] of Object.entries(regions)){
    assert.deepEqual(parseRegionCSV(key,regionCSV(key,items)),items);
    assert.deepEqual(parseRegionCSV(key,regionCSV(key,[])),[]);
  }
});

test('封装区域输入 · 标识符大小写和唯一性遵循脚号、线号、禁区联合键',()=>{
  const balls=[ball,{wire:'b04a',diameter:18},{wire:'总线/CLK:0',diameter:24}];
  assert.deepEqual(normalizeRegions({balls}).balls,balls);
  const keepouts=[keep,{...keep,id:'k1'},{...keep,pin:'A2'}];
  assert.deepEqual(normalizeRegions({keepouts}).keepouts,keepouts);
  assert.throws(()=>normalizeRegions({shapes:[shape,{...shape,pin:'a1'}]}),/重复/);
  assert.throws(()=>normalizeRegions({keepouts:[keep,{...keep,pin:'a1'}]}),/重复/);
  assert.throws(()=>normalizeRegions({balls:[ball,ball]}),/重复/);
  assert.throws(()=>parseRegionCSV('balls','\nwire,diameter\nB04A,24\n\nB04A,27'),/第 5 行.*第 3 行.*重复/);
  for(const id of ['','\u200B','\tA','<text>','@bad','=A1','+1','-1','a|b','X,Y','x y','长'.repeat(129)]){
    assert.throws(()=>normalizeRegions({keepouts:[{...keep,id}]}));
    assert.throws(()=>normalizeRegions({balls:[{...ball,wire:id}]}));
    assert.throws(()=>normalizeRegions({shapes:[{...shape,pin:id}]}));
  }
});

test('封装区域输入 · 自交、自接触、重复顶点、零长边和折返全部拒绝',()=>{
  for(const p of [
    [],[[0,0]],[[0,0],[1,1]],[[0,0],[2,2],[4,4]],[[0,0],[2,2],[2,2],[4,0]],
    [[0,0],[4,0],[2,0],[2,3],[0,3]],[[0,0],[4,3],[0,3],[4,0]],
    [[0,0],[4,0],[4,4],[2,0],[0,4]],[[0,0],[4,0],[4,3],[2,3],[2,0],[1,0],[1,3],[0,3]],
    [[0,0],[4,0],[4,4],[0,0],[0,4]],[[0,0],[3,0],[3,2],[0,0],[0,0]],
    [[0,0],[4,0],[3,1e-9],[0,3]],[[0,0],[0,1e-9],[2,2]],[[0,0],[3,0],[0,Infinity]]
  ])invalidPoly(p);
  assert.throws(()=>parseRegionCSV('shapes','pin,angle,points\n4,90,0 0|8 8|8 0|0 8'),/自交/);
  assert.throws(()=>parseRegionCSV('keepouts','pin,id,points\n4,KO,'),/顶点/);
});

test('封装区域输入 · 接受任意绕向的凹多边形、同向共线和大坐标小特征',()=>{
  const notch=[[0,0],[4,0],[8,0],[8,8],[6,8],[6,3],[2,3],[2,8],[0,8]];
  const tiny=notch.map(([x,y])=>[9999999+x*0.0001,9999999+y*0.0001]);
  for(const p of [notch,[...notch].reverse(),tiny]){
    assert.deepEqual(normalizeRegions({shapes:[{...shape,points:p}]}).shapes[0].points,p);
    const closed=[...p,p[0]];
    assert.deepEqual(normalizeRegions({keepouts:[{...keep,points:closed}]}).keepouts[0].points,p);
    assert.deepEqual(closed.at(-1),p[0]);
  }
});

test('封装区域输入 · 数值、单位、顶点对和 JSON 字段严格校验',()=>{
  for(const v of [null,undefined,'',' ',[],{},false,true,NaN,Infinity,-Infinity,'./2','1e-999','1e999','1mm','0x10',1e7+1,'1\t0']){
    assert.throws(()=>normalizeRegions({shapes:[{...shape,angle:v}]}),/angle/);
    assert.throws(()=>normalizeRegions({balls:[{...ball,diameter:v}]}),/diameter/);
    invalidPoly([[v,0],[2,0],[0,2]]);
  }
  for(const angle of [360.1,-361,'2 µm'])assert.throws(()=>normalizeRegions({shapes:[{...shape,angle}]}));
  for(const diameter of [0,-1,'0','-0','2°'])assert.throws(()=>normalizeRegions({balls:[{...ball,diameter}]}));
  for(const points of [null,undefined,'0 0|2 0|0 2',[[0,0,1],[2,0],[0,2]],[[0,0],[2],[0,2]],new Array(3)])invalidPoly(points);
  assert.throws(()=>normalizeRegions({shapes:[{pin:'A',angle:12}]}),/points/);
  assert.throws(()=>normalizeRegions({shapes:[{...shape,width:22}]}),/未知字段/);
  assert.throws(()=>normalizeRegions({balls:[JSON.parse('{"wire":"B","diameter":22,"__proto__":1}')]}),/未知字段/);
});

test('封装区域输入 · 拒绝列缺失、畸形分隔符、控制字符、错表与重复表头',()=>{
  for(const s of ['','pin,angle','脚号,points,管脚','pin,angle,diameter','pin,angle,__proto__','pin,angle,points\n4,0',
    'pin,angle,points\n4,,""','pin,angle,points\nB1,0,1 0|4 0||3 2','pin,angle,points\n4,0,"0 0|1 0|0 1',
    'pin,angle,points\n4,0,0 0|4 0|4 4|','pin,angle,points\n4,0,1 2|3 4|5 6 7','pin,angle,points\n4,\0,',
    'pin,angle,points\n4,0,0 0|1 0|0 \uFFFD','pin,angle,points\n4,0,0 0|1 0|0 1\u200B'])
    assert.throws(()=>parseRegionCSV('shapes',s));
  for(const key of ['__proto__','constructor','landing',null,{},'']){
    assert.throws(()=>regionCSV(key,[]));assert.throws(()=>parseRegionCSV(key,''));
  }
});

test('封装区域输入 · 128 点和 4096 行边界可回读，超额及超过 4 MiB 的 UTF-8 拒绝',()=>{
  const poly=n=>Array.from({length:n},(_,i)=>[Math.cos(2*Math.PI*i/n),Math.sin(2*Math.PI*i/n)]);
  const points=poly(128),rows=[{...shape,points}];
  assert.deepEqual(parseRegionCSV('shapes',regionCSV('shapes',rows)),rows);
  assert.deepEqual(normalizeRegions({shapes:[{...shape,points:[...points,points[0]]}]}).shapes,rows);
  invalidPoly(poly(129));
  const many=Array.from({length:4096},(_,i)=>({wire:'L'+i,diameter:32}));
  assert.deepEqual(parseRegionCSV('balls',regionCSV('balls',many)),many);
  assert.throws(()=>normalizeRegions({balls:[...many,ball]}),/4096/);
  assert.throws(()=>normalizeRegions({shapes:Array.from({length:513},(_,i)=>({pin:String(i),angle:0,points}))}),/65536/);
  assert.throws(()=>parseRegionCSV('shapes','脚'.repeat(1400000)),/4 MiB/);
  assert.throws(()=>parseRegionCSV('balls','A'.repeat(4*1024*1024+1)),/4 MiB/);
});

const dir=fileURLToPath(new URL('../tools/pinplan/',import.meta.url));
function fixture(t){
  const root=realpathSync(tmpdir()),work=mkdtempSync(join(root,'pinplan-regions-'));
  t.after(()=>{
    assert.equal(realpathSync(work),work);assert.equal(dirname(work),root);
    rmSync(work,{recursive:true,force:true});
  });
  const put=(name,data)=>writeFileSync(join(work,name),data);
  const run=(expected,...args)=>{
    const ret=spawnSync(process.execPath,[join(dir,'cli.mjs'),...args],{cwd:work,encoding:'utf8',timeout:30000});
    assert.ifError(ret.error);assert.equal(ret.status,expected,ret.stderr+ret.stdout);return ret;
  };
  return {run,put,work};
}

test('封装区域 CLI · 未启用落点、无效 UTF-8、重复参数与自交均不创建输出',t=>{
  const {put,run,work}=fixture(t),old=join(dir,'examples','multi32.json');
  const help=run(0,'--help').stdout;
  for(const k of Object.keys(regions))assert.ok(help.includes('--'+k));
  put('empty.csv','pin,angle,points');put('invalid.csv','pin,angle,points\n4,90,0 0|2 2|2 0|0 2');
  put('bad.csv',Buffer.from([0xc3,0x28]));put('landing.csv','pin');
  const original=readdirSync(work);
  assert.match(run(1,'--project',old,'--shapes','empty.csv').stderr,/--landing/);
  const args=['--project',old,'--landing','landing.csv','--out','blocked'];
  assert.match(run(1,...args,'--shapes','invalid.csv').stderr,/自交/);
  assert.match(run(1,...args,'--balls','bad.csv').stderr,/UTF-8/);
  assert.match(run(1,...args,'--shapes','empty.csv','--shapes','empty.csv').stderr,/重复/);
  assert.deepEqual(readdirSync(work),original);
});

test('封装区域 CLI · --landing 和三表可同时导入或单表替换，原始资料与其他规则保留',t=>{
  const {put,run,work}=fixture(t);
  const demo=JSON.parse(readFileSync(join(dir,'examples','landing32.json'),'utf8'));
  const {landing,...base}=demo;
  const source=JSON.stringify(base);
  put('input.json',source);put('landing.csv',readFileSync(join(dir,'examples','landing.csv')));
  put('区域 A.csv','\uFEFF管脚号,角度,顶点\n1,12,');
  put('keepouts.csv','pin,id,points\n1,A,32 40|39 40|39 45|32 45');
  put('balls.csv','wire,diameter\nB01,24');
  const ret=run(0,'--project','input.json','--landing','landing.csv','--shapes','区域 A.csv','--keepouts','keepouts.csv','--balls','balls.csv','--fit-landing','B04B','--out','first');
  assert.match(ret.stdout,/1 条轮廓 · 1 个禁入区 · 1 条独立球径/);
  const read=name=>JSON.parse(readFileSync(join(work,name,'project.json'),'utf8'));
  const p=read('first');
  assert.deepEqual(p.regions,{shapes:[{pin:'1',angle:12,points:[]}],keepouts:[{pin:'1',id:'A',points:[[32,40],[39,40],[39,45],[32,45]]}],balls:[{wire:'B01',diameter:24}]});
  assert.deepEqual(p.landing,landing);
  put('empty.csv','wire,diameter\n');
  run(0,'--project','first/project.json','--balls','empty.csv','--out','second');
  assert.deepEqual(read('second'),{...p,regions:{...p.regions,balls:[]}});
  assert.equal(readFileSync(join(work,'input.json'),'utf8'),source);
});
