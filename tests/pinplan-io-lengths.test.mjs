import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compareProgrammedSites } from '../tools/pinplan/io-endpoints.mjs';
import { reviewAccessRoutes,compareAccessLengths,accessLengthRows } from '../tools/pinplan/io-rewire.mjs';
const read=n=>JSON.parse(readFileSync(new URL('../tools/pinplan/examples/mpw7-'+n+'.json',import.meta.url)));
const [d,sites,words,search]=['routes','sites','programmed','expanded'].map(read);
const plan=compareProgrammedSites(sites,words),audit=reviewAccessRoutes(d,sites,words,search);
const sum=(list,f)=>list.reduce((v,t)=>v+f(t),0);
for(const [i,t] of audit.results.entries())test('MPW7 attribution · '+t.id+' preserves both joins and the 30-net sum',()=>{
 const all=audit.lengths,raw=[...d.variants,...search.variants].find(r=>r.id===t.id);
 const alt=all.alternatives[i];
 assert.equal(all.units,'nm');assert.equal(alt.length,t.allLength);
 for(const key of ['gpio','port']){
  const rows=accessLengthRows(all,t.id,key);
  assert.equal(rows.length,30);assert.equal(new Set(rows.map(r=>r.toGPIO)).size,30);
  assert.equal(new Set(rows.map(r=>r.toPort)).size,30);
  assert.deepEqual(rows.filter(r=>r.locked).map(r=>r.gpio),[10,11,29,37]);
  assert.equal(sum(rows,r=>r.before),103474110);
  assert.equal(sum(rows,r=>r.after),raw.allLength);
  assert.equal(sum(rows,r=>r.delta),t.change);
  assert.equal(sum(rows,r=>r.estimateBefore),103207890);
  assert.equal(sum(rows,r=>r.estimatedDelta),alt.estimatedChange);
  assert.equal(sum(rows,r=>r.viasBefore),131);assert.equal(sum(rows,r=>r.viasAfter),131);
  const a=alt[key];assert.equal(a.longer+a.shorter+a.equal,30);
  assert.equal(a.longer,rows.filter(r=>r.delta>0).length);
  assert.equal(a.shorter,rows.filter(r=>r.delta<0).length);
  for(const r of rows){
   assert.equal(r.after-r.before,r.delta);
   assert.equal(r.estimateAfter-r.estimateBefore,r.estimatedDelta);
   if(key==='gpio')assert.equal(r.gpio,r.toGPIO);else assert.equal(r.port,r.toPort);
   const from=sites.rows.find(e=>e.gpio===r.gpio);
   assert.equal(r.before,sum(from.segments,([l,x1,y1,x2,y2])=>Math.abs(x1-x2)+Math.abs(y1-y2)));
   const net=raw.nets.find(q=>q.gpio===r.toGPIO);
   if(net){
    assert.equal(net.userPort,r.toPort);
    assert.equal(r.after,sum(net.segments,([l,x1,y1,x2,y2])=>Math.abs(x1-x2)+Math.abs(y1-y2)));
   }else{
    assert.equal(r.gpio,r.toGPIO);assert.equal(r.port,r.toPort);assert.equal(r.delta,0);assert.equal(r.estimatedDelta,0);
   }
  }
 }
});
test('MPW7 attribution · distinguish pad growth from logical-bit growth in both selected alternatives',()=>{
 for(const id of ['swap-1','strict-1']){
  const a=audit.lengths.alternatives.find(t=>t.id===id);
  assert.equal(a.change,-109480);assert.equal(a.estimatedChange,-276920);
  assert.deepEqual(a.gpio.changed.map(t=>[t.gpio,t.toPort,t.delta]),[[22,'inputs[3]',28980],[24,'inputs[1]',-138460]]);
  assert.deepEqual(a.port.changed.map(t=>[t.port,t.toGPIO,t.delta]),[['inputs[1]',24,-355310],['inputs[3]',22,245830]]);
  assert.equal(a.port.longer,1);assert.equal(a.port.shorter,1);assert.equal(a.port.equal,28);
 }
});
test('MPW7 attribution · changed estimates, switched locks and incomplete bindings fail closed',()=>{
 for(const mutate of [
  b=>b.entries.pop(),b=>b.entries[0].gpio=22,b=>b.entries[0].port=b.entries[1].port,
  b=>b.plans.minimal.candidate++,b=>b.plans.minimal.rows.find(z=>z.name==='inputs[1]').locked=true,
  b=>b.plans.minimal.rows[0].distance+=.01,b=>b.entries[4].routed=-1,b=>b.summary.viaCount--
 ]){
  const copy=structuredClone(plan);mutate(copy);assert.throws(()=>compareAccessLengths(copy,audit.results),/接入布线复核/);
 }
 for(const mutate of [
  r=>r[1].nets.pop(),r=>r[1].nets[0].viaCount++,r=>r[1].nets[0].length+=1,
  r=>r[0].allLength--,r=>r[2].nets[0].gpio=24,r=>r[3].nets[1].userPort='ready'
 ]){
  const copy=structuredClone(audit.results);mutate(copy);assert.throws(()=>compareAccessLengths(plan,copy),/接入布线复核/);
 }
 assert.throws(()=>accessLengthRows(audit.lengths,'strict-1','arbitrary'),/索引/);
 assert.throws(()=>accessLengthRows(audit.lengths,'wrong','gpio'),/索引/);
});
