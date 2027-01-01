import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { reviewProgrammed } from '../tools/pinplan/io-programmed.mjs';
const root=fileURLToPath(new URL('../tools/pinplan/',import.meta.url));
const file=join(root,'examples/mpw7-programmed.json');
const read=f=>JSON.parse(readFileSync(f,'utf8'));
const input=read(file),base=reviewProgrammed(input);
test('MPW7 · all gate words agree but one bit in 494 has different metal',()=>{
 assert.deepEqual(input,read(file));assert.equal(base.status,'conflict');assert.equal(base.approved,false);
 assert.equal(base.summary.matched,37);assert.equal(base.summary.gateMatches,38);assert.equal(base.summary.macroMatches,38);
 assert.equal(base.summary.bitMatches,493);assert.equal(base.summary.userOwned,7);
 assert.deepEqual(base.discrepancies,[{gpio:29,bit:3,expected:1,observed:0,x:51410,y:3231825,layer:67,datatype:44,width:170,height:170}]);
 assert.deepEqual(base.warnings,[]);
 const r=base.rows[29];assert.equal(r.userPort,'outputs[0]');assert.equal(r.layout,'1800');assert.equal(r.rtl,'1808');
 assert.equal(r.layoutDirection,'bidirectional');assert.equal(r.resetDirection,'output');assert.deepEqual(r.bitDifferences,[3]);
 assert.equal(base.rows[10].userDirection,'output');assert.equal(base.rows[10].resetDirection,'input');
});
test('MPW7 · recompute from contacts regardless of row ordering or summary flags',()=>{
 const d=structuredClone(input);d.rows.reverse();for(const c of Object.values(d.cells))c.contacts.reverse();
 assert.deepEqual(reviewProgrammed(d),base);
 d.summary.bitMatches=494;d.discrepancies=[];d.cells['1808'].layout='1808';
 const r=d.rows.find(q=>q.gpio===29);r.layout='1808';r.bitDifferences=[];r.match=true;
 const a=reviewProgrammed(d);assert.equal(a.summary.matched,37);assert.deepEqual(a.discrepancies,base.discrepancies);
 assert.equal(a.warnings.length,4);assert.equal(a.approved,false);
});
test('MPW7 · mirror and rotate a full 170 nm contact before taking the lower corner',()=>{
 const d=structuredClone(input);d.cells['0403'].contacts[0][1]=0;
 const a=reviewProgrammed(d);assert.equal(a.summary.bitMatches,465);assert.equal(a.summary.matched,9);
 assert.equal(a.discrepancies.length,29);
 const [,v,x,y]=d.cells['0403'].contacts[0];assert.equal(v,0);
 for(const gpio of [2,15,37]){
  const r=d.rows[gpio],p=a.rows[gpio].bits[0],local=[p.x-r.configX,p.y-r.configY];
  assert.deepEqual(local,gpio===2?[-x-170,y]:gpio===15?[y,-x-170]:[x,y]);
 }
});
test('MPW7 · a corrected contact alone never provides signoff or proof of original silicon',()=>{
 const d=structuredClone(input);d.cells['1808'].contacts[3][1]=1;d.cells['1808'].layout='1808';
 const r=d.rows[29];r.layout='1808';r.match=true;r.bitDifferences=[];r.layoutDirection='output';
 d.discrepancies=[];Object.assign(d.summary,{bitMatches:494,differences:0,layoutMatches:38});
 const a=reviewProgrammed(d);assert.equal(a.status,'review');assert.equal(a.approved,false);assert.equal(a.summary.matched,38);
 assert.deepEqual(a.warnings,[]);
 r.gate='1800';r.gateMacro='1800';const b=reviewProgrammed(d);assert.equal(b.summary.gateMatches,37);
 assert.equal(b.summary.layoutMatches,38);assert.equal(b.status,'conflict');assert.equal(b.rows[29].bits[3].gate,0);
});
test('MPW7 · reject invalid coordinate conventions, contacts, rail mapping and duplicate identities',()=>{
 for(const bad of [
  q=>q.units='um',q=>q.frame='wrapper',q=>q.oasisOffset[0]=0.5,q=>q.revision='bad',q=>q.contactColumns.reverse(),
  q=>q.rows.pop(),q=>q.rows[2]=q.rows[0],q=>q.rows[18].area='area2',q=>q.rows[19].analogReturn='vssa1',
  q=>q.rows[7].configOrient='r180',q=>q.rows[0].gate='ffff',q=>q.rows[15].gateMacro=null,q=>q.rows[0].control=q.rows[1].control,
  q=>q.rows[37].userPort=q.rows[29].userPort,q=>q.rows[37].userOeb=true,q=>q.rows[29].mode='GPIO_MODE_USER_STD_INPUT_NOPULL',
  q=>q.cells['1808'].contacts[3][1]=2,q=>q.cells['1808'].contacts[3][0]=2,q=>q.cells['1808'].contacts[3][2]=null,
  q=>q.cells['1808'].contacts[3].splice(2,2,...q.cells['1808'].contacts[0].slice(2,4)),q=>delete q.cells['1808']
 ]){const d=structuredClone(input);bad(d);assert.throws(()=>reviewProgrammed(d),/复位配置复核/)}
});
test('MPW7 · CLI conflict code, new-directory restriction, and no mixing with planning inputs',t=>{
 const tmp=mkdtempSync(join(tmpdir(),'pinplan-mpw7-'));t.after(()=>rmSync(tmp,{recursive:true,force:true}));
 const invoke=args=>spawnSync(process.execPath,['io-cli.mjs',...args],{cwd:root,encoding:'utf8'});
 const out=join(tmp,'fresh'),args=['--programmed',file,'--out',out];
 assert.equal(invoke([...args,'--input',file]).status,1);assert.equal(existsSync(out),false);
 const a=invoke(args);assert.equal(a.status,2,a.stderr);assert.match(a.stdout,/493\/494/);
 assert.equal(invoke(args).status,1);assert.deepEqual(read(join(out,'programmed-audit.json')),base);
});
