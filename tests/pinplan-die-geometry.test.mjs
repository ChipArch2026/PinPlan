import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inspectBonds } from '../tools/pinplan/bondcheck.mjs';

const rule=wire=>({wire,dx:0,dy:0,diameter:8,minEdge:1,minGap:2});
const find=(rows,id)=>rows.find(r=>r.wire===id);
const dieCodes=g=>g.issues.filter(i=>i.code.startsWith('DIE_')).map(i=>i.code);
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-10,a+' ≠ '+b);
function example(name='landing32'){
  const p=JSON.parse(readFileSync(new URL('../tools/pinplan/examples/'+name+'.json',import.meta.url),'utf8'));
  p.die=p.oa.wires.map(({wire})=>({...rule(wire),diameter:16,minEdge:3,minGap:4}));
  return p;
}
function north(xs=[0]){
  const pins=xs.map((_,i)=>({pin:String(i+1),pad:'P'+(i+1)}));
  const wires=pins.map(({pin,pad})=>({wire:'B'+pin,pin,pad,window:'W1',dx:0,dy:0}));
  return {
    pins,ports:pins.map(({pin})=>({pin,name:'n'+pin,kind:'io'})),
    asic:{dieWidth:1000,dieHeight:200,packageWidth:1200,packageHeight:500,maxLength:500,maxAngle:85,minGap:0,minPitch:0,
      cells:[{cell:'IO',kind:'io',width:20,depth:30}],
      pads:pins.map(({pad},i)=>({pad,side:'N',x:xs[i],y:75,cell:'IO'})),
      leads:pins.map(({pin},i)=>({pin,x:xs[i],y:175}))},
    oa:{layout:true,originX:0,originY:0,masters:[{lib:'L',cell:'IO',ioCell:'IO'}],
      bindings:pins.map(({pad})=>({pad,instance:'X'+pad,side:'N'})),
      instances:pins.map(({pad},i)=>({name:'X'+pad,lib:'L',cell:'IO',orient:'R0',x1:xs[i]-10,x2:xs[i]+10,y1:60,y2:90})),
      openings:[{lib:'L',cell:'IO',window:'W1',width:20,height:30,dx:0,dy:0,layer:'M3',purpose:'drawing'}],
      wires},
    die:wires.map(w=>rule(w.wire)),
    landing:pins.map(({pin})=>({pin,dx:0,dy:0,width:20,height:30,diameter:8,minEdge:1,minGap:2}))
  };
}

test('absent die keeps legacy landing and wire output, zero offsets leave all old geometry intact',()=>{
  for(const name of ['landing32','region32']){
    const p=example(name),legacy=structuredClone(p);delete legacy.die;
    const before=inspectBonds(legacy),saved=structuredClone(p),g=inspectBonds(p);
    assert.ok(!('die' in before)&&!('dual' in before));
    const {die,dual,...rest}=g;
    assert.deepEqual(rest,before);assert.deepEqual(p,saved);
    assert.deepEqual(die.summary,{total:30,ok:30,errors:0,unknowns:0,minMargin:5,minGap:30,minGapMargin:26,
      pairs:435,measuredPairs:435,ruledPairs:435,unknownPairs:0});
    assert.equal(dual.summary.total,30);
    assert.deepEqual(dual.rows.map(r=>r.status),g.landing.rows.map(r=>r.status));
  }
});
test('global offsets follow all eight OA transforms without moving or rotating the original centres',()=>{
  const p=example();p.die.reverse();
  for(const d of p.die)Object.assign(d,{dx:2,dy:-3});
  const g=inspectBonds(p);assert.equal(new Set(g.wires.map(w=>w.window.orient)).size,8);
  assert.deepEqual(dieCodes(g),[]);
  for(const w of g.wires){
    const r=find(g.die.rows,w.wire),v=w.window;
    assert.deepEqual([r.cx,r.cy,r.width,r.height,r.windowId],[v.x,v.y,v.width,v.height,v.windowId]);
    assert.deepEqual([w.x1,w.y1,r.x,r.y],[v.x+2,v.y-3,v.x+2,v.y-3]);
    assert.deepEqual([r.left,r.right,r.bottom,r.top],[v.width/2-6,v.width/2-10,v.height/2-11,v.height/2-5]);
    assert.deepEqual([r.usableWidth,r.usableHeight,r.fits],[v.width-22,v.height-22,true]);
  }
});
test('length, angle and projection limits use actual die centres without affecting dual status',()=>{
  const p=north();Object.assign(p.asic,{maxLength:101,maxAngle:1});
  Object.assign(p.die[0],{dx:4,dy:-3});
  const g=inspectBonds(p),w=g.wires[0];
  assert.deepEqual([w.x1,w.y1,w.x2,w.y2],[4,72,0,175]);
  close(w.length,Math.hypot(4,103));close(w.angle,Math.atan2(4,103)*180/Math.PI);
  assert.deepEqual(g.issues.map(i=>i.code),['WIRE_LENGTH','WIRE_ANGLE']);
  assert.deepEqual(g.dual.summary,{total:1,ok:1,errors:0,unknowns:0,minMargin:1});
  assert.equal(g.dual.rows[0].limiting,'dieEdge');
});
test('crossing and contact tests follow the shifted sources and disappear with unknown offsets',()=>{
  const p=north([0,24]);assert.equal(inspectBonds(p).summary.crossings,0);
  for(const dx of [24,28]){
    p.die[0].dx=dx;
    const g=inspectBonds(p);assert.equal(g.summary.crossings,1);
    assert.deepEqual(g.wires.map(w=>w.crossings),[1,1]);
    assert.deepEqual(g.issues.find(i=>i.code==='WIRE_CROSS').wires.sort(),['B1','B2']);
  }
  p.die[0].dy=null;const g=inspectBonds(p);
  assert.equal(g.summary.crossings,0);assert.equal(g.summary.complete,1);
  assert.deepEqual([g.wires[0].x1,g.wires[0].y1,g.wires[0].length,g.wires[0].angle],[null,null,null,null]);
  assert.deepEqual([g.die.rows[0].x,g.die.rows[0].y,g.die.rows[0].edge],[28,null,null]);
  assert.deepEqual(dieCodes(g),['DIE_RULE_INCOMPLETE','DIE_CENTER_OUTSIDE']);
});
test('empty die table and orphan rules never provide implicit centred balls',()=>{
  const p=north([0,24]);p.die=[];
  const g=inspectBonds(p);assert.equal(g.summary.complete,0);
  assert.deepEqual(dieCodes(g),['DIE_RULE_MISSING','DIE_RULE_MISSING']);
  assert.deepEqual(g.die.summary,{total:2,ok:0,errors:0,unknowns:2,minMargin:null,minGap:null,minGapMargin:null,
    pairs:1,measuredPairs:0,ruledPairs:0,unknownPairs:1});
  assert.deepEqual(g.dual.summary,{total:2,ok:0,errors:0,unknowns:2,minMargin:5});
  assert.ok(g.dual.rows.every(r=>r.limiting==='landEdge'));
  p.die=[rule('b1'),rule('B2')];const h=inspectBonds(p);
  assert.deepEqual(h.issues.map(i=>[i.code,i.wires]),[['DIE_RULE_ORPHAN',['b1']],['DIE_RULE_MISSING',['B1']]]);
  assert.equal(h.die.summary.total,2);assert.equal(h.summary.complete,1);
});
test('incomplete die rules preserve only independently known coordinates, margins and pair data',()=>{
  for(const field of ['dx','dy','diameter','minEdge','minGap']){
    const p=north([0,24]);p.die[0][field]=null;
    const g=inspectBonds(p),r=g.die.rows[0],position=['dx','dy'].includes(field);
    assert.equal(r.status,'unknown',field);assert.deepEqual(r.codes,['DIE_RULE_INCOMPLETE']);
    assert.equal(g.summary.complete,position?1:2);
    assert.deepEqual([r.x,r.y],[field==='dx'?null:0,field==='dy'?null:75]);
    assert.equal(r.fits,['diameter','minEdge'].includes(field)?null:true);
    assert.equal(r.margin,field==='minGap'?5:null);
    assert.equal(r.gap,position||field==='diameter'?null:16);
    assert.equal(g.die.summary.ruledPairs,field==='minEdge'?1:0);
    assert.equal(g.dual.rows[0].status,'unknown');
  }
  const p=north();p.asic.dieHeight=null;
  assert.deepEqual(dieCodes(inspectBonds(p)),['DIE_BOUNDS_UNKNOWN']);
});
test('duplicate occupancy, missing windows and invalid OA mappings cannot resurrect a projected start',()=>{
  const p=example();find(p.oa.wires,'B04B').window='W1';
  const g=inspectBonds(p);assert.equal(g.summary.complete,28);
  for(const id of ['B04A','B04B']){
    const w=find(g.wires,id),r=find(g.die.rows,id);
    assert.equal(w.code,'WIRE_WINDOW_REUSE');assert.ok(Number.isFinite(w.window.x));
    assert.deepEqual([w.x1,w.y1,r.x,r.y,r.edge,r.gap],[null,null,null,null,null,null]);
    assert.deepEqual(r.codes,['DIE_ENDPOINT']);assert.equal(find(g.dual.rows,id).dieStatus,'unknown');
  }
  for(const kind of ['missing','orient']){
    const q=north();
    if(kind==='missing')q.oa.wires[0].window='W2';else q.oa.instances[0].orient='?';
    const z=inspectBonds(q);assert.equal(z.summary.complete,0);assert.equal(z.die.rows[0].status,'unknown');
    assert.equal(z.die.rows[0].x,null);assert.equal(z.wires[0].window.code,kind==='missing'?'WINDOW_MISSING':'WINDOW_ORIENT');
  }
});
test('an invalid lead suppresses projection without erasing independently valid die measurements',()=>{
  const p=north();p.asic.leads[0].x=null;p.die[0].dx=2;
  const g=inspectBonds(p);
  assert.equal(g.summary.complete,0);assert.equal(g.wires[0].x1,2);
  assert.equal(g.die.rows[0].margin,3);assert.equal(g.die.rows[0].status,'ok');
  assert.equal(g.dual.rows[0].landStatus,'unknown');
});
test('feasibility and actual edge clearance distinguish an exact fit, impossible fit and a bad offset',()=>{
  for(const [diameter,dx,expected,width,fits,margin] of [
    [18,0,'',0,true,0],[18,1,'DIE_EDGE',0,true,-1],[20,0,'DIE_EDGE',0,false,-1],
    [22,0,'DIE_BALL_OUTSIDE',0,false,-2],[8,11,'DIE_CENTER_OUTSIDE',10,true,-6],
    [8,-7,'DIE_BALL_OUTSIDE',10,true,-2],[8,6,'DIE_EDGE',10,true,-1],[8,5,'',10,true,0]
  ]){
    const p=north();Object.assign(p.die[0],{diameter,dx});
    const g=inspectBonds(p),r=g.die.rows[0];
    assert.deepEqual(dieCodes(g),expected?[expected]:[]);
    assert.deepEqual([r.usableWidth,r.usableHeight,r.fits,r.margin],[width,28-diameter,fits,margin]);
    assert.equal(g.summary.complete,1);
  }
  const p=north();Object.assign(p.die[0],{diameter:20,dx:null});
  const g=inspectBonds(p);assert.deepEqual(dieCodes(g),['DIE_RULE_INCOMPLETE','DIE_NO_FIT']);
  assert.equal(g.die.rows[0].status,'error');assert.equal(g.die.rows[0].fits,false);
});
test('clearances use Euclidean ball edge distance, both diameters and the larger minimum rule',()=>{
  const p=north([0,24]);Object.assign(p.die[0],{diameter:6,minGap:12,dy:-5});
  Object.assign(p.die[1],{diameter:10,minGap:18,dy:5});
  const g=inspectBonds(p);assert.deepEqual(dieCodes(g),[]);
  for(const r of g.die.rows)assert.deepEqual([r.gap,r.gapRule,r.gapMargin],[18,18,0]);
  assert.equal(g.dual.rows[0].limiting,'dieGap');
  p.die[1].minGap=19;const h=inspectBonds(p);
  assert.deepEqual(h.issues.find(i=>i.code==='DIE_GAP').wires,['B1','B2']);
  assert.deepEqual(h.dual.rows.map(r=>r.margin),[-1,-1]);assert.equal(h.dual.summary.errors,2);
});
test('nearest gap and worst ruled neighbor differ, including across pads and arbitrary wire order',()=>{
  const p=north([0,24,-30]);p.die[2].minGap=23;
  for(let i=0;i<2;i++){
    const g=inspectBonds(p),r=find(g.die.rows,'B1'),dual=find(g.dual.rows,'B1');
    assert.deepEqual([r.nearest,r.gap,r.gapMargin,r.worstNeighbor,r.worstGapMargin],['B2',16,14,'B3',-1]);
    assert.deepEqual([dual.dieGapMargin,dual.limiting,dual.margin],[-1,'dieGap',-1]);
    assert.equal(g.die.summary.minGapMargin,-1);
    p.oa.wires.reverse();
  }
});
test('known overlap and one-sided gap violations survive incomplete pair rules without inferred margins',()=>{
  const p=north([0,24]);p.die[0].minGap=null;
  for(const [dx,limit,code] of [[17,null,'DIE_OVERLAP'],[16,0,''],[16+1e-8,0,''],[16+1e-6,0,'DIE_OVERLAP'],[0,17,'DIE_GAP']]){
    p.die[0].dx=dx;p.die[1].minGap=limit;
    const g=inspectBonds(p);assert.deepEqual(dieCodes(g).filter(c=>['DIE_GAP','DIE_OVERLAP'].includes(c)),code?[code]:[]);
    assert.equal(g.die.summary.measuredPairs,1);assert.equal(g.die.summary.unknownPairs,1);
    assert.ok(g.die.rows.every(r=>r.gapRule===null&&r.worstGapMargin===null));
    if(code)assert.ok(g.die.rows.every(r=>r.codes.includes(code)&&r.status==='error'));
  }
});
test('dual status gives errors priority and reports the smallest known edge or gap on either end',()=>{
  const p=example();find(p.die,'B04B').dx=null;
  const g=inspectBonds(p),b=find(g.dual.rows,'B04B');
  assert.deepEqual([b.dieStatus,b.landStatus,b.status,b.limiting,b.margin],['unknown','error','error','landEdge',-5]);
  assert.equal(g.dual.summary.minMargin,-5);
  const q=north([0,24]);q.landing[1].minGap=17;q.die[0].minGap=null;
  const h=inspectBonds(q);assert.deepEqual(h.dual.rows.map(r=>r.limiting),['landGap','landGap']);
  assert.equal(h.dual.summary.errors,2);assert.equal(h.dual.rows[0].landGapMargin,-1);
  q.die=[];q.landing=[];const z=inspectBonds(q);
  assert.equal(z.dual.summary.minMargin,null);assert.ok(z.dual.rows.every(r=>r.status==='unknown'&&r.limiting===''&&r.margin===null));
});
test('dense violations aggregate pair diagnostics while retaining all affected wires',()=>{
  const n=16,p=north(Array.from({length:n},(_,i)=>24*i));
  p.die.forEach((d,i)=>d.dx=-24*i);
  const g=inspectBonds(p),detail=g.issues.filter(i=>i.code==='DIE_OVERLAP');
  const bucket=g.issues.find(i=>i.originalCode==='DIE_OVERLAP');
  assert.equal(detail.length,96);assert.equal(bucket.count,n*(n-1)/2-96);
  assert.equal(new Set([...detail,bucket].flatMap(i=>i.wires)).size,n);
  assert.equal(g.die.summary.errors,n);assert.equal(g.dual.summary.errors,n);
  assert.ok(g.die.rows.every(r=>r.codes.includes('DIE_OVERLAP')));
});
test('raw geometry rejects unsupported die combinations and repeated rule ids',()=>{
  for(const key of ['landing','asic','openings','wires']){
    const p=north();delete (key in p?p:p.oa)[key];assert.throws(()=>inspectBonds(p),/裸片落点/);
  }
  const p=north();p.die.push(rule('B1'));assert.throws(()=>inspectBonds(p),/重复线号 B1/);
});
