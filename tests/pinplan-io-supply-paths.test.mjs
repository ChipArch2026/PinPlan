import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, rmSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { reviewSupplyPaths,auditSupplyPaths,qrPoint } from '../tools/pinplan/io-supply-paths.mjs';
import { reviewChipDomains } from '../tools/pinplan/io-chip-review.mjs';
const dir=fileURLToPath(new URL('../tools/pinplan/',import.meta.url));
const names=['domains','instances','core-paths','q-rails'].map(t=>'examples/caravel-'+t+'.json');
const [layout,profiles,core,ring]=names.map(n=>JSON.parse(readFileSync(join(dir,n),'utf8')));
const verify=(c=core,r=ring)=>reviewSupplyPaths(layout,profiles,c,r);
const edit=(c,f)=>{const copy=structuredClone(c);f(copy);return copy};
const badCore=f=>assert.throws(()=>verify(edit(core,f)),/供电路径复核/);
const badRing=f=>assert.throws(()=>verify(core,edit(ring,f)),/供电路径复核/);

test('Caravel supply · matched upper coverage stays separate from lower-layer reachability',async()=>{
 const original=reviewChipDomains(layout,profiles);
 const before=JSON.stringify([layout,profiles,core,ring]);
 const report=await auditSupplyPaths(layout,profiles,core,ring);
 assert.deepEqual(report.summary,{upperMatched:392,core:395,added:3,combined:395,primary:304,extra:76,rings:2,seams:1622,qExternalVerified:false});
 assert.equal(report.status,'partial');assert.equal(report.approved,false);
 assert.equal(JSON.stringify([layout,profiles,core,ring]),before);
 assert.deepEqual(original,reviewChipDomains(layout,profiles));
 assert.equal(original.summary.unprobed,76);assert.equal(original.summary.coreMatched,392);
 assert.deepEqual(report.paths.map(p=>[p.net,p.anchor[3],p.m1[1],p.m1[3]]),[
  ['vccd',1,4853300,4853780],['vssd',25,4850580,4851060],['vssd',25,4807060,4807540]
 ]);
 for(const p of report.paths){
  assert.equal(p.metal,7);assert.equal(p.cuts,6);assert.equal(p.boundaries.length,13);
  assert.notEqual(p.start[3],p.anchor[3]);assert.equal(p.anchor[3],p.external[3]);
 }
});
test('Caravel supply · all 18 cuts need metal on both sides and an in-window landing',()=>{
 for(const [i,p] of core.paths.entries()){
  for(const [j,v] of p.rects.entries()){
   badCore(c=>c.paths[i].rects.splice(j,1));
   if(v[1]!==44)continue;
   for(const side of [-1,1])badCore(c=>{
    const cut=c.paths[i].rects[j],metal=c.paths[i].rects[j+side];
    metal[2]=cut[2];
   });
  }
 }
});
test('Caravel supply · no duplicate labels, wrong layers or aliasing between nets',()=>{
 for(const f of [
  c=>c.paths[2]=c.paths[1],c=>c.paths[1].anchor[3]=1,c=>c.paths[0].external[2]++,
  c=>c.paths[1].anchor[1]-=55000,c=>c.paths[1].rects[3][0]++,c=>c.paths[0].rects[0][1]=44,
  c=>c.paths[2].rects[6][6]=c.paths[0].rects[6][6],c=>c.paths[2].net='vccd',
  c=>c.translation.reverse(),c=>c.window[0]++,c=>c.unit='µm',c=>c.revision='other'
 ])badCore(f);
});
test('Caravel supply · 76 GPIOs are matched by terminal, instance and orientation',()=>{
 const r=verify();
 assert.deepEqual(r.rails.map(t=>[t.contacts[0].x,t.contacts[0].y]),[[3454310,500635],[3448460,500635]]);
 for(const [i,t] of r.rails.entries()){
  assert.ok(t.closed&&!t.externalVerified);assert.equal(t.masters,17);assert.equal(t.seams,811);
  for(const [j,p] of t.contacts.entries()){
   const q=layout.instances[p.index],k=profiles.rows.find(v=>v.gpio===p.gpio);
   assert.equal(q.name,k.instance);assert.equal(k.rails[t.terminal],t.gateNet);
   badRing(g=>g.rails[i].probes[j].x++);
  }
 }
});
test('Caravel supply · breaks, corner mismatches, rail aliases and fake approvals are rejected',()=>{
 for(const f of [
  r=>r.rails.pop(),r=>r.order.pop(),r=>r.order.splice(10,2,r.order[11],r.order[10]),
  r=>r.order[1]=r.order[0],r=>r.rails[0].gateNet='vddio',r=>r.rails[1].defNet='gpio_pad/VDDIO_Q',
  r=>r.rails[0].probes[0].index=r.rails[0].probes[1].index,r=>r.rails[0].label[1]=0,
  r=>r.rails[0].masters.find(m=>m.master.includes('corner')).shapes[1][4]++,
  r=>r.rails[1].masters.find(m=>m.master===r.master).shapes.splice(1,1),
  r=>r.externalVerified=true,r=>r.scope='caravel',r=>r.layer=72,r=>r.stripWidth=1
 ])badRing(f);
 for(const [i,t] of ring.rails.entries())for(const [j] of t.masters.entries()){
  badRing(r=>r.rails[i].masters[j].shapes[0][2]++);
 }
});
test('Caravel supply · rigid transforms use the final DEF box, including rotated corners',()=>{
 const instance={x:7,y:14,width:340,height:130};
 for(const [orient,expected] of [['N',[12,37]],['S',[342,121]],['W',[324,19]],['E',[30,139]]])
  assert.deepEqual(qrPoint({...instance,orient},[5,23]),expected);
 assert.throws(()=>qrPoint({...instance,orient:'FS'},[0,0]),/朝向/);
});
test('Caravel supply · source matching rejects substituted files even with consistent geometry',async()=>{
 for(const i of [0,1,2,3]){
  const a=[layout,profiles,core,ring];a[i]={...a[i],extra:'wrong archive'};
  await assert.rejects(auditSupplyPaths(...a),/受检归档/);
 }
});
test('Caravel supply · CLI treats partial evidence as pending, refuses stale and incomplete inputs',async t=>{
 const box=mkdtempSync(join(tmpdir(),'pinplan-supply-'));t.after(()=>rmSync(box,{recursive:true,force:true}));
 const call=(args,out)=>spawnSync(process.execPath,['io-cli.mjs',...args,'--out',out],{cwd:dir,encoding:'utf8'});
 const args=['--extraction','--profiles','--core-paths','--q-rails'].flatMap((f,i)=>[f,names[i]]);
 const target=join(box,'audit'),path=join(target,'supply-audit.json');
 assert.equal(call(args,target).status,3);const raw=readFileSync(path,'utf8');
 assert.deepEqual(JSON.parse(raw),verify());assert.equal(call(args,target).status,1);assert.equal(readFileSync(path,'utf8'),raw);
 for(const [i,partial] of [args.slice(0,-2),args.slice(2),[...args.slice(0,-1),names[2]],[...args,'--name','other']].entries()){
  const out=join(box,'bad'+i);assert.equal(call(partial,out).status,1);assert.equal(existsSync(out),false);
 }
});
