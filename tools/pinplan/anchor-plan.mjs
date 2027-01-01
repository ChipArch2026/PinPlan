import { normalizeProject } from './inputs.mjs';
import { assessProject } from './checks.mjs';
import { anchorStudy } from './anchor-output.mjs';
import { anchorPair } from './anchor-pair.mjs';
import { anchorSpace } from './anchor-space.mjs';
import { anchorHeights } from './anchor-height.mjs';

// Try the closest levels first. A successful adjustment changes only the
// selected wire's intermediate Z values. Never weaken a rule or recenter
// endpoints to make the review succeed.
export function fitAnchor(raw,wire){
 const p=normalizeProject(raw);
 if(!p.anchors)throw Error('请先启用双端定位联检。');
 const r=p.wireLoops.find(t=>t.wire===wire);
 if(!r?.points?.length)throw Error('请选择有中间点的键合线。');
 const initial=assessProject(p),before=anchorStudy(initial.geometry,p.anchors);
 const h=before.heights.rows.find(t=>t.wire===wire);
 if(!h||before.summary.unknown||before.summary.unresolved||before.heights.summary.unknown||
  initial.issues.some(i=>i.level==='unknown'))throw Error('有待核资料或未决区间，请补齐后再调整。');
 const involved=t=>t.wire===wire||t.kind==='pair'&&t.peer===wire;
 const hits=before.rows.filter(t=>involved(t)&&t.status==='witness');
 if(!hits.length&&h.status!=='witness')throw Error('本线没有可达超限项，无需调整。');
 const original=new Set(initial.issues.map(i=>JSON.stringify([i.code,i.wires,i.pins,i.structureId,i.ports])));
 if(initial.geometry.summary.omitted||initial.issues.some(i=>i.code.endsWith('TRUNCATED')))throw Error('原始检查明细不完整，无法自动调整。');
 const step=(r.maxHeight-r.minHeight)/16;
 const offsets=new Set();
 for(let i=1;i<=16;i++)for(const sign of [-1,1])offsets.add(sign*step*i);
 offsets.add(r.minHeight-h.low);offsets.add(r.maxHeight-h.high);
 for(const offset of [...offsets].filter(v=>Number.isFinite(v)&&Math.abs(v)>1e-9).sort((a,b)=>Math.abs(a)-Math.abs(b)||a-b)){
  const points=r.points.map(([x,y,z])=>[x,y,z+offset]);
  if(points.some(v=>Math.abs(v[2])>1e7))continue;
  const project=normalizeProject({...p,wireLoops:p.wireLoops.map(t=>t===r?{...t,points}:t)});
  const review=assessProject(project),g=review.geometry;
  if(review.issues.some(i=>i.level==='unknown'||i.wires?.includes(wire)||!original.has(JSON.stringify([i.code,i.wires,i.pins,i.structureId,i.ports]))))continue;
  if(anchorHeights(g,p.anchors).rows.find(t=>t.wire===wire)?.status!=='certified')continue;
  if(hits.some(t=>(t.kind==='pair'?anchorPair:anchorSpace)(g,p.anchors,t.wire,t.peer)?.status!=='certified'))continue;
  const study=anchorStudy(g,p.anchors);
  if(study.rows.some((t,i)=>t.status!=='certified'&&(involved(t)||before.rows[i].status!=='witness')))continue;
  if(study.heights.rows.some((t,i)=>t.status!=='certified'&&(t.wire===wire||before.heights.rows[i].status!=='witness')))continue;
  return {project,review,study,before,offset};
 }
 throw Error('在允许弧高内未找到通过复核的候选。可切换另一根线，或手动编辑线弧。');
}
