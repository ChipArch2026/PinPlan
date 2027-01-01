// Footprints are absolute top-view XY coordinates, in input edge order.
// A rotated rectangle starts at its unrotated lower-left corner.
export function prismFootprint(rule){
  const valid=Number.isFinite;
  if(rule?.kind==='prism'){
    const p=rule.points;
    if(!Array.isArray(p)||p.length<3||p.length>64)return null;
    for(const v of p)if(!Array.isArray(v)||v.length!==2||!valid(v[0])||!valid(v[1]))return null;
    return p.map(v=>[...v]);
  }
  if(rule?.kind!=='rotated')return null;
  const {xMin,xMax,yMin,yMax,angle}=rule;
  if(![xMin,xMax,yMin,yMax,angle].every(valid))return null;
  const a=angle%360;
  const corners=[[xMin,yMin],[xMax,yMin],[xMax,yMax],[xMin,yMax]];
  if(!a)return corners;
  const [c,s]=a%90===0?[[1,0],[0,1],[-1,0],[0,-1]][(a/90+4)%4]:
    [Math.cos(a*Math.PI/180),Math.sin(a*Math.PI/180)];
  const cx=(xMin+xMax)/2,cy=(yMin+yMax)/2;
  return corners.map(([x,y])=>[cx+((x-cx)*c-(y-cy)*s),cy+((x-cx)*s+(y-cy)*c)]);
}

export function preparePrism(rule){
  const points=prismFootprint(rule),bottom=Number.isFinite(rule.zMin),top=Number.isFinite(rule.zMax);
  if(!points||(!bottom&&!top))return {complete:false,hasSubset:false};
  // With just one known cap, measure that closed polygon as a guaranteed
  // subset of the solid. It can disprove clearance but cannot prove a pass.
  const z0=bottom?rule.zMin:rule.zMax,z1=top?rule.zMax:rule.zMin;
  const edges=[];
  let xmin=Infinity,xmax=-Infinity,ymin=Infinity,ymax=-Infinity;
  for(let i=0;i<points.length;i++){
    const [x,y]=points[i],[X,Y]=points[(i+1)%points.length];
    const dx=X-x,dy=Y-y,length=Math.hypot(dx,dy);
    if(!length)throw Error('棱柱轮廓包含零长度边。');
    edges.push({x,y,X,Y,dx,dy,length,tx:dx/length,ty:dy/length,index:i+1,
      xmin:Math.min(x,X),xmax:Math.max(x,X),ymin:Math.min(y,Y),ymax:Math.max(y,Y)});
    xmin=Math.min(xmin,x);xmax=Math.max(xmax,x);
    ymin=Math.min(ymin,y);ymax=Math.max(ymax,y);
  }
  const scale=Math.max(1,Math.abs(xmin),Math.abs(xmax),Math.abs(ymin),Math.abs(ymax),Math.abs(z0),Math.abs(z1));
  return {complete:bottom&&top,hasSubset:true,edges,xmin,xmax,ymin,ymax,z0,z1,scale};
}

// Compare by exact geometric role after allowing for roundoff in rotated
// coordinates. At ties use the first segment, then its first station, then
// the lowest side index. Side labels take precedence over cap labels on rims.
function ppPrismOffer(work,segment,t,d2,side,face,x,y,z){
  const tol=work.tol;
  const distance=d2<=tol*tol?0:Math.sqrt(d2);
  if(distance>work.best+tol)return;
  if(Math.abs(distance-work.best)<=tol){
    if(segment.index>work.segment.index)return;
    if(segment.index===work.segment.index){
      if(t>work.t+work.stationTol)return;
      if(Math.abs(t-work.t)<=work.stationTol&&side>=work.side)return;
    }
  }
  work.best=distance;work.segment=segment;work.t=t;
  work.side=side;work.face=face;work.x=x;work.y=y;work.z=z;
}

// Over any interval whose XY projection is inside the simple polygon,
// only the vertical distance remains. Its minimum occurs at a segment
// endpoint, a cap crossing or an XY boundary crossing (handled by a side).
function ppPrismCap(s,p,t,work){
  if(t<0||t>1)return;
  const x=s.a[0]+s.d[0]*t,y=s.a[1]+s.d[1]*t;
  if(x<p.xmin||x>p.xmax||y<p.ymin||y>p.ymax)return;
  let inside=false;
  for(const e of p.edges){
    if((e.y>y)!==(e.Y>y)&&x-e.x<e.dx*((y-e.y)/e.dy))inside=!inside;
  }
  if(!inside)return;
  const z=s.a[2]+s.d[2]*t;
  const h=Math.min(p.z1,Math.max(p.z0,z));
  const face=z<=p.z0+work.tol?'zMin':z>=p.z1-work.tol?'zMax':'inside';
  ppPrismOffer(work,s,t,(z-h)**2,Infinity,face,x,y,h);
}

// In the local orthonormal frame of a vertical side rectangle, the squared
// distance is v² + dist(u,[0,L])² + dist(z,[z0,z1])². Split at every clamp
// transition and minimise each quadratic on its closed parameter interval.
function ppPrismSide(s,p,e,work){
  const x=s.a[0]-e.x,y=s.a[1]-e.y,z=s.a[2],dx=s.d[0],dy=s.d[1],dz=s.d[2];
  const u=x*e.tx+y*e.ty,v=y*e.tx-x*e.ty;
  let du=dx*e.tx+dy*e.ty,dv=dy*e.tx-dx*e.ty;
  // Subtracting translated world coordinates can introduce more roundoff
  // than the local dot product. Preserve the start of a parallel plateau.
  const roundoff=Math.max(work.tol,4*Number.EPSILON*(Math.abs(dx)+Math.abs(dy)));
  if(Math.abs(du)<=roundoff)du=0;
  if(Math.abs(dv)<=roundoff)dv=0;
  const cuts=work.cuts;
  cuts[0]=0;cuts[1]=1;
  let count=2;
  for(let j=0;j<4;j++){
    const slope=j<2?du:dz;
    if(!slope)continue;
    const t=(j<2?(j?e.length:0)-u:(j===2?p.z0:p.z1)-z)/slope;
    if(t<=0||t>=1)continue;
    let k=count++;
    while(k>0&&cuts[k-1]>t){cuts[k]=cuts[k-1];k--}
    cuts[k]=t;
  }
  for(let i=1;i<count;i++){
    const l=cuts[i-1],r=cuts[i];
    if(l===r)continue;
    const m=(l+r)/2,um=u+du*m,zm=z+dz*m;
    let numerator=-v*dv,denominator=dv*dv;
    if(um<0||um>e.length){
      numerator+=du*((um<0?0:e.length)-u);denominator+=du*du;
    }
    if(zm<p.z0||zm>p.z1){
      numerator+=dz*((zm<p.z0?p.z0:p.z1)-z);denominator+=dz*dz;
    }
    const t=denominator?Math.max(l,Math.min(r,numerator/denominator)):l;
    const along=u+du*t,vertical=z+dz*t;
    const foot=Math.min(e.length,Math.max(0,along)),h=Math.min(p.z1,Math.max(p.z0,vertical));
    const d2=(v+dv*t)**2+(along-foot)**2+(vertical-h)**2;
    const bx=foot===e.length?e.X:e.x+foot*e.tx,by=foot===e.length?e.Y:e.y+foot*e.ty;
    ppPrismOffer(work,s,t,d2,e.index,'',bx,by,h);
  }
}

export function prismDistance(line,p,work,out){
  work.best=Infinity;
  for(const s of line.segments){
    const {min,max,a,d}=s;
    const tol=work.tol=8*Number.EPSILON*Math.max(p.scale,Math.abs(min[0]),Math.abs(max[0]),
      Math.abs(min[1]),Math.abs(max[1]),Math.abs(min[2]),Math.abs(max[2]));
    work.stationTol=tol/Math.max(tol,Math.abs(d[0]),Math.abs(d[1]),Math.abs(d[2]));
    const x=Math.max(0,p.xmin-max[0],min[0]-p.xmax);
    const y=Math.max(0,p.ymin-max[1],min[1]-p.ymax);
    const z=Math.max(0,p.z0-max[2],min[2]-p.z1);
    // Axis-aligned bounds are only lower bounds for pruning. The actual
    // polygon may be concave and is never replaced by its convex hull.
    if(x*x+y*y+z*z>(work.best+tol)**2)continue;
    ppPrismCap(s,p,0,work);ppPrismCap(s,p,1,work);
    if(d[2]){
      ppPrismCap(s,p,(p.z0-a[2])/d[2],work);
      ppPrismCap(s,p,(p.z1-a[2])/d[2],work);
    }
    for(const e of p.edges){
      const u=Math.max(0,e.xmin-max[0],min[0]-e.xmax);
      const v=Math.max(0,e.ymin-max[1],min[1]-e.ymax);
      if(u*u+v*v+z*z>(work.best+tol)**2)continue;
      ppPrismSide(s,p,e,work);
    }
    if(work.best===0)break;
  }
  if(out&&Number.isFinite(work.best)){
    const {segment:s,t}=work;
    out.face=Number.isFinite(work.side)?'side:'+work.side:work.face;
    out.segment=s.index;out.point=s.a.map((x,k)=>x+t*s.d[k]);
    out.boundary=work.best===0?[...out.point]:[work.x,work.y,work.z];
  }
  return work.best;
}
