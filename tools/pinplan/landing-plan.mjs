import { regionFootprint, regionDistance } from './region-geometry.mjs';
import { normalizeProject } from './inputs.mjs';
import { assessProject } from './checks.mjs';

// Explore in package coordinates. Grid candidates are only suggestions.
// Check the actual polygon and every known circle before a full reassessment.
function *ppRegionMoves(p,r,rows,peers){
 const {outline,keepouts}=regionFootprint(p,r),radius=r.diameter/2;
 if(!outline.length)return;
 const inset=radius+r.minEdge,eps=1e-7;
 const valid=(x,y)=>{
  if(regionDistance(outline,x,y).distance+eps<inset)return false;
  if(keepouts.some(k=>-regionDistance(k.points,x,y).distance+eps<inset))return false;
  return !rows.some(q=>{
   if(q===r||![q.x,q.y,q.diameter].every(Number.isFinite))return false;
   const need=radius+q.diameter/2+Math.max(r.minGap,q.minGap??0);
   return (x-q.x)**2+(y-q.y)**2<(need-eps)**2;
  });
 };
 if(peers.length===1)yield [2*r.cx-peers[0].x,2*r.cy-peers[0].y,'同脚对称'];
 yield [r.cx,r.cy,'区域原点'];
 if(r.edgePoint){
  const [x,y]=r.edgePoint,dx=r.x-x,dy=r.y-y,len=Math.sqrt(dx*dx+dy*dy);
  const sign=r.edge+radius<0?-1:1;
  if(len>eps){
   const u=x+sign*dx*inset/len,v=y+sign*dy*inset/len;
   if(valid(u,v))yield [u,v,'最近允许边界'];
  }
 }
 const xs=outline.map(q=>q[0]),ys=outline.map(q=>q[1]);
 const x0=Math.min(...xs)+inset,x1=Math.max(...xs)-inset;
 const y0=Math.min(...ys)+inset,y1=Math.max(...ys)-inset;
 if(x1+eps<x0||y1+eps<y0)return;
 const candidates=[];
 for(let i=0;i<19;i++)for(let j=0;j<19;j++){
  const x=x0+(x1-x0)*i/18,y=y0+(y1-y0)*j/18;
  if(valid(x,y))candidates.push({x,y,dist:(x-r.x)**2+(y-r.y)**2});
 }
 const limit=rows.length>512?3:12;
 for(const {x,y} of candidates.sort((a,b)=>a.dist-b.dist).slice(0,limit))yield [x,y,'区域内采样'];
}

// A local, explicit change to one wire. Do not invent a rule, shift a
// reference point, or treat a count reduction as evidence of a safe move.
export function fitLanding(raw,wire){
 const p=normalizeProject(raw),def=p.oa?.wires?.find(w=>w.wire===wire);
 if(!def||!p.landing)throw Error('请选择已有逐线表和落点规则中的线号。');
 const before=assessProject(p),rows=before.geometry.landing.rows;
 const r=rows.find(q=>q.wire===wire),ref=p.asic.leads.find(q=>q.pin===def.pin);
 if(!r||![r.x,r.y,r.cx,r.cy,...(r.shape==='polygon'?[]:[r.width,r.height]),r.diameter,r.minEdge,r.minGap,ref?.x,ref?.y].every(Number.isFinite))
  throw Error('需要完整的落点区域、直径、净距规则和标称端点。');
 if(r.status!=='error')throw Error('该线没有可调整的落点冲突。');
 const a=(r.width-r.diameter)/2-r.minEdge,b=(r.height-r.diameter)/2-r.minEdge;
 if(r.shape!=='polygon'&&(a<0||b<0))throw Error('矩形无法容纳焊点和规定的边缘净距。请核对封装资料。');
 const peers=rows.filter(q=>q.pin===r.pin&&q!==r&&Number.isFinite(q.x)&&Number.isFinite(q.y));
 const options=[],clamp=(x,l,h)=>Math.max(l,Math.min(x,h));
 if(peers.length===1)options.push([2*r.cx-peers[0].x,2*r.cy-peers[0].y,'同脚对称']);
 options.push([r.cx,r.cy,'区域中心'],[clamp(r.x,r.cx-a,r.cx+a),clamp(r.y,r.cy-b,r.cy+b),'移至允许边界']);
 const signature=i=>JSON.stringify([i.level,i.code,i.wires,i.pins,i.pads,i.ports,i.count]);
 const existing=new Set(before.issues.map(signature));
 if(before.geometry.summary.omitted)throw Error('当前问题过多，请先处理其他冲突，再生成候选。');
 const moves=p.regions?ppRegionMoves(p,r,rows,peers):options;
 for(const [x,y,method] of moves){
  if(x===r.x&&y===r.y)continue;
  const dx=Number((x-ref.x).toFixed(10)),dy=Number((y-ref.y).toFixed(10));
  if(Math.abs(dx)>1e7||Math.abs(dy)>1e7)continue;
  const wires=p.oa.wires.map(w=>w===def?{...w,dx,dy}:w);
  const project=normalizeProject({...p,oa:{...p.oa,wires}});
  const review=assessProject(project),g=review.geometry;
  const next=g.landing.rows.find(q=>q.wire===wire);
  if(next.status!=='ok'||g.summary.omitted||!g.wires.some(w=>w.wire===wire&&w.length>0))continue;
  if(review.issues.some(i=>i.wires?.includes(wire)||!existing.has(signature(i))))continue;
  return {project,method,before:r,after:next,review};
 }
 throw Object.assign(Error('未找到满足已知约束的单线候选。请核对同脚落点与周边焊点，或手动编辑偏移。'),{code:'NO_LANDING_CANDIDATE'});
}
