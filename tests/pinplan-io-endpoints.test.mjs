import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, rmSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { compareProgrammedSites } from '../tools/pinplan/io-endpoints.mjs';
const root=fileURLToPath(new URL('../tools/pinplan/',import.meta.url));
const file=name=>join(root,'examples/mpw7-'+name+'.json');
const read=f=>JSON.parse(readFileSync(f,'utf8'));
const sites=read(file('sites')),words=read(file('programmed')),base=compareProgrammedSites(sites,words);
test('MPW7 endpoints · 30 original nets, all DEF segments and vias, three separate paths',()=>{
 assert.deepEqual(sites,read(file('sites')));assert.deepEqual(words,read(file('programmed')));
 const s=base.summary;
 assert.deepEqual([s.rows,s.inputs,s.outputs,s.connected,s.userConnected,s.padConnected],[30,20,10,30,30,30]);
 assert.deepEqual([s.segments,s.coveredSegments,s.viaCount,s.coveredVias,s.routeLength],[178,178,131,131,103474.11]);
 assert.equal(s.eligible,26);assert.equal(s.conflicts,1);assert.equal(s.unverified,0);
 assert.equal(base.status,'conflict');assert.equal(base.approved,false);
 assert.deepEqual(base.entries.filter(q=>q.reasons.length).map(q=>q.gpio),[10,11,29,37]);
 assert.match(base.entries.find(q=>q.gpio===29).reasons[0],/复位码/);
 assert.equal(Math.max(...base.entries.map(q=>q.routed)),5982.54);
 const b=sites.blocks.wrapper;
 for(const {wrapper:p} of sites.rows)assert.ok([b.x-p.x,b.y-p.y,p.x-b.x-b.width,p.y-b.y-b.height].includes(1200));
});
test('MPW7 endpoints · separate per-port, minimum swaps and peak estimates from DEF length',()=>{
 const {guarded,minimal,sum,peak}=base.plans;
 for(const p of [guarded,minimal,sum,peak]){
  assert.equal(p.original,103207.89);assert.equal(p.groups,7);assert.equal(p.locked,4);
  const bySite=new Map(p.rows.map(q=>[q.original,q]));
  assert.equal(new Set(p.rows.map(q=>q.candidate)).size,30);
  for(const q of p.rows){
   const next=bySite.get(q.candidate);assert.equal(next.group,q.group);
   if(q.locked)assert.equal(q.original,q.candidate);
  }
  assert.notEqual(p.rows.find(q=>q.original==='GPIO34').group,p.rows.find(q=>q.original==='GPIO35').group);
 }
 assert.equal(guarded.changed,0);assert.equal(guarded.larger,0);assert.equal(guarded.original,guarded.candidate);
 assert.equal(minimal.candidate,102930.97);assert.equal(minimal.maxIncrease,79.11);assert.equal(minimal.larger,1);
 assert.deepEqual(minimal.rows.filter(q=>q.changed).map(t=>t.candidate),['GPIO24','GPIO22']);
 assert.equal(minimal.peakAfter,5973.84);
 for(const p of [sum,peak]){
  assert.equal(p.candidate,minimal.candidate);assert.equal(p.peakAfter,5893.87);
  assert.equal(p.maxIncrease,973.36);assert.equal(p.changed,4);assert.equal(p.larger,2);
 }
});
test('MPW7 endpoints · added holds preserve binding, all-locked and reverse input order',()=>{
 const d=structuredClone(sites);d.rows.reverse();assert.deepEqual(compareProgrammedSites(d,words),base);
 for(const holds of [[22],[22,15],[22,23,24],sites.rows.map(q=>q.gpio)]){
  const result=compareProgrammedSites(d,words,holds);
  for(const p of Object.values(result.plans)){
   assert.ok(p.rows.filter(q=>holds.includes(+q.original.slice(4))).every(q=>q.locked&&!q.changed));
   if(holds.length===30)assert.equal(p.changed,0);
  }
  if(holds.length<=2)assert.equal(result.plans.minimal.candidate,103143.49);
  if(holds.length===3)assert.equal(result.plans.minimal.changed,0);
 }
 for(const holds of [null,[1],[22,22],['22'],[38],{}])assert.throws(()=>compareProgrammedSites(d,words,holds),/保留/);
});
test('MPW7 endpoints · missing evidence locks both sides of any proposed move',()=>{
 const d=structuredClone(sites);const q=d.rows.find(t=>t.gpio===22);q.padConnected=null;d.summary.padConnected--;
 const a=compareProgrammedSites(d,words);assert.equal(a.summary.unverified,1);assert.equal(a.summary.eligible,25);
 for(const p of Object.values(a.plans))assert.ok(p.rows.find(t=>t.original==='GPIO22').locked);
 q.coveredVias--;d.summary.coveredVias--;
 assert.equal(compareProgrammedSites(d,words).entries.find(t=>t.gpio===22).local,false);
});
test('MPW7 endpoints · reject shifted via or disconnected geometry even with matching totals',()=>{
 for(const bad of [
  d=>d.revision='0'.repeat(40),d=>d.units='um',d=>d.oasisOffset[0]++,d=>d.blocks.controller.orient='W',
  d=>d.rows.pop(),d=>d.rows[1]=d.rows[0],d=>d.rows[0].area='area2',d=>d.rows[0].controller.box[3]++,
  d=>d.rows[0].padSignal.pin='OUT',d=>d.rows[0].controlPad.pin='wrong',d=>d.rows[0].padNet='io_out[8]',
  d=>d.rows[0].routeLength++,d=>d.summary.coveredVias++,d=>d.rows[0].vias[0][1]+=100000,
  d=>{const s=d.rows[0].segments[0];s[1]+=300000;s[3]+=300000},d=>d.rows[0].segments[0][2]++,
  d=>d.rows[1].segments[0]=[...d.rows[0].segments[0]],d=>d.rows[1].vias[0]=[...d.rows[0].vias[0]]
 ]){
  const d=structuredClone(sites);bad(d);assert.throws(()=>compareProgrammedSites(d,words),/模块端点对照/);
 }
});
test('MPW7 endpoints · CLI profile and lock parsing, preserve project and existing output',t=>{
 const tmp=mkdtempSync(join(tmpdir(),'pinplan-sites-'));t.after(()=>rmSync(tmp,{recursive:true,force:true}));
 const call=args=>spawnSync(process.execPath,['io-cli.mjs',...args],{cwd:root,encoding:'utf8'});
 const out=join(tmp,'fresh'),args=['--programmed',file('programmed'),'--sites',file('sites'),'--out',out];
 for(const extra of [['--hold','22,22'],['--hold','1.5'],['--metal','abc']]){
  assert.equal(call([...args,...extra]).status,1);assert.equal(existsSync(out),false);
 }
 const result=call([...args,'--hold','22,15']);assert.equal(result.status,2,result.stderr);
 assert.equal(call(args).status,1);assert.deepEqual(read(join(out,'endpoint-comparison.json')),compareProgrammedSites(sites,words,[15,22]));
});
