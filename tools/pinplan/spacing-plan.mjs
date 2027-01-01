import { normalizeProject } from './inputs.mjs';
import { assessProject } from './checks.mjs';
import { spacingPair } from './spacing-check.mjs';

// Prefer translating the selected segment without changing its angle. A
// proposal is never accepted from the local gap alone: replay the full design.
export function fitSpacing(raw,wire){
 return proposeWireMove(raw,wire,'spacing',spacingPair);
}

// Both checks use the same search. Select the target neighbour and margin
// from the requested check, then verify every enabled model at full precision.
export function proposeWireMove(raw,wire,stage,pairFor){
 const p=normalizeProject(raw);
 if(stage==='sweep'&&!p.wireSweep)throw Error('请先提供逐线最大横向线扫规则。');
 if(!p.wireSpacing)throw Error('请先提供逐线线径与净距规则。');
 const initial=assessProject(p),g=initial.geometry;
 const pick=rows=>rows.find(r=>r.wire===wire),before=pick(g[stage].rows);
 if(!before)throw Error('请选择已有逐线表中的线号。');
 if(before.status!=='error')throw Error(stage==='sweep'?'该线没有可调整的线扫净距冲突。':'该线没有可调整的线间净距冲突。');
 const complete=h=>!h.summary.omitted&&h.summary.complete===h.summary.total&&
   (!h.sweep||!h.sweep.summary.unknownPairs)&&
   !h.spacing.summary.unknownPairs&&!h.projection.summary.unknownPairs&&
   !h.tolerance.die.summary.unknownPairs&&!h.tolerance.landing.summary.unknownPairs;
 const die=pick(g.tolerance.die.rows),land=pick(g.tolerance.landing.rows);
 const a=pick(g.wires),other=g.wires.find(r=>r.wire===before.peer);
 if(!complete(g)||!other||die.fits!==true||![die.dx,die.dy,die.usableWidth,die.usableHeight,
  land.margin,a.leadDx,a.leadDy,before.margin,p.asic.maxLength,p.asic.maxAngle].every(Number.isFinite)||p.asic.maxLength<=0)
  throw Error('尚有线对、端点或投影数据未核对，或焊窗不可用。请先补齐线径、净距、位置与限值，处理合并的问题。');
 const pair=pairFor(g,wire,before.peer);
 let nx=-pair.nx,ny=-pair.ny;
 if(!nx&&!ny){
  // If the centreline envelopes intersect, no unique shortest axis exists.
  // Try both sides of the perpendicular, ranked by the two midpoints.
  const length=a.length||1;
  nx=(a.y1-a.y2)/length;ny=(a.x2-a.x1)/length;
  if((a.x1+a.x2-other.x1-other.x2)*nx+(a.y1+a.y2-other.y1-other.y2)*ny<0){nx=-nx;ny=-ny}
 }
 const x=die.usableWidth/2,y=die.usableHeight/2;
 const moves=[],seen=new Set();
 const offer=(dx,dy,lx,ly)=>{
  const v=[dx,dy,lx,ly],key=v.join('/');
  if(!v.every(Number.isFinite)||!v.some(Boolean)||seen.has(key))return;
  if(Math.abs(die.dx+dx)>x+1e-7||Math.abs(die.dy+dy)>y+1e-7||
    Math.max(Math.abs(a.leadDx+lx),Math.abs(a.leadDy+ly))>1e7)return;
  seen.add(key);moves.push(v);
 };
 const axes=[[Math.sign(nx),0],[0,Math.sign(ny)]];
 if(Math.abs(ny)>Math.abs(nx))axes.reverse();
 const need=Math.max(0,-before.margin);
 for(const [u,v] of [...axes,[nx,ny]]){
  if(!u&&!v)continue;
  const room=Math.min(u?(x-Math.sign(u)*die.dx)/Math.abs(u):Infinity,
                      v?(y-Math.sign(v)*die.dy)/Math.abs(v):Infinity);
  const gain=Math.abs(u*nx+v*ny);
  if(room<=0||gain<1e-10)continue;
  for(const size of [room*.75,need/gain*1.1,room*.5,room,need/gain]){
   if(size*gain+1e-7<need)continue;
   offer(u*size,v*size,u*size,v*size);
  }
 }
 const diameter=pick(g.spacing.rows).diameter;
 for(const sign of [1,-1])for(const size of [need*1.25,need,1,2,4,8,16,diameter]){
  for(const [u,v] of [[nx,ny],...axes]){
   const dx=u*sign*size,dy=v*sign*size;
   offer(dx,dy,dx,dy);offer(0,0,dx,dy);offer(dx,dy,0,0);
  }
 }
 const signature=i=>JSON.stringify([i.level,i.code,i.originalCode,i.wires,i.pads,i.pins,i.ports,i.count]);
 const existing=new Set(initial.issues.map(signature));
 const maxTrials=a.length>0?(g.wires.length>512?4:g.wires.length>128?12:72):0;
 for(const [dx,dy,lx,ly] of moves.slice(0,maxTrials)){
  const move=(rows,u,v)=>rows.map(r=>r.wire===wire?{...r,dx:r.dx+u,dy:r.dy+v}:r);
  const project=normalizeProject({...p,die:move(p.die,dx,dy),oa:{...p.oa,wires:move(p.oa.wires,lx,ly)}});
  const review=assessProject(project),next=review.geometry,after=pick(next[stage].rows);
  const checks=[next.spacing,next.dual,next.tolerance,next.projection];
  if(next.sweep)checks.push(next.sweep);
  if(!complete(next)||checks.some(check=>pick(check.rows)?.status!=='ok'))continue;
  if(review.issues.some(i=>i.wires?.includes(wire)||!existing.has(signature(i))))continue;
  const method=dx===lx&&dy===ly?'两端等量平移':dx||dy?'仅移动裸片焊点':'仅移动封装落点';
  return {project,review,before,after,method};
 }
 throw Error('有限搜索未找到能通过线间净距、投影和两端净距复核的候选。请核对相邻线或手动编辑偏移。');
}
