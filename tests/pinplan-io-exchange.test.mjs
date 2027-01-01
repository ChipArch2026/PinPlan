import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {prepareExchange,exchangeFiles} from '../tools/pinplan/io-exchange.mjs';

const inputs=['routes','sites','programmed','expanded'].map(k=>JSON.parse(readFileSync(new URL('../tools/pinplan/examples/mpw7-'+k+'.json',import.meta.url))));
const model=await prepareExchange(...inputs);
const plan=(limitNm,basis='signal',evidence='estimate',holds=[])=>model.plan({limitNm,basis,evidence,holds});
test('MPW7 exchange · same signal and fixed GPIO use different baseline wires',()=>{
 const a=plan(79110),b=plan(0,'gpio');
 for(const t of [a,b]){
  assert.equal(t.approved,false);assert.equal(t.moved,2);assert.equal(t.route,'strict-1');
  assert.equal(t.originalNm,103207890);assert.equal(t.totalNm,102930970);
  assert.equal(t.wireOriginalNm,103474110);assert.equal(t.wireTotalNm,103364630);
  assert.deepEqual(t.fixed,[10,11,29,37]);assert.equal(t.wireWithinLimit,false);
  assert.equal(t.details.filter(r=>r.locked).length,4);assert.equal(new Set(t.targets).size,30);
 }
 assert.equal(a.maxRiseNm,79110);assert.equal(b.maxRiseNm,0);
 assert.equal(a.wireRiseNm,245830);assert.equal(b.wireRiseNm,28980);
 assert.equal(plan(79109).moved,0);
 const moved=t=>t.details.filter(r=>r.from!==r.to).map(r=>[r.from,r.to,r.port,r.baselinePort,r.baselineGPIO,r.wireDeltaNm]);
 assert.deepEqual(moved(a),[[22,24,'inputs[1]','inputs[1]',22,-355310],[24,22,'inputs[3]','inputs[3]',24,245830]]);
 assert.deepEqual(moved(b),[[22,24,'inputs[1]','inputs[3]',24,-138460],[24,22,'inputs[3]','inputs[1]',22,28980]]);
});
test('MPW7 exchange · strict-1 threshold inclusive and every pin lock honoured',()=>{
 const sets=[[],...Array.from({length:30},(_,i)=>[i+8]),[24,22],[8,9,10,11,15,16,19,23,34,35]];
 for(const [basis,minimum] of [['signal',245830],['gpio',28980]])for(const hold of sets)
  for(const n of [0,28979,28980,28981,79110,245829,245830,245831,1e9]){
   const t=plan(n,basis,'routed',hold),allow=n>=minimum&&!hold.some(k=>k===22||k===24);
   assert.equal(t.route,allow?'strict-1':'original');assert.equal(t.moved,allow?2:0);
   assert.equal(t.wireTotalNm,allow?103364630:103474110);
   assert.equal(t.wireWithinLimit,true);assert.equal(t.wireRiseNm,allow?minimum:0);
   assert.ok(t.details.every(r=>r.locked===([...t.fixed,...hold].includes(r.from))&&(!r.locked||r.from===r.to)));
  }
});
test('MPW7 exchange · alternate estimates never impersonate a routed variant',()=>{
 for(const [pin,g,limit] of [[22,21,403410],[24,22,247560]]){
  const row=plan(limit,'signal','estimate',[pin]);
  assert.equal(row.route,null);assert.equal(row.moved,2);assert.equal(row.maxRiseNm,limit);
  assert.equal(plan(limit-1,'signal','estimate',[pin]).moved,0);
  assert.ok(row.targets[g-8]!==g);assert.equal(row.targets[pin-8],pin);
  for(const k of ['wireTotalNm','wireRiseNm','wireWithinLimit'])assert.equal(row[k],null);
  assert.ok(row.details.every(r=>r.wireAfterNm===null&&r.wireDeltaNm===null));
 }
});
test('MPW7 exchange · versioned parameter round trip, separate manual and immutable locks, CSV baseline',()=>{
 const item=plan(79110,'signal','estimate',[29,19,8,11]),files=exchangeFiles(item);
 assert.deepEqual(item.holds,[8,19]);assert.equal(item.details[21].reason,'复位码不一致');
 assert.deepEqual(JSON.parse(files['mpw7-exchange.json']),item);
 const args=JSON.parse(files['mpw7-exchange-parameters.json']);
 assert.deepEqual(model.plan(args),item);
 const csv=files['mpw7-exchange.csv'].trim().split('\r\n');
 assert.equal(csv.length,31);assert.match(csv[0],/baselinePort,baselineGPIO/);
 assert.ok(csv.slice(1).every(s=>s.includes('"false"')&&s.split(',').length===csv[0].split(',').length));
 for(const bad of [{revision:'other'},{schema:'other'},{evidence:'wrong'},{basis:'new'},{skipLocks:true},{approved:true}])
  assert.throws(()=>model.plan({...args,...bad}));
 assert.throws(()=>model.plan(item));assert.throws(()=>exchangeFiles({...item,approved:true}));
});
test('MPW7 exchange · invalid numeric limits, lock shapes and IDs fail closed',()=>{
 for(const n of [-1,0.5,'100',Infinity,NaN,null,1e9+1])assert.throws(()=>plan(n));
 for(const h of [[7],[38],[8,8],[9.2],['22'],null,new Array(2),'22'])assert.throws(()=>plan(0,'gpio','estimate',h));
 for(const q of [null,{},[],{basis:'gpio',limitNm:0}])assert.throws(()=>model.plan(q));
});
test('MPW7 exchange · verify every snapshot and isolate source and output mutations',async()=>{
 for(let i=0;i<4;i++){
  const wrong=[...inputs];wrong[i]={...wrong[i],revision:'0'.repeat(40)};
  await assert.rejects(prepareExchange(...wrong),/内置归档/);
 }
 const snapshots=structuredClone(inputs),pending=prepareExchange(...snapshots);
 snapshots[1].rows.length=0;snapshots[0].revision='different';
 const independent=await pending,base=plan(79110),v=independent.plan(base.parameters);
 assert.deepEqual(v,base);
 v.fixed.length=0;v.limits.length=0;v.details[21].locked=false;v.targets.length=0;
 assert.deepEqual(independent.plan(base.parameters),base);
});
