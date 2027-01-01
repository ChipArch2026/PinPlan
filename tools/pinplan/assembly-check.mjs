import { loopPair, loopPairProbe } from './loop-check.mjs';
import { spaceDetail, spaceDetailProbe } from './space-check.mjs';

// Each intermediate vertex moves independently within ±loopZ. Linear
// interpolation keeps every point of the polyline within that same bound.
// Endpoint Z values are fixed, including when a middle point is lower.
function ppAssemblyLine(loop,size,rules,source){
  const valid=Number.isFinite;
  const radius=valid(size?.diameter)&&size.diameter>0?size.diameter/2:null;
  const minGap=valid(size?.minGap)&&size.minGap>=0?size.minGap:null;
  const path=loop.path,complete=Array.isArray(path)&&path.length>=2;
  const dz=complete&&path.length===2?0:rules.loopZ;
  const line={loop,radius,minGap,dz,low:null,high:null,top:null,bottom:null,
    xMin:Infinity,xMax:-Infinity,yMin:Infinity,yMax:-Infinity};
  if(!complete){
    // Missing endpoint XY suspends distance checks, but a valid set of
    // vertex Z values is sufficient for an independent height interval.
    if(valid(loop.height)&&valid(dz)&&source?.points?.length){
      const base=Math.max(loop.dieZ,loop.landZ),peak=Math.max(...source.points.map(p=>p[2]));
      line.low=Math.max(0,peak-dz-base);line.high=Math.max(0,peak+dz-base);
    }
    return line;
  }
  const first=path[0][2],last=path[path.length-1][2],base=Math.max(first,last);
  let min=Infinity,max=-Infinity;
  for(let i=0;i<path.length;i++){
    const [x,y,z]=path[i];
    line.xMin=Math.min(line.xMin,x);line.xMax=Math.max(line.xMax,x);
    line.yMin=Math.min(line.yMin,y);line.yMax=Math.max(line.yMax,y);
    if(i>0&&i<path.length-1){min=Math.min(min,z);max=Math.max(max,z)}
  }
  if(valid(dz)){
    line.top=Math.max(base,max+dz);
    line.bottom=Math.min(first,last,min-dz);
    line.low=Math.max(0,max-dz-base);
    line.high=line.top-base;
  }
  return line;
}

function ppAssemblyResult(base,gap,out,eps){
  out.nominal=base.gap;
  out.gap=gap;
  out.required=base.required;
  out.margin=gap===null||base.required===null?null:gap-base.required;
  out.status=base.status==='error'||out.margin!==null&&out.margin < -eps?'error':out.margin===null?'unknown':'ok';
  return out;
}

function ppAssemblyPair(a,b,base,out,eps){
  let gap=null;
  if(base.gap!==null&&Number.isFinite(a.dz)&&Number.isFinite(b.dz)&&a.radius!==null&&b.radius!==null){
    const shift=a.dz+b.dz;
    gap=shift===0?base.gap:Math.max(0,base.distance-shift)-(a.radius+b.radius);
  }
  out.wireA=base.wireA;out.wireB=base.wireB;
  return ppAssemblyResult(base,gap,out,eps);
}

function ppAssemblyDetail(line,rule,rules,base,out,eps){
  const {kind,id}=rule,{xy,lidZ}=rules;
  let gap=null;
  if(base.gap!==null&&line.radius!==null&&line.top!==null){
    if(kind==='lid'){
      if(Number.isFinite(lidZ))gap=rule.zMax-lidZ-line.top-line.radius;
    }else if(Number.isFinite(xy)){
      if(kind==='cavity'){
        // A radial displacement can approach any one side by xy. The floor
        // is fixed in Z and only the movable vertices can approach it.
        const side=Math.min(line.xMin-rule.xMin,rule.xMax-line.xMax,line.yMin-rule.yMin,rule.yMax-line.yMax);
        gap=Math.min(side-xy,line.bottom-rule.zMin)-line.radius;
      }else{
        // XY translation and vertical motion are perpendicular. The distance
        // to a closed solid cannot shrink by more than this relative shift.
        const shift=Math.hypot(xy,line.dz);
        gap=shift===0?base.gap:Math.max(0,base.distance-shift)-line.radius;
      }
    }
  }
  out.wire=base.wire;out.id=id;out.kind=kind;
  return ppAssemblyResult(base,gap,out,eps);
}

function ppAssemblyLookup(geometry,wire){
  const loop=geometry.loops.rows.find(r=>r.wire===wire);
  return loop&&ppAssemblyLine(loop,geometry.spacing.rows.find(r=>r.wire===wire),geometry.assembly.rules);
}

export function assemblyPair(geometry,wireA,wireB){
  if(!geometry?.assembly)return null;
  const base=loopPair(geometry,wireA,wireB);
  if(!base)return null;
  return ppAssemblyPair(ppAssemblyLookup(geometry,wireA),ppAssemblyLookup(geometry,wireB),base,{},1e-7);
}

export function assemblyDetail(geometry,wire,id){
  if(!geometry?.assembly)return null;
  const base=spaceDetail(geometry,wire,id);
  if(!base)return null;
  const rule=geometry.space.rules.find(r=>r.id===id);
  return ppAssemblyDetail(ppAssemblyLookup(geometry,wire),rule,geometry.assembly.rules,base,{},1e-7);
}

export function inspectAssembly(project,geometry,{emit=()=>{},pairRoom,spaceRoom,eps=1e-7,show=String}={}){
  const rules={...project.assembly};
  for(const key of ['xy','lidZ','loopZ']){
    if(rules[key]==null)rules[key]=null;
    else if(!Number.isFinite(rules[key])||rules[key]<0)throw Error('装配偏差 '+key+' 需要非负数或空值。');
  }
  const sizes=new Map(geometry.spacing.rows.map(r=>[r.wire,r]));
  const sources=new Map((project.wireLoops??[]).map(r=>[r.wire,r]));
  const lines=geometry.loops.rows.map(r=>ppAssemblyLine(r,sizes.get(r.wire),rules,sources.get(r.wire)));
  const rows=[],details=[],pairs=[],structures=geometry.space.rules;
  const summary={total:lines.length,ok:0,errors:0,unknowns:0,heights:lines.length,checkedHeights:0,failedHeights:0,
    checks:0,checked:0,failed:0,unknown:0,pairs:0,checkedPairs:0,failedPairs:0,unknownPairs:0,
    minHeightMargin:null,minMargin:null,minPairMargin:null,omitted:0,omittedPairs:0};
  const incomplete='ASSEMBLY_INCOMPLETE';
  function mark(r,code){
    if(code!==incomplete)r.status='error';
    else if(r.status!=='error')r.status='unknown';
    if(!r.codes.includes(code))r.codes.push(code);
  }
  function failedHeight(low,high,min,max){
    return low!==null&&min!==null&&low+eps<min||high!==null&&max!==null&&high>max+eps;
  }
  for(const line of lines){
    const {wire,pad,pin,height,minHeight,maxHeight}=line.loop,{low,high}=line;
    const r={wire,pad,pin,height,low,high,minHeight,maxHeight,heightMargin:null,heightStatus:'unknown',
      peer:'',pairMargin:null,structure:'',spaceMargin:null,status:'ok',codes:[]};
    rows.push(r);
    const original=failedHeight(height,height,minHeight,maxHeight);
    const failed=original||failedHeight(low,high,minHeight,maxHeight);
    if(low!==null&&high!==null&&minHeight!==null&&maxHeight!==null){
      r.heightMargin=Math.min(low-minHeight,maxHeight-high);
      summary.checkedHeights++;
      summary.minHeightMargin=Math.min(summary.minHeightMargin??Infinity,r.heightMargin);
    }else mark(r,incomplete);
    r.heightStatus=failed?'error':r.heightMargin===null?'unknown':'ok';
    if(failed){
      mark(r,'ASSEMBLY_HEIGHT');summary.failedHeights++;
      if(!original)emit('error','ASSEMBLY_HEIGHT','键合线 '+wire+' 在装配偏差下的弧高范围 '+show(low)+' 至 '+show(high)+
        ' µm 超出弧高要求，存在风险。',[pad],[pin],[wire]);
    }
  }
  const d={},p={};
  let detailProbe,pairProbe;
  for(let i=0;i<lines.length;i++){
    const line=lines[i],r=rows[i];
    for(let j=0;j<structures.length;j++){
      const base=geometry.space.details[summary.checks]??(detailProbe??=spaceDetailProbe(geometry))(i,j);
      ppAssemblyDetail(line,structures[j],rules,base,d,eps);
      summary.checks++;
      if(details.length<8192)details.push({...d});
      if(d.margin!==null){
        summary.checked++;
        if(r.spaceMargin===null||d.margin<r.spaceMargin||d.margin===r.spaceMargin&&d.id<r.structure){
          r.structure=d.id;r.spaceMargin=d.margin;
        }
      }else mark(r,incomplete);
      if(d.status!=='error')continue;
      summary.failed++;mark(r,'ASSEMBLY_SPACE');
      if(base.status==='error'||spaceRoom&&!spaceRoom('ASSEMBLY_SPACE',r,d.id))continue;
      emit('error','ASSEMBLY_SPACE','键合线 '+r.wire+' 与封装结构 '+d.id+' 的装配净空下界 '+show(d.gap)+
        ' µm 低于要求 '+show(d.required)+' µm，存在风险。',[r.pad],[r.pin],[r.wire],d.id);
    }
  }
  function compare(r,other){
    if(p.margin===null)mark(r,incomplete);
    else if(r.pairMargin===null||p.margin<r.pairMargin||p.margin===r.pairMargin&&other.wire<r.peer){
      r.peer=other.wire;r.pairMargin=p.margin;
    }
    if(p.status==='error')mark(r,'ASSEMBLY_PAIR');
  }
  for(let i=0;i<lines.length;i++){
    const a=lines[i],r=rows[i];
    for(let j=i+1;j<lines.length;j++){
      const b=lines[j],q=rows[j];
      let base=geometry.loops.pairs[summary.pairs++];
      if(!base){
        // A sufficiently distant pair cannot fail or improve either row's
        // current minimum. Only use this shortcut for complete, known rules.
        let limit=Infinity;
        if(r.pairMargin!==null&&q.pairMargin!==null&&a.radius!==null&&b.radius!==null&&
           a.minGap!==null&&b.minGap!==null&&Number.isFinite(a.dz)&&Number.isFinite(b.dz)){
          limit=a.radius+b.radius+a.dz+b.dz+Math.max(a.minGap,b.minGap)+Math.max(0,r.pairMargin,q.pairMargin)+eps;
        }
        base=(pairProbe??=loopPairProbe(geometry))(i,j,limit);
        if(!base){summary.checkedPairs++;continue}
      }
      ppAssemblyPair(a,b,base,p,eps);
      if(pairs.length<8192)pairs.push({...p});
      if(p.margin!==null)summary.checkedPairs++;
      compare(r,q);compare(q,r);
      if(p.status!=='error')continue;
      summary.failedPairs++;
      if(base.status==='error'||pairRoom&&!pairRoom('ASSEMBLY_PAIR',r,q,rows.length))continue;
      emit('error','ASSEMBLY_PAIR','键合线 '+r.wire+' 与 '+q.wire+' 的装配净距下界 '+show(p.gap)+
        ' µm 低于要求 '+show(p.required)+' µm，存在风险。',[r.pad,q.pad],[r.pin,q.pin],[r.wire,q.wire]);
    }
  }
  summary.unknown=summary.checks-summary.checked;
  summary.unknownPairs=summary.pairs-summary.checkedPairs;
  summary.omitted=summary.checks-details.length;
  summary.omittedPairs=summary.pairs-pairs.length;
  for(const r of rows){
    if(r.status==='error')summary.errors++;
    else if(r.status==='unknown')summary.unknowns++;
    else summary.ok++;
    if(r.spaceMargin!==null)summary.minMargin=Math.min(summary.minMargin??Infinity,r.spaceMargin);
    if(r.pairMargin!==null)summary.minPairMargin=Math.min(summary.minPairMargin??Infinity,r.pairMargin);
    if(r.codes.includes(incomplete)){
      const missing=['xy','lidZ','loopZ'].filter(k=>rules[k]===null);
      emit('unknown',incomplete,'键合线 '+r.wire+' 缺少'+(missing.length?'装配偏差 '+missing.join('、'):'相关线弧、结构尺寸或限值')+
        '，部分装配检查待核对。',[r.pad],[r.pin],[r.wire]);
    }
  }
  return {rules,summary,rows,details,pairs};
}
