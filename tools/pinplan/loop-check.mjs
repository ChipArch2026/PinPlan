// Independent top-view XYZ polylines, in µm. Their nominal endpoints come
// from the actual planned ball centres. Neither placement disks nor lateral
// sweep bounds are part of this measurement.
function ppLoopShape(row,rule){
  const valid=Number.isFinite;
  const diameter=valid(rule?.diameter)&&rule.diameter>0?rule.diameter:null;
  const minGap=valid(rule?.minGap)&&rule.minGap>=0?rule.minGap:null;
  const shape={row,diameter,minGap,segments:[],xmin:Infinity,ymin:Infinity,zmin:Infinity,
    xmax:-Infinity,ymax:-Infinity,zmax:-Infinity};
  if(!row.path)return shape;
  for(let i=1;i<row.path.length;i++){
    const [x,y,z]=row.path[i-1],[u,v,w]=row.path[i],dx=u-x,dy=v-y,dz=w-z;
    const s={i,x,y,z,dx,dy,dz,n2:dx*dx+dy*dy+dz*dz,
      xmin:Math.min(x,u),xmax:Math.max(x,u),ymin:Math.min(y,v),ymax:Math.max(y,v),
      zmin:Math.min(z,w),zmax:Math.max(z,w)};
    shape.segments.push(s);
    shape.xmin=Math.min(shape.xmin,s.xmin);shape.xmax=Math.max(shape.xmax,s.xmax);
    shape.ymin=Math.min(shape.ymin,s.ymin);shape.ymax=Math.max(shape.ymax,s.ymax);
    shape.zmin=Math.min(shape.zmin,s.zmin);shape.zmax=Math.max(shape.zmax,s.zmax);
  }
  return shape;
}

function ppLoopBoxDistance2(a,b){
  const dx=Math.max(0,a.xmin-b.xmax,b.xmin-a.xmax);
  const dy=Math.max(0,a.ymin-b.ymax,b.ymin-a.ymax);
  const dz=Math.max(0,a.zmin-b.zmax,b.zmin-a.zmax);
  return dx*dx+dy*dy+dz*dz;
}

function ppLoopCandidate(a,b,x,y,z,s,t,best){
  const u=x+t*b.dx-s*a.dx,v=y+t*b.dy-s*a.dy,w=z+t*b.dz-s*a.dz;
  const d2=u*u+v*v+w*w;
  if(d2<best.d2){
    best.d2=d2;best.a=a;best.b=b;best.s=s;best.t=t;
  }
}

// Minimise |B(t) - A(s)|² on the closed unit square. Its minimum is on
// one of the four sides or at the common perpendicular of two skew lines.
// Cross products avoid subtracting two nearly equal squared dot products.
function ppLoopSegments(a,b,best){
  const x=b.x-a.x,y=b.y-a.y,z=b.z-a.z;
  const u=x*a.dx+y*a.dy+z*a.dz,v=x*b.dx+y*b.dy+z*b.dz;
  const dot=a.dx*b.dx+a.dy*b.dy+a.dz*b.dz;
  if(b.n2){
    ppLoopCandidate(a,b,x,y,z,0,Math.max(0,Math.min(1,-v/b.n2)),best);
    if(!a.n2)return;
    ppLoopCandidate(a,b,x,y,z,1,Math.max(0,Math.min(1,(dot-v)/b.n2)),best);
  }else if(!a.n2){
    ppLoopCandidate(a,b,x,y,z,0,0,best);
    return;
  }
  ppLoopCandidate(a,b,x,y,z,Math.max(0,Math.min(1,u/a.n2)),0,best);
  if(!b.n2)return;
  ppLoopCandidate(a,b,x,y,z,Math.max(0,Math.min(1,(u+dot)/a.n2)),1,best);
  const nx=a.dy*b.dz-a.dz*b.dy,ny=a.dz*b.dx-a.dx*b.dz,nz=a.dx*b.dy-a.dy*b.dx;
  const det=nx*nx+ny*ny+nz*nz;
  if(!det)return;
  const s=((y*b.dz-z*b.dy)*nx+(z*b.dx-x*b.dz)*ny+(x*b.dy-y*b.dx)*nz)/det;
  if(s<0||s>1)return;
  const t=((y*a.dz-z*a.dy)*nx+(z*a.dx-x*a.dz)*ny+(x*a.dy-y*a.dx)*nz)/det;
  if(t>=0&&t<=1)ppLoopCandidate(a,b,x,y,z,s,t,best);
}

function ppLoopPoint(s,t){
  return [s.x+t*s.dx,s.y+t*s.dy,s.z+t*s.dz];
}

function ppLoopMeasure(a,b,out,best,detail,eps,lower=ppLoopBoxDistance2(a,b)){
  out.wireA=a.row.wire;out.wireB=b.row.wire;
  out.distance=null;out.gap=null;
  out.required=a.minGap===null||b.minGap===null?null:Math.max(a.minGap,b.minGap);
  out.margin=null;out.status='unknown';
  out.pointA=null;out.pointB=null;out.segmentA=null;out.segmentB=null;
  if(!a.segments.length||!b.segments.length)return '';
  best.d2=Infinity;
  outer:for(const s of a.segments){
    if(ppLoopBoxDistance2(s,b)>=best.d2)continue;
    for(const t of b.segments){
      if(ppLoopBoxDistance2(s,t)>=best.d2)continue;
      ppLoopSegments(s,t,best);
      // Reaching the whole-path box bound certifies the exact minimum.
      if(best.d2<=lower)break outer;
    }
  }
  out.distance=Math.sqrt(best.d2);
  if(detail){
    out.pointA=ppLoopPoint(best.a,best.s);out.pointB=ppLoopPoint(best.b,best.t);
    out.segmentA=best.a.i;out.segmentB=best.b.i;
  }
  // With incomplete rules, the known radii can still disprove clearance.
  // Never publish the resulting upper bound as a measured surface gap.
  const upper=out.distance-((a.diameter??0)+(b.diameter??0))/2;
  if(a.diameter!==null&&b.diameter!==null){
    out.gap=upper;
    if(out.required!==null)out.margin=upper-out.required;
  }
  const code=upper < -eps?'LOOP_OVERLAP':upper+eps<Math.max(a.minGap??0,b.minGap??0)?'LOOP_GAP':'';
  out.status=code?'error':out.margin===null?'unknown':'ok';
  return code;
}

// Work in table order so ties on parallel or coincident segments retain
// exactly the same witnesses when the UI requests the reverse direction.
export function loopPair(geometry,wireA,wireB){
  if(!geometry?.loops||wireA===wireB)return null;
  const rows=geometry.loops.rows;
  const i=rows.findIndex(r=>r.wire===wireA),j=rows.findIndex(r=>r.wire===wireB);
  if(i<0||j<0)return null;
  const shape=r=>ppLoopShape(r,geometry.spacing.rows.find(q=>q.wire===r.wire));
  const pair={};
  ppLoopMeasure(shape(rows[Math.min(i,j)]),shape(rows[Math.max(i,j)]),pair,{},true,1e-7);
  if(i>j){
    pair.wireA=wireA;pair.wireB=wireB;
    [pair.pointA,pair.pointB]=[pair.pointB,pair.pointA];
    [pair.segmentA,pair.segmentB]=[pair.segmentB,pair.segmentA];
  }
  return pair;
}

// For downstream checks beyond the retained prefix, index each line once.
// The returned record is scratch storage and is valid until the next call.
export function loopPairProbe(geometry){
  const sizes=new Map(geometry.spacing.rows.map(r=>[r.wire,r]));
  const shapes=geometry.loops.rows.map(r=>ppLoopShape(r,sizes.get(r.wire)));
  const pair={},best={};
  return (i,j,limit=Infinity)=>{
    const a=shapes[i],b=shapes[j];
    const lower=a.segments.length&&b.segments.length?ppLoopBoxDistance2(a,b):0;
    if(lower>limit*limit)return null;
    ppLoopMeasure(a,b,pair,best,false,1e-7,lower);
    return pair;
  };
}

export function inspectLoops(project,geometry,{emit,pairRoom,eps,show}){
  const rows=[],pairs=[],shapes=[],rules=new Map();
  const summary={total:geometry.wires.length,ok:0,errors:0,unknowns:0,pairs:0,checkedPairs:0,unknownPairs:0,
    failedPairs:0,minGap:null,minMargin:null,omittedPairs:0,heightErrors:0,maxHeight:null,minHeightMargin:null};
  const known=Number.isFinite,number=v=>known(v)?v:null,limit=v=>known(v)&&v>=0?v:null;
  const sizes=new Map(geometry.spacing.rows.map(r=>[r.wire,r]));
  function mark(r,level,code){
    if(r.status!=='error')r.status=level;
    if(!r.codes.includes(code))r.codes.push(code);
  }
  for(const rule of project.wireLoops){
    if(rules.has(rule.wire))throw Error('三维线弧重复线号 '+rule.wire);
    rules.set(rule.wire,rule);
    if(!sizes.has(rule.wire))emit('unknown','LOOP_ORPHAN','三维线弧中的线号 '+rule.wire+' 不在逐线表中。',[],[],[rule.wire]);
  }
  for(const w of geometry.wires){
    const {wire,pad,pin}=w,rule=rules.get(wire),size=sizes.get(wire);
    const dieZ=number(rule?.dieZ),landZ=number(rule?.landZ);
    const minHeight=limit(rule?.minHeight),maxHeight=limit(rule?.maxHeight);
    if(minHeight!==null&&maxHeight!==null&&minHeight>maxHeight)throw Error('线弧 '+wire+' 的最小弧高超过最大弧高。');
    const points=rule?.points,validPoints=Array.isArray(points)&&points.length>=1&&points.length<=16&&
      points.every(p=>Array.isArray(p)&&p.length===3&&p.every(known));
    const xy=[w.x1,w.y1,w.x2,w.y2].every(known);
    const r={wire,pad,pin,dieZ,landZ,minHeight,maxHeight,source:rule?.source??'',path:null,height:null,
      heightMargin:null,length:null,nearest:'',gap:null,peer:'',worstGap:null,required:null,margin:null,
      violations:0,status:'ok',codes:[]};
    rows.push(r);
    function issue(level,code,why){
      mark(r,level,code);
      emit(level,code,'键合线 '+wire+'　'+why,[pad],[pin],[wire]);
    }
    if(!rule)issue('unknown','LOOP_MISSING','缺少三维线弧记录。');
    else{
      const missing=[];
      if(!xy)missing.push('有效投影端点');
      if(dieZ===null)missing.push('裸片端 Z');
      if(landZ===null)missing.push('封装端 Z');
      if(!validPoints)missing.push('中间点');
      if(minHeight===null)missing.push('最小弧高');
      if(maxHeight===null)missing.push('最大弧高');
      if(!known(size?.diameter))missing.push('最大线径');
      if(!known(size?.minGap))missing.push('最小净距');
      if(missing.length)issue('unknown','LOOP_INCOMPLETE','缺少'+missing.join('、')+'，相关三维线弧检查待定。');
    }
    if(dieZ!==null&&landZ!==null&&validPoints){
      const reference=Math.max(dieZ,landZ);
      r.height=Math.max(reference,...points.map(p=>p[2]))-reference;
      if(minHeight!==null)r.heightMargin=r.height-minHeight;
      if(maxHeight!==null)r.heightMargin=Math.min(r.heightMargin??Infinity,maxHeight-r.height);
      if(minHeight!==null&&r.height+eps<minHeight){
        summary.heightErrors++;
        issue('error','LOOP_HEIGHT_LOW','弧高 '+show(r.height)+' µm，低于要求 '+minHeight+' µm。');
      }else if(maxHeight!==null&&r.height>maxHeight+eps){
        summary.heightErrors++;
        issue('error','LOOP_HEIGHT_HIGH','弧高 '+show(r.height)+' µm，超过要求 '+maxHeight+' µm。');
      }
      if(xy)r.path=[[w.x1,w.y1,dieZ],...points.map(p=>[...p]),[w.x2,w.y2,landZ]];
    }
    const shape=ppLoopShape(r,size);
    if(r.path)r.length=shape.segments.reduce((sum,s)=>sum+Math.sqrt(s.n2),0);
    shapes.push(shape);
  }

  function compare(r,other,pair,code){
    if(pair.gap!==null&&(r.gap===null||pair.gap<r.gap||pair.gap===r.gap&&other.wire<r.nearest)){
      r.nearest=other.wire;r.gap=pair.gap;
    }
    if(pair.margin!==null&&(r.margin===null||pair.margin<r.margin||pair.margin===r.margin&&other.wire<r.peer)){
      r.peer=other.wire;r.worstGap=pair.gap;r.required=pair.required;r.margin=pair.margin;
    }
    if(code){r.violations++;mark(r,'error',code)}
  }
  const pair={},best={};
  for(let i=0;i<shapes.length;i++){
    const a=shapes[i],p=a.row;
    for(let j=i+1;j<shapes.length;j++){
      const b=shapes[j],q=b.row,detail=pairs.length<8192;
      summary.pairs++;
      const lower=a.segments.length&&b.segments.length?ppLoopBoxDistance2(a,b):0;
      // Beyond the retained list, a bounding-box lower bound can certify
      // both rules and both wires' existing minima without storing a pair.
      if(!detail&&p.margin!==null&&q.margin!==null&&a.diameter!==null&&b.diameter!==null&&
        a.minGap!==null&&b.minGap!==null&&a.segments.length&&b.segments.length){
        const need=(a.diameter+b.diameter)/2+
          Math.max(p.gap,q.gap,Math.max(a.minGap,b.minGap)+Math.max(0,p.margin,q.margin))+eps;
        if(lower>need*need){summary.checkedPairs++;continue}
      }
      const code=ppLoopMeasure(a,b,pair,best,detail,eps,lower);
      if(detail)pairs.push({...pair});
      if(pair.margin!==null)summary.checkedPairs++;
      compare(p,q,pair,code);compare(q,p,pair,code);
      if(!code)continue;
      summary.failedPairs++;
      if(!pairRoom(code,p,q,shapes.length))continue;
      const gap=pair.gap===null?'':'，三维外缘净距 '+show(pair.gap)+' µm';
      const reason=code==='LOOP_OVERLAP'?'线弧外缘重叠':'线弧净距小于要求 '+(pair.required??a.minGap??b.minGap)+' µm';
      emit('error',code,'键合线 '+p.wire+' 与 '+q.wire+' 的'+reason+gap+'。',[p.pad,q.pad],[p.pin,q.pin],[p.wire,q.wire]);
    }
  }
  summary.unknownPairs=summary.pairs-summary.checkedPairs;
  summary.omittedPairs=summary.pairs-pairs.length;
  for(const r of rows){
    if(r.status==='error')summary.errors++;
    else if(r.status==='unknown')summary.unknowns++;
    else summary.ok++;
    if(r.gap!==null)summary.minGap=Math.min(summary.minGap??Infinity,r.gap);
    if(r.margin!==null)summary.minMargin=Math.min(summary.minMargin??Infinity,r.margin);
    if(r.height!==null)summary.maxHeight=Math.max(summary.maxHeight??0,r.height);
    if(r.heightMargin!==null)summary.minHeightMargin=Math.min(summary.minHeightMargin??Infinity,r.heightMargin);
  }
  return {rows,summary,pairs};
}
