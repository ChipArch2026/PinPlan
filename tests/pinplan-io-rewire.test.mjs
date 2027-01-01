import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, rmSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { reviewAccessRoutes, auditAccessEvidence } from '../tools/pinplan/io-rewire.mjs';
const root=fileURLToPath(new URL('../tools/pinplan/',import.meta.url));
const file=name=>join(root,'examples/mpw7-'+name+'.json');
const read=f=>JSON.parse(readFileSync(f,'utf8'));
const sites=read(file('sites')),words=read(file('programmed')),d=read(file('routes')),a=reviewAccessRoutes(d,sites,words);
const expanded=read(file('expanded'));
test('MPW7 expanded · verify all 529 choices and identify 27 basic passes that consume via separation', async()=>{
 const a=await auditAccessEvidence(d,sites,words,expanded);
 assert.deepEqual(expanded,read(file('expanded')));
 assert.deepEqual(a.search.summary,{total:529,strict150:81,eligible:54,overlap:347,rejectedMetal:101,rejectedVia:27,rejectedCross:0});
 assert.deepEqual(a.search.tracks,[193970,193970]);assert.equal(a.search.cells.length,529);
 const counts={};for(const q of a.search.cells)counts[q.status]=(counts[q.status]||0)+1;
 for(const [k,n] of Object.entries(counts))assert.equal(a.search.summary[k],n);
 const index=y=>a.search.grid.indexOf(y);
 const near=a.search.cells[index(188870)*23+index(188870)];
 assert.equal(near.status,'rejectedVia');assert.equal(near.clearance.V1,1890);
 const strict=a.results[5];assert.equal(strict.id,'strict-1');assert.ok(strict.passes&&strict.strict150);
 assert.equal(strict.allLength,103364630);assert.equal(strict.change,-109480);
 assert.deepEqual(strict.clearance,{M1:480,M2:260,V1:2610});assert.equal(strict.adjacent,315);
 assert.equal(strict.addedMetalArea+strict.removedMetalArea,73582400);assert.equal(strict.movedVias,4);
 assert.equal(a.approved,false);
});
test('MPW7 expanded · reject stale hash, hidden halo, shifted grid or invented winner',async()=>{
 const changed=structuredClone(d);changed.scope[0]='changed';
 await assert.rejects(auditAccessEvidence(changed,sites,words,expanded),/原始文件/);
 for(const bad of [
  q=>q.halo[0]++,q=>q.tracks[0]++,q=>q.revision='other',q=>q.layers[0].layer=75,
  q=>q.obstacles.push(q.obstacles[1]),q=>q.obstacles.splice(0,1),q=>q.limits.V1=170,
  q=>q.summary.eligible++,q=>q.crossClearance.M1_V1++,q=>q.originalClearance.M2++,
  q=>q.variants[0].tracks[0]=188870,q=>q.variants[0].coveredVias--,q=>q.variants[0].strict150=false
 ]){
  const alt=structuredClone(expanded);bad(alt);
  await assert.rejects(auditAccessEvidence(d,sites,words,alt),/接入布线复核/);
 }
});
test('MPW7 expanded · CLI report includes hashes checked before the first write',async t=>{
 const tmp=mkdtempSync(join(tmpdir(),'pinplan-grid-'));t.after(()=>rmSync(tmp,{recursive:true,force:true}));
 const call=args=>spawnSync(process.execPath,['io-cli.mjs',...args],{cwd:root,encoding:'utf8'});
 const out=join(tmp,'fresh'),args=['--programmed',file('programmed'),'--sites',file('sites'),'--routes',file('routes'),'--out',out];
 assert.equal(call([...args,'--search',file('routes')]).status,1);assert.equal(existsSync(out),false);
 const run=call([...args,'--search',file('expanded')]);assert.equal(run.status,2,run.stderr);
 const q=await auditAccessEvidence(d,sites,words,expanded);assert.deepEqual(read(join(out,'access-audit.json')),q);
});
test('MPW7 local routes · all four physical variants reduce the total but increase one net',()=>{
 assert.deepEqual(d,read(file('routes')));assert.deepEqual(sites,read(file('sites')));
 assert.equal(a.status,'conflict');assert.equal(a.approved,false);
 assert.equal(a.results[0].length,7244150);assert.equal(a.results[0].allLength,103474110);
 assert.equal(a.selected,'swap-1');assert.equal(a.results.length,5);
 for(const q of a.results){
  assert.deepEqual(q.clearance,{M1:140,M2:260,V1:2610});
  assert.equal(q.passes,true);assert.equal(q.strict150,false);assert.equal(q.viaCount,7);
  if(q.id==='original')continue;
  assert.equal(q.allLength,103364630);assert.equal(q.length,7134670);assert.equal(q.movedVias,2);
  assert.deepEqual(q.nets.map(x=>[x.gpio,x.userPort,x.change]),[[22,'inputs[3]',28980],[24,'inputs[1]',-138460]]);
 }
 assert.equal(a.results[1].addedMetalArea,391600);assert.equal(a.results[1].removedMetalArea,15718800);
 assert.equal(a.results[1].change,-109480);
});
test('MPW7 local routes · geometry comparison accepts equivalent rectangle decomposition and row order',()=>{
 const q=structuredClone(d);
 for(const v of q.variants){
  for(const net of v.nets){
   const t=net.local.shift(),[x,y,u,w]=t.box;
   net.local.push({layer:t.layer,box:[x,y,x+1,w]},{layer:t.layer,box:[x+1,y,u,w]});
   net.segments.reverse();net.vias.reverse();
  }
  v.nets.reverse();
 }
 q.variants.reverse();q.obstacles.reverse();
 assert.deepEqual(reviewAccessRoutes(q,sites,words),a);
});
test('MPW7 local routes · refuse tampered wire/via evidence or mismatched cuts, units or interfaces',()=>{
 for(const bad of [
  q=>q.name='other',q=>q.source='stale',q=>q.origin[0]++,q=>q.window[2]--,q=>q.units='um',q=>q.layers[0].datatype=44,
  q=>q.variants.pop(),q=>q.variants[1].allLength++,q=>q.variants[1].length--,q=>q.variants[1].movedVias--,
  q=>q.variants[2].nets[0].userPort='inputs[1]',q=>q.variants[3].nets[0].segments[0][1]++,
  q=>q.variants[4].nets[1].vias[1][2]++,q=>q.variants[0].nets[0].local.pop(),
  q=>q.variants[1].nets[0].local[0].box[3]++,q=>q.variants[1].nets[0].local.push(q.variants[1].nets[0].local[0]),
  q=>q.variants[2].nets[0].local.find(t=>t.layer==='V1').box[1]++,q=>q.variants[1].addedMetalArea++,
  q=>q.variants[4].strict150=true,q=>q.variants[2].connected--,q=>q.variants[3].distinct--,
  q=>q.variants[1].coveredSegments--,q=>q.variants[0].coveredVias--,q=>q.selected='swap-4',
  q=>q.obstacles.push({layer:'M1',box:[189590,191200,193130,191260]}),
  q=>q.obstacles.push({layer:'MC',box:[189590,191200,193130,191260]})
 ]){const q=structuredClone(d);bad(q);assert.throws(()=>reviewAccessRoutes(q,sites,words),/接入布线复核/)}
});
test('MPW7 local routes · archived test is isolated from user holds and never overwrites reports',t=>{
 const tmp=mkdtempSync(join(tmpdir(),'pinplan-wires-'));t.after(()=>rmSync(tmp,{recursive:true,force:true}));
 const call=args=>spawnSync(process.execPath,['io-cli.mjs',...args],{cwd:root,encoding:'utf8'});
 const out=join(tmp,'fresh'),args=['--programmed',file('programmed'),'--sites',file('sites'),'--routes',file('routes'),'--out',out];
 assert.equal(call([...args,'--hold','22']).status,1);assert.equal(existsSync(out),false);
 const run=call(args);assert.equal(run.status,2,run.stderr);assert.match(run.stdout,/7134.67/);
 assert.equal(call(args).status,1);assert.deepEqual(read(join(out,'access-audit.json')),a);
});
