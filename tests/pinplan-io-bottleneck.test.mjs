import test from 'node:test';
import assert from 'node:assert/strict';
import { compareIOSites } from '../tools/pinplan/io-plan.mjs';

// Enumerate small cross-group assignments, including exact ties and locked
// sites. Each distance is the total over a port's own actual target set.
function enumerate({ports,objective,guardIndividual}){
 const dist=(i,j)=>ports[i].targets.reduce((s,t)=>s+Math.abs(Math.round(t.x*1e3)-Math.round(ports[j].x*1e3))+Math.abs(Math.round(t.y*1e3)-Math.round(ports[j].y*1e3)),0);
 let winner=null;
 function go(i,used,total,peak,changes){
  if(i===ports.length){
   const key=objective==='sum-changes'?[total,changes]:objective==='peak-sum-changes'?[peak,total,changes]:[total,peak,changes];
   const better=!winner||key.some((v,i)=>v<winner.key[i]&&key.slice(0,i).every((n,j)=>n===winner.key[j]));
   if(better)winner={key,total,peak,changes};
   return;
  }
  for(let j=0;j<ports.length;j++){
   if(used&(1<<j)||ports[i].group!==ports[j].group||i!==j&&(ports[i].locked||ports[j].locked))continue;
   const value=dist(i,j);if(guardIndividual&&value>dist(i,i))continue;
   go(i+1,used|(1<<j),total+value,ports[i].locked?peak:Math.max(peak,value),changes+Number(i!==j));
  }
 }
 go(0,0,0,0,0);return winner;
}
test('fixed-site · integer distance, optional no-growth and bottleneck match independent enumeration',()=>{
 let seed=34182,distinct=0,restricted=0;
 const draw=k=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed%k};
 for(let trial=0;trial<80;trial++){
  const coord=()=>((draw(12)-5)*(trial%5?1:700000000))/1000;
  const ports=Array.from({length:6+trial%2},(_,i)=>({name:'node'+i,ball:'pin'+i,group:i<4?'A':'B',locked:draw(7)===0,
    x:coord(),y:coord(),targets:Array.from({length:draw(3)+1},(_,k)=>({name:'T'+k,x:coord(),y:coord()}))}));
  const unguarded={};
  for(const guardIndividual of [false,true])for(const objective of ['sum-changes','sum-peak-changes','peak-sum-changes']){
   const input={name:'small',ports,objective,guardIndividual},actual=compareIOSites(input),expected=enumerate(input);
   assert.equal(Math.round(actual.candidate*1000),expected.total);assert.equal(actual.changed,expected.changes);
   if(objective!=='sum-changes')assert.equal(Math.round(actual.movablePeakAfter*1000),expected.peak);
   if(guardIndividual){
    assert.ok(actual.rows.every(q=>q.distance<=q.originalDistance));
    restricted+=Number(actual.candidate!==unguarded[objective].candidate);
   }else unguarded[objective]=actual;
   assert.equal(new Set(actual.rows.map(q=>q.candidate)).size,ports.length);
  }
  distinct+=Number(unguarded['sum-peak-changes'].candidate<unguarded['peak-sum-changes'].candidate);
 }
 assert.ok(distinct>0);assert.ok(restricted>0);
});
test('fixed-site · singletons stay fixed even with no exchangeable rows',()=>{
 const p={name:'A',ball:'P',x:0,y:0,targets:[{name:'T',x:10,y:15}],group:'A',locked:true};
 const input={name:'one',ports:[p],guardIndividual:true,objective:'peak-sum-changes'};
 const a=compareIOSites(input);assert.equal(a.candidate,25);assert.equal(a.changed,0);assert.equal(a.movablePeakAfter,0);
 for(const guardIndividual of [0,null,'false'])assert.throws(()=>compareIOSites({...input,guardIndividual}),/guardIndividual/);
});
