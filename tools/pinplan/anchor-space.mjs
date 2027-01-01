import { preparePrism } from './prism-check.mjs';
import { structureProof, structureFrame } from './structure-proof.mjs';

// Replay a single attainable pose. Reuse the regular structure check for
// the changed finite polyline so the closest segment/feature may switch.
export function anchorSpaceFrame(g,row,fraction=1){
  if(!row||!Number.isFinite(fraction)||fraction<0||fraction>1)return null;
  const {wire,peer:id,dieShift,landShift,shift,wireShift}=row;
  const loop=g?.loops?.rows.find(r=>r.wire===wire);
  if(!loop?.path||loop.path.length<2)return null;
  const sample={wire,id,shift,wireShift};
  if(!fraction)return structureFrame(g,sample,0);
  const valid=v=>Array.isArray(v)&&v.length===3&&[v[0],v[1],v[2]].every(Number.isFinite);
  if(!valid(dieShift)||!valid(landShift)||!valid(shift)||!Number.isFinite(wireShift))return null;
  const path=loop.path.slice(),last=path.length-1;
  path[0]=path[0].map((v,i)=>v+fraction*dieShift[i]);
  path[last]=path[last].map((v,i)=>v+fraction*landShift[i]);
  const changed={...loop,path,dieZ:path[0][2],landZ:path[last][2]};
  return structureFrame({loops:{rows:g.loops.rows.map(r=>r===loop?changed:r)},space:g.space},sample,fraction);
}

// Two-sum residual, with directed rounding for the plane certificates.
// This keeps exact equalities at representable limits certifiable.
function ppASpaceDown(a,b){
  const c=a+b,v=c-a;
  return (a-(c-v))+(b-v)<0?c-Math.max(Number.MIN_VALUE,Number.EPSILON*Math.abs(c)):c;
}

function ppASpacePlanes(vertices,rule,assembly){
  const down=ppASpaceDown;
  let best;
  // A signed wall clearance is affine. Each displaced vertex can be
  // checked independently and no segment interior can do worse.
  for(const {point,r,z,key} of vertices){
    function offer(value,axis,direction,move,delta){
      if(best&&value>=best.lower)return;
      const out={lower:value,shift:[0,0,0],wireShift:0,dieShift:[0,0,0],landShift:[0,0,0]};
      out.shift[axis]=-direction*move||0;
      if(key==='wireShift')out.wireShift=direction*delta||0;
      else out[key][axis]=direction*delta||0;
      best=out;
    }
    const [x,y,h]=point;
    if(rule.kind==='lid'){
      offer(down(down(down(rule.zMax,-h),-assembly.lidZ),-z),2,1,assembly.lidZ,z);
    }else{
      const side=d=>down(down(d,-assembly.xy),-r);
      offer(side(down(x,-rule.xMin)),0,-1,assembly.xy,r);
      offer(side(down(rule.xMax,-x)),0,1,assembly.xy,r);
      offer(side(down(y,-rule.yMin)),1,-1,assembly.xy,r);
      offer(side(down(rule.yMax,-y)),1,1,assembly.xy,r);
      offer(down(down(h,-rule.zMin),-z),2,-1,0,z);
    }
  }
  return best;
}

// At station t the two vertex disks interpolate to a disk of radius
// (1-t)ra + t rb. The independent Z intervals interpolate in the same way.
// A common fractional displacement, scaled by the individual allowances,
// realizes any selected station. Interior vertices have zero XY radius.
function ppASpaceSegment(a,b,rule){
  const [x,y,z]=a.point,dx=b.point[0]-x,dy=b.point[1]-y,dz=b.point[2]-z;
  const lo=z-a.z,hi=z+a.z,endLo=b.point[2]-b.z,endHi=b.point[2]+b.z;
  const {zMin,zMax}=rule;
  const vertical=Math.max(0,zMin-Math.max(hi,endHi),Math.min(lo,endLo)-zMax);
  let t=0;
  if(hi<zMin&&endHi>hi)t=Math.min(1,(zMin-hi)/(endHi-hi));
  if(lo>zMax&&endLo<lo)t=Math.min(1,(lo-zMax)/(lo-endLo));
  return {a,b,x,y,z,dx,dy,dz,lo,hi,dlo:endLo-lo,dhi:endHi-hi,dr:b.r-a.r,vertical,t};
}

function ppASpacePose(s,rule,R,t,rx,ry){
  const len=Math.hypot(rx,ry),radius=R+(1-t)*s.a.r+t*s.b.r;
  const denom=Math.max(len,radius);
  const z=s.z+t*s.dz,w=(1-t)*s.a.z+t*s.b.z;
  const dz=Math.max(rule.zMin,Math.min(rule.zMax,z))-z;
  const f=w?Math.max(-1,Math.min(1,dz/w)):0;
  const scaled=(r,h)=>{
    let x=denom?rx/denom*r:0,y=denom?ry/denom*r:0;
    if(Math.hypot(x,y)>Math.abs(r)){x*=1-4*Number.EPSILON;y*=1-4*Number.EPSILON}
    return [x||0,y||0,h*f||0];
  };
  const pose={shift:scaled(R,0),wireShift:0,dieShift:[0,0,0],landShift:[0,0,0]};
  for(const v of [s.a,s.b]){
    if((v===s.a&&t===1)||(v===s.b&&t===0))continue;
    if(v.key==='wireShift')pose.wireShift=v.z*f||0;
    else pose[v.key]=scaled(-v.r,v.z);
  }
  return pose;
}

// Minimize against one finite extruded edge. Subtract the interpolated
// horizontal radius before clamping. The derivative includes its slope.
// The remaining horizontal and vertical residuals are convex in magnitude.
function ppASpaceEdge(s,e,rule,R,result){
  let rx,ry,len,h,v;
  function slope(t){
    const x=s.x-e.x+t*s.dx,y=s.y-e.y+t*s.dy;
    const u=Math.max(0,Math.min(e.length,x*e.tx+y*e.ty));
    rx=x-u*e.tx;ry=y-u*e.ty;
    len=Math.hypot(rx,ry);
    h=Math.max(0,len-R-((1-t)*s.a.r+t*s.b.r));
    const lo=s.lo+t*s.dlo,hi=s.hi+t*s.dhi;
    v=lo>rule.zMax?lo-rule.zMax:hi<rule.zMin?hi-rule.zMin:0;
    return (h?h*((rx*s.dx+ry*s.dy)/len-s.dr):0)+v*(v>0?s.dlo:s.dhi);
  }
  let t=0;
  if(slope(0)<0){
    t=1;
    if(slope(1)>0){
      let l=0,r=1;
      for(let i=0;i<54;i++){
        const mid=(l+r)/2;
        if(mid===r||mid===l)break;
        if(slope(mid)<0)l=mid;else r=mid;
      }
      t=(l+r)/2;slope(t);
    }
  }
  const distance=Math.hypot(h,v);
  if(distance<result.distance){
    result.distance=distance;result.pose=ppASpacePose(s,rule,R,t,rx,ry);
  }
  if(!distance)return 0;
  // A separating direction bounds the ENTIRE convex hull of these two
  // displaced vertices against the swept edge, even if an iterate is off.
  const k=h?h/len/distance:0,nx=rx*k,ny=ry*k,nz=v/distance,radial=Math.hypot(nx,ny);
  const cap=nz>0?rule.zMax:rule.zMin;
  const project=({point:p,r,z})=>(p[0]-e.x)*nx+(p[1]-e.y)*ny+(p[2]-cap)*nz-r*radial-z*Math.abs(nz);
  const support=Math.max(0,e.dx*nx+e.dy*ny)+R*radial;
  return Math.max(0,Math.min(project(s.a),project(s.b))-support);
}

function ppASpaceInside(edges,x,y,guard){
  let inside=false;
  for(const e of edges){
    const cross=e.dx*(y-e.y)-e.dy*(x-e.x);
    if(x>=e.xmin-guard&&x<=e.xmax+guard&&y>=e.ymin-guard&&y<=e.ymax+guard&&
       Math.abs(cross)<=guard*e.length)return true;
    if((e.y>y)!==(e.Y>y)&&(cross>0)===(e.dy>0))inside=!inside;
  }
  return inside;
}

function ppASpaceSolid(vertices,rule,R,guard){
  const prism=preparePrism(rule.kind==='keepout'?{...rule,kind:'rotated',angle:0}:rule);
  if(!prism.complete)return null;
  const result={distance:Infinity,pose:null};
  let lower=Infinity;
  for(let i=1;i<vertices.length;i++){
    const s=ppASpaceSegment(vertices[i-1],vertices[i],rule),t=s.t;
    if(s.vertical>=result.distance){lower=Math.min(lower,s.vertical);continue}
    // An interior point away from the vertical minimizer can follow the
    // nominal centerline toward it until the first footprint edge without
    // increasing vertical residual. Any disk crossing that boundary is
    // already covered by its swept edge. This preserves concave notches.
    if(ppASpaceInside(prism.edges,s.x+t*s.dx,s.y+t*s.dy,guard)){
      result.distance=s.vertical;result.pose=ppASpacePose(s,rule,R,t,0,0);
      lower=Math.min(lower,s.vertical);
    }else{
      let bound=Infinity;
      for(const edge of prism.edges){
        bound=Math.min(bound,ppASpaceEdge(s,edge,rule,R,result));
        if(!result.distance)break;
      }
      const residual=Math.max(0,rule.zMin-(s.hi+t*s.dhi),s.lo+t*s.dlo-rule.zMax);
      lower=Math.min(lower,Math.max(s.vertical,bound-Math.max(0,residual-s.vertical)));
    }
    if(!result.distance)break;
  }
  return result.pose?{...result.pose,lower:Math.max(0,lower-guard)}:null;
}

export function anchorSpace(g,rules,wire,id){
  const loop=g?.loops?.rows.find(r=>r.wire===wire),rule=g?.space?.rules.find(r=>r.id===id);
  if(!loop||!rule)return null;
  const base=structureProof(g,wire,id);
  const out={wire,peer:id,kind:rule.kind,nominal:base.nominal,fixed:base.upper,required:base.required,
    lower:null,upper:null,margin:null,status:'unknown',dieShift:null,landShift:null,wireShift:null,
    shift:null,segment:null,point:null,boundary:null,face:null};
  if(base.upper===null)return out;
  const {path}=loop,assembly=g.assembly.rules,lid=rule.kind==='lid',planar=lid||rule.kind==='cavity';
  const position=g.projection?.rows.find(r=>r.wire===wire);
  const dieR=lid?0:position?.diePosition,landR=lid?0:position?.landPosition;
  const valid=v=>Number.isFinite(v)&&v>=0;
  if(![dieR,landR,rules?.dieZ,rules?.landZ].every(valid))return out;
  if(!dieR&&!landR&&!rules.dieZ&&!rules.landZ){
    const {lower,upper,margin,status,wireShift,shift,segment,point,boundary,face}=base;
    return {...out,lower,upper,margin,status,dieShift:[0,0,0],landShift:[0,0,0],wireShift,shift,segment,point,boundary,face};
  }
  const vertices=path.map((point,i)=>i===0?{point,key:'dieShift',r:dieR,z:rules.dieZ}:
    i===path.length-1?{point,key:'landShift',r:landR,z:rules.landZ}:
    {point,key:'wireShift',r:0,z:assembly.loopZ});
  const radius=g.space.rows.find(r=>r.wire===wire).diameter/2;
  const scale=Math.max(1,...path.flat().map(Math.abs),...Object.values(rule).filter(Number.isFinite).map(Math.abs),
    ...Object.values(assembly).filter(Number.isFinite).map(Math.abs),...(rule.points??[]).flat().map(Math.abs),
    dieR,landR,rules.dieZ,rules.landZ,radius);
  const guard=96*Number.EPSILON*scale;
  const pose=planar?ppASpacePlanes(vertices,rule,assembly):ppASpaceSolid(vertices,rule,assembly.xy,guard);
  if(!pose)return out;
  const d=anchorSpaceFrame(g,{...out,...pose})?.detail;
  if(!Number.isFinite(d?.gap))return out;
  const upper=d.gap;
  let lower=ppASpaceDown(pose.lower,-radius);
  if(lower>upper+guard)lower=planar?Math.min(out.fixed,upper)-guard:-radius;
  lower=Math.min(lower,upper,out.fixed);
  const status=lower>=out.required?'certified':upper<out.required-Math.max(1e-7,guard)?'witness':'unresolved';
  return {...out,...pose,lower,upper,margin:upper-out.required,status,
    segment:d.segment,point:d.point,boundary:d.boundary,face:d.face};
}
