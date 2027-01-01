import { normalizeProject } from './inputs.mjs';
import { assessProject } from './checks.mjs';
import { fitLanding } from './landing-plan.mjs';

// Offsets are measured in the assembled top view. Use only declared sizes,
// never an assumed process default. A successful endpoint stays fixed.
export function fitDual(raw,wire){
 const p=normalizeProject(raw);
 const def=p.die?.find(q=>q.wire===wire),line=p.oa?.wires?.find(q=>q.wire===wire);
 if(!def||!line||!p.landing)throw Error('请先提供逐线表、裸片规则和封装落点规则。');
 const initial=assessProject(p),g=initial.geometry;
 const pick=data=>data.rows.find(q=>q.wire===wire);
 const d=pick(g.die),l=pick(g.landing),before=pick(g.dual);
 if(before.status!=='error')throw Error('该线没有可调整的双端净距冲突。');
 if(g.summary.omitted)throw Error('请先处理已合并的检查问题，再生成双端候选。');
 if(d.fits===false)throw Error('焊窗无法容纳当前焊点和规定的边距，请核对裸片尺寸和工艺要求。');
 if(d.fits!==true||![d.x,d.y,d.dx,d.dy,d.minGap,l.x,l.y,l.margin,l.minGap].every(Number.isFinite)||
    [d,l].some(r=>r.status==='unknown'||r.codes.some(c=>/INCOMPLETE|MISSING|UNKNOWN|ENDPOINT/.test(c))))
  throw Error('需要两端的有效坐标、直径、区域和完整净距要求。');
 if(![p.asic.maxLength,p.asic.maxAngle].every(Number.isFinite)||p.asic.maxLength<=0)
  throw Error('请先补齐最大投影长度和偏角要求。');
 if(g.die.summary.unknownPairs||g.landing.summary.unknownPairs)
  throw Error('还有球间净距待定，无法核对当前线与所有相邻焊点。请先补齐两端球心、直径和最小球间净距。');
 const pendingPackage=l.status==='error',pendingDie=d.status==='error';
 const moves=[],seen=new Set();
 const offer=(dx,dy,label)=>{
  const key=dx+'\t'+dy;
  if(seen.has(key)||Math.abs(dx)>1e7||Math.abs(dy)>1e7)return;
  seen.add(key);moves.push({dx,dy,label});
 };
 if(!pendingDie)offer(def.dx,def.dy,'裸片端保持');
 else{
  const a=d.usableWidth/2,b=d.usableHeight/2;
  const clamp=(v,n)=>Math.max(-n,Math.min(v,n));
  offer(0,0,'回到焊窗中心');
  offer(clamp(d.dx,a),clamp(d.dy,b),'移至焊窗允许边界');
  // Additional half steps help with neighbouring windows and projection angles.
  const steps=g.wires.length>256?[-1,0,1]:[-1,-.5,0,.5,1];
  const grid=steps.flatMap(u=>steps.map(v=>[a*u,b*v]));
  const dist=([x,y])=>(x-d.dx)**2+(y-d.dy)**2;
  for(const [x,y] of grid.sort((x,y)=>dist(x)-dist(y)))offer(x,y,'焊窗内采样');
 }
 const signature=i=>JSON.stringify([i.level,i.code,i.originalCode,i.wires,i.pins,i.pads,i.ports,i.count]);
 const existing=new Set(initial.issues.map(signature));
 const maxTrials=g.wires.length>512?3:moves.length;
 let trials=0;
 for(const {dx,dy,label} of moves){
  if(pendingDie&&dx===def.dx&&dy===def.dy)continue;
  const x=d.cx+dx,y=d.cy+dy;
  if(pendingDie&&g.die.rows.some(q=>q!==d&&[q.x,q.y,q.diameter].every(Number.isFinite)&&
   Math.hypot(x-q.x,y-q.y)+1e-7<(d.diameter+q.diameter)/2+Math.max(d.minGap,q.minGap??0)))continue;
  if(++trials>maxTrials)break;
  const die=p.die.map(r=>r===def?{...r,dx,dy}:r);
  let project={...p,die},review,method=label+' · 封装端保持';
  if(pendingPackage){
   let fitted;
   try{fitted=fitLanding(project,wire)}
   catch(e){
    if(e.code==='NO_LANDING_CANDIDATE')continue;
    throw e;
   }
   project=fitted.project;review=fitted.review;method=label+' · '+fitted.method;
  }else review=assessProject(project);
  const next=review.geometry,after=pick(next.dual);
  if(after.status!=='ok'||next.summary.complete!==next.summary.total||next.summary.omitted||!next.wires.some(w=>w.wire===wire&&w.length>0))continue;
  if(review.issues.some(i=>i.wires?.includes(wire)||!existing.has(signature(i))))continue;
  return {project,method,before,after,review};
 }
 throw Error('未找到能通过两端净距和投影检查的单线候选。请核对相邻焊点或手动编辑偏移。');
}
