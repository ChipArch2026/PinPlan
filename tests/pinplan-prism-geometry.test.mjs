import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inspectBonds } from '../tools/pinplan/bondcheck.mjs';
import { prismExample } from '../tools/pinplan/examples.mjs';
import { prismFootprint } from '../tools/pinplan/prism-check.mjs';
import { inspectSpace, spaceDetail } from '../tools/pinplan/space-check.mjs';

const source=['bridge-multi.tsv','openings.csv'].map(f=>readFileSync(new URL('../tools/pinplan/examples/'+f,import.meta.url),'utf8'));
const demo=mode=>prismExample(...source,mode);
const close=(a,b,tol=1e-8)=>assert.ok(Number.isFinite(a)&&Math.abs(a-b)<tol,a+' ≠ '+b);
const distance=(p,q)=>Math.hypot(...p.map((x,i)=>x-q[i]));
const point=(p,q)=>close(distance(p,q),0);
const square=[[0,0],[10,0],[10,10],[0,10]];
const notch=[[0,0],[10,0],[10,4],[4,4],[4,10],[0,10]];
const prism=(values={})=>({kind:'prism',id:'P',points:square,zMin:0,zMax:10,minGap:1,...values});
const box=(values={})=>({kind:'keepout',id:'K',xMin:0,xMax:10,yMin:0,yMax:10,zMin:0,zMax:10,minGap:1,...values});
const rotated=(values={})=>box({kind:'rotated',id:'R',angle:30,...values});
const at=p=>[[...p],[...p]];
function fixture(paths,rules=[prism()],diameter=2){
  const loops={rows:paths.map((path,i)=>({wire:'B'+(i+1),pad:'P'+(i+1),pin:String(i+1),path}))};
  const spacing={rows:loops.rows.map(r=>({wire:r.wire,diameter}))},issues=[];
  const emit=(level,code,message,pads,pins,wires,structureId)=>issues.push({level,code,structureId,wires});
  const g={loops,spacing,issues};
  g.space=inspectSpace({packageSpace:rules},g,{eps:1e-7,show:String,emit});
  return g;
}
function check(d,face,segment,where,boundary=where){
  assert.deepEqual([d.face,d.segment],[face,segment]);
  point(d.point,where);point(d.boundary,boundary);close(d.distance,distance(where,boundary));
  close(d.gap,d.distance-1);close(d.margin,d.gap-1);
}

test('顶点顺序取原始输入，非方形围绕自身中心逆时针旋转，空角不能默认为零',()=>{
  const shape=angle=>prismFootprint(rotated({xMin:3,xMax:7,yMin:-4,yMax:-2,angle}));
  assert.deepEqual(shape(0),[[3,-4],[7,-4],[7,-2],[3,-2]]);
  assert.deepEqual(shape(90),[[6,-5],[6,-1],[4,-1],[4,-5]]);
  assert.deepEqual(shape(-90),[[4,-1],[4,-5],[6,-5],[6,-1]]);
  assert.deepEqual(shape(270),shape(-90));assert.deepEqual(shape(-360),shape(0));
  point(shape(30)[0],[5-Math.sqrt(3)+0.5,-4-Math.sqrt(3)/2]);
  assert.equal(shape(null),null);
  for(const r of [rotated({xMin:null}),rotated({yMax:null}),prism({points:null}),box(),null])assert.equal(prismFootprint(r),null);
  const a=prism({points:notch,angle:30,zMin:null}),foot=prismFootprint(a);
  assert.deepEqual(foot,notch);foot[2][1]=-10;assert.equal(a.points[2][1],4);
});

test('原生样例只定位 B17B 与 R17、P17，调整后全通过，缺轮廓仅该结构待定',()=>{
  const p=demo(),saved=structuredClone(p),g=inspectBonds(p),s=g.space.summary;
  assert.deepEqual(p,saved);assert.deepEqual(g.space.rules,p.packageSpace);
  assert.deepEqual(g.issues.map(i=>[i.code,i.structureId,i.wires]),[['SPACE_ROTATED','R17',['B17B']],['SPACE_PRISM','P17',['B17B']]]);
  assert.deepEqual([s.total,s.ok,s.errors,s.checks,s.checked,s.failed,s.unknown],[30,29,1,120,120,2,0]);
  const r=g.space.rows.find(row=>row.wire==='B17B');
  assert.deepEqual([r.nearest,r.peer,r.violations,r.codes],['R17','R17',2,['SPACE_ROTATED','SPACE_PRISM']]);
  const ok=inspectBonds(demo('ok'));
  assert.equal(ok.issues.length,0);assert.equal(ok.space.summary.ok,30);
  for(const [id,n,d,e] of [['R17',2,8.338200746368404,30.114538882888755],['P17',1,11.905475654688237,33.36918681301094]]){
    const detail=spaceDetail(g,'B17B',id);
    assert.deepEqual([detail.face,detail.segment,detail.status],['side:3',n,'error']);
    close(detail.distance,d);close(detail.gap,d-10);close(detail.margin,d-18);
    close(spaceDetail(ok,'B17B',id).distance,e);
  }
  for(const d of g.space.details)assert.deepEqual(spaceDetail(g,d.wire,d.id),d);
  const missing=inspectBonds(demo('missing')),u=missing.space.summary;
  assert.deepEqual([u.unknowns,u.checked,u.unknown,u.failed],[30,90,30,0]);
  assert.equal(missing.issues.length,30);
  assert.ok(missing.issues.every(i=>i.code==='SPACE_INCOMPLETE'&&i.structureId==='P17'));
  g.space.rules.find(r=>r.id==='P17').points[0][0]=42;assert.deepEqual(p,saved);
});

test('上下盖面、内部、水平与竖直贯穿均取最早进入位置，段号从一开始',()=>{
  const d=fixture([
    [[5,5,20],[5,5,-10]],[[5,5,-10],[5,5,20]],[[2,2,3],[8,8,7]],
    [[-1,5,5],[11,5,5]],[[11,5,5],[-1,5,5]],[[14,5,15],[14,5,5],[3,5,5]],
    at([5,5,18]),at([5,5,-4]),at([5,5,0]),at([5,5,10])
  ]).space.details;
  check(d[0],'zMax',1,[5,5,10]);check(d[1],'zMin',1,[5,5,0]);check(d[2],'inside',1,[2,2,3]);
  check(d[3],'side:4',1,[0,5,5]);check(d[4],'side:2',1,[10,5,5]);check(d[5],'side:2',2,[10,5,5]);
  check(d[6],'zMax',1,[5,5,18],[5,5,10]);check(d[7],'zMin',1,[5,5,-4],[5,5,0]);
  check(d[8],'zMin',1,[5,5,0]);check(d[9],'zMax',1,[5,5,10]);
});

test('相切、共线及角点取较小侧边号，同距先比较沿线位置再比较侧边号',()=>{
  const d=fixture([
    [[-2,2,5],[2,-2,5]],[[12,10,10],[-2,10,10]],[[8,14,10],[2,14,10],[2,14,4]],
    [[-2,1,5],[1,-2,5]],[[3,-4,12],[7,-2,14]],at([-1,-2,13]),at([10,10,10]),at([0,10,0]),
    [[5,8,14],[5,5,12],[5,2,14]],[[5,-2,5],[5,-2,5],[5,-2,3]]
  ]).space.details;
  check(d[0],'side:1',1,[0,0,5]);check(d[1],'side:2',1,[10,10,10]);
  check(d[2],'side:3',1,[8,14,10],[8,10,10]);check(d[3],'side:1',1,[-0.5,-0.5,5],[0,0,5]);
  check(d[4],'side:1',1,[5,-3,13],[5,0,10]);check(d[5],'side:1',1,[-1,-2,13],[0,0,10]);
  check(d[6],'side:2',1,[10,10,10]);check(d[7],'side:3',1,[0,10,0]);
  check(d[8],'zMax',1,[5,5,12],[5,5,10]);check(d[9],'side:1',1,[5,-2,5],[5,0,5]);
  assert.equal(d[9].status,'ok');assert.equal(d[9].margin,0);
});

test('远离原点的旋转轮廓仍选平行段最早位置、相切角点最小边号',()=>{
  const cases=[
    [[8,5,10],[-8,5,10],'side:2',[5,5,10]],
    [[-8,5,10],[8,5,10],'side:3',[-5,5,10]],
    [[-7,-3,5],[-3,-7,5],'side:1',[-5,-5,5]],
    [[-8,7,9],[8,7,9],'side:3',[-5,7,9],[-5,5,9]],
    [[4,7,9],[-4,7,9],'side:3',[4,7,9],[4,5,9]]
  ];
  for(const cx of [4,1500,1000000])for(const cy of [2,-919]){
    for(const angle of [1,30,45,68.125,90,120,178,202.7,266,-171.5]){
      const rule=rotated({xMin:cx-5,xMax:cx+5,yMin:cy-5,yMax:cy+5,angle});
      const c=Math.cos(angle*Math.PI/180),s=Math.sin(angle*Math.PI/180);
      const f=([x,y,z])=>[cx+(c*x-s*y),cy+(c*y+s*x),z];
      const paths=cases.map(([a,b])=>[f(a),f(b)]),d=fixture(paths,[rule]).space.details;
      for(const [i,[,,face,p,q=p]] of cases.entries())check(d[i],face,1,f(p),f(q));
    }
  }
});

test('凹槽上方和侧方保留实际空隙，侧棱、顶棱和凹角可就近命中',()=>{
  const d=fixture([
    at([7,7,5]),at([7,7,14]),[[8,8,-2],[8,8,12]],[[8,8,4],[1,1,4]],
    [[8,8,10],[8,2,10]],[[3,12,12],[3,-2,12]],at([6,9,10])
  ],[prism({points:notch})]).space.details;
  check(d[0],'side:3',1,[7,7,5],[7,4,5]);check(d[1],'side:3',1,[7,7,14],[7,4,10]);
  check(d[2],'side:3',1,[8,8,0],[8,4,0]);check(d[3],'side:3',1,[4,4,4]);
  check(d[4],'side:3',1,[8,4,10]);check(d[5],'side:5',1,[3,10,12],[3,10,10]);
  check(d[6],'side:4',1,[6,9,10],[4,9,10]);assert.equal(d[6].status,'ok');
});

test('一段线进出非凸轮廓多次时，取首次相交点，顺逆时针结果位置相同',()=>{
  const u=[[0,0],[10,0],[10,10],[8,10],[8,2],[2,2],[2,10],[0,10]];
  const d=fixture([[[-1,5,5],[12,5,5]],[[5,5,5],[12,5,5]],[[11,5,5],[-1,5,5]]],
    [prism({points:u}),prism({id:'V',points:[...u].reverse()})]).space.details;
  check(d[0],'side:8',1,[0,5,5]);check(d[2],'side:4',1,[8,5,5]);check(d[4],'side:2',1,[10,5,5]);
  for(let i=0;i<d.length;i+=2){point(d[i].point,d[i+1].point);close(d[i].distance,d[i+1].distance)}
});

test('旋转角、轮廓或必要坐标缺失不补零，不生成几何指针和假冲突',()=>{
  const rules=[rotated({angle:null}),rotated({id:'X',xMax:null}),prism({points:null}),prism({id:'Z',zMin:null,zMax:null})];
  const g=fixture([at([5,5,5])],rules),{rows,details,summary}=g.space;
  assert.deepEqual([summary.unknowns,summary.checked,summary.failed,summary.unknown],[1,0,0,4]);
  assert.deepEqual(rows[0].codes,['SPACE_INCOMPLETE']);assert.equal(g.issues.length,4);
  for(const d of details)assert.deepEqual([d.status,d.face,d.segment,d.point,d.boundary,d.distance,d.gap,d.margin,d.required],
    ['unknown','',null,null,null,null,null,null,1]);
});

test('已知单个 Z 面时只用该面证实违规，不把未知高低范围外推为实体',()=>{
  for(const rule of [rotated({zMin:null}),prism({zMin:null}),rotated({zMax:null}),prism({zMax:null})]){
    const z=rule.zMax??0,dir=rule.zMax===null?-1:1;
    const g=fixture([at([5,5,z+dir]),at([5,5,z-5*dir]),at([5,5,z+2*dir]),[[5,5,-9],[5,5,19]]],[rule]);
    const {summary:s,details,rows}=g.space;
    assert.deepEqual([s.errors,s.unknowns,s.checked,s.unknown,s.failed,s.minMargin],[2,2,0,4,2,null]);
    assert.deepEqual(details.map(d=>d.status),['error','unknown','unknown','error']);
    assert.ok(details.every(d=>d.distance===null&&d.face===''&&d.point===null&&d.boundary===null&&d.margin===null));
    assert.deepEqual(rows[0].codes,['SPACE_INCOMPLETE','SPACE_'+rule.kind.toUpperCase()]);
    assert.deepEqual(spaceDetail(g,'B1',rule.id),details[0]);
  }
  const g=fixture([at([7,7,10])],[prism({points:notch,zMin:null})]);
  assert.deepEqual(g.space.rows[0].codes,['SPACE_INCOMPLETE']);
});

test('缺最小净距或线径仍保留已知距离，半径已经侵入或者净距必然不足时拒绝通过',()=>{
  const d=fixture([at([5,5,10.5]),at([5,5,12])],[rotated({minGap:null})]).space.details;
  assert.deepEqual(d.map(r=>[r.status,r.distance,r.gap,r.margin]),[['error',0.5,-0.5,null],['unknown',2,1,null]]);
  const noDiameter=fixture([at([5,5,10.5]),at([5,5,12])],[prism()],null);
  assert.deepEqual(noDiameter.space.details.map(r=>[r.status,r.distance,r.gap]),[['error',0.5,null],['unknown',2,null]]);
});

test('缺弧形数据时只核对已知端点，不在两端之间虚构贯穿线',()=>{
  const p=demo('ok'),loop=p.wireLoops.find(r=>r.wire==='B17B'),g=inspectBonds(p);
  const [a,,b]=g.loops.rows.find(r=>r.wire==='B17B').path;
  loop.points=null;
  const r=p.packageSpace.find(r=>r.id==='R17');
  function probe(x,y,z){
    Object.assign(r,{xMin:x-1,xMax:x+1,yMin:y-1,yMax:y+1,zMin:z-1,zMax:z+1});
    return spaceDetail(inspectBonds(p),'B17B','R17');
  }
  assert.equal(probe(...a.map((x,k)=>(x+b[k])/2)).status,'unknown');
  const end=probe(...b);assert.equal(end.status,'error');assert.equal(end.distance,null);
});

// Two independent references: rotate the entire wire back into the original
// box frame, or split the L into a union of two ordinary axis-aligned boxes.
function randomPaths(n){
  let seed=6029;
  const random=()=>{seed=(1664525*seed+1013904223)>>>0;return seed/4294967296};
  return Array.from({length:n},(_,i)=>Array.from({length:2+i%4},()=>[random()*40-15,random()*40-15,random()*40-15]));
}

test('旋转禁入盒对照反向旋转线弧的旧盒体解，零角与负角也保持一致',()=>{
  const paths=randomPaths(220);
  for(const angle of [0,-57.25,90,136]){
    const bounds={xMin:-4,xMax:10,yMin:3,yMax:9};
    const c=Math.cos(angle*Math.PI/180),s=Math.sin(angle*Math.PI/180);
    const inverse=([x,y,z])=>[3+c*(x-3)+s*(y-6),6-s*(x-3)+c*(y-6),z];
    const expected=fixture(paths.map(p=>p.map(inverse)),[box(bounds)]).space.details;
    const actual=fixture(paths,[rotated({...bounds,angle})]).space.details;
    for(const [i,d] of actual.entries()){
      const ref=expected[i];assert.equal(ref.face,'box');close(d.distance,ref.distance);
      point(inverse(d.point),ref.point);point(inverse(d.boundary),ref.boundary);
      assert.equal(d.status,ref.status);
      // The reference box can select the later segment at a common vertex
      // when the inverse rotation rounds the two copies differently.
      const start=inverse(paths[i][ref.segment-1]);
      const shared=ref.segment>1&&distance(start,ref.point)<1e-8;
      assert.equal(d.segment,shared?ref.segment-1:ref.segment);
    }
  }
});

test('非凸棱柱对照两个实心盒的并集，验证斜段、段间切换和三维最近点',()=>{
  const paths=randomPaths(400),rules=[prism({points:notch}),box({xMax:4}),box({id:'K2',xMin:4,yMax:4})];
  const details=fixture(paths,rules).space.details;
  for(let i=0;i<details.length;i+=3){
    const [d,a,b]=details.slice(i,i+3);
    close(d.distance,Math.min(a.distance,b.distance));close(distance(d.point,d.boundary),d.distance);
    const p=paths[i/3],start=p[d.segment-1],end=p[d.segment];
    close(distance(start,d.point)+distance(d.point,end),distance(start,end));
    const [x,y,z]=d.boundary;
    assert.ok([x,y,z].every(v=>v>=-1e-8&&v<=10+1e-8)&&Math.min(x,y)<=4+1e-8);
  }
});

test('超过 8192 条明细继续计数，未保留项在 JSON 还原后可回查',()=>{
  const rules=Array.from({length:256},(_,i)=>i%2?prism({id:'K'+i,points:notch}):rotated({id:'K'+i,angle:i}));
  const paths=Array.from({length:33},(_,i)=>at(i===32?[3,3,5]:[30,30,30]));
  const g=fixture(paths,rules),{summary:s,details}=g.space;
  assert.deepEqual([s.checks,s.checked,s.failed,s.errors,s.omitted,details.length],[8448,8448,256,1,256,8192]);
  assert.equal(s.minGap,-1);assert.equal(g.space.rows.at(-1).violations,256);
  const copy=JSON.parse(JSON.stringify(g));
  for(const id of ['K254','K255']){
    const d=spaceDetail(copy,'B33',id);check(d,'inside',1,[3,3,5]);assert.equal(d.status,'error');
  }
  assert.equal(spaceDetail(copy,'B33','missing'),null);
});
