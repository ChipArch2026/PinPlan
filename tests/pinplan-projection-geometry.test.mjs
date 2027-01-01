import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inspectBonds } from '../tools/pinplan/bondcheck.mjs';
import { toleranceExample, projectionExample } from '../tools/pinplan/examples.mjs';

const fixtures=['bridge-multi.tsv','openings.csv'].map(f=>readFileSync(new URL('../tools/pinplan/examples/'+f,import.meta.url),'utf8'));
const line=(rows,id='B08')=>rows.find(r=>r.wire===id);
const close=(a,b)=>assert.ok(Number.isFinite(a)&&Math.abs(a-b)<1e-8,a+' ≠ '+b);
const codes=g=>g.issues.filter(i=>i.code.startsWith('PROJ_')).map(i=>i.code);
const project=()=>toleranceExample(...fixtures,'ok');
const demo=mode=>projectionExample(...fixtures,mode);

// Each independently specified segment has two global centres, two disk
// radii and an optional edge normal. Out-of-die synthetic starts use an
// explicit offset from an in-die opening so even degeneracy can be tested.
function fixture(specs=[[0,50,0,150,0,0]]){
  const pins=specs.map((_,i)=>({pin:String(i+1),pad:'P'+(i+1)}));
  const ports=pins.map(({pin})=>({pin,name:'n'+pin,kind:'io'}));
  const wires=pins.map(({pin,pad})=>({wire:'B'+pin,pin,pad,window:'W',dx:0,dy:0}));
  const clamp=x=>Math.max(-95,Math.min(x,95));
  const pads=pins.map(({pad},i)=>({pad,side:specs[i][6]??'N',x:clamp(specs[i][0]),y:clamp(specs[i][1]),cell:'IO'}));
  const rule={diameter:1,minEdge:0,minGap:0};
  return {
    projection:true,pins,ports,
    asic:{dieWidth:200,dieHeight:200,packageWidth:2000,packageHeight:2000,maxLength:900,maxAngle:180,minGap:0,minPitch:0,
      cells:[{cell:'IO',kind:'io',width:2,depth:2}],pads,
      leads:pins.map(({pin},i)=>({pin,x:specs[i][2],y:specs[i][3]}))},
    oa:{layout:true,originX:0,originY:0,masters:[{lib:'L',cell:'IO',ioCell:'IO'}],
      bindings:pads.map(({pad,side})=>({pad,instance:'X'+pad,side})),
      instances:pads.map(({pad,x,y})=>({name:'X'+pad,lib:'L',cell:'IO',orient:'R0',x1:x-1,x2:x+1,y1:y-1,y2:y+1})),
      openings:[{lib:'L',cell:'IO',window:'W',width:2,height:2,dx:0,dy:0,layer:'M3',purpose:'drawing'}],wires},
    die:wires.map(({wire},i)=>({wire,dx:specs[i][0]-pads[i].x,dy:specs[i][1]-pads[i].y,...rule})),
    landing:pins.map(({pin})=>({pin,dx:0,dy:0,width:4,height:4,...rule})),
    tolerances:wires.map(({wire},i)=>({wire,diePosition:specs[i][4],landPosition:specs[i][5],dieDiameterPlus:0,landDiameterPlus:0,source:'Fixture A'}))
  };
}
const evaluate=specs=>inspectBonds(fixture(specs)).projection;

test('显式启用才启动投影公差，关闭或缺省保留 1.0 输出，缺依赖拒绝',()=>{
  const p=project(),g=inspectBonds(p);assert.ok(!('projection' in g));
  p.projection=false;assert.deepEqual(inspectBonds(p),g);
  p.projection=true;const original=structuredClone(p),{projection,...rest}=inspectBonds(p);
  assert.deepEqual(rest,g);assert.deepEqual(p,original);
  assert.deepEqual([projection.summary.ok,projection.summary.complete,projection.summary.checkedPairs],[30,30,435]);
  delete p.tolerances;assert.throws(()=>inspectBonds(p),/公差表/);
});

test('原生样例 B08 独立计算长度、角度、外向分量、限制余量与新增问题定位',()=>{
  const p=demo(),g=inspectBonds(p),r=line(g.projection.rows),s=g.projection.summary;
  const w=line(g.wires),dx=w.x2-w.x1,dy=w.y2-w.y1,d=Math.hypot(dx,dy);
  const theta=Math.atan2(Math.abs(dy),-dx)*180/Math.PI,alpha=Math.asin(7/d)*180/Math.PI;
  assert.deepEqual(codes(g),['PROJ_LENGTH','PROJ_ANGLE']);
  for(const i of g.issues)assert.deepEqual([i.wires,i.pads,i.pins],[['B08'],['PAD_8'],['8']]);
  assert.deepEqual([r.diePosition,r.landPosition,r.crossings,r.possibleCrossings,r.firstRisk,r.status],[3,4,0,0,'','error']);
  close(r.length,d);close(r.angle,theta);close(r.minLength,d-7);close(r.maxLength,d+7);
  close(r.minAngle,theta-alpha);close(r.maxAngle,theta+alpha);close(r.minOutward,-dx-7);
  close(r.lengthMargin,1047-d-7);close(r.angleMargin,45-theta-alpha);
  close(s.longest,r.maxLength);close(s.maxAngle,r.maxAngle);
  close(s.minLengthMargin,r.lengthMargin);close(s.minAngleMargin,r.angleMargin);
  assert.deepEqual([s.total,s.ok,s.errors,s.unknowns,s.complete,s.pairs,s.checkedPairs,s.unknownPairs,s.possibleCrossings],
    [30,29,1,0,30,435,435,0,0]);
  assert.deepEqual([g.dual.summary.ok,g.tolerance.summary.ok],[30,30]);
});

test('两端位移半径相加，与焊球尺寸、正公差和窗边净距无关',()=>{
  const p=fixture([[0,40,60,120,8,12]]);
  const ref=inspectBonds(p).projection,r=ref.rows[0];
  const theta=Math.atan2(60,80)*180/Math.PI,alpha=Math.asin(.2)*180/Math.PI;
  assert.deepEqual([r.length,r.minLength,r.maxLength,r.minOutward],[100,80,120,60]);
  close(r.minAngle,theta-alpha);close(r.maxAngle,theta+alpha);
  Object.assign(p.die[0],{diameter:null,minGap:null});p.landing[0].diameter=null;
  Object.assign(p.tolerances[0],{dieDiameterPlus:null,landDiameterPlus:900});
  assert.deepEqual(inspectBonds(p).projection,ref);
});

test('四条边的外法线与镜像方向对称，零偏移恢复名义投影',()=>{
  for(const [x,y,side] of [[0,1,'N'],[0,-1,'S'],[-1,0,'W'],[1,0,'E']]){
    const r=evaluate([[50*x,50*y,150*x,150*y,0,0,side]]).rows[0];
    assert.deepEqual([r.length,r.minLength,r.maxLength,r.angle,r.minAngle,r.maxAngle,r.minOutward,r.status],
      [100,100,100,0,0,0,100,'ok']);
    const s=evaluate([[50*x,50*y,150*x,150*y,10,20,side]]).rows[0];
    assert.equal(s.minOutward,70);assert.equal(s.minAngle,0);close(s.maxAngle,Math.asin(.3)*180/Math.PI);
  }
});

test('R=d 时极限半角为直角，超过才覆盖任意方向，退化、反向与超角各自报告',()=>{
  for(const [radius,maximum,expected] of [[100,90,['PROJ_ZERO','PROJ_INWARD']],[100.0001,180,['PROJ_ZERO','PROJ_INWARD','PROJ_ANGLE']]]){
    const p=fixture([[0,50,0,150,40,radius-40]]);p.asic.maxAngle=90;
    const g=inspectBonds(p),r=g.projection.rows[0];
    assert.deepEqual(codes(g),expected);assert.deepEqual([r.minLength,r.minAngle,r.maxAngle,r.status],[0,0,maximum,'error']);
    close(r.minOutward,100-radius);
  }
  const q=evaluate([[0,40,60,120,20,80]]).rows[0];
  close(q.maxAngle,90+Math.atan2(60,80)*180/Math.PI);assert.equal(q.minAngle,0);
});

test('未退化也可能到达反向边界，长度和角度恰达上限仍合规',()=>{
  const p=fixture([[0,40,60,120,45,35]]);Object.assign(p.asic,{maxLength:180,maxAngle:90});
  const g=inspectBonds(p),r=g.projection.rows[0];
  assert.deepEqual(codes(g),['PROJ_INWARD']);assert.equal(r.minLength,20);assert.equal(r.minOutward,0);
  close(r.angleMargin,0);close(r.lengthMargin,0);
  p.tolerances[0].landPosition=34.999;
  assert.equal(inspectBonds(p).projection.rows[0].status,'ok');
});

test('标称超长、偏角、反向和退化保留错误状态且不重复发同一原因',()=>{
  const p=fixture([[0,40,0,-140,1,1]]);Object.assign(p.asic,{maxLength:150,maxAngle:45});
  const g=inspectBonds(p),r=g.projection.rows[0];
  assert.deepEqual(codes(g),[]);assert.deepEqual(r.codes,['WIRE_LENGTH','WIRE_INWARD','WIRE_ANGLE']);
  assert.equal(r.status,'error');assert.equal(r.maxAngle,180);
  const z=inspectBonds(fixture([[0,150,0,150,0,0]])),s=z.projection.rows[0];
  assert.deepEqual(codes(z),[]);assert.deepEqual(s.codes,['WIRE_ZERO']);
  assert.deepEqual([s.length,s.minLength,s.maxLength,s.angle,s.minAngle,s.maxAngle,s.status],[0,0,0,null,null,null,'error']);
});

test('缺单侧位移保留名义结果，不补零，按已测线对计覆盖率',()=>{
  const p=demo('missing');
  const g=inspectBonds(p),r=line(g.projection.rows),s=g.projection.summary;
  assert.deepEqual(codes(g),['PROJ_INCOMPLETE']);assert.deepEqual(r.codes,['PROJ_INCOMPLETE']);
  assert.deepEqual([r.diePosition,r.landPosition,r.length,r.angle],[null,4,line(g.wires).length,line(g.wires).angle]);
  assert.deepEqual([r.minLength,r.maxLength,r.minAngle,r.maxAngle,r.minOutward,r.lengthMargin,r.angleMargin],Array(7).fill(null));
  assert.deepEqual([s.ok,s.errors,s.unknowns,s.complete,s.pairs,s.checkedPairs,s.unknownPairs],[29,0,1,29,435,406,29]);
  p.tolerances=[];const h=inspectBonds(p).projection.summary;
  assert.deepEqual([h.complete,h.checkedPairs,h.unknownPairs,h.longest,h.maxAngle,h.minLengthMargin,h.minAngleMargin],
    [0,0,435,null,null,null,null]);
});

test('缺少部分位移时已知分量足以证明违规仍报错，不捏造最坏数值',()=>{
  const p=fixture([[0,50,0,150,6,null]]);p.asic.maxLength=105;
  const g=inspectBonds(p),r=g.projection.rows[0];
  assert.deepEqual(codes(g),['PROJ_INCOMPLETE','PROJ_LENGTH']);
  assert.equal(r.status,'error');assert.equal(r.maxLength,null);assert.equal(g.projection.summary.complete,0);
});

test('缺限制只影响对应余量，缺失端点不能复活也不参与线对',()=>{
  for(const k of ['maxLength','maxAngle']){
    const p=fixture([[0,50,0,150,1,1],[25,50,25,150,1,1]]);p.asic[k]=null;
    const {rows,summary}=inspectBonds(p).projection;
    assert.deepEqual([summary.complete,summary.checkedPairs,summary.unknowns],[2,1,2]);
    assert.ok(rows.every(r=>r.maxLength===102&&r.maxAngle>0&&r.status==='unknown'));
    assert.equal(rows[0][k==='maxAngle'?'angleMargin':'lengthMargin'],null);
    assert.ok(Number.isFinite(rows[0][k==='maxAngle'?'lengthMargin':'angleMargin']));
  }
  const p=fixture([[0,50,0,150,5,5],[25,50,25,150,5,5]]);p.die[1].dy=null;
  const h=inspectBonds(p).projection;
  assert.deepEqual([h.summary.complete,h.summary.checkedPairs,h.summary.unknownPairs],[1,0,1]);
  assert.deepEqual([h.rows[1].length,h.rows[1].maxLength,h.rows[1].status],[null,null,'unknown']);
});

test('异径端点形成的楔形投影只在线段中部相切，外接宽矩形重叠不能判成相交',()=>{
  // The common normal has vertical component 24/150. Oppositely tapered
  // hulls touch when its horizontal component times the spacing equals 24.
  const touch=24/Math.sqrt(1-(24/150)**2);
  for(const [x,risk] of [[30,0],[touch+1e-5,0],[touch,1],[touch-1e-5,1]]){
    const g=inspectBonds(fixture([[0,0,0,150,24,0],[x,0,x,150,0,24]]));
    assert.equal(g.summary.crossings,0);assert.equal(g.projection.summary.possibleCrossings,risk);
    assert.equal(codes(g).filter(c=>c==='PROJ_CROSS').length,risk);
    for(const r of g.projection.rows)assert.equal(r.possibleCrossings,risk);
  }
});

test('斜向两圆端帽相切、微小分离及一端完全包含另一端',()=>{
  for(const [delta,want] of [[0,1],[1e-5,0],[-1e-5,1]]){
    const specs=[[0,0,120,120,0,Math.sqrt(50)],[130+delta,130+delta,210,210,Math.sqrt(50),0]];
    assert.equal(evaluate(specs).summary.possibleCrossings,want);
  }
  for(const [x,want] of [[80,1],[80.0001,0],[79,1]])
    assert.equal(evaluate([[0,60,0,120,80,10],[x,60,x,120,0,0]]).summary.possibleCrossings,want);
});

test('名义交叉不重报，另两对只各计一次，首个风险邻线按逐线表顺序',()=>{
  const p=fixture([[-20,0,20,150,5,5],[20,0,-20,150,5,5],[30,0,30,150,5,5]]);
  const g=inspectBonds(p),{rows,summary}=g.projection;
  assert.equal(g.summary.crossings,1);assert.deepEqual([summary.checkedPairs,summary.possibleCrossings,summary.errors],[3,2,3]);
  assert.deepEqual(rows.map(r=>[r.crossings,r.possibleCrossings,r.firstRisk]),[[1,1,'B3'],[1,1,'B3'],[0,2,'B1']]);
  assert.deepEqual(g.issues.filter(i=>i.code==='PROJ_CROSS').map(i=>i.wires).sort(),[['B1','B3'],['B2','B3']]);
  p.tolerances.forEach(r=>r.diePosition=r.landPosition=0);
  const h=inspectBonds(p).projection;
  assert.deepEqual([h.summary.possibleCrossings,h.summary.errors],[0,2]);
  assert.deepEqual(h.rows[0].codes,['WIRE_CROSS']);assert.equal(h.rows[2].status,'ok');
});

// Independent oracle. For parameters s,t ∈ [0,1], the squared distance of
// the interpolated centres minus the squared sum of the interpolated radii
// is a quadratic. A minimum lies at a corner, on a side, or at a stationary
// point. This does not use support axes or a polygonal approximation.
function diskIntersection(p,q,nominal=false){
  const x=p[0]-q[0],y=p[1]-q[1],u=p[2]-p[0],v=p[3]-p[1],h=q[0]-q[2],k=q[1]-q[3];
  const r=nominal?0:p[4]+q[4],m=nominal?0:p[5]-p[4],n=nominal?0:q[5]-q[4];
  const a=u*u+v*v-m*m,b=h*h+k*k-n*n,c=u*h+v*k-m*n,d=x*u+y*v-r*m,e=x*h+y*k-r*n;
  const hit=(s,t)=>s>=0&&s<=1&&t>=0&&t<=1&&Math.hypot(x+s*u+t*h,y+s*v+t*k)<=r+s*m+t*n+1e-8;
  for(const i of [0,1]){
    if(hit(i,0)||hit(i,1)||hit(i,-(e+c*i)/b)||hit(-(d+c*i)/a,i))return true;
  }
  const det=a*b-c*c;
  return det!==0&&hit((c*e-b*d)/det,(c*d-a*e)/det);
}

test('与独立二次距离极值法按对比对不同方向、非对称端圆和零半径',()=>{
  let seed=351;
  const random=()=>((seed=(1664525*seed+1013904223)>>>0)/4294967296);
  const specs=Array.from({length:60},(_,i)=>[-90+180*random(),-90+180*random(),
    -180+360*random(),120+300*random(),i%4?random()*50:0,i%5?random()*65:0]);
  const g=inspectBonds(fixture(specs)),expected=specs.map(()=>({nominal:0,added:[]}));
  for(let i=0;i<specs.length;i++)for(let j=i+1;j<specs.length;j++){
    if(diskIntersection(specs[i],specs[j],true)){expected[i].nominal++;expected[j].nominal++}
    else if(diskIntersection(specs[i],specs[j])){expected[i].added.push(j);expected[j].added.push(i)}
  }
  assert.equal(g.projection.summary.checkedPairs,1770);
  assert.equal(g.projection.summary.possibleCrossings,expected.reduce((n,r)=>n+r.added.length,0)/2);
  for(const [i,r] of g.projection.rows.entries()){
    const ref=expected[i];
    assert.deepEqual([r.crossings,r.possibleCrossings,r.firstRisk],
      [ref.nominal,ref.added.length,ref.added.length?'B'+(ref.added[0]+1):''],r.wire);
  }
});

test('密集新增风险按对截断明细，保留所有受影响线与完整线对计数',()=>{
  const n=24,p=fixture(Array.from({length:n},(_,i)=>[i*3,0,i*3,180,40,40]));
  const g=inspectBonds(p),shown=g.issues.filter(i=>i.code==='PROJ_CROSS');
  const group=g.issues.find(i=>i.originalCode==='PROJ_CROSS');
  assert.equal(g.summary.crossings,0);assert.equal(g.projection.summary.possibleCrossings,n*(n-1)/2);
  assert.equal(shown.length,96);assert.equal(group.count,n*(n-1)/2-96);
  assert.equal(new Set([...shown,group].flatMap(i=>i.wires)).size,n);
  assert.ok(g.projection.rows.every(r=>r.possibleCrossings===n-1&&r.status==='error'));
});
