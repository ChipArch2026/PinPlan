import test from 'node:test';
import assert from 'node:assert/strict';
import { inspectZones } from '../tools/pinplan/zones.mjs';
import { normalizePolicy } from '../tools/pinplan/policy.mjs';

const zone=(side,kind,from=null,to=null)=>({side,kind,from,to});
function project(data,zones=[]) {
  const p={name:'regions',ports:[],pins:[],asic:{pads:[]},policy:normalizePolicy({zones})};
  for (const [i,[side,kind,t]] of data.entries()) {
    const pin='P'+i, pad='PAD_'+i, vertical=side==='W'||side==='E';
    p.ports.push({name:'signal'+i,kind,pin});
    p.pins.push({pin,pad,kind});
    p.asic.pads.push({pad,side,x:vertical?910:t,y:vertical?t:-910});
  }
  return p;
}
function recheck(p,zones) {
  return inspectZones({...p,policy:normalizePolicy({zones})}).issues;
}
function missing(p,code) {
  const issues=inspectZones(p).issues;
  assert.equal(issues.length,1);
  assert.equal(issues[0].level,'unknown');
  assert.equal(issues[0].code,code);
  assert.equal(issues[0].zoneIndex,-1);
  assert.deepEqual(issues[0].ports,['signal0']);
  return issues[0];
}

test('absent policy is inert and legacy projects need no physical coordinates',()=>{
  const p=project([['S','io',0]]);
  delete p.policy;delete p.asic;
  const r=inspectZones(p);
  assert.deepEqual(r.rows.map(x=>x.side),['W','S','E','N']);
  assert.deepEqual(r.issues,[]);assert.deepEqual(r.suggested,[]);
  assert.ok(r.rows.every(x=>x.pins.length===0));
});
test('N/S use X, W/E use Y, interval endpoints are included and clocks are digital',()=>{
  const p=project([['N','io',-5],['S','analog',10],['W','clock',0],['E','io',5]],
    [zone('S','digital',5,10),zone('W','analog',0,0),zone('E','analog',0,5),zone('N','analog',-5,0)]);
  const r=inspectZones(p);
  assert.deepEqual(r.issues.map(i=>i.zoneIndex),[3,0,1,2]);
  assert.ok(r.issues.every(i=>i.level==='error'&&i.code==='ZONE_KIND'));
  assert.ok(r.issues[0].message.includes('X = -5'));
  assert.ok(r.issues[2].message.includes('Y = 0'));
  assert.deepEqual(r.issues[2].ports,['signal2']);assert.deepEqual(r.issues[2].pins,['P2']);
  assert.equal(r.rows[0].digital,1);
});
test('one-sided bounds, unsorted input, mixed and uncovered intervals remain distinct',()=>{
  const data=[-100,-20,-19.999,0,3,12.001,20,100].map(t=>['N','io',t]);
  const p=project(data,[zone('N','analog',20),zone('N','mixed',-8,8),zone('N','analog',null,-20)]);
  const before=structuredClone(p);
  const r=inspectZones(p);
  assert.deepEqual(p,before);
  assert.deepEqual(r.issues.map(i=>i.zoneIndex),[2,2,0,0]);
  assert.deepEqual(r.issues.map(i=>i.pins[0]),['P0','P1','P6','P7']);
  assert.deepEqual(r.suggested,[zone('N','digital')]);
});
test('no restrictions without a declared region, including explicit mixed regions',()=>{
  const p=project([['W','analog',-50],['W','clock',50]]);
  assert.deepEqual(inspectZones(p).issues,[]);
  assert.deepEqual(recheck(p,[zone('W','mixed')]),[]);
  assert.deepEqual(recheck(p,[zone('E','analog')]),[]);
  assert.deepEqual(recheck(p,[zone('W','analog',-50,-30),zone('W','digital',45,60)]),[]);
});
test('power and ground are counted but do not constrain, split or widen signal zones',()=>{
  const p=project([['W','io',0],['W','analog',100],['W','power',50],['W','ground',null],
    ['E','power',null],['E','ground',100]],[zone('W','analog',1,70),zone('E','digital')]);
  const r=inspectZones(p);
  assert.deepEqual(r.issues,[]);
  assert.deepEqual(r.suggested,[zone('W','digital',null,45),zone('W','analog',55)]);
  assert.deepEqual(r.rows.map(x=>[x.analog,x.digital,x.ground,x.power]),[[1,1,1,1],[0,0,0,0],[0,0,1,1],[0,0,0,0]]);
  assert.equal(r.rows[0].unplaced,0);
  assert.deepEqual(recheck(p,r.suggested),[]);
  p.pins[3].pad=p.pins[2].pad;
  assert.deepEqual(inspectZones(p).suggested,r.suggested);
});
test('unknown side, unmapped pad, missing package pin and unbound port stay pending when relevant',()=>{
  const p=project([['N','io',0]],[zone('N','analog')]);
  p.asic.pads[0].side='';missing(p,'ZONE_SIDE');
  p.asic.pads=[];missing(p,'ZONE_MAPPING');
  p.pins[0].pad='';missing(p,'ZONE_MAPPING');
  p.pins=[];missing(p,'ZONE_MAPPING');
  delete p.asic;missing(p,'ZONE_MAPPING');
  p.ports[0].pin='';assert.deepEqual(missing(p,'ZONE_MAPPING').pins,[]);
  assert.deepEqual(recheck(p,[zone('N','digital'),zone('S','mixed')]),[]);
  p.ports[0].kind='ground';assert.deepEqual(inspectZones(p).issues,[]);
});
test('missing along-edge coordinate does not become zero and only affected sides are withheld',()=>{
  const p=project([['W','analog',null],['W','io',30],['S','clock',0]],
    [zone('W','digital',-4,4)]);
  missing(p,'ZONE_POSITION');
  const r=inspectZones(p);
  assert.deepEqual(r.suggested,[zone('S','digital')]);
  assert.equal(r.rows[0].unplaced,1);
  assert.equal(r.rows[0].analog,1);
  assert.deepEqual(recheck(p,[zone('S','digital')]),[]);
  p.asic.pads[0].y=0;p.asic.pads[0].x=null;
  assert.equal(inspectZones(p).issues[0].code,'ZONE_KIND');
});
test('a same-position analog and digital pair does not generate an arbitrary boundary',()=>{
  const p=project([['W','io',12],['W','analog',12],['W','clock',80],['S','clock',12]]);
  const r=inspectZones(p);
  assert.deepEqual(r.suggested,[zone('S','digital')]);
  assert.match(r.rows[0].note,/重合/);
  assert.deepEqual(r.issues,[]);
  const actual=recheck(p,[zone('W','digital')]);
  assert.equal(actual.length,1);
  assert.deepEqual(actual[0].pins,['P1']);
});
test('multiple same-kind owners count once per pin and retain all source port names',()=>{
  const p=project([['N','io',0]],[zone('N','analog')]);
  p.ports.push({name:'alt',kind:'clock',pin:'P0'});
  const r=inspectZones(p);
  assert.equal(r.rows[3].digital,1);assert.deepEqual(r.rows[3].pins,['P0']);
  assert.deepEqual(r.issues[0].ports,['signal0','alt']);
  assert.equal(r.issues[0].level,'error');
  p.ports[1].kind='analog';missing(p,'ZONE_MAPPING');
  assert.equal(inspectZones(p).suggested.length,0);
});
test('several pins mapped to one pad have ambiguous placement, never a guessed split',()=>{
  const p=project([['E','io',0],['E','analog',30]],[zone('E','analog')]);
  p.pins[1].pad=p.pins[0].pad;
  missing(p,'ZONE_MAPPING');
  const r=inspectZones(p);
  assert.deepEqual(r.suggested,[]);
  assert.equal(r.rows[2].ambiguous,2);
});
test('sorted adjacent runs include all samples, exclude the transition middle and do not mutate inputs',()=>{
  const p=project([['N','analog',-120],['N','clock',-80],['N','analog',120],
    ['N','io',30],['N','io',50],['W','power',10],['S','ground',0],['S','analog',4]]);
  const old=structuredClone(p);
  const {suggested}=inspectZones(p);
  assert.deepEqual(suggested,[
    zone('S','analog'),zone('N','analog',null,-102),zone('N','digital',-98,81.5),zone('N','analog',88.5)
  ]);
  assert.deepEqual(p,old);assert.deepEqual(recheck(p,suggested),[]);
  assert.deepEqual(inspectZones({...p,ports:[...p.ports].reverse()}).suggested,suggested);
});
test('a submicron separation does not round overlapping closed interval endpoints',()=>{
  const p=project([['W','analog',0.001],['W','clock',0.00100001],['W','analog',0.00100002]]);
  const r=inspectZones(p);
  assert.equal(r.suggested.length,3);assert.deepEqual(recheck(p,r.suggested),[]);
  assert.ok(r.suggested[0].to<r.suggested[1].from);
  assert.ok(r.suggested[1].to<r.suggested[2].from);
});
test('4096 alternating pads yield at most one segment per physical signal site',()=>{
  const p=project(Array.from({length:4096},(_,i)=>['N',i%2?'analog':'io',i-2048]));
  const r=inspectZones(p);
  assert.equal(r.suggested.length,4096);assert.deepEqual(recheck(p,r.suggested),[]);
});
