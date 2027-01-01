// Local shapes are specified relative to the rule center, not the ball.
// Only the region is rotated. Explicit wire offsets remain package coordinates.
const ppRegionMath=(()=>{
  const finite=Number.isFinite;
  function basis(degrees){
    // Preserve exact axis-aligned coordinates at multiples of 90°.
    if(degrees%90===0)return [[1,0],[0,1],[-1,0],[0,-1]][((degrees/90)%4+4)%4];
    const rad=degrees*Math.PI/180;
    return [Math.cos(rad),Math.sin(rad)];
  }
  function transform(row,shape,exclusions){
    const {cx,cy,width:w,height:h}=row;
    if(!finite(cx)||!finite(cy))return {outline:[],keepouts:[]};
    const [c,s]=basis(shape?.angle??0);
    const convert=([x,y])=>[cx+(c*x-s*y),cy+(s*x+c*y)];
    const local=shape?.points?.length?shape.points:
      w>0&&h>0?[[-w/2,-h/2],[w/2,-h/2],[w/2,h/2],[-w/2,h/2]]:[];
    return {outline:local.map(convert),
      keepouts:exclusions.map(q=>({id:q.id,points:q.points.map(convert)}))};
  }
  // Slab clipping detects a long edge cutting through the die with both
  // endpoints outside. Include tangencies and the case of full containment.
  function crosses(a,b,u,v){
    let lo=0,hi=1;
    for(let k=0;k<2;k++){
      const h=k===0?u:v,dist=b[k]-a[k];
      if(dist===0){if(Math.abs(a[k])>h)return false;continue}
      const first=(-h-a[k])/dist,last=(h-a[k])/dist;
      lo=Math.max(lo,Math.min(first,last));hi=Math.min(hi,Math.max(first,last));
      if(lo>hi)return false;
    }
    return true;
  }
  function onDie(points,u,v){
    if(!points.length)return false;
    for(let i=0,prev=points[points.length-1];i<points.length;prev=points[i++])
      if(crosses(prev,points[i],u,v))return true;
    return points.length>=3&&regionDistance(points,0,0).distance>=0;
  }
  return {basis,transform,onDie};
})();

// Return the closest point on a *segment* (including endpoints) and the
// interior-positive signed distance, valid for either winding of a simple ring.
export function regionDistance(points,x,y){
  if(points.length<3||!Number.isFinite(x)||!Number.isFinite(y))return {distance:null,point:null};
  let inside=false,best=Infinity,bx=0,by=0;
  for(let i=0,j=points.length-1;i<points.length;j=i++){
    const a=points[j],b=points[i],dx=b[0]-a[0],dy=b[1]-a[1];
    const vx=x-a[0],vy=y-a[1],d=dx*dx+dy*dy;
    if((a[1]>y)!==(b[1]>y)&&vx<dx*(vy/dy))inside=!inside;
    const t=d>0?Math.max(0,Math.min(1,(vx*dx+vy*dy)/d)):0;
    const ux=vx-t*dx,uy=vy-t*dy,d2=ux*ux+uy*uy;
    if(d2<best){best=d2;bx=a[0]+t*dx;by=a[1]+t*dy}
  }
  return {distance:best===0?0:(inside?1:-1)*Math.sqrt(best),point:[bx,by]};
}

export function regionFootprint(project,row){
  const shape=project.regions?.shapes?.find(s=>s.pin===row.pin);
  const exclusions=(project.regions?.keepouts||[]).filter(s=>s.pin===row.pin);
  return ppRegionMath.transform(row,shape,exclusions);
}

// Per-assessment caches keep an outline shared by all wires on a lead.
// The report retains the limiting point, not a copy of every polygon.
export function createRegionReview(project,wires,{pins,emit,eps,show}){
  const {shapes=[],keepouts=[],balls=[]}=project.regions;
  const byPin=new Map(shapes.map(s=>[s.pin,s])),byWire=new Map(balls.map(s=>[s.wire,s.diameter]));
  const exclusions=new Map(),cache=new Map(),known=Number.isFinite;
  const ids=new Set(wires.map(w=>w.wire)),rules=new Set(project.landing.map(r=>r.pin));
  for(const k of keepouts){
    if(!exclusions.has(k.pin))exclusions.set(k.pin,[]);
    exclusions.get(k.pin).push(k);
  }
  for(const pin of new Set([...byPin.keys(),...exclusions.keys()])){
    if(!pins.has(pin)||!rules.has(pin))emit('unknown','LAND_REGION_ORPHAN',
      '管脚 '+pin+' 的轮廓或禁入区缺少对应'+(!pins.has(pin)?'封装脚':'落点规则')+'。',[],[pin]);
  }
  for(const wire of byWire.keys())if(!ids.has(wire))
    emit('unknown','LAND_DIAMETER_ORPHAN','逐线直径引用的线号 '+wire+' 不在当前逐线表中。',[],[],[wire]);

  function describe(r){
    const shape=byPin.get(r.pin),override=byWire.has(r.wire);
    if(override)r.diameter=byWire.get(r.wire);
    Object.assign(r,{shape:shape?.points?.length?'polygon':'rect',angle:shape?.angle??0,
      diameterSource:override?'wire':known(r.diameter)?'pin':'unknown',
      outerEdge:null,keepoutEdge:null,keepoutId:'',limiting:'',edgePoint:null});
  }
  function geometry(r){
    if(cache.has(r.pin))return cache.get(r.pin);
    const shape=byPin.get(r.pin);
    const result=ppRegionMath.transform(r,shape,exclusions.get(r.pin)||[]);
    // Bounding boxes are only a lower bound for exclusion distance, never
    // an approximation to either the shape or the measured signed clearance.
    for(const k of result.keepouts){
      let xmin=Infinity,xmax=-Infinity,ymin=Infinity,ymax=-Infinity;
      for(const [x,y] of k.points){
        xmin=Math.min(xmin,x);xmax=Math.max(xmax,x);
        ymin=Math.min(ymin,y);ymax=Math.max(ymax,y);
      }
      Object.assign(k,{xmin,xmax,ymin,ymax});
    }
    cache.set(r.pin,result);
    return result;
  }

  function measure(r,problem,{pkgW,pkgH,dieW,dieH}){
    const {outline,keepouts:zones}=geometry(r);
    const {x,y,cx,cy,width,height,diameter,minEdge}=r;
    const radius=known(diameter)?diameter/2:null;
    const [c,s]=ppRegionMath.basis(r.angle);
    const rectangle=r.shape==='rect';
    const term=(delta,f)=>!f?0:known(delta)?delta*f:null;
    const add=(a,b)=>a===null||b===null?null:a+b;
    const dx=known(x)&&known(cx)?x-cx:null,dy=known(y)&&known(cy)?y-cy:null;
    const vx=add(term(dx,c),term(dy,s)),vy=add(term(dx,-s),term(dy,c));
    // For an incomplete rectangle the known center line is a subset of
    // all possible completions. It can prove an error but never a pass.
    const hx=rectangle&&known(width)?width/2:0,hy=rectangle&&known(height)?height/2:0;
    const sx=Math.abs(c)*hx+Math.abs(s)*hy,sy=Math.abs(s)*hx+Math.abs(c)*hy;
    const dieW2=dieW/2+eps,dieH2=dieH/2+eps;
    // Missing X cannot hide a known Y overrun, or vice versa. The rule
    // origin of a polygon need not be inside it, so test its actual vertices.
    const outside=rectangle?
      ((pkgW&&known(cx)&&Math.abs(cx)+sx>pkgW/2+eps)||(pkgH&&known(cy)&&Math.abs(cy)+sy>pkgH/2+eps)):
      byPin.get(r.pin).points.some(([u,v])=>
        (pkgW&&known(cx)&&Math.abs(cx+(c*u-s*v))>pkgW/2+eps)||
        (pkgH&&known(cy)&&Math.abs(cy+(s*u+c*v))>pkgH/2+eps));
    if(outside)
      problem('LAND_REGION_PACKAGE','可用区域超出封装外框。');
    const test=rectangle&&!outline.length&&known(cx)&&known(cy)?
      [[cx-c*hx+s*hy,cy-s*hx-c*hy],[cx+c*hx-s*hy,cy+s*hx+c*hy]]:outline;
    if(dieW&&dieH&&ppRegionMath.onDie(test,dieW2,dieH2))
      problem('LAND_REGION_DIE','可用区域与裸片相交或接触。');

    if(rectangle&&known(radius)){
      if(known(vx)&&known(width)){r.left=hx+vx-radius;r.right=hx-vx-radius}
      if(known(vy)&&known(height)){r.bottom=hy+vy-radius;r.top=hy-vy-radius}
    }
    const outer=regionDistance(outline,x,y);
    if(known(outer.distance)&&known(radius))r.outerEdge=outer.distance-radius;
    // Keep diagnostics on a known axis if the orthogonal bound is missing.
    const sides=[r.left,r.right,r.top,r.bottom].filter(known);
    const tight=r.outerEdge??(sides.length?Math.min(...sides):null);
    if((known(outer.distance)&&outer.distance < -eps)||
       (rectangle&&((known(vx)&&known(width)&&Math.abs(vx)>hx+eps)||(known(vy)&&known(height)&&Math.abs(vy)>hy+eps))))
      problem('LAND_CENTER_OUTSIDE','焊球中心超出可用区域。');
    else if(known(tight)&&tight < -eps)
      problem('LAND_BALL_OUTSIDE','焊球外缘越出可用区域，边缘净距 '+show(tight)+' µm。');
    else if(known(tight)&&known(minEdge)&&tight+eps<minEdge)
      problem('LAND_EDGE','焊球边缘净距 '+show(tight)+' µm，小于要求 '+minEdge+' µm。');

    let nearest=null;
    if(known(x)&&known(y)&&zones.length){
      // The signed distance to the bounding box is a lower bound even
      // inside it. Start with the best bound to avoid rescanning long runs
      // of progressively nearer polygons when the file is sorted spatially.
      const lower=k=>{
        const u=Math.max(k.xmin-x,x-k.xmax),v=Math.max(k.ymin-y,y-k.ymax);
        return u>0&&v>0?Math.sqrt(u*u+v*v):Math.max(u,v);
      };
      let first=zones[0],best=lower(first);
      for(let j=1;j<zones.length;j++){
        const d=lower(zones[j]);
        if(d<best){best=d;first=zones[j]}
      }
      const initial=regionDistance(first.points,x,y);
      nearest={id:first.id,distance:-initial.distance,point:initial.point};
      for(const k of zones){
        if(k===first||lower(k)>nearest.distance+eps)continue;
        const hit=regionDistance(k.points,x,y);
        const distance=-hit.distance;
        if(distance<nearest.distance||(distance===nearest.distance&&k.id<nearest.id))
          nearest={id:k.id,distance,point:hit.point};
      }
    }
    if(nearest){
      r.keepoutId=nearest.id;
      if(known(radius))r.keepoutEdge=nearest.distance-radius;
      const name='禁入区 '+nearest.id;
      if(nearest.distance < -eps)
        problem('LAND_KEEPOUT_CENTER','焊球中心位于'+name+'内。');
      else if(known(r.keepoutEdge)&&r.keepoutEdge < -eps)
        problem('LAND_KEEPOUT_BALL','焊球外缘侵入'+name+'，净距 '+show(r.keepoutEdge)+' µm。');
      else if(known(r.keepoutEdge)&&known(minEdge)&&r.keepoutEdge+eps<minEdge)
        problem('LAND_KEEPOUT_EDGE','焊球到'+name+'的净距 '+show(r.keepoutEdge)+' µm，小于要求 '+minEdge+' µm。');
    }
    // A missing outer contour leaves the overall minimum unknown even
    // when an independently known exclusion already proves a violation.
    if(known(r.outerEdge)){
      const blocked=known(r.keepoutEdge)&&r.keepoutEdge<r.outerEdge;
      r.edge=blocked?r.keepoutEdge:r.outerEdge;
      r.limiting=blocked?'keepout':'outer';
      r.edgePoint=blocked?nearest.point:outer.point;
      if(known(minEdge))r.margin=r.edge-minEdge;
    }
  }
  return {describe,measure};
}
