import { normalizeProject } from './inputs.mjs';
import { assessProject } from './checks.mjs';

// Propose one endpoint at a time in top-view axes. The bounding rectangles
// only seed the search. Full geometry (including holes, rotation, every pair
// and nominal crossings) is the judge of each actual candidate.
export function fitProjection(raw,wire){
 const p=normalizeProject(raw);
 if(!p.projection)throw Error('请先启用位置公差下的投影检查。');
 const initial=assessProject(p),g=initial.geometry;
 const pick=rows=>rows.find(r=>r.wire===wire),before=pick(g.projection.rows);
 if(!before)throw Error('请选择已有逐线表中的线号。');
 if(before.status!=='error')throw Error('该线没有可调整的投影冲突。');
 const line=pick(g.wires),die=pick(g.tolerance.die.rows),land=pick(g.tolerance.landing.rows);
 const complete=geom=>!geom.summary.omitted&&geom.summary.complete===geom.summary.total&&
   !geom.projection.summary.unknownPairs&&!geom.tolerance.die.summary.unknownPairs&&!geom.tolerance.landing.summary.unknownPairs;
 if(!complete(g)||![before.maxLength,before.maxAngle,p.asic.maxAngle,p.asic.maxLength,line.leadDx,line.leadDy,
   die.dx,die.dy,die.usableWidth,die.usableHeight,land.minEdge,land.diameter,land.allowance].every(Number.isFinite)||
   p.asic.maxLength<=0||die.fits!==true)
  throw Error('位置、投影限值或净距资料不完整，或没有可用焊窗。请先补齐资料，处理合并的问题。');
 const side=p.asic.pads.find(r=>r.pad===line.pad)?.side;
 const vertical=side==='W'||side==='E';
 const tx=line.x2-line.x1,ty=line.y2-line.y1;
 const lead=pick(p.oa.wires),base=pick(p.die);
 const moves=[],seen=new Set();
 const offer=(isDie,dx,dy)=>{
  const old=isDie?base:lead;
  if(![dx,dy].every(Number.isFinite)||Math.max(Math.abs(dx),Math.abs(dy))>1e7||
     (dx===old.dx&&dy===old.dy))return;
  const key=[isDie,dx,dy].join('/');
  if(!seen.has(key)){seen.add(key);moves.push({isDie,dx,dy})}
 };
 // Move along the pad edge towards a more nearly normal projection first.
 // Half of the usable span leaves clearance for the rest of the design.
 for(const isDie of [false,true]){
  const old=isDie?base:lead,cost=land.diameter/2+land.allowance+land.minEdge;
  const hx=isDie?die.usableWidth/2:Math.max(0,(land.width||0)/2-cost);
  const hy=isDie?die.usableHeight/2:Math.max(0,(land.height||0)/2-cost);
  const sx=(isDie?1:-1)*Math.sign(tx),sy=(isDie?1:-1)*Math.sign(ty);
  for(const f of [.5,.75,.25,1]){
   const x=sx*hx*f,y=sy*hy*f;
   offer(isDie,vertical?old.dx:x,vertical?y:old.dy);
   offer(isDie,vertical?x:old.dx,vertical?old.dy:y);
   offer(isDie,x,y);
  }
  offer(isDie,0,0);
  // A rotated or polygonal lead may have no width/height fields. Search
  // around its current centre as well, including lateral moves for crossings.
  const radius=isDie?die.diameter/2:land.diameter/2;
  for(const f of [.5,1,.25,1.5,.125])for(const sign of [-1,1]){
   offer(isDie,old.dx+sign*radius*f,old.dy);
   offer(isDie,old.dx,old.dy+sign*radius*f);
  }
 }
 const signature=i=>JSON.stringify([i.level,i.code,i.originalCode,i.wires,i.pads,i.pins,i.ports,i.count]);
 const seenIssues=new Set(initial.issues.map(signature));
 const maxTrials=g.wires.length>512?4:g.wires.length>128?16:moves.length;
 for(const {isDie,dx,dy} of moves.slice(0,maxTrials)){
  const shift=r=>r.wire===wire?{...r,dx,dy}:r;
  const project=normalizeProject(isDie?{...p,die:p.die.map(shift)}:{...p,oa:{...p.oa,wires:p.oa.wires.map(shift)}});
  const review=assessProject(project),next=review.geometry,after=pick(next.projection.rows);
  if(!complete(next)||after.status!=='ok'||pick(next.tolerance.rows).status!=='ok'||pick(next.dual.rows).status!=='ok')continue;
  if(review.issues.some(i=>i.wires?.includes(wire)||!seenIssues.has(signature(i))))continue;
  return {project,review,before,after,method:isDie?'仅移动裸片焊点':'仅移动封装落点'};
 }
 throw Error('有限搜索未找到能通过投影和两端净距复核的单端调整。请手动检查偏移、邻线和可用区域。');
}
