import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, rmSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { reviewSupplyPaths,auditUpperSupply,reviewUpperSupply } from '../tools/pinplan/io-supply-paths.mjs';
const dir=fileURLToPath(new URL('../tools/pinplan/',import.meta.url));
const names=['domains','instances','core-paths','q-rails','upper-q'].map(t=>'examples/caravel-'+t+'.json');
const [layout,profiles,core,ring,record]=names.map(n=>JSON.parse(readFileSync(join(dir,n),'utf8')));
const base=reviewSupplyPaths(layout,profiles,core,ring);
const evaluate=t=>reviewUpperSupply(layout,base,t);
const mutate=f=>{const t=structuredClone(record);f(t);return t};

test('Caravel upper GDS · independent roots and actual external supply probes',async()=>{
 const report=await auditUpperSupply(layout,profiles,core,ring,record);
 assert.deepEqual(report,evaluate(record));
 assert.equal(report.status,'partial');assert.equal(report.approved,false);
 assert.equal(report.summary.electricalVerified,false);assert.equal(base.summary.qExternalVerified,false);
 assert.deepEqual([report.embedded.points,report.whole.points],[6566,6584]);
 assert.deepEqual([report.embedded.components,report.whole.components],[18,14]);
 assert.deepEqual([report.embedded.external,report.whole.external],[0,18]);
 assert.deepEqual(report.whole.rails.map(t=>[t.contacts,t.linked,t.ports.map(q=>q.name)]),[
  [38,'vddio',['vddio','vddio_2']],[38,'vssio',['vssio','vssio_2']]
 ]);
 assert.equal(report.summary.reachedPorts,4);assert.equal(report.summary.reached,76);
});
test('Caravel upper GDS · anonymous component numbers only matter inside one root',()=>{
 const t=mutate(u=>{
  for(const a of Object.values(u.embedded.groups))for(let i=0;i<a.length;i++)a[i]+=350;
  for(const r of u.embedded.observations)r.component+=350;
 });
 const geom=evaluate(t);
 assert.equal(geom.embedded.rails[0].component,351);assert.equal(geom.whole.rails[0].component,1);
});
test('Caravel upper GDS · all 170 probe coordinates independently bound to matching rows',()=>{
 for(const root of ['embedded','whole'])for(const [i] of record[root].observations.entries()){
  assert.throws(()=>evaluate(mutate(t=>t[root].observations[i].y++)),/整片供电复核/);
 }
});
test('Caravel upper GDS · missing contacts, cross-domain collision, stale roots and sources fail closed',async()=>{
 for(const change of [
  t=>t.whole.observations.pop(),t=>t.whole.observations[0].component=2,
  t=>t.whole.observations[1].terminal=t.whole.observations[0].terminal,
  t=>t.whole.observations.at(-1).component=1,t=>t.embedded.groups.vdda=[1],
  t=>t.embedded.groups.VDDIO_Q.push(2),t=>t.whole.groups.VSSIO_Q=[1],
  t=>t.whole.qToPrimary.VDDIO_Q=['vdda'],t=>t.whole.commonQ.push(1),t=>t.layers.pop(),
  t=>t.whole.root='chip_io',t=>t.embedded.probes++,t=>t.additional=0,t=>t.gdsSHA256='unknown'
 ]){
  assert.throws(()=>evaluate(mutate(change)),/整片供电复核/);
 }
 await assert.rejects(auditUpperSupply(layout,profiles,core,ring,mutate(t=>t.comment='unverified')),/取点归档/);
});
test('Caravel upper GDS · optional CLI joins a separate report, refuses wrong snapshot before output creation',t=>{
 const box=mkdtempSync(join(tmpdir(),'pinplan-upper-'));t.after(()=>rmSync(box,{recursive:true,force:true}));
 const call=(args,out)=>spawnSync(process.execPath,['io-cli.mjs',...args,'--out',out],{cwd:dir,encoding:'utf8'});
 const args=['--extraction','--profiles','--core-paths','--q-rails','--upper-q'].flatMap((f,i)=>[f,names[i]]);
 const target=join(box,'audit'),raw=name=>JSON.parse(readFileSync(join(target,name+'.json'),'utf8'));
 assert.equal(call(args,target).status,3);
 assert.deepEqual(raw('supply-audit'),base);
 assert.deepEqual(raw('upper-supply-audit'),evaluate(record));
 for(const [i,partial] of [args.slice(-2),[...args.slice(0,-1),names[2]]].entries()){
  const out=join(box,'bad'+i);assert.equal(call(partial,out).status,1);assert.equal(existsSync(out),false);
 }
});
