import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, rmSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { insideSupplyPolygon,reviewClampBridges,auditClampBridges,auditUpperSupply } from '../tools/pinplan/io-supply-paths.mjs';
const dir=fileURLToPath(new URL('../tools/pinplan/',import.meta.url));
const names=['domains','instances','core-paths','q-rails','upper-q','rail-bridges'].map(t=>'examples/caravel-'+t+'.json');
const [layout,profiles,core,ring,record,paths]=names.map(n=>JSON.parse(readFileSync(join(dir,n),'utf8')));
const upper=await auditUpperSupply(layout,profiles,core,ring,record);
const geometries=d=>reviewClampBridges(layout,ring,upper,d);
const mutate=f=>{const t=structuredClone(paths);f(t);return t};

test('Caravel clamp · strict containment checks notches, edge contacts and self-crossings',()=>{
 const notch=[[0,0],[100,0],[100,100],[64,100],[64,30],[48,30],[48,100],[0,100],[0,0]];
 assert.equal(insideSupplyPolygon(notch,[12,12,32,93]),true);
 assert.equal(insideSupplyPolygon(notch,[12,12,88,93]),false);
 assert.equal(insideSupplyPolygon(notch,[12,12,88,30]),false);
 assert.equal(insideSupplyPolygon(notch,[12,12,88,29]),true);
 assert.equal(insideSupplyPolygon(notch,[22,0,45,77]),false);
 assert.equal(insideSupplyPolygon(notch,[49,49,60,55]),false);
 assert.equal(insideSupplyPolygon(notch.slice(1),[12,12,32,93]),false);
 assert.equal(insideSupplyPolygon([[0,0],[70,0],[0,60],[70,65],[0,0]],[32,1,39,5]),false);
});
test('Caravel clamp · four macro placements and eight paths connect Q via M3 to its own rail',async()=>{
 const v=await auditClampBridges(layout,ring,upper,paths);
 assert.deepEqual(v,geometries(paths));assert.equal(v.approved,false);
 assert.deepEqual(v.summary,{instances:4,paths:8,matched:4,cuts:16});
 const primary=v.paths.filter(p=>p.referenceProbe).sort((a,b)=>a.index-b.index);
 assert.deepEqual(primary.map(p=>[p.index,p.side,p.tapPoint]),[
  [178,'right',[2857660,199022]],[246,'left',[199022,563445]],
  [586,'left',[199022,4361445]],[722,'left',[1679445,4988978]]
 ]);
 for(const p of v.paths){
  assert.equal(p.cuts.length,2);
  assert.equal(Math.min(p.qPoint[0],p.qPoint[1],layout.die[2]-p.qPoint[0],layout.die[3]-p.qPoint[1]),
    ring.rails.find(r=>r.terminal===p.terminal).inset);
 }
});
test('Caravel clamp · each local cut, footprint, terminal and macro transform is checked independently',()=>{
 for(const [i,t] of paths.paths.entries()){
  for(const change of [
   p=>p.shapes[2].box[1]++,p=>p.shapes[4].box[2]--,p=>p.shapes[3].polygon.pop(),
   p=>p.shapes[1].box[0]=p.shapes[2].box[0],p=>p.shapes[3].box[0]=-200000,
   p=>p.qPoint[0]++,p=>p.chip.mainPoint[1]++,p=>p.chip.tapPoint[1]++,p=>p.gate.quiet='vddio',
   p=>p.assignmentLine++,p=>p.origin[1]++,p=>p.shapes.pop()
  ])assert.throws(()=>geometries(mutate(d=>change(d.paths[i]))),/钳位单元复核/);
  assert.ok(['left','right'].includes(t.side));
 }
});
test('Caravel clamp · refusing unverifiable sources and ungrounded external claims',async()=>{
 for(const f of [d=>d.externalVerified=true,d=>d.paths.pop(),d=>d.paths[0]=d.paths[1],d=>d.frame='chip',d=>d.wrapperSHA256='unknown'])
  assert.throws(()=>geometries(mutate(f)),/钳位单元复核/);
 await assert.rejects(auditClampBridges(layout,ring,upper,mutate(d=>d.comment='other')),/同版主单元/);
});
test('Caravel clamp · CLI emits three separate scopes and rejects an unverified bridge file',t=>{
 const box=mkdtempSync(join(tmpdir(),'pinplan-clamp-'));t.after(()=>rmSync(box,{recursive:true,force:true}));
 const call=(args,out)=>spawnSync(process.execPath,['io-cli.mjs',...args,'--out',out],{cwd:dir,encoding:'utf8'});
 const args=['--extraction','--profiles','--core-paths','--q-rails','--upper-q','--rail-bridges'].flatMap((f,i)=>[f,names[i]]);
 const target=join(box,'audit'),raw=name=>JSON.parse(readFileSync(join(target,name+'.json'),'utf8'));
 assert.equal(call(args,target).status,3);assert.equal(raw('supply-audit').summary.qExternalVerified,false);
 assert.deepEqual(raw('upper-supply-audit'),upper);assert.deepEqual(raw('rail-bridge-audit'),geometries(paths));
 for(const [i,partial] of [[...args.slice(0,8),...args.slice(10)],[...args.slice(0,-1),names[4]]].entries()){
  const out=join(box,'bad'+i);assert.equal(call(partial,out).status,1);assert.equal(existsSync(out),false);
 }
});
