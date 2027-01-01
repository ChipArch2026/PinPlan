import { loopPair } from './loop-check.mjs';
import { assemblyProof } from './assembly-proof.mjs';

// Each endpoint can occupy a disk times a Z interval. The set at station s
// on a segment is exactly the same shape with linearly interpolated radii.
// Interior vertices have a zero XY radius and an independent vertical range.
function ppAnchorPairSegments(path,rule,limits,middle){
  const vertices=path.map(([x,y,z],i)=>{
    const start=i===0,end=i===path.length-1;
    return {x,y,z,r:start?rule.diePosition:end?rule.landPosition:0,h:start?limits.dieZ:end?limits.landZ:middle};
  });
  return vertices.slice(1).map((b,i)=>{
    const a=vertices[i];
    return {i,a,b,dx:b.x-a.x,dy:b.y-a.y,dz:b.z-a.z,dr:b.r-a.r,dh:b.h-a.h,
      xmin:Math.min(a.x-a.r,b.x-b.r),xmax:Math.max(a.x+a.r,b.x+b.r),
      ymin:Math.min(a.y-a.r,b.y-b.r),ymax:Math.max(a.y+a.r,b.y+b.r),
      zmin:Math.min(a.z-a.h,b.z-b.h),zmax:Math.max(a.z+a.h,b.z+b.h)};
  });
}

// Optimise over the closed parameter square. The squared distance of two
// cylinders at (s,t) is the sum of the squared positive parts of two convex
// functions. Its gradient remains continuous at contact. Minimising first
// over t gives a convex function of s, with a subgradient at the chosen t.
function ppAnchorPairMin(a,b,best){
  const x=b.a.x-a.a.x,y=b.a.y-a.a.y,z=b.a.z-a.a.z;
  let ux,uy,uz,R,H,len,ds,dt,d2,t;
  function sample(s,v){
    t=v;
    ux=x+s*(-a.dx)+t*b.dx;uy=y+s*(-a.dy)+t*b.dy;uz=z+s*(-a.dz)+t*b.dz;
    R=(1-s)*a.a.r+s*a.b.r+(1-t)*b.a.r+t*b.b.r;
    H=(1-s)*a.a.h+s*a.b.h+(1-t)*b.a.h+t*b.b.h;
    len=Math.sqrt(ux*ux+uy*uy);
    const xy=Math.max(0,len-R),k=xy?xy/len:0;
    const h=Math.max(0,Math.abs(uz)-H),vZ=uz<0?-h:h;
    d2=xy*xy+h*h;
    ds=-k*(ux*a.dx+uy*a.dy)-xy*a.dr-vZ*a.dz-h*a.dh;
    dt= k*(ux*b.dx+uy*b.dy)-xy*b.dr+vZ*b.dz-h*b.dh;
  }
  function inner(s){
    sample(s,0);if(dt>=0)return;
    sample(s,1);if(dt<=0)return;
    let lo=0,hi=1;
    for(let i=0;i<54;i++){
      const v=(lo+hi)/2;
      if(v===lo||v===hi)break;
      sample(s,v);
      if(!dt)break;
      if(dt<0)lo=v;else hi=v;
    }
  }
  let s=0;
  inner(s);
  if(ds<0){
    s=1;inner(s);
    if(ds>0){
      let lo=0,hi=1;
      for(let i=0;i<54;i++){
        const v=(lo+hi)/2;
        if(v===lo||v===hi)break;
        s=v;inner(s);
        if(!ds)break;
        if(ds<0)lo=s;else hi=s;
      }
    }
  }
  const d=Math.sqrt(d2);
  if(d<best.distance){
    // Use only as much motion as needed on axes where the cylinders overlap.
    // The same normalised motion at both segment ends realises the chosen
    // interpolation, including a segment with two independently movable peaks.
    const k=R&&len?1/Math.max(R,len):0;
    best.distance=d;best.a=a;best.b=b;best.s=s;best.t=t;
    best.x=ux*k;best.y=uy*k;best.z=H?Math.max(-1,Math.min(1,uz/H)):0;
  }
  if(!d)return 0;
  // Any unit direction gives a valid lower bound, even if numerical
  // minimisation stopped early. Project the entire pair of swept segments
  // using their endpoint support functions, not just the candidate points.
  const k=len>R?(len-R)/len/d:0,nx=ux*k,ny=uy*k,nz=Math.sign(uz)*Math.max(0,Math.abs(uz)-H)/d;
  const radial=Math.hypot(nx,ny),vertical=Math.abs(nz);
  const pa=p=>(p.x-a.a.x)*nx+(p.y-a.a.y)*ny+(p.z-a.a.z)*nz;
  const w=p=>p.r*radial+p.h*vertical;
  return Math.min(pa(b.a)-w(b.a),pa(b.b)-w(b.b))-Math.max(pa(a.a)+w(a.a),pa(a.b)+w(a.b));
}

function ppAnchorPairMove(seg,t,last,sign,p){
  const shift=v=>[sign*p.x*v.r||0,sign*p.y*v.r||0,sign*p.z*v.h||0];
  const die=seg.i===0&&t<1?shift(seg.a):[0,0,0];
  const land=seg.i+1===last&&t>0?shift(seg.b):[0,0,0];
  const z=seg.i>0&&t<1?seg.a.h:seg.i+1<last&&t>0?seg.b.h:0;
  return [die,land,sign*p.z*z||0];
}

// Re-measure both complete displaced polylines. A different segment may
// become the closest one during playback, even for an endpoint witness.
export function anchorPairFrame(g,row,fraction=1){
  if(!row||!Number.isFinite(fraction)||fraction<0||fraction>1||!g?.loops?.rows||!g.spacing?.rows)return null;
  const {wire,peer}=row;
  const a=g.loops.rows.find(r=>r.wire===wire),b=g.loops.rows.find(r=>r.wire===peer);
  if(!a?.path||!b?.path||a===b)return null;
  if(fraction){
    const vector=v=>Array.isArray(v)&&v.length===3&&Array.from(v).every(Number.isFinite);
    if(![row.dieShift,row.landShift,row.otherDieShift,row.otherLandShift].every(vector)||
       ![row.wireShift,row.otherWireShift].every(Number.isFinite))return null;
  }
  function move(r,die,land,w){
    const last=r.path.length-1;
    const path=r.path.map((v,i)=>{
      if(!fraction)return [...v];
      const delta=i===0?die:i===last?land:[0,0,w];
      return v.map((x,j)=>x+fraction*delta[j]);
    });
    const dieZ=path[0][2],landZ=path[last][2];
    const height=Math.max(...path.map(p=>p[2]))-Math.max(dieZ,landZ);
    const length=path.reduce((sum,p,i)=>i?sum+Math.hypot(...p.map((x,k)=>x-path[i-1][k])):sum,0);
    const heightMargin=r.minHeight!=null&&r.maxHeight!=null?Math.min(height-r.minHeight,r.maxHeight-height):null;
    return {...r,path,dieZ,landZ,height,length,heightMargin};
  }
  const rows=g.loops.rows.map(r=>r===a?move(a,row.dieShift,row.landShift,row.wireShift):
    r===b?move(b,row.otherDieShift,row.otherLandShift,row.otherWireShift):r);
  const geometry={loops:{rows},spacing:g.spacing};
  return {geometry,detail:loopPair(geometry,wire,peer)};
}

export function anchorPair(g,rules,wire,peer){
  if(!g?.loops?.rows||!g?.spacing?.rows||wire===peer)return null;
  const i=g.loops.rows.findIndex(r=>r.wire===wire),j=g.loops.rows.findIndex(r=>r.wire===peer);
  if(i<0||j<0)return null;
  // Solve ties in source order so reversing the displayed pair swaps both
  // witnesses without selecting a different minimising pose.
  if(i>j){
    const p=anchorPair(g,rules,peer,wire);
    return {...p,wire,peer,point:p.boundary,boundary:p.point,segment:p.segmentB,segmentB:p.segment,
      dieShift:p.otherDieShift,landShift:p.otherLandShift,wireShift:p.otherWireShift,
      otherDieShift:p.dieShift,otherLandShift:p.landShift,otherWireShift:p.wireShift};
  }
  const lines=[g.loops.rows[i],g.loops.rows[j]],paths=lines.map(r=>r.path);
  const sizes=lines.map(r=>g.spacing.rows.find(v=>v.wire===r.wire)).filter(Boolean);
  const local={loops:{rows:lines},spacing:{rows:sizes},assembly:g.assembly};
  const base=loopPair(local,wire,peer);
  const out={wire,peer,kind:'pair',nominal:base.gap,fixed:null,required:base.required,lower:null,upper:null,
    margin:null,status:'unknown',dieShift:null,landShift:null,wireShift:null,
    otherDieShift:null,otherLandShift:null,otherWireShift:null,segment:null,segmentB:null,point:null,boundary:null};
  if(base.gap===null||paths.some(p=>!p||p.length<2))return out;
  const middle=paths.some(p=>p.length>2)?g.assembly?.rules?.loopZ:0;
  const valid=x=>Number.isFinite(x)&&x>=0;
  if(!valid(middle))return out;
  if(middle===0)out.fixed=base.gap;
  else{
    // Fixed-end clearance remains useful when the acceptance limit is missing.
    const fixed=base.required===null?{...local,spacing:{rows:sizes.map(q=>({...q,minGap:0}))}}:local;
    out.fixed=assemblyProof(fixed,wire,peer)?.upper??null;
  }
  const radii=lines.map(r=>g.projection?.rows?.find(v=>v.wire===r.wire));
  if(!valid(base.required)||![rules?.dieZ,rules?.landZ,...radii.flatMap(r=>[r?.diePosition,r?.landPosition])].every(valid))return out;
  const [a,b]=paths.map((path,k)=>ppAnchorPairSegments(path,radii[k],rules,middle));
  const size=Math.max(1,...paths.flat(2).map(Math.abs),middle,rules.dieZ,rules.landZ,
    ...radii.flatMap(r=>[r.diePosition,r.landPosition]),...sizes.map(r=>r.diameter));
  const guard=128*Number.EPSILON*size;
  const best={distance:Infinity};
  let bound=Infinity;
  outer:for(const s of a)for(const t of b){
    const box=Math.hypot(Math.max(0,s.xmin-t.xmax,t.xmin-s.xmax),
      Math.max(0,s.ymin-t.ymax,t.ymin-s.ymax),Math.max(0,s.zmin-t.zmax,t.zmin-s.zmax));
    const lower=box>=best.distance?box:Math.max(box,ppAnchorPairMin(s,t,best));
    bound=Math.min(bound,lower);
    if(!best.distance)break outer;
  }
  if(!best.a)return out;
  [out.dieShift,out.landShift,out.wireShift]=ppAnchorPairMove(best.a,best.s,a.length,1,best);
  [out.otherDieShift,out.otherLandShift,out.otherWireShift]=ppAnchorPairMove(best.b,best.t,b.length,-1,best);
  const d=anchorPairFrame(local,out)?.detail;
  if(!Number.isFinite(d?.gap))return out;
  const radius=(sizes[0].diameter+sizes[1].diameter)/2;
  const upper=d.gap;
  let lower=Math.max(0,bound-guard)-radius;
  if(lower>upper+guard)lower=-radius;
  lower=Math.min(lower,upper);
  const status=lower>=base.required?'certified':upper<base.required-Math.max(1e-7,guard)?'witness':'unresolved';
  return {...out,lower,upper,margin:upper-base.required,status,segment:d.segmentA,segmentB:d.segmentB,
    point:d.pointA,boundary:d.pointB};
}
