import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inspectBonds } from '../tools/pinplan/bondcheck.mjs';

const rule=(pin,values={})=>({pin,dx:0,dy:0,width:40,height:30,diameter:10,minEdge:3,minGap:2,...values});
const codes=r=>r.issues.filter(i=>i.code.startsWith('LAND_')).map(i=>i.code);
const land=p=>inspectBonds(p).landing;
const first=p=>land(p).rows[0];
function single(xs=[0]) {
  const pins=xs.map((_,i)=>({pin:String(i+1),pad:'P'+(i+1)}));
  return {
    ports:pins.map(p=>({pin:p.pin,name:'n'+p.pin})),pins,
    asic:{dieWidth:500,dieHeight:200,packageWidth:800,packageHeight:500,maxLength:180,maxAngle:60,minGap:0,minPitch:0,
      cells:[{cell:'SIGNAL',kind:'io',width:1,depth:10}],
      pads:pins.map((p,i)=>({cell:'SIGNAL',pad:p.pad,side:'N',x:xs[i],y:80})),
      leads:pins.map((p,i)=>({pin:p.pin,x:xs[i],y:200}))},
    landing:pins.map(p=>rule(p.pin))
  };
}
function many(name='multi32') {
  const p=JSON.parse(readFileSync(new URL('../tools/pinplan/examples/'+name+'.json',import.meta.url),'utf8'));
  p.landing=p.pins.map(r=>rule(r.pin,{width:120,height:90,diameter:20,minEdge:8,minGap:26}));
  return p;
}

test('absent landing table preserves the original assessment and an empty table requires explicit rules',()=>{
  const p=single([0,24]);delete p.landing;
  const before=inspectBonds(p);assert.ok(!('landing' in before));assert.deepEqual(before.issues,[]);
  p.landing=[];const after=inspectBonds(p);
  assert.deepEqual(after.wires,before.wires);assert.deepEqual(after.summary,before.summary);
  assert.deepEqual(codes(after),['LAND_RULE_MISSING','LAND_RULE_MISSING']);
  assert.deepEqual(after.landing.summary,{total:2,ok:0,errors:0,unknowns:2,minMargin:null,minGap:null,minGapMargin:null,pairs:1,measuredPairs:0,ruledPairs:0,unknownPairs:1});
  assert.deepEqual(after.landing.rows.map(r=>[r.wire,r.pin,r.x,r.y,r.edge,r.gap]),[['','1',0,200,null,null],['','2',24,200,null,null]]);
});
test('legacy single wire uses package axes for the shifted area and signed distances from the ball edge',()=>{
  const p=single();Object.assign(p.landing[0],{dx:-7,dy:3});
  const old=structuredClone(p),g=inspectBonds(p),r=g.landing.rows[0];
  assert.deepEqual(g.issues,[]);assert.deepEqual(p,old);
  assert.deepEqual([r.cx,r.cy,r.x,r.y],[-7,203,0,200]);
  assert.deepEqual([r.left,r.right,r.bottom,r.top],[22,8,7,13]);
  assert.deepEqual([r.status,r.edge,r.margin,r.gap,r.nearest,r.worstGapMargin],['ok',7,4,null,'',null]);
  assert.deepEqual(g.landing.summary,{total:1,ok:1,errors:0,unknowns:0,minMargin:4,minGap:null,minGapMargin:null,pairs:0,measuredPairs:0,ruledPairs:0,unknownPairs:0});
});
test('center outside, circle outside, edge deficit and exact legal contact are distinct',()=>{
  for(const [dy,minEdge,edge,code] of [[16,0,-6,'LAND_CENTER_OUTSIDE'],[15,0,-5,'LAND_BALL_OUTSIDE'],
    [-11,0,-1,'LAND_BALL_OUTSIDE'],[-10,1,0,'LAND_EDGE'],[10,0,0,''],[7,3,3,''],[7.000001,3,2.999999,'LAND_EDGE']]) {
    const p=single();Object.assign(p.landing[0],{dy,minEdge});
    const g=inspectBonds(p),r=g.landing.rows[0];
    assert.deepEqual(codes(g),code?[code]:[]);assert.equal(r.status,code?'error':'ok');
    assert.ok(Math.abs(r.edge-edge)<1e-10);assert.ok(Math.abs(r.margin-edge+minEdge)<1e-10);
    assert.equal(g.summary.complete,1);assert.equal(g.wires[0].length,120);
  }
});
test('rectangles may touch the outside package frame but cannot intersect or touch the die',()=>{
  for(const [height,y,code] of [[40,230,''],[40,230.1,'LAND_REGION_PACKAGE'],[40,120,'LAND_REGION_DIE'],[40,120.1,'']]) {
    const p=single();p.landing[0].height=height;p.asic.leads[0].y=y;
    const g=inspectBonds(p);assert.deepEqual(codes(g),code?[code]:[]);
  }
  const p=single([260]);p.asic.leads[0].y=110;
  assert.ok(codes(inspectBonds(p)).includes('LAND_REGION_DIE'));
  p.asic.leads[0].x=271;assert.deepEqual(codes(inspectBonds(p)),[]);
});
test('every missing dimension or rule remains unknown, without replacing an absent offset or limit with zero',()=>{
  for(const k of ['dx','dy','width','height','diameter','minEdge','minGap']) {
    const p=single();p.landing[0][k]=null;
    const r=first(p);assert.equal(r.status,'unknown',k);assert.deepEqual(r.codes,['LAND_RULE_INCOMPLETE']);
    if(k!=='minEdge'&&k!=='minGap')assert.equal(r.edge,null);
    assert.equal(r.margin,k==='minGap'?7:null);
    if(k==='dx')assert.equal(r.cx,null);
    if(k==='dy')assert.equal(r.cy,null);
  }
  for(const k of ['packageWidth','packageHeight','dieWidth','dieHeight']) {
    const p=single();p.asic[k]=null;const r=first(p);
    assert.equal(r.status,'unknown');assert.deepEqual(r.codes,['LAND_BOUNDS_UNKNOWN']);
    assert.equal(r.edge,10);assert.equal(r.margin,7);
  }
});
test('a known violation on one axis is retained when the other axis cannot be evaluated',()=>{
  const p=single();Object.assign(p.landing[0],{height:null,dx:19});
  const r=first(p);
  assert.equal(r.edge,null);assert.equal(r.margin,null);
  assert.equal(r.left,-4);assert.equal(r.right,34);assert.equal(r.bottom,null);assert.equal(r.top,null);
  assert.deepEqual(r.codes,['LAND_RULE_INCOMPLETE','LAND_BALL_OUTSIDE']);assert.equal(r.status,'error');
  Object.assign(p.landing[0],{diameter:null,dx:21});
  assert.deepEqual(first(p).codes,['LAND_RULE_INCOMPLETE','LAND_CENTER_OUTSIDE']);
  Object.assign(p.landing[0],{dx:0,dy:51});
  assert.deepEqual(first(p).codes,['LAND_RULE_INCOMPLETE','LAND_REGION_PACKAGE']);
  p.landing[0].dy=-100;
  assert.deepEqual(first(p).codes,['LAND_RULE_INCOMPLETE','LAND_REGION_DIE']);
});
test('a missing landing point never inherits an origin and cannot reduce other pairs’ clearance',()=>{
  const p=single([-10,0,10]);p.asic.leads[1].y=null;
  const g=inspectBonds(p);assert.deepEqual(codes(g),['LAND_ENDPOINT']);
  const [a,b,c]=g.landing.rows;assert.deepEqual([a.gap,b.gap,c.gap],[10,null,10]);
  assert.deepEqual([b.x,b.y,b.cx,b.cy,b.edge,b.margin,b.status],[0,null,0,null,null,null,'unknown']);
  assert.equal(a.status,'ok');assert.equal(c.status,'ok');assert.equal(g.summary.complete,2);
});
test('an orphan rule is diagnosed without claiming an unused physical pin',()=>{
  const p=single();p.pins.push({pin:'2',pad:'P2'});p.landing.push(rule('2'),rule('3'));
  const r=inspectBonds(p);assert.deepEqual(codes(r),['LAND_RULE_ORPHAN']);
  assert.deepEqual(r.issues.find(i=>i.code==='LAND_RULE_ORPHAN').pins,['3']);
  assert.equal(r.landing.summary.total,1);assert.equal(r.landing.summary.ok,1);
});
test('multi-wire areas use their own nominal lead and never the body or wire offset as area origin',()=>{
  const p=many(),d=p.landing.find(r=>r.pin==='4');
  d.dy=6;const intended=structuredClone(p);const g=inspectBonds(p);
  const a=g.landing.rows.find(r=>r.wire==='B04A'),b=g.landing.rows.find(r=>r.wire==='B04B');
  assert.deepEqual([a.cx,b.cx,a.cy,b.cy],[-1650,-1650,212.25,212.25]);
  assert.deepEqual([a.y,b.y,a.edge,b.edge,a.margin,b.margin],[229.25,183.25,18,6,10,-2]);
  assert.deepEqual([a.nearest,b.nearest,a.gap,b.gap,a.gapRule,b.gapMargin],['B04B','B04A',26,26,26,0]);
  assert.equal(a.status,'ok');assert.equal(b.status,'error');assert.equal(g.landing.summary.minMargin,-2);
  assert.deepEqual(codes(g),['LAND_EDGE']);assert.deepEqual(g.issues.find(i=>i.code==='LAND_EDGE').wires,['B04B']);
  assert.equal(g.summary.complete,30);assert.equal(g.summary.crossings,1);assert.deepEqual(p,intended);
});
test('a fanout wire uses the target rule, even when both wires share a PAD and logical owner',()=>{
  const p=many('fanout32');const q=p.landing.find(r=>r.pin==='15');Object.assign(q,{width:32,diameter:28,minEdge:4});
  const r=inspectBonds(p);assert.deepEqual(codes(r),['LAND_EDGE']);
  const i=r.issues.find(i=>i.code==='LAND_EDGE');
  assert.deepEqual(i.wires,['B13A']);assert.deepEqual(i.ports,['VSS1']);assert.deepEqual(i.pads,['PAD_13']);
  const row=r.landing.rows.find(r=>r.wire==='B13A');
  assert.deepEqual([row.pin,row.cx,row.x,row.edge,row.margin,row.gap],['15',246.25,246.25,2,-2,39]);
});
test('suppressed duplicate wire projections retain the documented landing and report known overlap',()=>{
  const p=many();const b=p.oa.wires.find(r=>r.wire==='B04B');b.dy=23;
  const r=inspectBonds(p),g=r.landing;
  assert.equal(r.summary.complete,28);assert.equal(g.summary.errors,2);assert.equal(g.summary.minGap,-20);
  assert.deepEqual(codes(r),['LAND_OVERLAP']);
  assert.deepEqual(r.issues.find(i=>i.code==='LAND_OVERLAP').wires,['B04A','B04B']);
  assert.equal(g.rows.find(v=>v.wire==='B04B').y,229.25);
});
test('pair clearance uses Euclidean separation and both radii, independent of pin order',()=>{
  const p=single([0,9]);p.asic.leads[1].y+=12;
  Object.assign(p.landing[0],{diameter:8,minGap:3});Object.assign(p.landing[1],{diameter:12,minGap:5});
  for(let i=0;i<2;i++){
    const g=land(p);assert.equal(g.summary.minGap,5);assert.equal(g.summary.minGapMargin,0);
    assert.ok(g.rows.every(r=>r.gapRule===5&&r.status==='ok'));p.ports.reverse();
  }
  p.landing[1].minGap=6;const r=inspectBonds(p);assert.deepEqual(codes(r),['LAND_GAP']);
  assert.deepEqual(r.landing.rows.map(v=>v.gapMargin),[-1,-1]);assert.equal(r.landing.summary.errors,2);
});
test('unknown pair rule cannot hide a known overlap or violation of the other pin’s limit',()=>{
  for(const [dist,limit,code] of [[8,null,'LAND_OVERLAP'],[10,null,''],[10,0,''],[11,2,'LAND_GAP'],[12,2,'']]){
    const p=single([0,dist]);p.landing[0].minGap=null;p.landing[1].minGap=limit;
    const g=land(p);assert.equal(g.summary.minGap,dist-10);assert.equal(g.summary.minGapMargin,null);
    assert.ok(g.rows.every(r=>r.gapRule===null&&r.gapMargin===null));
    assert.equal(g.summary.errors,code?2:0);assert.equal(g.rows[0].status,code?'error':'unknown');
    if(code)assert.ok(g.rows.every(r=>r.codes.includes(code)));
  }
});
test('the nearest ball need not impose the strictest clearance and no group is hidden by a closer neighbor',()=>{
  const p=single([0,14,-20]);p.landing[2].minGap=12;
  const g=inspectBonds(p),r=g.landing.rows[0];assert.deepEqual(codes(g),['LAND_GAP']);
  assert.deepEqual([r.nearest,r.gap,r.gapRule,r.gapMargin],['2',4,2,2]);
  assert.deepEqual([r.worstNeighbor,r.worstGapMargin],['3',-2]);assert.equal(g.landing.summary.minGapMargin,-2);
  assert.deepEqual(g.landing.rows.map(x=>x.status),['error','ok','error']);
});
test('a neighbor with larger diameter can give the smallest edge gap despite a greater center distance',()=>{
  const p=single([0,18,-20]);p.landing[2].diameter=18;
  const r=first(p);assert.deepEqual([r.gap,r.nearest],[6,'3']);
});
test('two tangent footprints are legal at zero gap, while overlap exceeding the numerical tolerance is diagnosed',()=>{
  for(const [sep,code] of [[10,''],[10-1e-8,''],[10-1e-6,'LAND_OVERLAP']]){
    const p=single([0,sep]);p.landing.forEach(v=>v.minGap=0);
    assert.deepEqual(codes(inspectBonds(p)),code?[code]:[]);
  }
});
test('dense violations count each pair once, cap diagnostics and retain every affected row',()=>{
  const n=160,p=single(Array.from({length:n},(_,i)=>i-n/2));
  for(const [i,l] of p.asic.leads.entries())l.x=(i-n/2)/100;
  const g=inspectBonds(p),pairCount=n*(n-1)/2;
  const errors=g.issues.filter(x=>x.code==='LAND_OVERLAP');
  const bucket=g.issues.find(x=>x.originalCode==='LAND_OVERLAP');
  assert.equal(errors.length,96);assert.equal(bucket.count,pairCount-96);
  assert.equal(bucket.pins.length,n);assert.equal(bucket.ports.length,n);
  assert.equal(g.landing.summary.errors,n);assert.ok(g.landing.rows.every(r=>r.codes.length===1&&r.codes[0]==='LAND_OVERLAP'));
  assert.ok(g.issues.length<105);
});
