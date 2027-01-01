import { createRegionReview } from './region-geometry.mjs';

// All dimensions are in µm and in the package top view. Only a declared
// region angle rotates a shape, independent of the die edge or OA orientation.
export function inspectLandings(project,wires,{leads,pins,emit,pairRoom,eps,show}) {
  const {asic:a}=project, rules=new Map(project.landing.map(r=>[r.pin,r]));
  const rows=[],balls=[];
  const summary={total:wires.length,ok:0,errors:0,unknowns:0,minMargin:null,minGap:null,minGapMargin:null};
  const known=Number.isFinite;
  const number=v=>known(v)?v:null;
  const positive=v=>known(v)&&v>0?v:null;
  const limit=v=>known(v)&&v>=0?v:null;
  const pkgW=positive(a.packageWidth),pkgH=positive(a.packageHeight);
  const dieW=positive(a.dieWidth),dieH=positive(a.dieHeight);
  const label=r=>r.wire?'键合线 '+r.wire+'（'+r.pin+' 号脚）':'管脚 '+r.pin;
  function mark(r,level,code) {
    if(r.status!=='error')r.status=level;
    if(!r.codes.includes(code))r.codes.push(code);
  }
  function report(r,level,code,why) {
    mark(r,level,code);
    emit(level,code,label(r)+'　'+why,[r.pad],[r.pin],r.wire?[r.wire]:undefined);
  }
  for(const pin of rules.keys())if(!pins.has(pin))
    emit('unknown','LAND_RULE_ORPHAN','落点规则中的管脚 '+pin+' 不在封装表中。',[],[pin]);
  const regions=project.regions?createRegionReview(project,wires,{pins,emit,eps,show}):null;
  const bounds={pkgW,pkgH,dieW,dieH};

  for(const w of wires) {
    const {pin,pad}=w,rule=rules.get(pin),lead=leads.get(pin);
    const dx=number(rule?.dx),dy=number(rule?.dy);
    const cx=known(lead?.x)&&dx!==null?lead.x+dx:null;
    const cy=known(lead?.y)&&dy!==null?lead.y+dy:null;
    // A previous wiring check may have suppressed a segment (e.g. duplicate
    // endpoints). Its explicitly documented landing can still be measured.
    const x=known(w.x2)?w.x2:w.wire&&known(lead?.x)&&known(w.leadDx)?lead.x+w.leadDx:null;
    const y=known(w.y2)?w.y2:w.wire&&known(lead?.y)&&known(w.leadDy)?lead.y+w.leadDy:null;
    const width=positive(rule?.width),height=positive(rule?.height),diameter=positive(rule?.diameter);
    const minEdge=limit(rule?.minEdge),minGap=limit(rule?.minGap);
    const r={wire:w.wire||'',pad,pin,x,y,cx,cy,width,height,diameter,minEdge,minGap,
      left:null,right:null,bottom:null,top:null,edge:null,margin:null,
      gap:null,nearest:'',gapRule:null,gapMargin:null,worstGapMargin:null,worstNeighbor:'',
      status:'ok',codes:[]};
    rows.push(r);
    if(regions)regions.describe(r);
    const pending=(code,why)=>report(r,'unknown',code,why);
    const problem=(code,why)=>report(r,'error',code,why);
    if(!known(x)||!known(y)||!pins.has(pin))
      pending('LAND_ENDPOINT','缺少可核对的封装落点或封装脚。');
    if(!rule) {
      pending('LAND_RULE_MISSING','没有对应的落点规则。请补充可用区域、焊球尺寸与净距。');
      if(known(x)&&known(y)&&known(r.diameter))balls.push(r);
      continue;
    }
    const missing=[];
    const dimensions=r.shape==='polygon'?[]:[[width,'宽度'],[height,'高度']];
    for(const [v,k] of [[dx,'中心偏移 X'],[dy,'中心偏移 Y'],...dimensions,
      [r.diameter,'焊球直径'],[minEdge,'最小边距'],[minGap,'球间净距']])if(v===null)missing.push(k);
    if(missing.length)pending('LAND_RULE_INCOMPLETE','落点规则缺少'+missing.join('、')+'。');
    if(!pkgW||!pkgH||!dieW||!dieH)
      pending('LAND_BOUNDS_UNKNOWN','缺少封装或裸片尺寸，可用区域边界待核对。');

    if(regions){
      regions.measure(r,problem,bounds);
      if(known(x)&&known(y)&&known(r.diameter))balls.push(r);
      continue;
    }

    const xBox=known(cx)&&width!==null,yBox=known(cy)&&height!==null;
    // A known center outside the package or on the die is conclusive
    // even when a missing width or height prevents a full area check.
    const outside=(c,size,extent)=>extent!==null&&known(c)&&
      (Math.abs(c)>extent/2+eps||size!==null&&Math.abs(c)+size/2>extent/2+eps);
    const intersects=(c,size,extent)=>extent!==null&&known(c)&&
      (Math.abs(c)<=extent/2+eps||size!==null&&Math.abs(c)<=(extent+size)/2+eps);
    if(outside(cx,width,pkgW)||outside(cy,height,pkgH))
      problem('LAND_REGION_PACKAGE','可用区域超出封装外框。');
    if(intersects(cx,width,dieW)&&intersects(cy,height,dieH))
      problem('LAND_REGION_DIE','可用区域与裸片相交或接触。');

    const radius=diameter===null?null:diameter/2;
    const vx=xBox&&known(x)?x-cx:null,vy=yBox&&known(y)?y-cy:null;
    if(vx!==null&&radius!==null) {
      r.left=width/2+vx-radius;
      r.right=width/2-vx-radius;
    }
    if(vy!==null&&radius!==null) {
      r.bottom=height/2+vy-radius;
      r.top=height/2-vy-radius;
    }
    const edges=[r.left,r.right,r.bottom,r.top].filter(known);
    const tight=edges.length?Math.min(...edges):null;
    if(edges.length===4) {
      r.edge=tight;
      if(minEdge!==null)r.margin=r.edge-minEdge;
    }
    // A violation on a known axis is certain even if the other is missing.
    // Avoid reporting the same edge three times with different severities.
    if((vx!==null&&Math.abs(vx)>width/2+eps)||(vy!==null&&Math.abs(vy)>height/2+eps))
      problem('LAND_CENTER_OUTSIDE','焊球中心超出可用区域。');
    else if(tight!==null&&tight < -eps)
      problem('LAND_BALL_OUTSIDE','焊球外缘越出可用区域，边缘净距 '+show(tight)+' µm。');
    else if(tight!==null&&minEdge!==null&&tight+eps<minEdge)
      problem('LAND_EDGE','焊球边缘净距 '+show(tight)+' µm，小于要求 '+minEdge+' µm。');
    if(known(x)&&known(y)&&radius!==null)balls.push(r);
  }

  return reviewBallPairs(rows,balls,summary,{prefix:'LAND',mark,label,emit,pairRoom,eps,show});
}

// Both ends use identical centre distances, rule precedence and pair counts.
// The prepared rows and measured balls belong to one end only.
export function reviewBallPairs(rows,balls,summary,{prefix,mark,label,emit,pairRoom,eps,show}) {
  const id=r=>r.wire||r.pin;
  const minimum=(a,b)=>a===null?b:b===null?a:Math.min(a,b);
  const overlapCode=prefix+'_OVERLAP',gapCode=prefix+'_GAP';
  // The closest physical pair and the most restrictive pair may differ.
  // Never infer a zero clearance rule when either side is unspecified.
  function compare(r,other,gap,required,margin) {
    if(r.gap===null||gap<r.gap||gap===r.gap&&id(other)<r.nearest) {
      r.gap=gap;r.nearest=id(other);r.gapRule=required;r.gapMargin=margin;
    }
    if(margin!==null&&(r.worstGapMargin===null||margin<r.worstGapMargin||
        margin===r.worstGapMargin&&id(other)<r.worstNeighbor)) {
      r.worstGapMargin=margin;r.worstNeighbor=id(other);
    }
  }
  // Evaluate each pair once. Retain O(n) per-wire minima and bound detailed
  // diagnostics through the same aggregation path as projected crossings.
  for(let i=0;i<balls.length;i++) {
    const p=balls[i];
    for(let j=i+1;j<balls.length;j++) {
      const q=balls[j],dx=p.x-q.x,dy=p.y-q.y;
      const gap=Math.sqrt(dx*dx+dy*dy)-(p.diameter+q.diameter)/2;
      const required=p.minGap===null||q.minGap===null?null:Math.max(p.minGap,q.minGap);
      const margin=required===null?null:gap-required;
      compare(p,q,gap,required,margin);compare(q,p,gap,required,margin);
      const overlap=gap < -eps;
      if(!overlap&&!(p.minGap!==null&&gap+eps<p.minGap)&&!(q.minGap!==null&&gap+eps<q.minGap))continue;
      const code=overlap?overlapCode:gapCode;
      mark(p,'error',code);mark(q,'error',code);
      if(!pairRoom(code,p,q,balls.length))continue;
      const reason=overlap?'焊球重叠，净距 '+show(gap)+' µm。':
        '焊球净距 '+show(gap)+' µm，小于要求 '+(required??p.minGap??q.minGap)+' µm。';
      emit('error',code,label(p)+' 与 '+label(q)+' 的'+reason,[p.pad,q.pad],[p.pin,q.pin],
        p.wire?[p.wire,q.wire]:undefined);
    }
  }
  for(const r of rows) {
    summary.minMargin=minimum(summary.minMargin,r.margin);
    summary.minGap=minimum(summary.minGap,r.gap);
    summary.minGapMargin=minimum(summary.minGapMargin,r.worstGapMargin);
    if(r.status==='error')summary.errors++;
    else if(r.status==='unknown')summary.unknowns++;
    else summary.ok++;
  }
  const pairs=n=>n*(n-1)/2||0;
  summary.pairs=pairs(rows.length);
  summary.measuredPairs=pairs(balls.length);
  summary.ruledPairs=pairs(balls.filter(r=>r.minGap!==null).length);
  summary.unknownPairs=summary.pairs-summary.ruledPairs;
  return {rows,summary};
}
