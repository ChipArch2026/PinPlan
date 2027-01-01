import { loopPair } from './loop-check.mjs';

// For one selected pair only. A segment with bounded endpoint heights sweeps
// the convex hull of its four extremal vertices. Every unit direction gives
// a valid separation certificate for this hull pair. Feasible tilted lines
// supply candidate directions and a simultaneous upper bound. Never infer
// safety from sampling alone or promote this to a full assembly check.
export function assemblyProof(geometry,wireA,wireB){
  const dz=geometry?.assembly?.rules?.loopZ;
  const paths=[wireA,wireB].map(w=>geometry?.loops?.rows.find(r=>r.wire===w)?.path);
  const base=loopPair(geometry,wireA,wireB);
  if(!base||!Number.isFinite(dz)||!Number.isFinite(base.gap)||!Number.isFinite(base.required)||
      paths.some(p=>!p||p.length<2))return null;
  const radius=base.distance-base.gap;
  const segments=path=>path.slice(1).map((_,i)=>{
    const at=sign=>path.slice(i,i+2).map(([x,y,z],j)=>
      [x,y,z+(i+j===0||i+j===path.length-1?0:sign*dz)]);
    const samples=dz?[at(-1),at(0),at(1)]:[at(0)];
    return {samples,hull:[...samples[0],...samples.at(-1)]};
  });
  const [a,b]=paths.map(segments);
  const local={spacing:{rows:geometry.spacing.rows.filter(r=>r.wire===wireA||r.wire===wireB)},loops:{rows:[{wire:wireA},{wire:wireB}]}};
  const dot=(p,q,n)=>(p[0]-q[0])*n[0]+(p[1]-q[1])*n[1]+(p[2]-q[2])*n[2];
  let lower=Infinity,upper=Infinity,witness=null;
  const bounds=[];
  for(const [i,s] of a.entries())for(const [j,t] of b.entries()){
    let support=0,feasible=Infinity;
    for(const x of s.samples)for(const y of t.samples){
      local.loops.rows[0].path=x;local.loops.rows[1].path=y;
      const pair=loopPair(local,wireA,wireB);
      if(pair.distance<feasible)feasible=pair.distance;
      if(pair.distance<upper){
        upper=pair.distance;
        witness={segmentA:i+1,segmentB:j+1,endsA:x,endsB:y,pointA:pair.pointA,pointB:pair.pointB};
      }
      const n=pair.pointB.map((v,k)=>v-pair.pointA[k]),norm=Math.hypot(...n);
      if(norm===0)continue;
      let separation=Infinity;
      for(const q of t.hull)for(const p of s.hull)separation=Math.min(separation,dot(q,p,n)/norm);
      support=Math.max(support,separation);
    }
    // Guard subtraction and division at large absolute coordinates.
    const scale=Math.max(1,...s.hull.flat().map(Math.abs),...t.hull.flat().map(Math.abs));
    const safe=Math.max(0,support-64*Number.EPSILON*scale);
    lower=Math.min(lower,safe);
    bounds.push({segmentA:i+1,segmentB:j+1,lower:safe-radius,upper:feasible-radius});
  }
  const low=lower-radius,high=upper-radius;
  const status=low>=base.required?'certified':high<base.required-1e-7?'witness':'unresolved';
  return {wireA,wireB,loopZ:dz,nominal:base.gap,required:base.required,lower:low,upper:high,
    status,witness,bounds,units:'µm',scope:'仅计各中间点的独立 Z 偏差，两端固定。分段投影下界和可达样本上界。'};
}
