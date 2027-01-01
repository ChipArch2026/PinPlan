import { prismFootprint } from './prism-check.mjs';
import { spaceDetail } from './space-check.mjs';
import { assemblyDetail } from './assembly-check.mjs';

// A frame is a display geometry, not a second full-project inspection.
// Only the selected line and structure move. The two bond centres stay fixed.
export function structureFrame(geometry,proof,fraction=1){
  if(!proof||!Number.isFinite(fraction)||fraction<0||fraction>1)return null;
  const {wire,id,shift,wireShift}=proof;
  if(fraction&&(!Array.isArray(shift)||shift.length!==3||!shift.every(Number.isFinite)||!Number.isFinite(wireShift)))return null;
  const loop=geometry?.loops?.rows.find(r=>r.wire===wire),rule=geometry?.space?.rules.find(r=>r.id===id);
  if(!loop||!rule||!loop.path)return null;
  const [dx,dy,dz]=fraction?shift.map(x=>x*fraction):[0,0,0];
  const moved={...rule},last=loop.path.length-1;
  for(const [key,d] of [['x',dx],['y',dy],['z',dz]])for(const side of ['Min','Max']){
    const k=key+side;
    if(Number.isFinite(moved[k]))moved[k]+=d;
  }
  if(rule.points)moved.points=rule.points.map(([x,y])=>[x+dx,y+dy]);
  const path=loop.path.map(([x,y,z],i)=>[x,y,z+(i&&i<last&&fraction?fraction*wireShift:0)]);
  const height=Math.max(...path.map(p=>p[2]))-Math.max(path[0][2],path[last][2]);
  const length=path.reduce((sum,p,i)=>i?sum+Math.hypot(...p.map((x,k)=>x-path[i-1][k])):sum,0);
  const frame={loops:{rows:geometry.loops.rows.map(r=>r===loop?{...loop,path,height,length}:r)},
    space:{rows:geometry.space.rows,rules:geometry.space.rules.map(r=>r===rule?moved:r)}};
  const detail=spaceDetail(frame,wire,id);
  if(!detail)return null;
  frame.space.details=[detail];
  return {geometry:frame,detail};
}

// Error-free two-sum residual. Round a plane support down only when the
// nearest binary64 sum exceeded its exact value. Exact equalities stay exact.
function ppReachAddDown(a,b){
  const sum=a+b,v=sum-a;
  const residual=(a-(sum-v))+(b-v);
  return residual<0?sum-Math.max(Number.MIN_VALUE,Number.EPSILON*Math.abs(sum)):sum;
}

function ppReachPlanes(path,rule,rules){
  let best=Infinity,shift,wireShift;
  const down=ppReachAddDown;
  function offer(value,x,y,z,w){
    if(value>=best)return;
    best=value;shift=[x||0,y||0,z||0];wireShift=w||0;
  }
  for(const [i,[x,y,z]] of path.entries()){
    const step=i===0||i===path.length-1?0:rules.loopZ;
    if(rule.kind==='lid'){
      offer(down(down(down(rule.zMax,-z),-rules.lidZ),-step),0,0,-rules.lidZ,step);
    }else{
      const r=rules.xy;
      offer(down(down(x,-rule.xMin),-r),r,0,0,0);offer(down(down(rule.xMax,-x),-r),-r,0,0,0);
      offer(down(down(y,-rule.yMin),-r),0,r,0,0);offer(down(down(rule.yMax,-y),-r),0,-r,0,0);
      offer(down(down(z,-rule.zMin),-step),0,0,0,-step);
    }
  }
  return {lower:best,shift,wireShift};
}

// At station t, the reachable line heights form [z(t)-w(t)Z,z(t)+w(t)Z].
// w is the linear interpolation of 0 at fixed bonds and 1 at other vertices.
// A common shift of all movable vertices realises every height in this interval.
function ppReachSegment(a,b,wa,wb,Z,rule){
  const [x,y,z]=a,dx=b[0]-x,dy=b[1]-y,dz=b[2]-z;
  const low=z-wa*Z,high=z+wa*Z,lowEnd=b[2]-wb*Z,highEnd=b[2]+wb*Z;
  const {zMin,zMax}=rule;
  const vertical=Math.max(0,zMin-Math.max(high,highEnd),Math.min(low,lowEnd)-zMax);
  // One minimiser of the convex, piecewise-linear vertical distance.
  let t=0;
  if(high<zMin&&highEnd>high)t=Math.min(1,(zMin-high)/(highEnd-high));
  if(low>zMax&&lowEnd<low)t=Math.min(1,(low-zMax)/(low-lowEnd));
  return {x,y,z,dx,dy,dz,wa,wb,Z,a,b,low,high,dlo:lowEnd-low,dhi:highEnd-high,vertical,t,
    xmin:Math.min(x,b[0]),xmax:Math.max(x,b[0]),ymin:Math.min(y,b[1]),ymax:Math.max(y,b[1])};
}

function ppReachInside(edges,x,y,guard){
  let inside=false;
  for(const e of edges){
    const cross=e.dx*(y-e.y)-e.dy*(x-e.x);
    // Near a boundary the vertical lower bound is still valid. Replaying
    // the chosen displacement supplies the actual attainable upper bound.
    if(x>=e.xmin-guard&&x<=e.xmax+guard&&y>=e.ymin-guard&&y<=e.ymax+guard&&
       Math.abs(cross)<=guard*e.length)return true;
    if((e.y>y)!==(e.Y>y)&&(cross>0)===(e.dy>0))inside=!inside;
  }
  return inside;
}

function ppReachShift(s,t,rule){
  const w=(1-t)*s.wa+t*s.wb;
  if(!w)return 0;
  const z=s.z+t*s.dz;
  const dz=Math.max(rule.zMin,Math.min(rule.zMax,z))-z;
  return Math.max(-s.Z,Math.min(s.Z,dz/w))||0;
}

// An edge swept by a disk is a convex capsule. Its product with the Z slab
// is convex too. The squared separation at each t is the sum of the squared
// positive horizontal and vertical residuals. Its derivative is monotone.
function ppReachEdge(s,e,rule,R,best){
  const {zMin,zMax}=rule;
  let rx,ry,len,h,v;
  function slope(t){
    const x=s.x-e.x+t*s.dx,y=s.y-e.y+t*s.dy;
    const u=Math.max(0,Math.min(1,(x*e.dx+y*e.dy)/e.norm2));
    rx=x-u*e.dx;ry=y-u*e.dy;
    len=Math.hypot(rx,ry);h=Math.max(0,len-R);
    const lo=s.low+t*s.dlo,hi=s.high+t*s.dhi;
    v=lo>zMax?lo-zMax:hi<zMin?hi-zMin:0;
    return (h?h/len*(rx*s.dx+ry*s.dy):0)+v*(v>0?s.dlo:s.dhi);
  }
  let t=0;
  if(slope(0)<0){
    t=1;
    if(slope(1)>0){
      let l=0,r=1;
      for(let i=0;i<54;i++){
        const mid=(l+r)/2;
        if(mid===l||mid===r)break;
        const sign=slope(mid);
        if(sign<0)l=mid;
        else r=mid;
      }
      t=(l+r)/2;
      slope(t);
    }
  }
  const d=Math.hypot(h,v);
  if(d<best.distance){
    let f=len?Math.min(1,R/len):0;
    if(Math.hypot(rx*f,ry*f)>R)f*=1-4*Number.EPSILON;
    best.distance=d;best.shift=[rx*f||0,ry*f||0,0];best.wireShift=ppReachShift(s,t,rule);
  }
  if(!d)return 0;
  // This certificate holds for ANY nonzero direction, independent of how
  // accurately bisection located the minimiser. Project the entire swept
  // segment and the entire capsule, including their end caps, on this axis.
  const k=h?h/len/d:0,nx=rx*k,ny=ry*k,nz=v/d;
  const z=nz>0?zMax:zMin;
  const project=(p,w)=>(p[0]-e.x)*nx+(p[1]-e.y)*ny+(p[2]-z)*nz-w*s.Z*Math.abs(nz);
  const support=Math.max(0,e.dx*nx+e.dy*ny)+R*Math.hypot(nx,ny);
  return Math.max(0,Math.min(project(s.a,s.wa),project(s.b,s.wb))-support);
}

function ppReachSolid(path,rule,rules,guard){
  const ring=rule.kind==='keepout'?prismFootprint({...rule,kind:'rotated',angle:0}):prismFootprint(rule);
  if(!ring)return null;
  const edges=ring.map(([x,y],i)=>{
    const [X,Y]=ring[(i+1)%ring.length],dx=X-x,dy=Y-y;
    return {x,y,X,Y,dx,dy,norm2:dx*dx+dy*dy,length:Math.hypot(dx,dy),
      xmin:Math.min(x,X),xmax:Math.max(x,X),ymin:Math.min(y,Y),ymax:Math.max(y,Y)};
  });
  const result={lower:Infinity,distance:Infinity,shift:null,wireShift:null};
  const R=rules.xy,Z=path.length===2?0:rules.loopZ;
  for(let i=1;i<path.length;i++){
    const s=ppReachSegment(path[i-1],path[i],i===1?0:1,i===path.length-1?0:1,Z,rule);
    if(s.vertical>=result.distance){result.lower=Math.min(result.lower,s.vertical);continue}
    const t=s.t;
    // The footprint may be concave. If an XY-interior point is not this
    // vertical minimiser, moving towards the minimiser either stays inside
    // or reaches an edge at no greater vertical residual (convexity).
    // Therefore one interior test plus all swept edges covers the solid.
    if(ppReachInside(edges,s.x+t*s.dx,s.y+t*s.dy,guard)){
      if(s.vertical<result.distance){
        result.distance=s.vertical;result.shift=[0,0,0];result.wireShift=ppReachShift(s,t,rule);
      }
      result.lower=Math.min(result.lower,s.vertical);
    }else{
      let bound=Infinity;
      for(const e of edges){
        const x=Math.max(0,s.xmin-e.xmax,e.xmin-s.xmax),y=Math.max(0,s.ymin-e.ymax,e.ymin-s.ymax);
        const box=Math.hypot(Math.max(0,Math.hypot(x,y)-R),s.vertical);
        const lo=box>=result.distance?box:Math.max(box,ppReachEdge(s,e,rule,R,result));
        bound=Math.min(bound,lo);
        if(!result.distance)break;
      }
      const residual=Math.max(0,rule.zMin-(s.high+t*s.dhi),s.low+t*s.dlo-rule.zMax);
      result.lower=Math.min(result.lower,Math.max(s.vertical,bound-Math.max(0,residual-s.vertical)));
    }
    if(!result.distance)break;
  }
  return result;
}

// Review one line/structure independently. The 1.7 screening result is
// retained separately and is never replaced by a single-item certificate.
export function structureProof(geometry,wire,id){
  const loop=geometry?.loops?.rows.find(r=>r.wire===wire),rule=geometry?.space?.rules.find(r=>r.id===id);
  if(!loop||!rule)return null;
  const row=geometry.space.rows.find(r=>r.wire===wire);
  const rules=geometry.assembly?.rules,kind=rule.kind;
  const out={wire,id,kind,nominal:null,budget:null,required:rule.minGap??null,lower:null,upper:null,
    margin:null,status:'unknown',shift:null,wireShift:null,segment:null,point:null,boundary:null,face:null};
  if(!row)return out;
  const local={loops:{rows:[loop]},space:{rows:[row],rules:[rule]},spacing:{rows:[row]}};
  if(!rules){out.nominal=spaceDetail(local,wire,id)?.gap??null;return out}
  local.assembly={rules};
  const screen=assemblyDetail(local,wire,id);
  out.nominal=screen.nominal;out.budget=screen.gap;out.required=screen.required;
  const valid=Number.isFinite,path=loop.path;
  if(!path||path.length<2||![out.nominal,out.budget,out.required,row.diameter].every(valid))return out;
  const planar=kind==='cavity'||kind==='lid',radius=row.diameter/2;
  const scale=Math.max(1,...path.flat().map(Math.abs),...Object.values(rule).filter(valid).map(Math.abs),
    ...Object.values(rules).filter(valid).map(Math.abs),...(rule.points??[]).flat().map(Math.abs),row.diameter);
  const guard=64*Number.EPSILON*scale;
  const result=planar?ppReachPlanes(path,rule,rules):ppReachSolid(path,rule,rules,guard);
  if(!result||!result.shift)return out;
  const frame=structureFrame(local,{wire,id,shift:result.shift,wireShift:result.wireShift});
  const d=frame?.detail;
  if(!d||!valid(d.gap))return out;
  const upper=d.gap;
  let lower=planar?Math.min(upper,ppReachAddDown(result.lower,-radius)):
    Math.max(0,Math.max(result.lower,out.budget+radius)-guard)-radius;
  // Fail closed on any inconsistent certificate instead of raising the
  // attainable bound to match a numerical estimate.
  if(lower>upper+guard)lower=planar?Math.min(out.budget,upper)-guard:-radius;
  lower=Math.min(lower,upper);
  const status=lower>=out.required?'certified':upper<out.required-Math.max(1e-7,guard)?'witness':'unresolved';
  return {...out,lower,upper,margin:upper-out.required,status,shift:result.shift,wireShift:result.wireShift,
    segment:d.segment,point:d.point,boundary:d.boundary,face:d.face};
}
