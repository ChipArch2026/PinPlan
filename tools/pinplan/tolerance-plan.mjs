import { normalizeProject } from './inputs.mjs';
import { assessProject } from './checks.mjs';
import { fitDual } from './dual-plan.mjs';

// For a nonnegative clearance requirement a circular radial uncertainty
// envelope has precisely the same feasibility set as a larger fixed circle.
// Only copy offsets back. Recompute the actual margins (including saturation
// at zero centre distance) and all nominal projections on the real project.
export function fitTolerance(raw,wire){
 const p=normalizeProject(raw);
 if(!p.tolerances)throw Error('请先提供逐线公差表。');
 const initial=assessProject(p),g=initial.geometry,t=g.tolerance;
 const find=rows=>rows.find(r=>r.wire===wire),before=find(t.rows);
 if(!before)throw Error('请选择已有逐线表中的线号。');
 if(before.status!=='error')throw Error('该线没有可调整的最坏净距冲突。');
 if(g.summary.omitted||t.die.summary.unknownPairs||t.landing.summary.unknownPairs)
  throw Error('球间距尚未全部核对或检查项过多。请先补齐坐标、直径、净距与公差。');
 const size=r=>{
  if(![r.diameter,r.allowance].every(Number.isFinite))throw Error('请补齐 '+r.wire+' 的直径与公差。');
  const diameter=r.diameter+2*r.allowance;
  if(diameter>1e7)throw Error('公差包络超出自动调整的尺寸范围。');
  return diameter;
 };
 const dieMap=new Map(t.die.rows.map(r=>[r.wire,r]));
 // The enlarged surrogate has no placement uncertainty of its own.
 const {tolerances,projection,wireSpacing,...trial}=p;
 trial.die=p.die.map(r=>dieMap.has(r.wire)?{...r,diameter:size(dieMap.get(r.wire))}:r);
 trial.regions={...p.regions,balls:t.landing.rows.map(r=>({wire:r.wire,diameter:size(r)}))};
 const planned=fitDual(trial,wire);
 const offsets=(rows,adjusted)=>{
  const {dx,dy}=find(adjusted);
  return rows.map(r=>r.wire===wire?{...r,dx,dy}:r);
 };
 const project=normalizeProject({...p,die:offsets(p.die,planned.project.die),
  oa:{...p.oa,wires:offsets(p.oa.wires,planned.project.oa.wires)}});
 const review=assessProject(project),next=review.geometry,after=find(next.tolerance.rows);
 const signature=i=>JSON.stringify([i.level,i.code,i.originalCode,i.wires,i.pins,i.pads,i.ports,i.count]);
 const existing=new Set(initial.issues.map(signature));
 if(after.status!=='ok'||after.nominalStatus!=='ok'||next.summary.omitted||
    next.summary.complete!==next.summary.total||next.tolerance.die.summary.unknownPairs||
    next.tolerance.landing.summary.unknownPairs||
    review.issues.some(i=>i.wires?.includes(wire)||!existing.has(signature(i))))
  throw Error('候选未通过标称、公差与投影复核。请手动检查偏移和相邻焊点。');
 return {project,method:planned.method,before,after,review};
}
