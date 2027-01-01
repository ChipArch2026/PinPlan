import { normalizeProject } from './inputs.mjs';
import { assessProject } from './checks.mjs';

// Keep the absolute XY locations and endpoints fixed. Each trial scales all
// intermediate elevations about the higher endpoint by the same factor.
export function fitLoop(raw,wire){
  const p=normalizeProject(raw);
  if(!p.wireLoops)throw Error('请先提供逐线三维线弧规则。');
  const initial=assessProject(p),g=initial.geometry;
  const pick=rows=>rows.find(r=>r.wire===wire);
  const before=pick(g.loops.rows),rule=pick(p.wireLoops);
  if(!before)throw Error('请选择已有逐线表中的线号。');
  const beforeSpace=g.space&&pick(g.space.rows);
  const beforeAssembly=g.assembly&&pick(g.assembly.rows);
  if(beforeAssembly?.status!=='error'&&before.status!=='error'&&beforeSpace?.status!=='error')throw Error('该线没有可调整的三维线弧或封装结构冲突，也没有装配公差风险。');
  const stages=h=>[h.dual,h.tolerance,h.projection,h.spacing,h.sweep,h.loops,h.space,h.assembly].filter(Boolean);
  function complete(review){
    const h=review.geometry;
    // A partially known structure can already prove a conflict. That does
    // not make the remaining dimensions available for a safe adjustment.
    return h.summary.complete===h.summary.total&&!h.summary.omitted&&
      (!p.assembly||h.assembly&&h.assembly.summary.checked===h.assembly.summary.checks&&
        h.assembly.summary.checkedHeights===h.assembly.summary.heights)&&
      (!p.packageSpace||h.space?.summary.checked===h.wires.length*p.packageSpace.length)&&
      !review.issues.some(i=>i.level==='unknown'&&i.wires?.length)&&
      [...stages(h),h.tolerance.die,h.tolerance.landing].every(c=>!c.summary.unknowns&&!c.summary.unknownPairs);
  }
  if(!complete(initial)||!before.path||!rule?.points||
     ![before.height,rule.dieZ,rule.landZ,rule.minHeight,rule.maxHeight].every(Number.isFinite))
    throw Error('尚有线弧、封装结构、线对或端点资料未核对。请先补齐三维坐标、弧高、线径、净距及已启用的规则。');
  if(before.height<=0)throw Error('当前弧高为零，无法按比例调整。请手动设置中间点高度。');
  const signature=i=>JSON.stringify([i.level,i.code,i.originalCode,i.wires,i.pads,i.pins,i.ports,i.count,i.structureId]);
  const existing=new Set(initial.issues.map(signature));
  const {minHeight:lo,maxHeight:hi}=rule,base=Math.max(rule.dieZ,rule.landZ);
  // Prefer small moves when an assembly budget is enabled. A coarse
  // eighth-grid can skip a narrow window between a wire and an obstacle.
  const heights=p.assembly?
    [...new Set(Array.from({length:33},(_,i)=>lo+(hi-lo)*i/32))]
      .sort((a,b)=>Math.abs(a-before.height)-Math.abs(b-before.height)||a-b):
    new Set([.5,.25,.75,0,1,.125,.375,.625,.875].map(t=>lo+(hi-lo)*t));
  for(const height of heights){
    if(height===before.height)continue;
    const points=rule.points.map(([x,y,z])=>[x,y,base+(z-base)/before.height*height]);
    if(points.some(q=>!Number.isFinite(q[2])||Math.abs(q[2])>1e7))continue;
    const wireLoops=p.wireLoops.map(r=>r.wire===wire?{...r,points}:r);
    const project=normalizeProject({...p,wireLoops}),review=assessProject(project);
    if(!complete(review)||stages(review.geometry).some(c=>pick(c.rows)?.status!=='ok'))continue;
    if(review.issues.some(i=>i.wires?.includes(wire)||!existing.has(signature(i))))continue;
    const after=pick(review.geometry.loops.rows);
    const result={project,review,before,after,method:'按弧高同比调整中间点 Z'};
    if(beforeAssembly)Object.assign(result,{beforeAssembly,afterAssembly:pick(review.geometry.assembly.rows)});
    if(beforeSpace)Object.assign(result,{beforeSpace,afterSpace:pick(review.geometry.space.rows)});
    return result;
  }
  throw Error('有限搜索未找到能通过弧高、三维净距、封装结构和原有约束复核的候选。请核对相邻线与结构或手动编辑中间点。');
}
