import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { assemblyExample } from '../tools/pinplan/examples.mjs';
import { inspectBonds } from '../tools/pinplan/bondcheck.mjs';
import { structureProof, structureFrame } from '../tools/pinplan/structure-proof.mjs';
import { spaceDetail } from '../tools/pinplan/space-check.mjs';

const source=['bridge-multi.tsv','openings.csv'].map(f=>readFileSync(new URL('../tools/pinplan/examples/'+f,import.meta.url),'utf8'));
const close=(a,b,tol=1e-8)=>assert.ok(Number.isFinite(a)&&Math.abs(a-b)<tol,a+' ≠ '+b);
const distance=(p,q)=>Math.hypot(...p.map((x,k)=>x-q[k]));
const point=(p,q)=>close(distance(p,q),0);
const cavity=(values={})=>({kind:'cavity',id:'C',xMin:-100,xMax:100,yMin:-100,yMax:100,zMin:-100,minGap:1,...values});
const lid=(values={})=>({kind:'lid',id:'L',zMax:100,minGap:1,...values});
const box=(values={})=>({kind:'keepout',id:'K',xMin:0,xMax:10,yMin:0,yMax:10,zMin:0,zMax:10,minGap:1,...values});
const notch=[[0,0],[10,0],[10,4],[4,4],[4,10],[0,10]];
const prism=(values={})=>({kind:'prism',id:'P',points:notch,zMin:0,zMax:10,minGap:1,...values});
const at=p=>[[...p],[...p],[...p]];
function fixture(path,rule=box(),rules={},diameter=2){
  return {loops:{rows:[{wire:'W',path}]},space:{rules:[rule],rows:[{wire:'W',diameter}]},
    assembly:{rules:{xy:0,lidZ:0,loopZ:0,source:'fixture',...rules}}};
}
function prove(g,wire='W',id=g.space.rules[0].id){
  const a=structureProof(g,wire,id),rules=g.assembly.rules;
  assert.ok(a.upper!==null&&a.lower!==null);
  assert.ok(a.lower<=a.upper&&a.upper<=a.nominal+1e-7);
  assert.ok(a.lower>=a.budget-1e-7);
  assert.ok(Math.hypot(a.shift[0],a.shift[1])<=(rules.xy??0)+1e-10);
  assert.ok(Math.abs(a.shift[2])<=(rules.lidZ??0)+1e-10);
  assert.ok(Math.abs(a.wireShift)<=(rules.loopZ??0)+1e-10);
  const replay=structureFrame(g,a,1);
  assert.deepEqual(replay.detail,spaceDetail(replay.geometry,wire,id));
  const d=replay.detail;
  assert.deepEqual([a.upper,a.segment,a.face,a.point,a.boundary],[d.gap,d.segment,d.face,d.point,d.boundary]);
  close(a.margin,a.upper-a.required);
  return a;
}
function demo(z=260){
  const p=assemblyExample(...source);
  p.wireLoops.find(r=>r.wire==='B17B').points[0][2]=z;
  for(const r of p.packageSpace)if(r.id==='R17'||r.id==='P17')r.minGap=r.id==='R17'?11:13;
  return inspectBonds(p);
}

test('原生旋转盒有可达超限位置，凹棱柱统一预警经分段复核证明达标',()=>{
  const g=demo(),source=structuredClone(g);
  const r=prove(g,'B17B','R17'),p=prove(g,'B17B','P17');
  assert.equal(r.status,'witness');assert.equal(p.status,'certified');
  assert.ok(r.budget<11&&p.budget<13);assert.ok(r.nominal>11&&p.nominal>13);
  close(r.upper,10.09279307947);close(p.upper,13.4505034164);
  close(r.lower,r.upper);close(p.lower,p.upper);
  assert.deepEqual([r.segment,r.face,p.segment,p.face],[2,'side:3',1,'side:3']);
  assert.deepEqual(g,source);
  const adjusted=demo(254.375);
  for(const id of ['P17','R17'])assert.equal(prove(adjusted,'B17B',id).status,'certified');
});

test('腔壁平移的方向和符号正确，角落只向一面移动，腔底不参与 XY 移动',()=>{
  for(const [x,y,face,shift] of [[-98,0,'xMin',[4,0,0]],[98,0,'xMax',[-4,0,0]],
    [0,-98,'yMin',[0,4,0]],[0,98,'yMax',[0,-4,0]]]){
    const r=prove(fixture(at([x,y,5]),cavity(),{xy:4,loopZ:7,lidZ:null}));
    assert.deepEqual([r.status,r.face,r.shift,r.wireShift,r.lower,r.upper,r.margin],['witness',face,shift,0,-3,-3,-4]);
  }
  const floor=prove(fixture([[0,0,-92],[1,1,-95],[4,2,-91]],cavity(),{xy:40,loopZ:6}));
  assert.deepEqual([floor.shift,floor.wireShift,floor.face,floor.upper],[[0,0,0],-6,'zMin',-2]);
  assert.deepEqual(floor.point,[1,1,-101]);assert.deepEqual(floor.boundary,[1,1,-100]);
});

test('盖板下移和中间点上移可以同时发生，端点高度固定，最小净空允许带符号',()=>{
  const a=prove(fixture([[0,0,95],[1,2,94],[4,2,0]],lid(),{xy:null,lidZ:3,loopZ:5}));
  assert.deepEqual([a.face,a.shift,a.wireShift,a.nominal,a.upper,a.lower],['zMax',[0,0,-3],5,4,-3,-3]);
  point(a.point,[1,2,99]);point(a.boundary,[1,2,97]);
  const b=prove(fixture([[0,0,95],[1,2,87],[4,2,0]],lid(),{xy:null,lidZ:3,loopZ:5}));
  assert.deepEqual([b.lower,b.upper,b.status,b.wireShift],[1,1,'certified',0]);
  point(b.point,[0,0,95]);
});

test('首末线段按插值系数承受 Z 偏差，段内最优点可由闭式平方和验证',()=>{
  const path=[[-4,5,11],[0,5,17],[0,5,20]];
  // For t in [0, 3/4], d²=(3−4t)²+(1+4t)² has its minimum at t=1/4.
  for(const reverse of [false,true]){
    const g=fixture(reverse?[...path].reverse():path,box(),{xy:1,loopZ:2,lidZ:null});
    const p=prove(g);
    close(p.lower,Math.sqrt(8)-1);close(p.upper,Math.sqrt(8)-1);
    assert.deepEqual([p.segment,p.face,p.wireShift],[reverse?2:1,'box',-2]);point(p.shift,[-1,0,0]);
    point(p.point,[-3,5,12]);point(p.boundary,[-1,5,10]);
  }
});

test('完全固定的两点段不要求 loopZ，内段的两个可动端都允许完整偏差',()=>{
  const fixed=prove(fixture([[-5,5,15],[15,5,15]],box(),{xy:2,loopZ:null}));
  assert.equal(fixed.wireShift,0);close(fixed.lower,4);close(fixed.upper,4);
  const path=[[-20,5,24],[-14,5,12],[23,5,12],[30,5,24]];
  const inside=prove(fixture(path,box(),{xy:0,loopZ:1}));
  assert.equal(inside.segment,2);assert.equal(inside.wireShift,-1);close(inside.lower,0);close(inside.upper,0);
});

test('水平平移使用圆盘而非逐轴方框，圆角投影和 Z 独立',()=>{
  const p=prove(fixture(at([-3,-4,5]),box(),{xy:1.5,loopZ:6}));
  point(p.shift,[-0.9,-1.2,0]);close(p.upper,2.5);close(p.lower,2.5);
  assert.equal(p.status,'certified');assert.ok(p.budget<0);
  const edge=prove(fixture(at([-3,-4,16]),box(),{xy:1.5,loopZ:2}));
  close(edge.upper,Math.hypot(3.5,4)-1);close(edge.lower,edge.upper);
  point(edge.point,[-3,-4,14]);point(edge.boundary,[-0.9,-1.2,10]);
});

test('实体内部、穿透和接触可重放，使用小于最大偏差的实际可达位置',()=>{
  const g=fixture(at([5,5,12]),prism({points:[[0,0],[10,0],[10,10],[0,10]]}),{xy:3,loopZ:4});
  const r=prove(g);close(r.lower,-1);close(r.upper,-1);point(r.point,r.boundary);
  assert.ok(Math.abs(r.wireShift)<=4&&Math.abs(r.wireShift)>=2);
  const h=prove(fixture(at([-1,5,5]),box(),{xy:5,loopZ:10}));
  assert.deepEqual(h.shift,[-1,0,0]);assert.equal(h.upper,-1);
  const fixed=prove(fixture([[5,5,5],[5,5,5]],box(),{xy:0,loopZ:null}));
  assert.deepEqual([fixed.upper,fixed.status,fixed.shift,fixed.wireShift],[-1,'witness',[0,0,0],0]);
});

test('凹槽上方保留真实空隙，顺逆轮廓顺序和重入区间不改变最小距离',()=>{
  const u=[[0,0],[10,0],[10,10],[8,10],[8,2],[2,2],[2,10],[0,10]];
  for(const backwards of [false,true]){
    const p=prove(fixture(at([7,7,14]),prism({points:backwards?[...notch].reverse():notch}),{xy:1,loopZ:1}));
    close(p.upper,Math.sqrt(13)-1);close(p.lower,p.upper);assert.equal(p.status,'certified');
    const q=prove(fixture([[-8,8,15],[14,8,15],[18,8,27]],prism({points:backwards?[...u].reverse():u}),{xy:1,loopZ:0}));
    close(q.upper,4);close(q.lower,q.upper);
  }
});

test('多个中间点按同一 Z 量重放，旋转中心和棱柱轮廓同步平移，其他对象与原数据不变',()=>{
  const g=demo(),loop=g.loops.rows.find(r=>r.wire==='B17B');
  loop.path.splice(1,0,loop.path[0].map((v,k)=>(v+loop.path[1][k])/2));
  const saved=structuredClone(g);
  for(const id of ['R17','P17']){
    const p=prove(g,'B17B',id);
    for(const f of [0,0.25,0.5,1]){
      const {geometry:m,detail:d}=structureFrame(g,p,f);
      assert.deepEqual(d,spaceDetail(m,'B17B',id));
      if(f===0)close(d.gap,p.nominal);
      const changed=m.loops.rows.find(r=>r.wire===p.wire);
      for(const [i,[x,y,z]] of loop.path.entries()){
        point(changed.path[i],[x,y,z+(i===0||i===loop.path.length-1?0:f*p.wireShift)]);
      }
      const after=m.space.rules.find(r=>r.id===id),before=g.space.rules.find(r=>r.id===id);
      if(id==='R17'){
        close(after.xMin,before.xMin+f*p.shift[0]);close(after.yMax,before.yMax+f*p.shift[1]);
        assert.equal(after.angle,before.angle);
      }else for(const [i,v] of before.points.entries())point(after.points[i],v.map((x,k)=>x+f*p.shift[k]));
      assert.deepEqual(m.space.rules.filter(r=>r.id!==id),g.space.rules.filter(r=>r.id!==id));
    }
    for(const f of [-1,1.5,NaN])assert.equal(structureFrame(g,p,f),null);
  }
  assert.deepEqual(g,saved);
});

test('已知不足和数值不确定区间分开，不以接近阈值的上界声称超限',()=>{
  const check=required=>prove(fixture(at([14,5,5]),box({minGap:required}),{xy:1}));
  assert.equal(check(1.999).status,'certified');
  assert.equal(check(2+5e-8).status,'unresolved');
  assert.equal(check(2+2e-7).status,'witness');
});

test('缺相关偏差或尺寸保留已知数值，未提供无关偏差仍可判定，未知对象才返回 null',()=>{
  const p=at([15,5,8]);
  for(const g of [fixture(p,box(),{xy:null}),fixture(p,box(),{loopZ:null}),fixture(p,box({minGap:null})),
    fixture(p,box({zMin:null})),fixture(p,prism({points:null})),fixture(p,box({kind:'rotated',angle:null})),
    fixture(p,lid(),{lidZ:null}),fixture(p,cavity(),{xy:null}),fixture(null,box()),fixture(p,box(),{},null)]){
    const r=structureProof(g,'W',g.space.rules[0].id);
    assert.equal(r.status,'unknown');
    for(const key of ['lower','upper','margin','segment','point','boundary','face','shift','wireShift'])assert.equal(r[key],null);
    assert.equal(structureFrame(g,r,0.5),null);
  }
  const g=fixture(p,box(),{xy:null}),known=structureProof(g,'W','K');
  assert.deepEqual([known.nominal,known.budget,known.required],[4,null,1]);
  assert.equal(structureFrame(g,known,0).detail.gap,4);
  assert.equal(structureProof(g,'missing','K'),null);assert.equal(structureProof(g,'W','missing'),null);
  delete g.assembly;
  assert.equal(structureProof(g,'W','K').nominal,4);
  const complete=prove(fixture(p,box(),{lidZ:null}));assert.equal(complete.status,'certified');
});

// Independent reference for rectangular obstacles. Inverse-rotate the wire,
// measure directly to three intervals and minimise the resulting convex
// function by interval contraction, without edges, normals or derivatives.
function reference(path,rule,{xy,loopZ}){
  const {xMin,xMax,yMin,yMax,zMin,zMax}=rule;
  const angle=(rule.angle??0)*Math.PI/180,c=Math.cos(angle),s=Math.sin(angle);
  const cx=(xMin+xMax)/2,cy=(yMin+yMax)/2;
  const points=path.map(([x,y,z])=>[cx+(x-cx)*c+(y-cy)*s,cy+(y-cy)*c-(x-cx)*s,z]);
  let best=Infinity;
  for(let i=1;i<points.length;i++){
    const a=points[i-1],b=points[i];
    function distance(t){
      const [x,y,z]=a.map((v,k)=>(1-t)*v+t*b[k]);
      const w=(i===1?0:1-t)+(i===points.length-1?0:t);
      const dx=Math.max(0,xMin-x,x-xMax),dy=Math.max(0,yMin-y,y-yMax);
      return Math.hypot(Math.max(0,Math.hypot(dx,dy)-xy),Math.max(0,z-zMax-w*loopZ,zMin-z-w*loopZ));
    }
    let l=0,r=1;
    for(let k=0;k<92;k++){
      const x=l+(r-l)/3,y=r-(r-l)/3;
      if(distance(x)<=distance(y))r=y;
      else l=x;
    }
    best=Math.min(best,distance(0),distance(1),distance((l+r)/2));
  }
  return best-1;
}

test('240 条随机斜线对照逆旋转盒和 L 形分解的独立参考解，下界和重放上界同时收敛',()=>{
  let seed=180011;
  const random=()=>{seed=(1664525*seed+1013904223)>>>0;return seed/4294967296};
  for(let j=0;j<240;j++){
    const path=Array.from({length:3+j%3},()=>[random()*40-15,random()*40-15,random()*48-19]);
    const rules={xy:random()*5,loopZ:random()*7};
    const rule=box({kind:'rotated',xMin:-2,xMax:13,yMin:3,yMax:9,angle:random()*720-360});
    const rotated=prove(fixture(path,rule,rules));
    const expected=reference(path,rule,rules);
    close(rotated.upper,expected);close(rotated.lower,expected);
    const l=prove(fixture(path,prism(),rules));
    const union=Math.min(reference(path,box({xMax:4}),rules),reference(path,box({xMin:4,yMax:4}),rules));
    close(l.upper,union);close(l.lower,union);
  }
});

test('大坐标细长凸角附近保留数值防护，不以粗投影或方向采样代替证明',()=>{
  const offset=9000000,angle=-47.2,c=Math.cos(angle*Math.PI/180),s=Math.sin(angle*Math.PI/180);
  const transform=([x,y,z])=>[offset+(x-5)*c-(y-5)*s,-offset+(x-5)*s+(y-5)*c,z];
  const rule=box({kind:'rotated',angle,xMin:offset-5,xMax:offset+5,yMin:-offset-5,yMax:-offset+5});
  const path=[[-4,5,11],[0,5,17],[0,5,20]].map(transform);
  const r=prove(fixture(path,rule,{xy:1,loopZ:2}));
  close(r.upper,Math.sqrt(8)-1,1e-7);close(r.lower,r.upper,3e-7);
  assert.equal(r.status,'certified');point(r.point,transform([-3,5,12]));
});

test('64 边凹轮廓和 17 段线弧均完整参与，重放帧和证据支持 JSON 往返',()=>{
  const points=Array.from({length:64},(_,i)=>{
    const r=i%2?7:10,a=i*Math.PI/32;return [r*Math.cos(a),r*Math.sin(a)];
  });
  const path=Array.from({length:18},(_,i)=>[i%2?15:-15,(i*7)%13-6,32-i]);
  const g=fixture(path,prism({points}),{xy:2.5,loopZ:1.75});
  const proof=prove(g);
  assert.ok(proof.segment>=15);close(proof.lower,proof.upper,1e-7);
  const saved=JSON.parse(JSON.stringify(proof));
  assert.deepEqual(structureFrame(g,saved).detail,structureFrame(g,proof).detail);
  for(let i=0;i<96;i++){
    path.at(-1)[1]=i%11-5;
    const p=structureProof(g,'W','P');
    close(p.lower,p.upper,1e-7);
  }
});
