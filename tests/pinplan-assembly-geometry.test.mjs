import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inspectBonds } from '../tools/pinplan/bondcheck.mjs';
import { inspectLoops } from '../tools/pinplan/loop-check.mjs';
import { inspectSpace } from '../tools/pinplan/space-check.mjs';
import { assemblyDetail, assemblyPair, inspectAssembly } from '../tools/pinplan/assembly-check.mjs';
import { assemblyExample, prismExample } from '../tools/pinplan/examples.mjs';

const source=['bridge-multi.tsv','openings.csv'].map(f=>readFileSync(new URL('../tools/pinplan/examples/'+f,import.meta.url),'utf8'));
const demo=(mode='edge')=>assemblyExample(...source,mode);
const line=(rows,id='B17B')=>rows.find(r=>r.wire===id);
const close=(a,b,tol=1e-8)=>assert.ok(Number.isFinite(a)&&Math.abs(a-b)<tol,a+' ≠ '+b);
const cavity=(values={})=>({kind:'cavity',id:'C',xMin:-1000000,xMax:1000000,yMin:-10000,yMax:10000,zMin:-10000,minGap:1,...values});
const lid=(values={})=>({kind:'lid',id:'L',zMax:10000,minGap:1,...values});
const box=(values={})=>({kind:'keepout',id:'K',xMin:0,xMax:10,yMin:0,yMax:10,zMin:0,zMax:10,minGap:1,...values});
const prism=(values={})=>({kind:'prism',id:'P',points:[[0,0],[10,0],[10,4],[4,4],[4,10],[0,10]],zMin:0,zMax:10,minGap:1,...values});
const flat=(x,z=0)=>[[x,0,z],[x,1,z],[x,2,z]];
const zero={xy:0,lidZ:0,loopZ:0,source:'fixture'};

function fixture(paths,{assembly={},structures=[cavity(),lid()],sizes=[],loops=[]}={}){
  const wires=[],wireLoops=[],rows=[],issues=[];
  for(const [i,path] of paths.entries()){
    const wire='B'+(i+1),pad='P'+(i+1),pin=String(i+1);
    const [x1,y1,dieZ]=path[0],[x2,y2,landZ]=path.at(-1);
    wires.push({wire,pad,pin,x1,y1,x2,y2});
    rows.push({wire,pad,pin,diameter:2,minGap:2,...sizes[i]});
    wireLoops.push({wire,dieZ,landZ,minHeight:0,maxHeight:1000,points:path.length===2?[path[0]]:path.slice(1,-1),...loops[i]});
  }
  const g={wires,spacing:{rows},issues};
  const emit=(level,code,message,pads,pins,wires,structureId)=>issues.push({level,code,message,pads,pins,wires,structureId});
  const services={eps:1e-7,show:String,emit,pairRoom:()=>true};
  g.loops=inspectLoops({wireLoops},g,services);
  // A direct two-point geometry fixture has no independently moving vertex.
  for(const [i,path] of paths.entries())if(path.length===2)g.loops.rows[i].path=path;
  g.space=inspectSpace({packageSpace:structures},g,services);
  g.assembly=inspectAssembly({assembly:{...zero,...assembly}},g,services);
  return g;
}

test('未启用时无新增字段，启用不改标称几何或原工程，依赖和数值不合法时拒绝',()=>{
  const p=demo(),saved=structuredClone(p),base=structuredClone(p);delete base.assembly;
  const before=inspectBonds(base),g=inspectBonds(p);
  assert.ok(!('assembly' in before));assert.equal(assemblyDetail(before,'B17B','R17'),null);
  assert.equal(assemblyPair(before,'B17A','B17B'),null);
  for(const k of Object.keys(before))if(k!=='issues')assert.deepEqual(g[k],before[k]);
  assert.deepEqual(g.assembly.rules,p.assembly);g.assembly.rules.xy=500;
  assert.deepEqual(p,saved);
  for(const invalid of [null,[],true,{loopZ:-1},{xy:NaN},{lidZ:Infinity}]){
    assert.throws(()=>inspectBonds({...p,assembly:invalid}),/装配/);
  }
  delete p.packageSpace;assert.throws(()=>inspectBonds(p),/封装结构/);
});

test('合成工程仅 B17A 与 B17B 新增净距风险，保留定位与标称值',()=>{
  const p=demo(),g=inspectBonds(p),a=g.assembly,s=a.summary;
  assert.deepEqual(g.issues.map(i=>[i.level,i.code,i.pads,i.pins,i.wires]),[
    ['error','ASSEMBLY_PAIR',['PAD_17'],['17'],['B17A','B17B']]]);
  assert.match(g.issues[0].message,/下界/);assert.doesNotMatch(g.issues[0].message,/碰撞|重叠/);
  assert.deepEqual([s.total,s.ok,s.errors,s.unknowns,s.heights,s.checkedHeights,s.failedHeights,s.minHeightMargin],[30,28,2,0,30,30,0,19.5]);
  assert.deepEqual([s.checks,s.checked,s.failed,s.unknown,s.omitted],[120,120,0,0,0]);
  assert.deepEqual([s.pairs,s.checkedPairs,s.failedPairs,s.unknownPairs,s.omittedPairs],[435,435,1,0,0]);
  close(s.minPairMargin,-0.08496086273131809);close(s.minMargin,7.0896010723283105);
  const r=line(a.rows),pair=assemblyPair(g,'B17A','B17B'),d=assemblyDetail(g,'B17B','R17');
  assert.deepEqual([r.height,r.low,r.high,r.heightMargin,r.heightStatus,r.peer,r.structure,r.codes],
    [170,169.5,170.5,69.5,'ok','B17A','R17',['ASSEMBLY_PAIR']]);
  close(pair.nominal,8.915039137268682);close(pair.gap,pair.nominal-1);close(pair.margin,r.pairMargin);
  close(d.nominal,20.114538882888755);close(d.gap,d.nominal-Math.hypot(5,0.5));close(d.margin,r.spaceMargin);
  for(const v of a.details)assert.deepEqual(assemblyDetail(g,v.wire,v.id),v);
  for(const v of a.pairs)assert.deepEqual(assemblyPair(g,v.wireA,v.wireB),v);
  assert.deepEqual(assemblyPair(g,'B17B','B17A'),{...pair,wireA:'B17B',wireB:'B17A'});
  assert.equal(assemblyPair(g,'B17A','B17A'),null);assert.equal(assemblyPair(g,'B17A','X'),null);
  assert.equal(assemblyDetail(g,'B17A','X'),null);
  const adjusted=inspectBonds(demo('ok'));assert.equal(adjusted.issues.length,0);assert.equal(adjusted.assembly.summary.ok,30);
  close(adjusted.assembly.summary.minPairMargin,0.22006694234372048);
  close(adjusted.assembly.summary.minMargin,3.8511442758607934);
});

test('零公差精确复现各项标称结果，原有错误不会重复发出装配风险',()=>{
  const p=prismExample(...source,'edge'),before=inspectBonds(p),g=inspectBonds({...p,assembly:zero});
  assert.deepEqual(g.issues,before.issues);assert.equal(g.assembly.summary.failed,2);
  assert.equal(g.assembly.summary.errors,1);assert.equal(line(g.assembly.rows).status,'error');
  for(const [list,original] of [[g.assembly.details,g.space.details],[g.assembly.pairs,g.loops.pairs]]){
    for(const [i,r] of list.entries()){
      assert.deepEqual([r.nominal,r.gap,r.margin,r.status],[original[i].gap,original[i].gap,original[i].margin,original[i].status]);
    }
  }
  const bad=fixture([flat(3),flat(3)],{assembly:{loopZ:10},loops:[{minHeight:5},{minHeight:5}]});
  assert.deepEqual([bad.assembly.summary.failedPairs,bad.assembly.summary.failedHeights],[1,2]);
  assert.ok(bad.issues.every(i=>!i.code.startsWith('ASSEMBLY_')));
});

test('弧高用中间点的真实最高 Z 和较高固定端，不能对已截为零的弧高直接加偏差',()=>{
  const paths=[
    [[0,0,15],[0,1,8],[0,2,10]],[[20,0,-10],[20,1,-7],[20,2,-12],[20,3,-8]],
    [[40,0,10],[40,1,20],[40,2,21],[40,3,11]],[[60,0,10],[60,1,19],[60,2,11]]
  ];
  const g=fixture(paths,{assembly:{loopZ:3},loops:[{maxHeight:0},{maxHeight:3},{minHeight:8,maxHeight:14},{minHeight:5,maxHeight:11}]});
  assert.deepEqual(g.assembly.rows.map(r=>[r.height,r.low,r.high,r.heightMargin,r.heightStatus]),[
    [0,0,0,0,'ok'],[1,0,4,-1,'error'],[10,7,13,-1,'error'],[8,5,11,0,'ok']]);
  assert.deepEqual(g.issues.map(i=>[i.code,i.wires]),[['ASSEMBLY_HEIGHT',['B2']],['ASSEMBLY_HEIGHT',['B3']]]);
  assert.equal(g.assembly.summary.failedHeights,2);assert.equal(g.assembly.summary.minHeightMargin,-1);
});

test('盖板只承受 lidZ 和可动顶点上移，底面只承受中间点下移，侧壁只扣径向位移',()=>{
  const paths=[[[0,0,10],[0,1,2],[0,2,0]],[[20,0,10],[20,1,8],[20,2,4]],[[40,0,10],[40,1,14],[40,2,0]]];
  const g=fixture(paths,{assembly:{xy:5,lidZ:2,loopZ:4},
    structures:[cavity({xMin:-8,xMax:60,zMin:-6,minGap:3}),lid({zMax:21,minGap:2})]});
  const c=g.assembly.details.filter(d=>d.id==='C'),l=g.assembly.details.filter(d=>d.id==='L');
  assert.deepEqual(c.map(d=>[d.nominal,d.gap,d.margin,d.status]),[[5,2,-1,'error'],[9,9,6,'ok'],[5,5,2,'ok']]);
  assert.deepEqual(l.map(d=>[d.nominal,d.gap,d.margin,d.status]),[[10,8,6,'ok'],[10,6,4,'ok'],[6,0,-2,'error']]);
  assert.deepEqual(g.issues.map(i=>[i.code,i.wires,i.structureId]),[['ASSEMBLY_SPACE',['B1'],'C'],['ASSEMBLY_SPACE',['B3'],'L']]);
  const floor=fixture([[[0,0,0],[0,1,1],[0,2,10]]],{assembly:{xy:50,loopZ:5},structures:[cavity({zMin:-5})]});
  assert.deepEqual([floor.assembly.details[0].gap,floor.assembly.details[0].margin],[0,-1]);
});

test('实心盒、旋转盒、凹棱柱共用正交位移模长，中心距先截为零再扣半径',()=>{
  const structures=[box(),box({kind:'rotated',id:'R',angle:90}),prism()];
  const paths=[flat(-8,5),flat(-3,5)];
  const g=fixture(paths,{assembly:{xy:3,loopZ:4},structures});
  for(const d of g.assembly.details.slice(0,3))assert.deepEqual([d.nominal,d.gap,d.margin],[7,2,1]);
  for(const d of g.assembly.details.slice(3))assert.deepEqual([d.nominal,d.gap,d.margin],[2,-1,-2]);
  assert.equal(g.assembly.summary.failed,3);assert.equal(g.assembly.summary.failedPairs,1);
  assert.deepEqual([g.assembly.pairs[0].nominal,g.assembly.pairs[0].gap],[3,-2]);
  assert.equal(g.assembly.rows[1].structure,'K');
});

test('双点直线不使用 loopZ，线对分别扣可动量，按较严格要求确定最紧邻线',()=>{
  const paths=[[[0,0,0],[0,2,0]],flat(6),[[14,0,0],[14,2,0]]];
  const g=fixture(paths,{assembly:{loopZ:2},sizes:[{minGap:1},{minGap:1},{minGap:6}]});
  assert.deepEqual(g.assembly.rows.map(r=>[r.high,r.peer,r.pairMargin]),[[0,'B2',1],[2,'B3',-2],[0,'B2',-2]]);
  assert.deepEqual(g.assembly.pairs.map(r=>[r.nominal,r.gap,r.required,r.margin]),[[4,2,1,1],[12,12,6,6],[6,4,6,-2]]);
  const straight=fixture([paths[0],paths[2]],{assembly:{loopZ:null}});
  assert.equal(straight.issues.length,0);assert.equal(straight.assembly.summary.ok,2);
});

test('缺水平偏差仅影响腔体和实体，缺盖板偏差仅影响盖板，缺顶点偏差不补零',()=>{
  for(const [key,n] of [['xy',30],['lidZ',90],['loopZ',0]]){
    const p=demo(key==='xy'?'missing':'ok');p.assembly[key]=null;
    const g=inspectBonds(p),{summary:s,details,rows,pairs}=g.assembly;
    assert.deepEqual([s.unknowns,s.errors,s.checked,s.unknown,s.checkedPairs,s.checkedHeights],
      [30,0,n,120-n,key==='loopZ'?0:435,key==='loopZ'?0:30]);
    assert.ok(rows.every(r=>r.codes.includes('ASSEMBLY_INCOMPLETE')));
    assert.equal(g.issues.length,30);
    assert.ok(g.issues.every(i=>i.level==='unknown'&&i.code==='ASSEMBLY_INCOMPLETE'&&i.message.includes(key)));
    for(const d of details)if(d.status==='unknown'){
      assert.ok(Number.isFinite(d.nominal));assert.equal(d.gap,null);assert.equal(d.margin,null);
    }
    if(key==='loopZ')assert.ok(pairs.every(d=>Number.isFinite(d.nominal)&&d.gap===null&&d.margin===null));
  }
});

test('不完整线弧、线径或要求不能生成通过结论，标称已违规时保留错误优先级',()=>{
  const damaged=fixture([flat(0),flat(10),flat(20)],{sizes:[{diameter:null}],loops:[{}, {points:null},{maxHeight:null}]});
  const s=damaged.assembly.summary;
  assert.deepEqual([s.checkedPairs,s.unknownPairs,s.checkedHeights,s.checked,s.unknown,s.unknowns],[0,3,1,2,4,3]);
  assert.ok(damaged.assembly.rows.every(r=>r.status==='unknown'));
  const p=prismExample(...source,'edge'),g=inspectBonds({...p,assembly:{...zero,xy:null}});
  const d=assemblyDetail(g,'B17B','P17');
  assert.equal(d.status,'error');assert.equal(d.gap,null);assert.equal(g.assembly.summary.failed,2);
  assert.equal(line(g.assembly.rows).status,'error');
  assert.ok(!g.issues.some(i=>i.code==='ASSEMBLY_SPACE'));
});

test('端点 XY 缺失暂停空间检查，完整的 Z 坐标仍独立核对弧高',()=>{
  const p=demo();line(p.die).dx=null;
  const g=inspectBonds(p),r=line(g.assembly.rows);
  assert.equal(line(g.loops.rows).path,null);
  assert.deepEqual([r.low,r.high,r.heightStatus,r.pairMargin,r.spaceMargin],[169.5,170.5,'ok',null,null]);
  assert.equal(g.assembly.summary.checkedHeights,30);
});

test('独立移动中间点与结构复算 128 组装配位置，实际间隙均在保守下界之上',()=>{
  const paths=[
    [[-9,1,1],[-6,1,10],[-4,7,9],[-8,10,3]],
    [[13,-6,5],[14,2,11],[15,9,13],[20,12,-2]]
  ];
  const structures=[cavity({xMin:-11,xMax:27,yMin:-9,yMax:20,zMin:-6}),lid({zMax:16}),
    box(),box({kind:'rotated',id:'R',angle:32}),prism()];
  const assembly={xy:2,lidZ:1.75,loopZ:1.25};
  const bounds=fixture(paths,{assembly,structures}).assembly;
  for(let mask=0;mask<16;mask++)for(let k=0;k<8;k++){
    const shifted=paths.map((path,i)=>path.map(([x,y,z],j)=>{
      const direction=mask&(1<<(2*i+j-1))?1:-1;
      return [x,y,j===0||j===3?z:z+direction*assembly.loopZ];
    }));
    const moved=structures.map((r,i)=>{
      const angle=Math.PI*(k+i)/4,dx=assembly.xy*Math.cos(angle),dy=assembly.xy*Math.sin(angle);
      if(r.kind==='lid')return {...r,zMax:r.zMax+(k%2?1:-1)*assembly.lidZ};
      if(r.kind==='prism')return {...r,points:r.points.map(([x,y])=>[x+dx,y+dy])};
      return {...r,xMin:r.xMin+dx,xMax:r.xMax+dx,yMin:r.yMin+dy,yMax:r.yMax+dy};
    });
    const actual=fixture(shifted,{structures:moved});
    for(const [i,row] of actual.loops.rows.entries()){
      assert.ok(row.height>=bounds.rows[i].low-1e-8&&row.height<=bounds.rows[i].high+1e-8);
    }
    for(const [i,d] of actual.space.details.entries())assert.ok(d.gap>=bounds.details[i].gap-1e-8);
    assert.ok(actual.loops.pairs[0].gap>=bounds.pairs[0].gap-1e-8);
  }
});

test('明细上限外的线对与结构仍参与计数、最紧余量和诊断，序列化后可定位',()=>{
  const paths=Array.from({length:130},(_,i)=>flat(i===129?128004.2:i*1000));
  const structures=[cavity(),lid(),...Array.from({length:62},(_,i)=>box({id:'K'+i,xMin:-1000-i,xMax:-999-i})),
    box({id:'last',xMin:128008.2,xMax:128012.2,yMin:-1,zMin:-1,minGap:2.5})];
  const g=fixture(paths,{structures,assembly:{loopZ:0.5,xy:1}});
  const {summary:s,details,pairs,rows}=g.assembly;
  assert.deepEqual([s.pairs,s.checkedPairs,s.failedPairs,s.omittedPairs,pairs.length],[8385,8385,1,193,8192]);
  assert.deepEqual([s.checks,s.checked,s.failed,s.omitted,details.length],[8450,8450,1,258,8192]);
  assert.deepEqual([rows.at(-1).peer,rows.at(-1).structure,s.errors],['B129','last',2]);
  const copy=JSON.parse(JSON.stringify(g));
  const p=assemblyPair(copy,'B129','B130'),d=assemblyDetail(copy,'B130','last');
  close(p.margin,-0.8);close(p.margin,s.minPairMargin);
  close(d.margin,0.5-Math.hypot(1,0.5));close(d.margin,s.minMargin);
  assert.deepEqual(g.issues.map(i=>[i.code,i.wires,i.structureId]),[
    ['ASSEMBLY_SPACE',['B130'],'last'],['ASSEMBLY_PAIR',['B129','B130'],undefined]]);
});

test('密集装配风险复用全局限流，保留线号、结构编号和未列出风险总数',()=>{
  const p=demo();p.assembly.loopZ=1000;p.assembly.xy=1000;
  const base=p.packageSpace.find(r=>r.id==='R17');
  for(let i=0;i<110;i++)p.packageSpace.push({...base,id:'D'+i});
  const g=inspectBonds(p),s=g.assembly.summary;
  for(const [code,n] of [['ASSEMBLY_SPACE',s.failed],['ASSEMBLY_PAIR',s.failedPairs]]){
    const list=g.issues.filter(i=>i.code===code),rollup=g.issues.find(i=>i.originalCode===code);
    assert.ok(list.length<=96);assert.equal(list.length+rollup.count,n);
    assert.ok(rollup.wires.length>1);
    if(code==='ASSEMBLY_SPACE')assert.ok(rollup.structureIds.includes('D109'));
  }
});
