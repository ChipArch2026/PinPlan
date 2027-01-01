import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { nativeRing, compareNativeRing } from '../tools/pinplan/io-native.mjs';

const project=()=>JSON.parse(readFileSync(new URL('../tools/pinplan/examples/asic32.json',import.meta.url)));
const masters=p=>p.asic.cells.map(({cell})=>({cell,lib:'PP_DEMO',master:cell,west:'R90',south:'R180',east:'R270',north:'R0'}));
const columns=['pad','lib','master','view','orient','x','y','width','height'];
const fixture=(rows,lib='PP_TEST_demo',cell='PP_RING_demo')=>[
  ['PINPLAN_RING',1,lib,cell,'um'],columns,...rows.map(row=>columns.map(k=>row[k])),['END',rows.length]
].map(v=>v.join('\t')).join('\n')+'\n';
const base=()=>{
  const p=project(),m=masters(p),plan=nativeRing(p,m);
  assert.deepEqual(plan.issues,[]);
  return {p,m,...plan};
};
const blocked=(p,m,code)=>{
  const report=nativeRing(p,m);
  assert.equal(report.script,null);
  assert.ok(report.issues.length);
  assert.ok(report.issues.every(i=>['unknown','error'].includes(i.level)&&i.code&&i.message));
  if(code)assert.ok(report.issues.some(r=>r.code===code),JSON.stringify(report.issues));
};

test('全环交接按 PAD 实例名生成布局计划，沿边宽度和法向深度随侧别转换',()=>{
  const {p,m,rows,script,csv}=base(),snapshot=structuredClone([p,m]);
  assert.equal(rows.length,26);assert.equal(new Set(rows.map(r=>r.pad)).size,26);
  for(const [side,orient,width,height] of [['W','R90',155,105],['S','R180',105,155],['E','R270',155,105],['N','R0',105,155]]){
    const hits=rows.filter(q=>q.side===side);
    assert.ok(hits.length);
    for(const row of hits){
      assert.deepEqual([row.orient,row.width,row.height,row.view],[orient,width,height,'layout']);
      assert.ok(script.includes('list("'+row.pad+'" "'+row.lib+'" "'+row.master+'" "'+orient+'" '));
    }
  }
  assert.equal(csv.trimEnd().split('\n').length,rows.length+1);
  assert.equal(nativeRing(p,m).script,script);
  assert.deepEqual([p,m],snapshot);
});

test('原生脚本加载只声明过程，先预检全部只读主版图再创建全新测试单元，复开后才写 TSV',()=>{
  const {script}=base();
  const lines=script.replace(/"(?:\\.|[^"\\])*"/g,'""').replace(/;.*/g,'').split('\n');
  let depth=0,procedures=0;
  for(const line of lines){
    if(!depth&&line.trim()){
      assert.match(line,/^procedure\(ppRing/);procedures++;
    }
    for(const ch of line){
      if(ch==='(')depth++;
      if(ch===')')depth--;
      assert.ok(depth>=0);
    }
  }
  assert.equal(depth,0);assert.ok(procedures>=6);
  assert.match(script,/procedure\(ppRingCreateTest\(lib cell path\)/);
  assert.doesNotMatch(script,/dbOpenCellViewByType\(.*"w"|dbDelete|dbPurge|dbCopy|dbReopen|system\(|ipcBeginProcess|evalstring|load\(/);
  const ops=['mv=dbOpenCellViewByType(cadr(row) caddr(row) "layout" "maskLayout" "r")',
    'dbTransformBBox(mv~>bBox list(0:0 orient 1.0))','pos=list(nth(4 row)-car(box) nth(5 row)-cadr(box))',
    'cv=dbOpenCellViewByType(lib cell "layout" "maskLayout" "a")','inst=dbCreateInst(',
    'ppRingNativeInspect(cv rows)\n        unless','dbSave(cv)','dbClose(cv)',
    'check=dbOpenCellViewByType(lib cell "layout" "maskLayout" "r")','observed=ppRingNativeInspect(check rows)','out=outfile('];
  let prev=-1;
  for(const op of ops){
    const i=script.indexOf(op);assert.ok(i>prev,op);prev=i;
  }
  for(const guard of ['PP_TEST_', 'PP_RING_', 'ddGetObj(lib cell)', 'dbFindOpenCellView(dd cell "layout")',
    '!cv~>fileTimeStamp','!cv~>modifiedButNotSaved','!isLink(path)','!isFile(path)','!isDir(path)','src~>readPath!=root',
    'check~>mode=="r"','techGetTechFile(mv)==tf','unwindProtect(','foreach(mv opened dbClose(mv))'])
    assert.ok(script.includes(guard),guard);
  assert.equal(script.match(/dbSave\(/g).length,1);
});

test('机器标识、坐标、方向与映射中的注入文本无法进入脚本或表格',()=>{
  const attack='") system("ATTACK") ;';
  for(const k of ['lib','master','west','south','north','east','cell']){
    const p=project(),m=masters(p);m[0][k]=attack;blocked(p,m);
    assert.ok(!nativeRing(p,m).csv.includes('ATTACK'));
  }
  for(const k of ['pad','x','y','cell','side']){
    const p=project(),m=masters(p);p.asic.pads[0][k]=attack;blocked(p,m);
    assert.ok(!nativeRing(p,m).csv.includes('ATTACK'));
  }
  for(const value of ['=1+2','-4','@CMD','path/subdir','x\n','bad\\path','x\t','A'.repeat(129)]){
    const p=project(),m=masters(p);m[0].master=value;blocked(p,m);
  }
  const p=project(),m=masters(p);p.name=attack;p.asic.pads[0].source=attack;
  assert.ok(!nativeRing(p,m).script.includes('ATTACK'));
});

test('缺少主单元映射、尺寸、朝向、裸片范围或坐标时拒绝生成可执行脚本',()=>{
  const p=project(),m=masters(p);
  blocked({},m);blocked(p,[]);blocked(p,m.slice(1),'RING_MASTER');
  blocked(p,[...m,m[0]],'RING_MAP');
  blocked(p,[...m,{...m[0],cell:'UNKNOWN'}],'RING_MAP');
  for(const [target,key,value,code] of [['cells','width',null,'RING_SIZE'],['cells','depth',0,'RING_SIZE'],
      ['pads','x',Infinity,'RING_POSITION'],['pads','y',null,'RING_POSITION'],['pads','side','','RING_POSITION']]){
    const q=project();q.asic[target][0][key]=value;blocked(q,m,code);
  }
  const q=project();q.asic.dieWidth=null;blocked(q,m,'RING_DIE');
  for(const key of ['lib','master','south','north','east','west']){
    const mapping=masters(p);mapping[0][key]='';blocked(p,mapping,'RING_MAP_MISSING');
  }
  const withView=masters(p);withView[0].view='symbol';blocked(p,withView,'RING_MAP');
});

test('镜像及反向沿边轴映射可用，轴冲突和跨实例尺寸冲突均阻断交接',()=>{
  const p=project(),m=masters(p);
  for(const u of m)Object.assign(u,{west:'MXR90',east:'MYR90',south:'MX',north:'MY'});
  assert.deepEqual(nativeRing(p,m).issues,[]);
  for(const u of m)Object.assign(u,{west:'MX',east:'R0',south:'MYR90',north:'R270'});
  assert.deepEqual(nativeRing(p,m).issues,[]);
  m[0].west='R270';blocked(p,m,'RING_ORIENT');
  const map=masters(p);map[1].master=map[0].master;p.asic.cells[1].depth-=1;
  blocked(p,map,'RING_ORIENT');
});

test('重复名称、重叠、裸片越界、净距、中心距和数模隔离均阻断交接',()=>{
  for(const [edit,code] of [
    [a=>a.pads[1].pad=a.pads[0].pad,'RING_PAD'],
    [a=>a.pads[1].y=a.pads[0].y,'RING_OVERLAP'],
    [a=>a.pads[0].x=-999,'RING_BOUNDARY'],
    [a=>a.minGap=200,'RING_GAP'],
    [a=>a.minPitch=240,'RING_PITCH'],
    [a=>a.isolation=1000,'RING_ISOLATION']]){
    const p=project(),m=masters(p);edit(p.asic);blocked(p,m,code);
  }
});

test('独立读回记录可以改变实例顺序，换行和 BOM 不改变判定',()=>{
  const {p,m,rows}=base();
  const text=fixture([...rows].reverse());
  for(const input of [text,text.trimEnd(),'\uFEFF'+text.replaceAll('\n','\r\n')]){
    const r=compareNativeRing(p,m,input);
    assert.equal(r.ok,true);assert.equal(r.lib,'PP_TEST_demo');assert.equal(r.cell,'PP_RING_demo');
    assert.deepEqual(r.issues,[]);assert.equal(r.rows.length,26);assert.ok(r.rows.every(t=>t.status==='ok'));
  }
});

test('读回逐项检查主单元、视图、朝向、坐标和宽高，拒绝伪造记录',()=>{
  const {p,m,rows}=base();
  for(const [k,value] of [['lib','ALT'],['master','OTHER'],['orient','R270'],['view','schematic'],
    ['width',156],['height',104],['x',-890.000001],['y',714.000001]]){
    const altered=structuredClone(rows);altered[0][k]=value;
    const r=compareNativeRing(p,m,fixture(altered));assert.ok(!r.ok,k);
    assert.deepEqual(r.rows[0].differences,[k]);
  }
  for(const value of ['NaN','Infinity','0x10','1e2','-890,000','-890 ','=-890','-890\t0','']){
    const altered=structuredClone(rows);altered[0].x=value;
    assert.equal(compareNativeRing(p,m,fixture(altered)).ok,false);
  }
  for(const q of [rows.slice(1),[...rows,rows[0]],[rows[0],...rows.slice(2),rows[0]],
    [...rows,{...rows[0],pad:'OTHER'}]]){
    assert.equal(compareNativeRing(p,m,fixture(q)).ok,false);
  }
  assert.equal(compareNativeRing(p,[],fixture(rows)).ok,false);
});

test('缺失或异常文件头、结束标记、目标单元、单位和附加行不能算读回通过',()=>{
  const {p,m,rows}=base(),text=fixture(rows);
  for(const input of [null,'',' '.repeat(4194305),text.replace('PINPLAN_RING','OTHER'),text.replace('\t1\t','\t2\t'),
    text.replace('PP_TEST_demo','PP_DEMO'),text.replace('PP_RING_demo','existing'),text.replace('\tum\n','\tnm\n'),
    text.replace('\theight','\thigh'),text.replace('END\t26','END\t25'),text.replace('END\t26\n',''),
    text+'\n',text+'END\t26\n',text.replace('PAD_1\t','PAD_1\u0000\t')]){
    assert.equal(compareNativeRing(p,m,input).ok,false);
  }
});
