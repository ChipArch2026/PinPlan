import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inspectBonds } from '../tools/pinplan/bondcheck.mjs';
import { inspectSpace, spaceDetail } from '../tools/pinplan/space-check.mjs';
import { spaceExample } from '../tools/pinplan/examples.mjs';

const source=['bridge-multi.tsv','openings.csv'].map(f=>readFileSync(new URL('../tools/pinplan/examples/'+f,import.meta.url),'utf8'));
const demo=mode=>spaceExample(...source,mode);
const line=(rows,id='B17B')=>rows.find(r=>r.wire===id);
const close=(a,b,tol=1e-8)=>assert.ok(Number.isFinite(a)&&Math.abs(a-b)<tol,a+' ≠ '+b);
const distance=(p,q)=>Math.hypot(p[0]-q[0],p[1]-q[1],p[2]-q[2]);
const cavity=(values={})=>({kind:'cavity',id:'C',xMin:-10000,xMax:10000,yMin:-10000,yMax:10000,zMin:-10000,minGap:1,...values});
const lid=(values={})=>({kind:'lid',id:'L',zMax:10000,minGap:1,...values});
const box=(values={})=>({kind:'keepout',id:'K',xMin:0,xMax:10,yMin:0,yMax:10,zMin:0,zMax:10,minGap:1,...values});
const constant=p=>[[...p],[...p],[...p]];
function fixture(paths,rules=[cavity(),lid(),box()],diameter=2){
  const loops={rows:paths.map((path,i)=>({wire:'B'+(i+1),pad:'P'+(i+1),pin:String(i+1),path}))};
  const spacing={rows:loops.rows.map(r=>({wire:r.wire,diameter}))},issues=[];
  const emit=(level,code,message,pads,pins,wires,structureId)=>issues.push({level,code,message,pads,pins,wires,structureId});
  const g={loops,spacing,issues};
  g.space=inspectSpace({packageSpace:rules},g,{eps:1e-7,show:String,emit});
  return g;
}
const item=(g,id='K',wire='B1')=>g.space.details.find(d=>d.id===id&&d.wire===wire);

test('不开启封装净空时保留旧版输出，启用后只读线弧坐标、最大线径和结构表',()=>{
  const p=demo('ok'),saved=structuredClone(p),base=structuredClone(p);delete base.packageSpace;
  const before=inspectBonds(base),{space,...rest}=inspectBonds(p);
  assert.ok(!('space' in before));assert.equal(spaceDetail(before,'B17B','K17'),null);
  assert.deepEqual(rest,before);assert.deepEqual(p,saved);assert.deepEqual(space.rules,p.packageSpace);
  const old=structuredClone(space);delete p.wireSweep;line(p.tolerances).landPosition=100;line(p.die).diameter=500;
  assert.deepEqual(inspectBonds(p).space,old);
  space.rules[0].xMin=42;space.details[0].point[0]=42;space.details[0].boundary[0]=42;
  assert.deepEqual(rest,before);assert.deepEqual(p.packageSpace,saved.packageSpace);
  delete p.wireLoops;assert.throws(()=>inspectBonds(p),/三维线弧/);
});

test('原生样例 B17B 超出盖板和禁入盒两项要求，分别定位结构和同一根线',()=>{
  const p=demo(),g=inspectBonds(p),{rows,summary:s,details}=g.space,r=line(rows);
  assert.deepEqual(g.issues.map(i=>[i.code,i.structureId,i.wires,i.pads,i.pins]),[
    ['SPACE_LID','LID',['B17B'],['PAD_17'],['17']],['SPACE_KEEPOUT','K17',['B17B'],['PAD_17'],['17']]]);
  assert.deepEqual([s.total,s.ok,s.errors,s.unknowns,s.structures,s.checks,s.checked,s.failed,s.unknown,s.omitted],
    [30,29,1,0,3,90,90,2,0,0]);
  assert.deepEqual([r.diameter,r.nearest,r.peer,r.violations,r.codes],[20,'K17','K17',2,['SPACE_LID','SPACE_KEEPOUT']]);
  const top=spaceDetail(g,'B17B','LID'),keep=spaceDetail(g,'B17B','K17');
  assert.deepEqual([top.face,top.segment,top.distance,top.gap,top.required,top.margin],['zMax',1,14,4,12,-8]);
  assert.deepEqual(top.point,[1280,-1094.875,280]);assert.deepEqual(top.boundary,[1280,-1094.875,294]);
  assert.deepEqual([keep.face,keep.segment,keep.status],['box',2,'error']);
  close(keep.distance,5.560293175281043);close(keep.gap,keep.distance-10);close(keep.margin,keep.gap-8);
  close(distance(keep.point,keep.boundary),keep.distance);
  assert.deepEqual(keep.boundary,[1350,keep.point[1],234]);close(r.margin,keep.margin);close(s.minGap,r.gap);close(s.minMargin,r.margin);
  for(const [i,d] of details.entries()){
    assert.equal(d.wire,p.oa.wires[Math.floor(i/3)].wire);assert.equal(d.id,p.packageSpace[i%3].id);
    assert.deepEqual(spaceDetail(g,d.wire,d.id),d);
  }
  assert.equal(spaceDetail(g,'B17B','missing'),null);assert.equal(spaceDetail(g,'unknown','K17'),null);
});

test('只降低中间点 Z 后最近位置变为盒角，弧线、净空和其他几何同时通过',()=>{
  const g=inspectBonds(demo('ok')),d=spaceDetail(g,'B17B','K17');
  assert.deepEqual(g.issues,[]);assert.equal(g.space.summary.ok,30);assert.equal(g.space.summary.checked,90);
  assert.deepEqual(d.boundary,[1350,-1160,234]);close(d.distance,26.912038171376597);
  close(d.margin,8.912038171376597);close(g.space.summary.minMargin,d.margin);
});

test('禁入盒缺底面高度不补零，不影响腔体和盖板的 60 项核对',()=>{
  const g=inspectBonds(demo('missing')),s=g.space.summary;
  assert.deepEqual([s.checks,s.checked,s.failed,s.unknown,s.unknowns],[90,60,0,30,30]);
  assert.equal(g.issues.length,30);
  assert.ok(g.issues.every(i=>i.code==='SPACE_INCOMPLETE'&&i.structureId==='K17'));
  for(const r of g.space.rows){
    const d=spaceDetail(g,r.wire,'K17');
    assert.deepEqual([d.status,d.face,d.segment,d.point,d.boundary,d.distance,d.gap,d.required,d.margin],
      ['unknown','',null,null,null,null,null,8,null]);
    assert.deepEqual(r.codes,['SPACE_INCOMPLETE']);
    assert.ok(Number.isFinite(r.margin)&&r.status==='unknown');
  }
});

test('腔体四壁和底面为向内有符号距离，不把顶面重复计入腔体',()=>{
  const c=cavity({xMin:-50,xMax:50,yMin:-50,yMax:50,zMin:-50});
  for(const [face,k,coordinate] of [['xMin',0,-55],['xMax',0,55],['yMin',1,-55],['yMax',1,55],['zMin',2,-55]]){
    const p=[0,0,0];p[k]=coordinate;
    const g=fixture([[[0,0,0],p,[0,0,0]]],[c,lid()]),d=item(g,'C');
    const onFace=[...p];onFace[k]=c[face];
    assert.deepEqual([d.face,d.segment,d.point,d.boundary,d.distance,d.gap,d.margin],[face,1,p,onFace,-5,-6,-7]);
    assert.deepEqual(g.issues.map(i=>[i.code,i.structureId]),[['SPACE_CAVITY','C']]);
  }
  const h=fixture([constant([0,0,500])],[c,lid()]);
  assert.deepEqual([item(h,'C').distance,item(h,'C').face,h.space.summary.ok],[50,'xMin',1]);
});

test('无限盖板不依赖横向位置，平面并列最近顶点选最早相邻段',()=>{
  const path=[[700,200,0],[710,202,5],[720,204,15],[730,206,15],[740,208,0]];
  const g=fixture([path],[cavity(),lid({zMax:12})]),d=item(g,'L');
  assert.deepEqual([d.segment,d.point,d.boundary,d.distance,d.gap],[2,[720,204,15],[720,204,12],-3,-4]);
  assert.equal(d.face,'zMax');assert.equal(g.issues[0].code,'SPACE_LID');
});

test('线弧穿过实心盒、沿面接触或完全位于盒内时中心距为零',()=>{
  for(const path of [[[-5,5,5],[15,5,5],[25,5,5]],[[-5,0,5],[5,0,5],[15,0,5]],
    [[-.844184,5,5],[12.3979402,5,5],[13,5,5]],constant([5,5,5])]){
    const g=fixture([path]),d=item(g);
    assert.deepEqual([d.face,d.segment,d.distance,d.gap,d.margin,d.status],['box',1,0,-1,-2,'error']);
    assert.deepEqual(d.point,d.boundary);assert.equal(g.issues[0].code,'SPACE_KEEPOUT');
  }
});

test('盒棱、盒角和斜向线段内点按真实欧氏距离计量，包围盒重合也可能有正距离',()=>{
  const edge=item(fixture([[[-3,-4,-1],[-3,-4,11],[-3,-4,20]]]));
  close(edge.distance,5);assert.deepEqual(edge.boundary,[0,0,0]);assert.deepEqual(edge.point,[-3,-4,0]);
  const corner=item(fixture([constant([-3,-4,-12])]));
  assert.deepEqual([corner.boundary,corner.distance],[[0,0,0],13]);
  const p=[[-2,1,5],[1,-2,5],[3,-4,5]];
  const d=item(fixture([p],[cavity(),lid(),box({minGap:.4})],.5));
  close(d.distance,Math.SQRT1_2);assert.deepEqual(d.point,[-.5,-.5,5]);assert.deepEqual(d.boundary,[0,0,5]);
  assert.equal(d.status,'ok');
});

test('最大线径折半一次，达到最小净距及容差内均允许，低于要求才报警',()=>{
  for(const [x,expected] of [[-2,'ok'],[-2+1e-8,'ok'],[-2+1e-6,'error']]){
    const d=item(fixture([constant([x,3,4])]));
    close(d.distance,-x);close(d.gap,-x-1);close(d.margin,-x-2);assert.equal(d.status,expected);
  }
  const z=item(fixture([constant([-1,1,1])],[cavity(),lid(),box({minGap:0})]));
  assert.equal(z.status,'ok');assert.equal(z.gap,0);
});

test('最近净距与最紧余量独立选择，等值采用稳定的结构编号',()=>{
  const g=fixture([constant([0,0,0])],[cavity({xMax:10}),lid({zMax:20,minGap:20}),
    box({id:'Z',xMin:5}),box({id:'A',xMin:5})]);
  const r=g.space.rows[0];
  assert.deepEqual([r.nearest,r.gap,r.peer,r.worstGap,r.required,r.margin,r.violations],['A',4,'L',19,20,-1,1]);
  assert.deepEqual([g.space.summary.minGap,g.space.summary.minMargin],[4,-1]);
});

test('缺单侧腔体面或盒面时保留可证明违规，未测完整值不计入最小值',()=>{
  const path=constant([-1.5,3,4]);
  const g=fixture([path],[cavity({xMin:0,yMax:null}),lid(),box({xMax:null})]);
  assert.deepEqual([g.space.summary.checked,g.space.summary.unknown,g.space.summary.failed],[1,2,2]);
  assert.equal(g.space.rows[0].status,'error');assert.equal(g.space.rows[0].peer,'L');
  for(const id of ['C','K']){
    const d=item(g,id);assert.deepEqual([d.status,d.distance,d.gap,d.margin,d.point],['error',null,null,null,null]);
  }
  assert.deepEqual(g.issues.map(i=>[i.code,i.structureId]),
    [['SPACE_INCOMPLETE','C'],['SPACE_INCOMPLETE','K'],['SPACE_CAVITY','C'],['SPACE_KEEPOUT','K']]);
  const h=fixture([path],[cavity(),lid(),box({xMin:null,xMax:null})]);
  assert.equal(item(h).status,'unknown');assert.equal(h.space.summary.failed,0);
});

test('未知线径或未知净距不能掩盖已知越界；不采用焊球尺寸或线对规则替代',()=>{
  const a=fixture([constant([0,0,30])],[cavity(),lid({zMax:20})],null),d=item(a,'L');
  assert.deepEqual([d.distance,d.gap,d.margin,d.status],[-10,null,null,'error']);
  assert.deepEqual([a.space.summary.checked,a.space.summary.failed],[0,1]);
  const b=fixture([constant([0,0,30])],[cavity(),lid({zMax:30,minGap:null})]),v=item(b,'L');
  assert.deepEqual([v.distance,v.gap,v.margin,v.status],[0,-1,null,'error']);
  assert.equal(b.space.rows[0].nearest,'L');assert.equal(b.space.rows[0].peer,'C');
});

test('中间点缺失不能凭两端虚构直线，已知端点越出腔体时仍会标记',()=>{
  const p=demo('ok');line(p.wireLoops).points=null;
  const g=inspectBonds(p),r=line(g.space.rows);
  assert.deepEqual([r.status,r.nearest,r.peer,r.gap,r.margin],['unknown','','',null,null]);
  assert.deepEqual([g.space.summary.checked,g.space.summary.unknown],[87,3]);
  p.packageSpace.find(t=>t.id==='CAV').xMax=1655;
  const h=inspectBonds(p),q=spaceDetail(h,'B17B','CAV');
  assert.deepEqual([q.status,q.distance,q.gap,q.point],['error',null,null,null]);
  assert.ok(h.issues.some(i=>i.code==='SPACE_CAVITY'&&i.structureId==='CAV'&&i.wires.includes('B17B')));
});

// Independent continuous distance oracle: minimise the point-to-box
// distance along each finite segment, without face breakpoints.
function reference(path,b){
  const lo=[b.xMin,b.yMin,b.zMin],hi=[b.xMax,b.yMax,b.zMax];
  let best=Infinity;
  for(let i=1;i<path.length;i++){
    const a=path[i-1],z=path[i];
    function at(t){
      const p=a.map((x,k)=>x+t*(z[k]-x));
      return Math.hypot(...p.map((x,k)=>Math.max(0,lo[k]-x,x-hi[k])));
    }
    let left=0,right=1;
    for(let n=0;n<75;n++){
      const s=(2*left+right)/3,t=(left+2*right)/3;
      if(at(s)<=at(t))right=t;else left=s;
    }
    best=Math.min(best,at(0),at(1),at((left+right)/2));
  }
  return best;
}
test('独立连续极小值法逐项复核随机折线至盒体距离、最近点及所属线段',()=>{
  let seed=150;
  const random=()=>((seed=(1664525*seed+1013904223)>>>0)/4294967296);
  const paths=Array.from({length:10},(_,i)=>Array.from({length:i?i%5+3:18},()=>[200*random()-100,180*random()-90,170*random()-70]));
  const boxes=Array.from({length:16},(_,i)=>{
    const x=180*random()-90,y=150*random()-75,z=140*random()-70;
    return box({id:'K'+i,xMin:x,xMax:x+1+25*random(),yMin:y,yMax:y+1+30*random(),zMin:z,zMax:z+1+40*random()});
  });
  const g=fixture(paths,[cavity(),lid(),...boxes]);
  for(const [i,path] of paths.entries())for(const b of boxes){
    const d=item(g,b.id,'B'+(i+1));close(d.distance,reference(path,b),1e-7);
    close(d.distance,distance(d.point,d.boundary));
    const a=path[d.segment-1],z=path[d.segment];
    close(distance(a,d.point)+distance(d.point,z),distance(a,z));
    for(const [k,axis] of ['x','y','z'].entries())close(d.boundary[k],Math.max(b[axis+'Min'],Math.min(d.point[k],b[axis+'Max'])));
  }
});

test('超出 8192 项后仍保留全部统计，JSON 回查最后一个禁入盒冲突',()=>{
  const paths=Array.from({length:33},(_,i)=>constant([100*i,0,0]));
  const boxes=Array.from({length:254},(_,i)=>box({id:'K'+i,xMin:4000+i,xMax:4001+i}));
  Object.assign(boxes.at(-1),{xMin:3200,xMax:3210});
  const g=fixture(paths,[cavity(),lid(),...boxes]),{summary:s,details,rows}=g.space;
  assert.deepEqual([s.total,s.structures,s.checks,s.checked,s.omitted,details.length],[33,256,8448,8448,256,8192]);
  assert.deepEqual([s.failed,s.errors,s.ok],[1,1,32]);assert.equal(rows.at(-1).peer,'K253');
  const d=spaceDetail(JSON.parse(JSON.stringify(g)),'B33','K253');
  assert.deepEqual([d.status,d.gap,d.margin,d.segment,d.point],['error',-1,-2,1,[3200,0,0]]);
});

test('密集冲突截断后保留结构编号集合与全部线号，数据缺失诊断同样受限',()=>{
  for(const missing of [false,true]){
    const p=demo('ok');
    p.packageSpace=p.packageSpace.slice(0,2);
    for(let i=0;i<254;i++)p.packageSpace.push(box({id:'K'+i,xMin:missing?null:-2000,xMax:2000,yMin:-2000,yMax:2000,zMin:-100,zMax:500}));
    const g=inspectBonds(p),code=missing?'SPACE_INCOMPLETE':'SPACE_KEEPOUT';
    const shown=g.issues.filter(i=>i.code===code),bucket=g.issues.find(i=>i.originalCode===code);
    assert.equal(shown.length,96);assert.equal(bucket.count,30*254-96);
    assert.equal(bucket.wires.length,30);assert.equal(bucket.structureIds.length,254);
    assert.equal(g.space.summary[missing?'unknown':'failed'],30*254);
    assert.ok(g.space.rows.every(r=>r.violations===(missing?0:254)));
  }
});
