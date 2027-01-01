// The union of the segments joining any two points in the endpoint disks
// is their convex hull. Each disk contributes a circular arc unless wholly
// contained in the other. The remaining boundary consists of common tangents.
export function projectionHull(w,r,segment,index){
  const {x1,y1,x2,y2,length}=w,dx=x2-x1,dy=y2-y1;
  const a=r.diePosition??0,b=r.landPosition??0;
  const axes=[];
  if(length>Math.abs(a-b)){
    const c=(a-b)/length,s=Math.sqrt(Math.max(0,1-c*c));
    const u=dx/length,v=dy/length;
    axes.push(u*c-v*s,v*c+u*s);
    // For equal radii the two normals are opposite, hence the same axis.
    if(a!==b)axes.push(u*c+v*s,v*c-u*s);
  }
  return {x1,y1,x2,y2,a,b,dx,dy,axes,r,segment,index,first:Infinity,
    minX:Math.min(x1-a,x2-b),maxX:Math.max(x1+a,x2+b),
    minY:Math.min(y1-a,y2-b),maxY:Math.max(y1+a,y2+b)};
}

// Work relative to the first centre to avoid subtracting two large absolute
// supports. Test both signs of a unit axis. A tangent counts as contact.
function ppProjectionSeparated(p,q,x,y,eps,best){
  const offset=(q.x1-p.x1)*x+(q.y1-p.y1)*y;
  const u=p.dx*x+p.dy*y,v=q.dx*x+q.dy*y;
  const forward=offset+Math.min(-q.a,v-q.b),upper=Math.max(p.a,u+p.b);
  const lower=Math.min(-p.a,u-p.b),backward=offset+Math.max(q.a,v+q.b);
  if(!best)return forward>upper+eps||lower>backward+eps;
  if(forward-upper>best.distance){best.distance=forward-upper;best.nx=x;best.ny=y}
  if(lower-backward>best.distance){best.distance=lower-backward;best.nx=-x;best.ny=-y}
  return false;
}

function ppProjectionContact(p,q,eps,best){
  // Between two consecutive support switches, the directional gap equals
  // a centre difference dotted with the unit direction, minus two radii.
  // Its maximum is at that difference's direction or a switch (tangent).
  // This remains exact for point endpoints, circles and unequal radii.
  const x=q.x1-p.x1,y=q.y1-p.y1;
  if(x*x+y*y<=(p.a+q.a+eps)**2)return true;
  for(let i=0;i<p.axes.length;i+=2)
    if(ppProjectionSeparated(p,q,p.axes[i],p.axes[i+1],eps,best))return false;
  for(let i=0;i<q.axes.length;i+=2)
    if(ppProjectionSeparated(p,q,q.axes[i],q.axes[i+1],eps,best))return false;
  for(let i=0;i<2;i++)for(let j=0;j<2;j++){
    const dx=(j?q.x2:q.x1)-(i?p.x2:p.x1),dy=(j?q.y2:q.y1)-(i?p.y2:p.y1);
    const d=Math.sqrt(dx*dx+dy*dy);
    if(d===0)return true;
    if(ppProjectionSeparated(p,q,dx/d,dy/d,eps,best))return false;
  }
  return true;
}

// For disjoint convex sets, their closest-point direction maximises the
// support gap. Keep scanning all candidate axes when a distance is needed.
// The caller supplies scratch space so the quadratic scan needs no pair cache.
export function projectionDistance(p,q,best){
  best.distance=0;best.nx=best.ny=null;
  ppProjectionContact(p,q,0,best);
  return best.distance;
}

export function inspectProjection(project,geometry,{pads,normal,segments,nominalContact,emit,pairRoom,eps,show}){
  const rows=[],hulls=[],known=Number.isFinite;
  const summary={total:geometry.wires.length,ok:0,errors:0,unknowns:0,complete:0,pairs:0,checkedPairs:0,
    unknownPairs:0,possibleCrossings:0,longest:null,maxAngle:null,minLengthMargin:null,minAngleMargin:null};
  const nominal=new Map(segments.map(s=>[s.wire,s]));
  const rules=new Map(project.tolerances.map(t=>[t.wire,t]));
  const limit=v=>known(v)&&v>=0?v:null;
  const lengthLimit=project.asic.maxLength>0?limit(project.asic.maxLength):null;
  const angleLimit=limit(project.asic.maxAngle);
  const mark=(r,level,code)=>{
    if(r.status!=='error')r.status=level;
    if(!r.codes.includes(code))r.codes.push(code);
  };
  for(const w of geometry.wires){
    const {wire,pad,pin,length,angle,crossings}=w,rule=rules.get(wire);
    const diePosition=limit(rule?.diePosition),landPosition=limit(rule?.landPosition);
    const r={wire,pad,pin,diePosition,landPosition,length,angle,minLength:null,maxLength:null,
      minAngle:null,maxAngle:null,lengthMargin:null,angleMargin:null,minOutward:null,
      crossings,possibleCrossings:0,firstRisk:'',status:'ok',codes:[]};
    rows.push(r);
    const issue=(code,reason,level='error')=>{
      mark(r,level,code);
      emit(level,code,'键合线 '+wire+'　'+reason,[pad],[pin],[wire]);
    };
    const n=normal.get(pads.get(pad)?.side);
    const missing=[];
    if(!known(length))missing.push('有效投影端点');
    if(diePosition===null)missing.push('裸片端最大位移');
    if(landPosition===null)missing.push('封装端最大位移');
    if(!n)missing.push('PAD 外法线');
    if(lengthLimit===null)missing.push('最大投影长度');
    if(angleLimit===null)missing.push('最大偏角');
    if(missing.length)issue('PROJ_INCOMPLETE','缺少'+missing.join('、')+'，相关投影范围待核对。','unknown');
    if(crossings)mark(r,'error','WIRE_CROSS');
    if(!known(length))continue;

    // Partial bounds can prove a violation. Do not publish them as exact
    // extrema or count their pairs as fully checked.
    const complete=diePosition!==null&&landPosition!==null;
    const radius=(diePosition??0)+(landPosition??0);
    const shortest=Math.max(0,length-radius),longest=length+radius;
    if(complete){
      summary.complete++;
      r.minLength=shortest;r.maxLength=longest;
      if(lengthLimit!==null)r.lengthMargin=lengthLimit-longest;
    }
    const note=complete?'为 ':'至少为 ';
    if(length<=eps)mark(r,'error','WIRE_ZERO');
    else if(shortest<=eps)issue('PROJ_ZERO','计入位移后，两端可能重合，投影可能退化。');
    if(lengthLimit!==null){
      if(length>lengthLimit+eps)mark(r,'error','WIRE_LENGTH');
      else if(longest>lengthLimit+eps)
        issue('PROJ_LENGTH','最大投影长度'+note+show(longest)+' µm，超过 '+lengthLimit+' µm。');
    }
    if(n){
      const outward=(w.x2-w.x1)*n[0]+(w.y2-w.y1)*n[1];
      if(complete)r.minOutward=outward-radius;
      if(length>eps&&outward<=eps)mark(r,'error','WIRE_INWARD');
      else if(outward-radius<=eps&&(length>eps||radius>0))
        issue('PROJ_INWARD','计入位移后，投影可能不再朝向 PAD 外侧。');

      // Difference of the two displacement disks is a disk of radius R.
      // At R=d the origin is on its boundary (limiting half-angle 90°).
      // At R>d the disk contains a neighbourhood of the origin.
      let low=null,high=null;
      if(radius>length){low=0;high=180}
      else if(known(angle)&&length>0){
        const half=Math.asin(Math.min(1,radius/length))*180/Math.PI;
        low=Math.max(0,angle-half);high=Math.min(180,angle+half);
      }
      if(complete){
        r.minAngle=low;r.maxAngle=high;
        if(angleLimit!==null&&high!==null)r.angleMargin=angleLimit-high;
      }
      if(angleLimit!==null){
        if(known(angle)&&angle>angleLimit+1e-9)mark(r,'error','WIRE_ANGLE');
        else if(high!==null&&high>angleLimit+1e-9)
          issue('PROJ_ANGLE','最大偏角'+note+show(high)+'°，超过 '+angleLimit+'°。');
      }
    }
    hulls.push(projectionHull(w,r,nominal.get(w),rows.length-1));
  }

  function risk(a,b){
    const r=a.r;
    mark(r,'error','PROJ_CROSS');
    r.possibleCrossings++;
    if(b.index<a.first){a.first=b.index;r.firstRisk=b.r.wire}
  }
  // Sweep on exact disk bounds. Keep only the first neighbour in wire-table
  // order and reuse nominal contact tests, even when diagnostics were capped.
  hulls.sort((p,q)=>p.minX-q.minX);
  for(let i=0;i<hulls.length;i++){
    const p=hulls[i];
    for(let j=i+1;j<hulls.length;j++){
      const q=hulls[j];
      if(q.minX>p.maxX+eps)break;
      if(q.minY>p.maxY+eps||p.minY>q.maxY+eps)continue;
      if(!(p.a||p.b||q.a||q.b))continue;
      if(p.r.crossings&&q.r.crossings&&p.segment&&q.segment&&nominalContact(p.segment,q.segment))continue;
      if(!ppProjectionContact(p,q,eps))continue;
      risk(p,q);risk(q,p);summary.possibleCrossings++;
      if(pairRoom('PROJ_CROSS',p.r,q.r,hulls.length)){
        const a=p.index<q.index?p.r:q.r,b=p.index<q.index?q.r:p.r;
        emit('error','PROJ_CROSS','键合线 '+a.wire+' 与 '+b.wire+' 计入位移后的平面投影可能相交或接触。',
          [a.pad,b.pad],[a.pin,b.pin],[a.wire,b.wire]);
      }
    }
  }
  const pairs=n=>n*(n-1)/2||0;
  summary.pairs=pairs(rows.length);summary.checkedPairs=pairs(summary.complete);
  summary.unknownPairs=summary.pairs-summary.checkedPairs;
  for(const r of rows){
    if(r.status==='error')summary.errors++;
    else if(r.status==='unknown')summary.unknowns++;
    else summary.ok++;
    if(r.maxLength!==null)summary.longest=Math.max(summary.longest??0,r.maxLength);
    if(r.maxAngle!==null)summary.maxAngle=Math.max(summary.maxAngle??0,r.maxAngle);
    if(r.lengthMargin!==null)summary.minLengthMargin=Math.min(summary.minLengthMargin??Infinity,r.lengthMargin);
    if(r.angleMargin!==null)summary.minAngleMargin=Math.min(summary.minAngleMargin??Infinity,r.angleMargin);
  }
  return {rows,summary};
}
