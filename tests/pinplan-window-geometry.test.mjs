import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveWindows } from '../tools/pinplan/windows.mjs';
import { inspectBonds } from '../tools/pinplan/bondcheck.mjs';

function fixture() {
  // Two non-overlapping 32 x 38 µm bodies, exactly at the minimum pitch
  // and clearance. The second placement rotates the same opening by 180°.
  return {
    ports:[{name:'tx',kind:'io',pin:'1'},{name:'rx',kind:'io',pin:'2'}],
    pins:[{pin:'1',pad:'PA',kind:'io'},{pin:'2',pad:'PB',kind:'io'}],
    asic:{
      dieWidth:200,dieHeight:200,packageWidth:500,packageHeight:500,
      minPitch:40,minGap:8,maxLength:300,maxAngle:75,
      cells:[{cell:'IO',width:32,depth:38,kind:'io'}],
      pads:[{pad:'PA',side:'N',x:-30,y:80,cell:'IO'},{pad:'PB',side:'N',x:10,y:80,cell:'IO'}],
      leads:[{pin:'1',x:160,y:200},{pin:'2',x:175,y:200}]
    },
    oa:{
      originX:100,originY:100,layout:true,
      bindings:[{pad:'PA',instance:'A',side:'N'},{pad:'PB',instance:'B',side:'N'}],
      instances:[
        {name:'A',lib:'L',cell:'BASE',orient:'R0',x1:54,x2:86,y1:161,y2:199},
        {name:'B',lib:'L',cell:'BASE',orient:'R180',x1:94,x2:126,y1:161,y2:199}
      ],
      masters:[{lib:'L',cell:'BASE',ioCell:'IO',padTerm:'PAD'}],
      windows:[{lib:'L',cell:'BASE',dx:8,dy:-15,width:4,height:6,layer:'OPEN',purpose:'drawing'}]
    }
  };
}

for (const [orient,u,v,w,h] of [
  ['R0',4,-3,8,10], ['R90',3,4,10,8], ['R180',-4,3,8,10], ['R270',-3,-4,10,8],
  ['MX',4,3,8,10], ['MY',-4,-3,8,10], ['MXR90',-3,4,10,8], ['MYR90',3,-4,10,8]
]) {
  test('opening coordinates, handedness and rectangular size in '+orient,()=>{
    const p=fixture();
    Object.assign(p.oa.windows[0],{dx:4,dy:-3,width:8,height:10});
    Object.assign(p.oa,{originX:100.5,originY:-51.25});
    Object.assign(p.asic.pads[0],{x:-33,y:53,side:w===8?'N':'W'});
    p.oa.bindings[0].side=p.asic.pads[0].side;
    Object.assign(p.oa.instances[0],{orient},w===8 ?
      {x1:54.5,x2:86.5,y1:-20.25,y2:17.75} :
      {x1:51.5,x2:89.5,y1:-17.25,y2:14.75});
    const original=structuredClone(p);
    const r=resolveWindows(p).get('PA');
    assert.deepEqual(r,{
      pad:'PA',instance:'A',lib:'L',cell:'BASE',orient,layer:'OPEN',purpose:'drawing',
      dx:4,dy:-3,offsetX:u,offsetY:v,width:w,height:h,
      x:-33+u,y:53+v,actualX:-30+u,actualY:50+v,code:'',message:''
    });
    const wire=inspectBonds(p).wires[0];
    assert.deepEqual(wire.window,r);
    assert.deepEqual([wire.x1,wire.y1,wire.x2,wire.y2],[r.x,r.y,160,200]);
    assert.deepEqual(p,original);
  });
}

test('window endpoints change length, angle and crossing while body clearances stay fixed',()=>{
  const p=fixture(), before=structuredClone(p);
  const r=inspectBonds(p);
  assert.equal(r.summary.complete,2);
  assert.equal(r.summary.crossings,1);
  assert.deepEqual(r.issues.map(i=>i.code),['WIRE_CROSS']);
  const [a,b]=r.wires;
  assert.equal(a.length,Math.hypot(182,135));
  assert.equal(a.angle,Math.atan2(182,135)*180/Math.PI);
  assert.equal(b.length,Math.hypot(173,105));
  assert.equal(b.angle,Math.atan2(173,105)*180/Math.PI);
  assert.deepEqual(p,before);
  const legacy=structuredClone(p);
  delete legacy.oa.windows;
  assert.equal(resolveWindows(legacy).size,0);
  const center=inspectBonds(legacy);
  assert.equal(center.summary.crossings,0);
  assert.equal(center.wires[0].length,Math.hypot(190,120));
  assert.ok(!Object.hasOwn(center.wires[0],'window'));
  delete legacy.oa;
  assert.deepEqual(inspectBonds(legacy),center);
  p.asic.maxLength=225.5;
  p.asic.maxAngle=58;
  assert.deepEqual(inspectBonds(p).issues.map(i=>i.code).sort(),['WIRE_ANGLE','WIRE_CROSS','WIRE_LENGTH']);
});

test('strict empty table does not silently substitute cell centres',()=>{
  const p=fixture();
  p.oa.windows=[];
  const r=inspectBonds(p);
  assert.equal(r.summary.complete,0);
  assert.equal(r.summary.crossings,0);
  assert.equal(r.summary.longest,null);
  assert.equal(r.summary.maxAngle,null);
  assert.ok(r.wires.every(w=>w.window.code==='WINDOW_MISSING' && w.x1===null && w.y1===null && w.length===null));
  assert.deepEqual(r.issues.map(i=>[i.level,i.pins,i.ports]),[
    ['unknown',['1'],['tx']],['unknown',['2'],['rx']]
  ]);
});

test('same master name in another library does not qualify, one wire remains complete',()=>{
  const p=fixture();
  p.oa.instances[0].lib='OTHER';
  p.oa.masters.push({...p.oa.masters[0],lib:'OTHER'});
  const r=inspectBonds(p);
  assert.equal(r.summary.complete,1);
  assert.equal(r.summary.crossings,0);
  assert.equal(r.wires[0].window.code,'WINDOW_MISSING');
  assert.deepEqual([r.wires[1].x1,r.wires[1].y1],[2,95]);
});

test('missing, ambiguous or contradictory geometry always suspends that wire',()=>{
  for(const [code,mutate] of [
    ['BINDING',p=>p.oa.bindings.shift()],
    ['BINDING',p=>p.oa.bindings[1].instance='A'],
    ['INSTANCE',p=>p.oa.instances.shift()],
    ['INSTANCE',p=>p.oa.layout=false],
    ['MASTER',p=>p.oa.masters[0].ioCell='OTHER'],
    ['MASTER',p=>p.oa.masters.push({...p.oa.masters[0]})],
    ['SIDE',p=>p.oa.bindings[0].side='E'],
    ['ORIENT',p=>p.oa.instances[0].orient='R45'],
    ['EXTENT',p=>p.oa.instances[0].x1+=0.1],
    ['EXTENT',p=>p.asic.cells[0].depth=null],
    ['MISSING',p=>p.oa.windows.push({...p.oa.windows[0]})],
    ['DATA',p=>p.oa.windows[0].layer=''],
    ['DATA',p=>p.oa.windows[0].purpose=''],
    ['DATA',p=>p.oa.windows[0].width=0],
    ['DATA',p=>p.oa.windows[0].dy=NaN],
    ['POSITION',p=>p.asic.pads[0].x=null],
    ['ORIGIN',p=>p.oa.originY=null]
  ]) {
    const p=fixture();mutate(p);
    const r=inspectBonds(p), w=r.wires[0];
    assert.equal(w.window.code,'WINDOW_'+code);
    assert.ok(r.issues.some(i=>i.level==='unknown'&&i.code===w.window.code&&i.ports.includes('tx')));
    assert.deepEqual([w.x1,w.y1,w.angle,w.length],[null,null,null,null]);
  }
});

test('a window tangent to the body is legal, crossing the boundary by 1 nm is a conflict',()=>{
  const p=fixture();
  Object.assign(p.oa.windows[0],{dx:14,dy:-16});
  assert.equal(inspectBonds(p).summary.complete,2);
  p.oa.windows[0].dx+=0.001;
  const r=inspectBonds(p);
  assert.equal(r.summary.complete,0);
  assert.ok(r.issues.every(i=>i.code==='WINDOW_BOUNDARY'&&i.level==='error'));
  assert.equal(r.issues.length,2);
});

test('check both planned and observed opening rectangles against the die',()=>{
  for(const actual of [true,false]){
    const p=fixture();
    if(actual)p.oa.originY-=2.001;
    else p.asic.pads[1].y+=2.001;
    const r=inspectBonds(p);
    assert.equal(r.summary.complete,1);
    assert.equal(r.wires[1].x1,null);
    assert.ok(r.issues.some(i=>i.code==='WINDOW_DIE_BOUNDARY'&&i.level==='error'&&i.pads[0]==='PB'));
  }
});

test('zero centred openings remain explicit and free of negative zero',()=>{
  const p=fixture();
  Object.assign(p.oa.windows[0],{dx:0,dy:0});
  const r=inspectBonds(p);
  assert.equal(r.summary.complete,2);
  assert.equal(r.summary.crossings,0);
  assert.equal(r.wires[1].window.offsetX,0);
  assert.equal(r.wires[1].window.offsetY,0);
  assert.equal(r.wires[1].x1,10);
  assert.equal(r.wires[1].y1,80);
});
