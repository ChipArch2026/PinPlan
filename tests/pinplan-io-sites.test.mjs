import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compareIOSites } from '../tools/pinplan/io-plan.mjs';
const dataset=()=>JSON.parse(readFileSync(new URL('../tools/pinplan/examples/caravel.json',import.meta.url)));
test('Caravel real positions agree with the independent exhaustive reference',()=>{
 const d=dataset(),original=structuredClone(d),r=compareIOSites(d);
 assert.deepEqual(d,original);
 assert.equal(r.total,38);assert.equal(r.locked,18);assert.equal(r.groups,4);assert.equal(r.targets,143);
 assert.equal(r.original,84609.575);assert.equal(r.candidate,r.original);assert.equal(r.changed,0);
 assert.ok(r.rows.every(p=>p.original===p.candidate));
});
test('Scrambling the movable sites exercises the same-group solver',()=>{
 const d=dataset();
 const group=new Map();
 for(const p of d.ports)if(!p.locked){
  if(!group.has(p.group))group.set(p.group,[]);
  group.get(p.group).push(p);
 }
 for(const rows of group.values()){
  const moved=rows.map(({x,y,ball})=>({x,y,ball})).reverse();
  rows.forEach((p,i)=>Object.assign(p,moved[i]));
 }
 const r=compareIOSites(d);
 assert.equal(r.original,133813.675);assert.equal(r.candidate,84609.575);assert.equal(r.changed,18);
 assert.ok(r.rows.every(p=>!p.locked||p.original===p.candidate));
 assert.equal(new Set(r.rows.map(p=>p.candidate)).size,38);
});
test('Fixed-site benchmark rejects duplicates, invalid grids and missing groups',()=>{
 for(const bad of [{ball:'D7'},{group:''},{x:0.0001},{targets:[]},{locked:0},{name:'gpio[0]'}]){
  const d=dataset();Object.assign(d.ports[1],bad);assert.throws(()=>compareIOSites(d));
 }
});
test('TT02 connected wrapper endpoints match enumeration with peak as secondary objective',()=>{
 const d=JSON.parse(readFileSync(new URL('../tools/pinplan/examples/tt02.json',import.meta.url)));
 const r=compareIOSites(d);
 assert.equal(r.total,75);assert.equal(r.locked,66);assert.equal(r.groups,3);
 assert.equal(r.original,234206.21);assert.equal(r.candidate,r.original);
 assert.equal(r.movablePeakBefore,5933.84);assert.equal(r.movablePeakAfter,5866.82);
 assert.deepEqual(r.rows.filter(t=>t.changed).map(t=>t.original).sort(),['io_in[15]','io_in[16]']);
 assert.equal(compareIOSites({...d,objective:'sum-changes'}).changed,0);
 assert.throws(()=>compareIOSites({...d,objective:'bogus'}));
});
