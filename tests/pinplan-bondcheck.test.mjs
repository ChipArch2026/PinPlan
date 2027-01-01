import test from 'node:test';
import assert from 'node:assert/strict';
import {inspectBonds} from '../tools/pinplan/bondcheck.mjs';

// At every limit here: 90 µm pitch, 60 µm clearance, 120 µm projected length.
function fixture() {
  return {
    name:'paper',
    ports:[{name:'tx',kind:'io',pin:'1'},{name:'rx',kind:'io',pin:'2'}],
    pins:[{pin:'1',pad:'PA',kind:'io'},{pin:'2',pad:'PB',kind:'io'}],
    asic:{
      dieWidth:200,dieHeight:200,packageWidth:500,packageHeight:500,
      inset:20,leadInset:50,minPitch:90,minGap:60,maxLength:120,maxAngle:0,isolation:null,
      cells:[{cell:'IO',width:30,depth:20,kind:'io'}],
      pads:[{pad:'PA',side:'N',x:-45,y:80,cell:'IO'},{pad:'PB',side:'N',x:45,y:80,cell:'IO'}],
      leads:[{pin:'1',x:-45,y:200},{pin:'2',x:45,y:200}]
    }
  };
}
function codes(p) { return inspectBonds(p).issues.map(i=>i.code); }
function issue(p,code,level='error') {
  const match=inspectBonds(p).issues.find(i=>i.code===code);
  assert.ok(match, code + ' missing from ' + codes(p).join(','));
  assert.equal(match.level,level);
  assert.ok(match.message);
  for (const k of ['pins','ports','pads']) assert.ok(Array.isArray(match[k]));
  return match;
}
function place(p,idx,x1,y1,x2,y2,side='N') {
  Object.assign(p.asic.pads[idx],{x:x1,y:y1,side});
  Object.assign(p.asic.leads[idx],{x:x2,y:y2});
}
test('legacy project stays outside the optional bonding checks',()=>{
  const p=fixture();delete p.asic;
  const r=inspectBonds(p);
  assert.deepEqual(r.issues,[]);assert.deepEqual(r.wires,[]);
  assert.equal(r.summary.longest,null);assert.equal(r.summary.maxAngle,null);
});
test('axis-aligned equality, zero angular tolerance, no implicit analog rule and no mutation',()=>{
  const p=fixture(), before=structuredClone(p);
  const r=inspectBonds(p);
  assert.deepEqual(p,before);
  assert.deepEqual(r.issues,[]);
  assert.deepEqual(r.summary,{total:2,complete:2,crossings:0,longest:120,maxAngle:0,omitted:0});
  assert.deepEqual(r.wires[0],{pin:'1',pad:'PA',ports:['tx'],x1:-45,y1:80,x2:-45,y2:200,length:120,angle:0,crossings:0});
});
test('missing limits and dimensions remain unresolved while intersections are still computed',()=>{
  const p=fixture();
  Object.assign(p.asic,{dieWidth:null,packageHeight:null,minPitch:null,minGap:null,maxLength:null,maxAngle:null});
  p.asic.leads.reverse();p.asic.leads[0].x=-45;p.asic.leads[1].x=45;
  issue(p,'BOND_RULES','unknown');assert.equal(inspectBonds(p).summary.crossings,1);
});
test('individual wires are indexed by occupied pin and aggregate all logical users',()=>{
  const p=fixture();
  p.ports.push({name:'second',kind:'io',pin:'1'});
  p.pins.push({pin:'3',pad:'PC'});p.asic.leads.push({pin:'3',x:0,y:205});
  const r=inspectBonds(p);
  assert.equal(r.wires.length,2);
  assert.deepEqual(r.wires[0].ports,['tx','second']);
  assert.deepEqual(r.issues,[]);
  p.ports=[];assert.equal(inspectBonds(p).summary.total,0);issue(p,'NO_BONDS','unknown');
});
test('absent physical binding, absent pad and absent lead each leave an incomplete row',()=>{
  const p=fixture();p.pins[0].pad='';
  issue(p,'PAD_BINDING','unknown');issue(p,'PAD_ORPHAN','unknown');
  p.pins[0].pad='PA';p.asic.pads.shift();p.asic.leads.pop();
  issue(p,'PAD_MISSING','unknown');issue(p,'LEAD_MISSING','unknown');
  const r=inspectBonds(p);assert.equal(r.summary.complete,0);assert.equal(r.summary.longest,null);
  assert.equal(r.wires[0].x1,null);assert.equal(r.wires[1].y2,null);
  assert.ok(r.wires.every(w=>w.angle===null&&w.length===null));
});
test('one unknown coordinate never falls back to zero or paired-pin coordinates',()=>{
  const p=fixture();p.asic.pads[0].x=null;p.asic.leads[1].y=null;
  issue(p,'PAD_POSITION','unknown');issue(p,'LEAD_POSITION','unknown');
  assert.equal(inspectBonds(p).summary.complete,0);
  p.asic.pads[0].x=0;
  assert.equal(inspectBonds(p).summary.complete,1);
});
test('unmapped lead endpoint and missing cell size or side remain explicit',()=>{
  const p=fixture();p.asic.leads.push({pin:'Z9',x:0,y:112});
  p.asic.cells[0].depth=null;p.asic.pads[0].side='';
  issue(p,'LEAD_ORPHAN','unknown');issue(p,'PAD_SIZE','unknown');issue(p,'PAD_SIDE','unknown');
  const w=inspectBonds(p).wires[0];
  assert.equal(w.length,120);assert.equal(w.angle,null);
});
test('die-to-package containment and landing positions are checked independently',()=>{
  const p=fixture();p.asic.packageWidth=196;
  p.asic.leads[1].x=99;p.asic.leads[0].y=100;
  issue(p,'DIE_BOUNDARY');issue(p,'LEAD_ON_DIE');issue(p,'LEAD_BOUNDARY');
  p.asic.packageWidth=500;p.asic.leads[0].y=100.1;p.asic.leads[1].x=250;
  assert.ok(!codes(p).some(c=>c.startsWith('LEAD_')));
});
test('N/S width runs along X, E/W width along Y and every side uses its outward normal',()=>{
  for (const [side,nx,ny] of [['N',0,1],['S',0,-1],['E',1,0],['W',-1,0]]) {
    const p=fixture();
    place(p,0,nx*90,ny*90,nx*210,ny*210,side);
    const r=inspectBonds(p);
    assert.equal(r.wires[0].angle,0);assert.ok(!codes(p).includes('PAD_BOUNDARY'));
    place(p,0,nx*90.001,ny*90.001,nx*210,ny*210,side);
    assert.equal(issue(p,'PAD_BOUNDARY').pads[0],'PA');
    place(p,0,nx*90,ny*90,-nx*210,-ny*210,side);
    assert.equal(inspectBonds(p).wires[0].angle,180);
    issue(p,'WIRE_INWARD');issue(p,'WIRE_ANGLE');
  }
});
test('projected length and angle respect exact 3-4-5 geometry and individual limits',()=>{
  const p=fixture();place(p,1,45,80,135,200);
  p.asic.maxLength=150;p.asic.maxAngle=Math.atan2(3,4)*180/Math.PI;
  const r=inspectBonds(p);assert.deepEqual(r.issues,[]);
  assert.equal(r.summary.longest,150);assert.ok(Math.abs(r.summary.maxAngle-36.86989764584402)<1e-10);
  p.asic.maxLength-=0.0001;issue(p,'WIRE_LENGTH');assert.ok(!codes(p).includes('WIRE_ANGLE'));
  p.asic.maxLength=150;p.asic.maxAngle-=0.0001;issue(p,'WIRE_ANGLE');assert.ok(!codes(p).includes('WIRE_LENGTH'));
});
test('a tangential trace is not outward, and a zero-length trace has no angle',()=>{
  const p=fixture();place(p,1,45,80,210,80);p.asic.maxAngle=90;
  issue(p,'WIRE_INWARD');assert.ok(!codes(p).includes('WIRE_ANGLE'));
  place(p,1,45,80,45,80);
  const r=inspectBonds(p);assert.equal(r.wires[1].angle,null);assert.equal(r.wires[1].length,0);
  issue(p,'WIRE_ZERO');
});
test('overlap, edge contact and required clearance have different meanings',()=>{
  const p=fixture();p.asic.minPitch=0;p.asic.minGap=0;
  p.asic.pads[1].x=-15;
  assert.ok(!codes(p).includes('PAD_OVERLAP'));assert.ok(!codes(p).includes('PAD_GAP'));
  p.asic.minGap=1;issue(p,'PAD_GAP');
  p.asic.pads[1].x=-16;issue(p,'PAD_OVERLAP');assert.ok(!codes(p).includes('PAD_GAP'));
});
test('diagonal rectangle clearance is Euclidean, not just an axis separation',()=>{
  const p=fixture();p.asic.minPitch=0;p.asic.minGap=5;
  place(p,0,0,0,0,200);place(p,1,33,24,33,200);
  assert.ok(!codes(p).includes('PAD_GAP'));
  p.asic.minGap=5.0001;issue(p,'PAD_GAP');
});
test('analog-to-clock isolation is a center distance, distinct from pitch and rectangle gap',()=>{
  const p=fixture();p.ports[0].kind='analog';p.ports[1].kind='clock';
  p.pins[0].kind='analog';p.pins[1].kind='clock';
  p.asic.cells[0].kind='clock';p.asic.cells.push({cell:'ANA',kind:'analog',width:30,depth:20});
  p.asic.pads[0].cell='ANA';issue(p,'BOND_RULES','unknown');
  p.asic.isolation=90;assert.deepEqual(codes(p),[]);
  p.asic.isolation+=0.1;assert.deepEqual(codes(p),['PAD_ISOLATION']);
  p.asic.minPitch+=0.1;issue(p,'PAD_PITCH');assert.ok(!codes(p).includes('PAD_GAP'));
});
test('true crossings return both endpoints and count once regardless of order',()=>{
  const p=fixture();p.asic.leads[0].x=45;p.asic.leads[1].x=-45;
  p.ports.reverse();
  const r=inspectBonds(p),cross=issue(p,'WIRE_CROSS');
  assert.equal(r.summary.crossings,1);assert.deepEqual(r.wires.map(w=>w.crossings),[1,1]);
  assert.deepEqual(cross.pins.sort(),['1','2']);assert.deepEqual(cross.pads.sort(),['PA','PB']);
  assert.deepEqual(cross.ports.sort(),['rx','tx']);
});
for (const [name,args,expected] of [
  ['shared endpoint',[0,200,40,245],1],
  ['endpoint on segment',[-20,180,0,180],1],
  ['collinear partial overlap',[0,150,0,240],1],
  ['disjoint collinear',[0,205,0,245],0],
  ['parallel close but separate',[0.00001,80,0.00001,200],0],
  ['line extensions cross outside bounding boxes',[-10,90,-5,170],0],
]) test('segment contact · '+name,()=>{
  const p=fixture();place(p,0,0,80,0,200);place(p,1,...args);
  assert.equal(inspectBonds(p).summary.crossings,expected);
});
function dense(count) {
  const p=fixture();p.pins=[];p.ports=[];
  Object.assign(p.asic,{pads:[],leads:[],minPitch:0,minGap:0,maxAngle:90,maxLength:1000});
  p.asic.cells[0].width=0.5;
  for (let i=0;i<count;i++) {
    const pin=String(i+1),pad='P'+pin,x=i-count/2;
    p.pins.push({pin,pad});p.ports.push({pin,name:'s'+i});
    p.asic.pads.push({pad,side:'N',cell:'IO',x,y:80});p.asic.leads.push({pin,x:-x,y:200});
  }
  return p;
}
test('many coincident crossings retain exact counts and bound diagnostic volume',()=>{
  const count=140,p=dense(count);
  const r=inspectBonds(p);
  assert.equal(r.summary.crossings,count*(count-1)/2);
  assert.ok(r.wires.every(w=>w.crossings===count-1));
  assert.equal(r.summary.omitted+r.issues.filter(i=>i.code==='WIRE_CROSS').length,r.summary.crossings);
  assert.ok(r.issues.length<150);
  const group=issue(p,'BOND_TRUNCATED');
  assert.equal(group.originalCode,'WIRE_CROSS');
  assert.equal(group.count,r.summary.omitted);
  for (const [ids,key] of [['pins','pin'],['pads','pad']]) {
    assert.deepEqual(new Set(group[ids]),new Set(p.pins.map(r=>r[key])));
  }
  assert.deepEqual(new Set(group.ports),new Set(p.ports.map(r=>r.name)));
});
test('truncated pad errors and missing lead records retain separate severity and only affected entities',()=>{
  const p=dense(120);
  p.asic.leads=[];
  p.asic.minPitch=400;
  // A distant spare row has neither spacing nor coverage issues.
  p.asic.dieWidth=1600;p.asic.packageWidth=2000;
  p.pins.push({pin:'121',pad:'spare'});
  p.asic.pads.push({pad:'spare',side:'N',cell:'IO',x:600,y:80});
  const r=inspectBonds(p);
  const groups=r.issues.filter(i=>i.code==='BOND_TRUNCATED');
  assert.equal(groups.length,2);
  assert.equal(groups.reduce((sum,g)=>sum+g.count,0),r.summary.omitted);
  const pitch=groups.find(g=>g.originalCode==='PAD_PITCH');
  assert.equal(pitch.level,'error');assert.equal(pitch.count,120*119/2-96);
  assert.equal(pitch.pads.length,120);assert.ok(!pitch.pads.includes('spare'));
  assert.equal(pitch.pins.length,120);assert.equal(pitch.ports.length,120);
  const leads=groups.find(g=>g.originalCode==='LEAD_MISSING');
  assert.equal(leads.level,'unknown');assert.equal(leads.count,24);
  assert.deepEqual(leads.pins,p.pins.slice(96,120).map(r=>r.pin));
  assert.deepEqual(leads.pads,p.pins.slice(96,120).map(r=>r.pad));
  assert.deepEqual(leads.ports,p.ports.slice(96).map(r=>r.name));
});
test('pin coverage includes every hidden crossing even when only a subset of wires intersect',()=>{
  const p=dense(102);
  place(p,0,-94,80,-94,200);
  const r=inspectBonds(p);
  const affected=new Set(r.issues.filter(i=>i.code==='WIRE_CROSS'||i.originalCode==='WIRE_CROSS').flatMap(i=>i.pins));
  for (const w of r.wires) assert.equal(affected.has(w.pin),w.crossings>0);
  assert.equal(affected.size,101);
  assert.ok(!affected.has('1'));
});
