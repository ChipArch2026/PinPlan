import { preparePrism, prismDistance } from './prism-check.mjs';

// Package structures share the absolute XYZ frame (µm) of the imported
// polylines. No displacement envelope or 2D wire-sweep allowance is applied.
function ppSpaceLine(loop,wire,diameter){
  const valid=Number.isFinite,complete=Array.isArray(loop.path)&&loop.path.length>=2;
  // Known endpoints may disprove clearance when the intervening arc is
  // missing. Never connect those endpoints with an invented straight segment.
  const path=complete?loop.path:[[wire?.x1,wire?.y1,loop.dieZ],[wire?.x2,wire?.y2,loop.landZ]];
  const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity],low=[],high=[];
  const segments=[];
  for(const [i,p] of path.entries()){
    for(let k=0;k<3;k++){
      if(!valid(p[k]))continue;
      if(p[k]<lo[k]){lo[k]=p[k];low[k]=i}
      if(p[k]>hi[k]){hi[k]=p[k];high[k]=i}
    }
    if((complete&&i===0)||(!complete&&!p.every(valid)))continue;
    const a=complete?path[i-1]:p;
    const d=[p[0]-a[0],p[1]-a[1],p[2]-a[2]];
    const min=[Math.min(a[0],p[0]),Math.min(a[1],p[1]),Math.min(a[2],p[2])];
    const max=[Math.max(a[0],p[0]),Math.max(a[1],p[1]),Math.max(a[2],p[2])];
    segments.push({a,d,min,max,index:i});
  }
  if(!complete&&valid(loop.height)&&valid(loop.dieZ)&&valid(loop.landZ))
    hi[2]=Math.max(loop.dieZ,loop.landZ)+loop.height;
  return {wire:loop.wire,diameter:valid(diameter)&&diameter>0?diameter:null,path,complete,lo,hi,low,high,segments};
}

function ppSpaceRule(rule){
  const valid=Number.isFinite;
  const {kind,xMin,xMax,yMin,yMax,zMin,zMax}=rule;
  const lo=[xMin,yMin,zMin],hi=[xMax,yMax,zMax];
  const required=valid(rule.minGap)&&rule.minGap>=0?rule.minGap:null;
  if(kind==='rotated'||kind==='prism')return {rule,required,...preparePrism(rule)};
  if(kind==='keepout'){
    const complete=lo.every(valid)&&hi.every(valid);
    // If just one bound of an interval is known, the face at that bound
    // belongs to every completion of the solid. It supplies a failure proof
    // only, never a claimed box measurement.
    for(let k=0;k<3;k++){
      if(!valid(lo[k]))lo[k]=hi[k];
      if(!valid(hi[k]))hi[k]=lo[k];
    }
    return {rule,required,lo,hi,complete,hasSubset:lo.every(valid)&&hi.every(valid)};
  }
  if(kind==='lid')return {rule,required,lo,hi,complete:valid(zMax)};
  if(kind==='cavity')return {rule,required,lo,hi,complete:lo.every(valid)&&valid(xMax)&&valid(yMax)};
  throw Error('未知封装结构类型 '+kind);
}

// Each coordinate contributes either zero or the square of a linear
// residual. Split at every face crossing, then minimise the exact quadratic
// on each closed interval, including edge, vertex and degenerate contacts.
function ppSpaceBox(line,box,work){
  const {lo,hi}=box,{cuts}=work;
  let best=Infinity;
  for(const s of line.segments){
    const {a,d,min,max}=s;
    let bound=0;
    for(let k=0;k<3;k++){
      const delta=Math.max(0,lo[k]-max[k],min[k]-hi[k]);
      bound+=delta*delta;
    }
    if(bound>=best)continue;
    let count=2;
    cuts[0]=0;cuts[1]=1;
    for(let k=0;k<3;k++){
      if(!d[k])continue;
      for(let j=0;j<2;j++){
        const t=((j?hi[k]:lo[k])-a[k])/d[k];
        if(t<=0||t>=1)continue;
        let i=count++;
        while(i>0&&cuts[i-1]>t){cuts[i]=cuts[i-1];i--}
        cuts[i]=t;
      }
    }
    for(let i=1;i<count;i++){
      const left=cuts[i-1],right=cuts[i];
      if(left===right)continue;
      const mid=(left+right)/2;
      let numerator=0,denominator=0,inside=true;
      for(let k=0;k<3;k++){
        const x=a[k]+mid*d[k];
        if(x>=lo[k]&&x<=hi[k])continue;
        inside=false;
        const face=x<lo[k]?lo[k]:hi[k];
        numerator+=d[k]*(face-a[k]);denominator+=d[k]*d[k];
      }
      // The closed interval is inside the solid. Reconstructing the entry
      // coordinate can otherwise leave a spurious sub-ulp positive distance.
      if(inside){work.segment=s;work.t=left;return 0}
      const t=denominator?Math.max(left,Math.min(right,numerator/denominator)):left;
      let d2=0;
      for(let k=0;k<3;k++){
        const x=a[k]+t*d[k],delta=Math.max(0,lo[k]-x,x-hi[k]);
        d2+=delta*delta;
      }
      if(d2<best){
        best=d2;work.segment=s;work.t=t;
        if(!d2)return 0;
      }
    }
  }
  return Math.sqrt(best);
}

function ppSpaceMeasure(line,structure,out,work,detail,eps){
  const {rule,lo,hi,required}=structure,{kind,id}=rule;
  out.wire=line.wire;out.id=id;out.kind=kind;out.face='';out.segment=null;
  out.point=null;out.boundary=null;out.distance=null;out.gap=null;out.required=required;out.margin=null;
  const complete=line.complete&&structure.complete;
  let distance=Infinity;
  if(kind==='rotated'||kind==='prism'){
    if(structure.hasSubset)distance=prismDistance(line,structure,work,complete&&detail?out:null);
  }else if(kind==='keepout'){
    if(structure.hasSubset)distance=ppSpaceBox(line,structure,work);
    if(complete&&detail&&Number.isFinite(distance)){
      const {segment:s,t}=work;
      out.face='box';out.segment=s.index;
      out.point=s.a.map((x,k)=>x+t*s.d[k]);
      out.boundary=out.point.map((x,k)=>Math.max(lo[k],Math.min(hi[k],x)));
      if(distance===0)out.point=[...out.boundary];
    }
  }else{
    // Plane distances are affine along each segment. Only vertices can
    // improve the minimum, and outside distances stay negative.
    let axis=0,upper=false;
    for(let k=kind==='lid'?2:0;k<3;k++){
      if(kind==='cavity'&&Number.isFinite(lo[k])&&line.lo[k]-lo[k]<distance){
        distance=line.lo[k]-lo[k];axis=k;upper=false;
      }
      if((kind==='lid'||k<2)&&Number.isFinite(hi[k])&&hi[k]-line.hi[k]<distance){
        distance=hi[k]-line.hi[k];axis=k;upper=true;
      }
    }
    if(complete&&detail&&Number.isFinite(distance)){
      const index=(upper?line.high:line.low)[axis];
      out.face='xyz'[axis]+(upper?'Max':'Min');out.segment=Math.max(1,index);
      out.point=[...line.path[index]];out.boundary=[...out.point];
      out.boundary[axis]=(upper?hi:lo)[axis];
    }
  }
  if(complete&&Number.isFinite(distance)){
    out.distance=distance;
    if(line.diameter!==null)out.gap=distance-line.diameter/2;
    if(out.gap!==null&&required!==null)out.margin=out.gap-required;
  }
  // With incomplete data, a known face, endpoint or radius can still
  // prove failure. A partial upper bound never enters the minima or counts.
  const upperGap=distance-(line.diameter??0)/2;
  const failed=upperGap+eps<(required??0);
  out.status=failed?'error':out.margin===null?'unknown':'ok';
  return failed;
}

// Recompute a single result even when its detail was outside the retained
// prefix or the geometry has been round-tripped through a JSON file.
export function spaceDetail(geometry,wire,id){
  if(!geometry?.space)return null;
  const row=geometry.space.rows.find(r=>r.wire===wire);
  const rule=geometry.space.rules.find(r=>r.id===id);
  const loop=geometry.loops.rows.find(r=>r.wire===wire);
  if(!row||!rule||!loop)return null;
  const line=ppSpaceLine(loop,geometry.wires?.find(r=>r.wire===wire),row.diameter);
  const out={};
  ppSpaceMeasure(line,ppSpaceRule(rule),out,{cuts:new Float64Array(8)},true,1e-7);
  return out;
}

// Reuse prepared contours and segments for unretained assembly checks.
// Callers consume the scratch result immediately.
export function spaceDetailProbe(geometry){
  const sizes=new Map(geometry.space.rows.map(r=>[r.wire,r.diameter]));
  const wires=new Map((geometry.wires??[]).map(r=>[r.wire,r]));
  const lines=geometry.loops.rows.map(r=>ppSpaceLine(r,wires.get(r.wire),sizes.get(r.wire)));
  const structures=geometry.space.rules.map(ppSpaceRule);
  const out={},work={cuts:new Float64Array(8)};
  return (i,j)=>{
    ppSpaceMeasure(lines[i],structures[j],out,work,false,1e-7);
    return out;
  };
}

export function inspectSpace(project,geometry,{emit,spaceRoom,eps,show}){
  const rules=project.packageSpace.map(r=>Array.isArray(r.points)?{...r,points:r.points.map(p=>[...p])}:{...r});
  const structures=rules.map(ppSpaceRule);
  const rows=[],details=[];
  const summary={total:geometry.loops.rows.length,ok:0,errors:0,unknowns:0,structures:rules.length,
    checks:0,checked:0,failed:0,unknown:0,omitted:0,minGap:null,minMargin:null};
  const sizes=new Map(geometry.spacing.rows.map(r=>[r.wire,r.diameter]));
  const wires=new Map((geometry.wires??[]).map(w=>[w.wire,w]));
  const kinds={cavity:'腔体',lid:'盖板',keepout:'禁入盒',rotated:'旋转禁入盒',prism:'多边形禁入棱柱'};
  const incomplete=structures.filter(s=>!s.complete||s.required===null);
  const work={cuts:new Float64Array(8)},d={};
  for(const loop of geometry.loops.rows){
    const {wire,pad,pin}=loop,line=ppSpaceLine(loop,wires.get(wire),sizes.get(wire));
    const r={wire,pad,pin,diameter:line.diameter,nearest:'',gap:null,peer:'',worstGap:null,
      required:null,margin:null,violations:0,status:'ok',codes:[]};
    rows.push(r);
    const missing=[];
    if(!line.complete)missing.push('完整三维线弧');
    if(r.diameter===null)missing.push('最大线径');
    if(missing.length||incomplete.length){
      r.status='unknown';r.codes.push('SPACE_INCOMPLETE');
      if(missing.length)emit('unknown','SPACE_INCOMPLETE','键合线 '+wire+' 缺少'+missing.join('、')+'，相关封装净空待核对。',[pad],[pin],[wire]);
      for(const {rule} of incomplete){
        if(spaceRoom&&!spaceRoom('SPACE_INCOMPLETE',r,rule.id,'unknown'))continue;
        emit('unknown','SPACE_INCOMPLETE',kinds[rule.kind]+' '+rule.id+' 缺少尺寸或净距要求，键合线 '+wire+' 的净空待核对。',
          [pad],[pin],[wire],rule.id);
      }
    }
    for(const structure of structures){
      const detail=details.length<8192;
      const failed=ppSpaceMeasure(line,structure,d,work,detail,eps);
      summary.checks++;
      if(detail)details.push({...d});
      if(d.margin!==null)summary.checked++;
      if(d.gap!==null&&(r.gap===null||d.gap<r.gap||d.gap===r.gap&&d.id<r.nearest)){
        r.nearest=d.id;r.gap=d.gap;
      }
      if(d.margin!==null&&(r.margin===null||d.margin<r.margin||d.margin===r.margin&&d.id<r.peer)){
        r.peer=d.id;r.worstGap=d.gap;r.required=d.required;r.margin=d.margin;
      }
      if(!failed)continue;
      summary.failed++;r.violations++;r.status='error';
      const code='SPACE_'+d.kind.toUpperCase();
      if(!r.codes.includes(code))r.codes.push(code);
      if(spaceRoom&&!spaceRoom(code,r,d.id))continue;
      const gap=d.gap===null?'已有尺寸足以确认净空不足':'净空 '+show(d.gap)+' µm'+
        (d.required===null?'，线身已越界':'，小于要求 '+d.required+' µm');
      emit('error',code,'键合线 '+wire+' 与'+kinds[d.kind]+' '+d.id+' 的'+gap+'。',[pad],[pin],[wire],d.id);
    }
    if(r.status==='error')summary.errors++;
    else if(r.status==='unknown')summary.unknowns++;
    else summary.ok++;
    if(r.gap!==null)summary.minGap=Math.min(summary.minGap??Infinity,r.gap);
    if(r.margin!==null)summary.minMargin=Math.min(summary.minMargin??Infinity,r.margin);
  }
  summary.unknown=summary.checks-summary.checked;
  summary.omitted=summary.checks-details.length;
  return {rules,rows,details,summary};
}
