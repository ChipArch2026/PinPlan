import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inspectBonds } from '../tools/pinplan/bondcheck.mjs';
import { reachExample } from '../tools/pinplan/examples.mjs';
import { structureProof } from '../tools/pinplan/structure-proof.mjs';
import { spaceDetail } from '../tools/pinplan/space-check.mjs';
import { anchorSpace, anchorSpaceFrame } from '../tools/pinplan/anchor-space.mjs';

const demo=()=>reachExample(...['bridge-multi.tsv','openings.csv'].map(f=>
  readFileSync(new URL('../tools/pinplan/examples/'+f,import.meta.url),'utf8')));
const close=(a,b,tol=1e-8)=>assert.ok(Number.isFinite(a)&&Math.abs(a-b)<tol,a+' ≠ '+b);
const point=(p,q,tol=1e-8)=>close(Math.hypot(...p.map((v,i)=>v-q[i])),0,tol);
const box=(values={})=>({kind:'keepout',id:'K',xMin:0,xMax:10,yMin:0,yMax:10,zMin:0,zMax:10,minGap:1,...values});
const notch=[[0,0],[10,0],[10,4],[4,4],[4,10],[0,10]];
const prism=(values={})=>({kind:'prism',id:'P',points:notch,zMin:0,zMax:10,minGap:1,...values});
const cavity=(values={})=>({kind:'cavity',id:'C',xMin:-100,xMax:100,yMin:-100,yMax:100,zMin:-100,minGap:1,...values});
const lid=(values={})=>({kind:'lid',id:'L',zMax:100,minGap:1,...values});
function fixture(path,rule=box(),limits={},tolerance={},diameter=2){
  return {loops:{rows:[{wire:'W',path}]},space:{rules:[rule],rows:[{wire:'W',diameter}]},
    assembly:{rules:{xy:0,lidZ:0,loopZ:0,...limits}},
    projection:{rows:[{wire:'W',diePosition:0,landPosition:0,...tolerance}]}};
}
function prove(g,rules={},wire='W',id=g.space.rules[0].id){
  const z={dieZ:0,landZ:0,...rules},r=anchorSpace(g,z,wire,id);
  const a=g.assembly.rules,p=g.projection?.rows.find(r=>r.wire===wire);
  assert.ok(Number.isFinite(r.lower)&&Number.isFinite(r.upper));
  assert.ok(r.lower<=r.upper&&r.upper<=r.fixed+1e-7&&r.fixed<=r.nominal+1e-7);
  assert.equal(r.wire,wire);assert.equal(r.peer,id);
  close(r.margin,r.upper-r.required);
  for(const [delta,R,H] of [[r.shift,a.xy,a.lidZ],[r.dieShift,p?.diePosition,z.dieZ],[r.landShift,p?.landPosition,z.landZ]]){
    assert.ok(Math.hypot(delta[0],delta[1])<=(R??0)+1e-10);
    assert.ok(Math.abs(delta[2])<=(H??0)+1e-10);
  }
  assert.ok(Math.abs(r.wireShift)<=(a.loopZ??0)+1e-10);
  const frame=anchorSpaceFrame(g,JSON.parse(JSON.stringify(r)));
  const d=spaceDetail(frame.geometry,wire,id);
  assert.deepEqual(frame.detail,d);
  assert.deepEqual([r.upper,r.segment,r.face,r.point,r.boundary],[d.gap,d.segment,d.face,d.point,d.boundary]);
  close(anchorSpaceFrame(g,r,0).detail.gap,r.nominal);
  return r;
}

test('两端可动时凹棱柱从满足转为可达超限，调整线弧后恢复',()=>{
  const p=demo(),g=inspectBonds(p),z={dieZ:5,landZ:5};
  const r=prove(g,z,'B17B','R17'),q=prove(g,z,'B17B','P17');
  close(r.fixed,10.09279307947);close(r.upper,9.29309512558);
  close(q.fixed,13.4505034164);close(q.upper,12.60237288803);
  assert.ok(q.fixed>=q.required);assert.equal(q.status,'witness');
  assert.equal(q.dieShift[2],5);assert.equal(r.landShift[2],5);
  assert.deepEqual([r.segment,q.segment],[2,1]);
  p.wireLoops.find(t=>t.wire==='B17B').points[0][2]=254.375;
  const fit=inspectBonds(p);
  for(const [id,value] of [['R17',13.47510907773],['P17',16.76244292085]]){
    const t=prove(fit,z,'B17B',id);
    assert.equal(t.status,'certified');close(t.upper,value);close(t.lower,value);
  }
});

test('两端零偏差完整复用固定端几何、结论和最近点',()=>{
  const g=inspectBonds(demo());
  for(const row of g.projection.rows)row.diePosition=row.landPosition=0;
  for(const {id} of g.space.rules){
    const t=prove(g,{},'B17B',id),base=structureProof(g,'B17B',id);
    for(const k of ['lower','upper','segment','point','boundary','face','shift','wireShift','status','margin'])
      assert.deepEqual(t[k],base[k]);
    point(t.dieShift,[0,0,0]);point(t.landShift,[0,0,0]);
  }
});

test('腔壁与两端水平移动方向相反，腔底只随端点或中间点高度改变',()=>{
  for(const [x,y,face,dir] of [[-98,0,'xMin',[-1,0,0]],[98,0,'xMax',[1,0,0]],[0,-98,'yMin',[0,-1,0]],[0,98,'yMax',[0,1,0]]]){
    for(const reverse of [false,true]){
      const path=[[x,y,7],[0,0,20],[0,0,0]];
      const r=prove(fixture(reverse?path.reverse():path,cavity(),{xy:3,lidZ:null},{diePosition:1,landPosition:2}));
      const shift=reverse?2:1;
      assert.deepEqual([r.face,r.fixed,r.upper,r.lower],[face,-2,-2-shift,-2-shift]);
      point(r.shift,dir.map(v=>-3*v));point(reverse?r.landShift:r.dieShift,dir.map(v=>shift*v));
    }
  }
  const floor=prove(fixture([[0,0,-94],[10,10,-96],[0,0,0]],cavity(),{xy:10,loopZ:1}),{dieZ:5,landZ:9});
  assert.deepEqual([floor.face,floor.dieShift,floor.shift,floor.fixed,floor.upper],['zMin',[0,0,-5],[0,0,0],2,0]);
});

test('盖板不依赖水平定位，顶点最坏高度独立，恰等于要求时保留通过',()=>{
  const g=fixture([[0,0,89],[0,0,91],[0,0,90]],lid(),{lidZ:2,xy:null,loopZ:1});
  delete g.projection;
  const r=prove(g,{dieZ:4,landZ:6});
  assert.deepEqual([r.fixed,r.lower,r.upper,r.status,r.face],[5,1,1,'certified','zMax']);
  point(r.shift,[0,0,-2]);point(r.landShift,[0,0,6]);point(r.dieShift,[0,0,0]);
  const s=prove(g,{dieZ:11,landZ:1});
  assert.equal(s.upper,-3);point(s.dieShift,[0,0,11]);
  g.assembly.rules.loopZ=10;
  const t=prove(g,{dieZ:0.1,landZ:0.2});
  assert.equal(t.wireShift,10);assert.equal(t.upper,-4);
});

test('两点斜线同时插值两个不同水平半径和高度区间，无须中间点限值',()=>{
  // At t, horizontal separation = 6 - 6t, vertical separation = 2 + 6t.
  // The actual stationary point is t = 1/3 and d² = 32.
  const path=[[-8,4,13],[-4,4,21]];
  for(const reverse of [false,true]){
    const [a,b]=reverse?[3,1]:[1,3];
    const g=fixture(reverse?[...path].reverse():path,box(),{xy:1,loopZ:null},{diePosition:a,landPosition:b});
    const r=prove(g,{dieZ:a,landZ:b});
    close(r.lower,Math.sqrt(32)-1);close(r.upper,r.lower);
    point(r.dieShift,[a,0,-a]);point(r.landShift,[b,0,-b]);point(r.shift,[-1,0,0]);
    point(r.point,[-5,4,14]);point(r.boundary,[-1,4,10]);assert.equal(r.wireShift,0);
  }
});

test('端点偏移不传给中间顶点，首末段半径逐渐收缩',()=>{
  // d² = (4-4t)²+(2+4t)² reaches 18 at t=1/4.
  const path=[[-7,5,13],[-1,5,18],[0,5,23]];
  for(const reverse of [false,true]){
    const g=fixture(reverse?[...path].reverse():path,box(),{xy:1,loopZ:2},{diePosition:2,landPosition:2});
    const r=prove(g,{dieZ:1,landZ:1});
    close(r.upper,Math.sqrt(18)-1);close(r.lower,r.upper);
    assert.equal(r.segment,reverse?2:1);
    point(reverse?r.landShift:r.dieShift,[2,0,-1]);
    point(reverse?r.dieShift:r.landShift,[0,0,0]);assert.equal(r.wireShift,-2);
    point(r.point,[-4,5,13]);point(r.boundary,[-1,5,10]);
  }
});

test('对角接近角落时使用圆盘，穿透样本可采用小于偏差上限的位移',()=>{
  const g=fixture([[-3,-4,15],[-7,-9,24]],box(),{xy:1},{diePosition:2,landPosition:1});
  const p=prove(g,{dieZ:3});
  point(p.dieShift,[1.2,1.6,-3]);point(p.shift,[-0.6,-0.8,0]);close(p.upper,Math.sqrt(8)-1);
  g.projection.rows[0].diePosition=8;
  const q=prove(g,{dieZ:8});
  close(q.upper,-1);assert.equal(q.status,'witness');point(q.point,q.boundary);
  assert.ok(Math.hypot(...q.dieShift.slice(0,2))<8);
  assert.ok(Math.abs(q.dieShift[2])<8);
});

test('真实凹槽和内部顶面，轮廓顺序反转后净空不变',()=>{
  for(const points of [notch,[...notch].reverse()]){
    const t=prove(fixture([[7,7,14],[9,9,16]],prism({points}),{xy:0.5},{diePosition:1.5}),{dieZ:1});
    close(t.upper,Math.sqrt(10)-1);close(t.lower,t.upper);
    const p=prove(fixture([[2,2,13],[15,15,20]],prism({points}),{xy:1},{diePosition:2}),{dieZ:5});
    assert.equal(p.upper,-1);point(p.point,p.boundary);point(p.dieShift,[0,0,-3]);
  }
});

test('重放保留其他线和结构，原对象不变，内点仅按共同 Z 移动',()=>{
  const g=inspectBonds(demo()),loop=g.loops.rows.find(t=>t.wire==='B17B');
  loop.path.splice(1,0,loop.path[0].map((v,k)=>(v+loop.path[1][k])/2));
  const saved=structuredClone(g);
  for(const id of ['P17','R17','CAV','LID']){
    const r=prove(g,{dieZ:4,landZ:6},'B17B',id);
    for(const f of [0,.25,.5,1]){
      const {geometry:m,detail:d}=anchorSpaceFrame(g,r,f);
      const q=m.loops.rows.find(t=>t.wire===r.wire);
      loop.path.forEach((v,i)=>{
        const delta=i===0?r.dieShift:i===loop.path.length-1?r.landShift:[0,0,r.wireShift];
        point(q.path[i],v.map((x,k)=>x+f*delta[k]));
      });
      close(q.dieZ,q.path[0][2]);close(q.landZ,q.path.at(-1)[2]);
      assert.deepEqual(m.loops.rows.filter(t=>t!==q),g.loops.rows.filter(t=>t!==loop));
      assert.deepEqual(m.space.rules.filter(t=>t.id!==id),g.space.rules.filter(t=>t.id!==id));
      assert.deepEqual(d,spaceDetail(m,r.wire,id));
      assert.ok(d.gap>=r.lower-1e-7);
    }
    for(const f of [-1,1.1,NaN])assert.equal(anchorSpaceFrame(g,r,f),null);
    assert.equal(anchorSpaceFrame(g,{...r,landShift:[0,NaN,0]}),null);
  }
  assert.deepEqual(g,saved);
});

test('缺关键字段保留固定端结论，禁用偏移，未提供无关公差时仍可计算',()=>{
  const path=[[-5,5,5],[-6,5,8],[-15,5,6]];
  for(const [g,rules] of [[fixture(path),{dieZ:1}],[fixture(path),{landZ:0}],
    [fixture(path,box(),{},{diePosition:null}),{dieZ:0,landZ:0}],
    [fixture(path,cavity(),{},{landPosition:null}),{dieZ:0,landZ:0}],
    [fixture(path,lid()),{dieZ:null,landZ:0}]]){
    const r=anchorSpace(g,rules,'W',g.space.rules[0].id);
    assert.equal(r.status,'unknown');assert.ok(Number.isFinite(r.nominal)&&Number.isFinite(r.fixed));
    for(const k of ['shift','wireShift','landShift','dieShift','point','boundary','lower','upper','margin','segment','face'])assert.equal(r[k],null);
    close(anchorSpaceFrame(g,r,0).detail.gap,r.nominal);assert.equal(anchorSpaceFrame(g,r,0.5),null);
  }
  for(const g of [fixture(path,box(),{xy:null}),fixture(path,box(),{loopZ:null}),fixture(path,lid(),{lidZ:null}),
    fixture(path,box({minGap:null})),fixture(path,prism({points:null})),fixture(null),fixture(path,box(),{},{},null)]){
    assert.equal(anchorSpace(g,{dieZ:0,landZ:0},'W',g.space.rules[0].id).status,'unknown');
  }
  const g=fixture(path,box(),{lidZ:null});
  assert.equal(prove(g,{dieZ:1}).status,'certified');
  assert.equal(anchorSpace(g,{},'X','K'),null);assert.equal(anchorSpace(g,{},'W','X'),null);
});

// Independent optimum without footprint edges, derivatives, or separating
// directions. Inverse-rotate then minimize interval distances on each segment.
function reference(path,rule,{xy,loopZ},{diePosition,landPosition},{dieZ,landZ}){
  const {xMin,xMax,yMin,yMax,zMin,zMax}=rule;
  const cx=(xMin+xMax)/2,cy=(yMin+yMax)/2;
  const angle=(rule.angle??0)*Math.PI/180,c=Math.cos(angle),s=Math.sin(angle);
  const frames=path.map(([x,y,z],i)=>[cx+(x-cx)*c+(y-cy)*s,cy+(y-cy)*c-(x-cx)*s,z,
    i===0?diePosition:i===path.length-1?landPosition:0,i===0?dieZ:i===path.length-1?landZ:loopZ]);
  let best=Infinity;
  for(let i=1;i<frames.length;i++){
    const a=frames[i-1],b=frames[i];
    function distance(t){
      const [x,y,z,r,h]=a.map((v,k)=>(1-t)*v+t*b[k]);
      const u=Math.max(0,xMin-x,x-xMax),v=Math.max(0,yMin-y,y-yMax);
      return Math.hypot(Math.max(0,Math.hypot(u,v)-xy-r),Math.max(0,z-zMax-h,zMin-z-h));
    }
    let l=0,r=1;
    for(let k=0;k<88;k++){
      const x=l+(r-l)/3,y=r-(r-l)/3;
      if(distance(x)<=distance(y))r=y;else l=x;
    }
    best=Math.min(best,distance(0),distance(1),distance((l+r)/2));
  }
  return best-1;
}

test('随机线弧 320 组对照逆旋转矩形和凹形分解，证明下界与重放上界均贴合独立最小值',()=>{
  let seed=190344;
  const rand=()=>{seed=(1664525*seed+1013904223)>>>0;return seed/4294967296};
  for(let i=0;i<320;i++){
    const path=Array.from({length:2+i%4},()=>[rand()*50-20,rand()*50-20,rand()*56-23]);
    const a={xy:4*rand(),loopZ:6*rand()},p={diePosition:rand()*8,landPosition:rand()*8},z={dieZ:7*rand(),landZ:7*rand()};
    const rot=box({kind:'rotated',xMin:-2,xMax:14,yMin:2,yMax:8,angle:rand()*720-360});
    for(const [rule,target] of [[rot,reference(path,rot,a,p,z)],
      [prism(),Math.min(reference(path,box({xMax:4}),a,p,z),reference(path,box({xMin:4,yMax:4}),a,p,z))]]){
      const t=prove(fixture(path,rule,a,p),z);
      close(t.upper,target);close(t.lower,target);
    }
  }
});

test('界线上下保留未决，明显低于要求才给出超限证据',()=>{
  const check=minGap=>prove(fixture([[14,5,5],[19,5,5]],box({minGap}),{},{diePosition:1}));
  assert.equal(check(1.999).status,'certified');assert.equal(check(2+5e-8).status,'unresolved');
  assert.equal(check(2+2e-7).status,'witness');
});
