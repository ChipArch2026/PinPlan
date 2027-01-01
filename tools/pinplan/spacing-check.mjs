import { projectionHull, projectionDistance } from './projection-check.mjs';

// Linear stock diameters already include the specified process allowance.
// Only centre displacement, never a ball diameter, enters the swept hull.
function ppSpacingLine(w,projection,r){
  const valid=Number.isFinite;
  const start=valid(w.x1)&&valid(w.y1),end=valid(w.x2)&&valid(w.y2);
  const a=projection?.diePosition,b=projection?.landPosition;
  const located=start&&end,complete=located&&valid(a)&&valid(b);
  // A known single endpoint is a subset of any eventual segment. It can
  // prove a conflict but must not be reported as a measured line distance.
  let segment=w;
  if(located&&!valid(w.length))segment={...w,length:Math.hypot(w.x2-w.x1,w.y2-w.y1)};
  if(!located){
    if(!start&&!end)return {r,located,complete,nominal:null,hull:null};
    const x=start?w.x1:w.x2,y=start?w.y1:w.y2;
    segment={x1:x,y1:y,x2:x,y2:y,length:0};
  }
  const nominal=projectionHull(segment,{diePosition:0,landPosition:0});
  const diePosition=(start?a:b)??0,landPosition=(end?b:a)??0;
  const hull=diePosition||landPosition?projectionHull(segment,{diePosition,landPosition}):nominal;
  return {r,located,complete,nominal,hull};
}

// Reuse a single pair record during the scan. Unknown quantities do not
// enter published measurements. Their known nonnegative contributions
// give an upper bound on the clearance for one-sided failure proofs.
function ppSpacingMeasure(a,b,out,eps,proof){
  const p=a.r,q=b.r;
  out.wireA=p.wire;out.wireB=q.wire;
  out.nominalDistance=null;out.distance=null;out.nominalGap=null;out.gap=null;
  out.required=p.minGap===null||q.minGap===null?null:Math.max(p.minGap,q.minGap);
  out.margin=null;out.status='unknown';out.nx=null;out.ny=null;
  if(proof)proof.distance=null;
  if(!a.nominal||!b.nominal)return '';
  const nominal=projectionDistance(a.nominal,b.nominal,out);
  const u=a.hull,v=b.hull;
  let distance;
  if(!nominal)distance=0;
  else if(u.a===u.b&&v.a===v.b)distance=Math.max(0,nominal-(u.a+v.a));
  else distance=projectionDistance(u,v,out);
  if(proof)proof.distance=distance;
  const sized=p.diameter!==null&&q.diameter!==null;
  const sum=((p.diameter??0)+(q.diameter??0))/2;
  if(a.located&&b.located){
    out.nominalDistance=nominal;
    if(sized)out.nominalGap=nominal-sum;
  }
  out.distance=a.complete&&b.complete?distance:null;
  if(out.distance===null||distance===0)out.nx=out.ny=null;
  else {out.nx=out.nx||0;out.ny=out.ny||0}
  const gap=distance-sum;
  if(out.distance!==null&&sized){
    out.gap=gap;
    if(out.required!==null)out.margin=gap-out.required;
  }
  const code=gap < -eps?'SPACING_OVERLAP':gap+eps<Math.max(p.minGap??0,q.minGap??0)?'SPACING_GAP':'';
  out.status=code?'error':out.margin===null?'unknown':'ok';
  return code;
}

// Subtract independent absolute sweep bounds from the centre distance,
// never from a signed gap. A sweep cannot move centres past coincidence.
// The original hull axis remains a useful direction even at saturation.
function ppSweepMeasure(p,q,a,b,base,baseCode,proof,out,eps){
  out.wireA=p.wire;out.wireB=q.wire;
  const total=a.maxSweep===null||b.maxSweep===null?null:a.maxSweep+b.maxSweep;
  const radii=((p.diameter??0)+(q.diameter??0))/2;
  out.baseDistance=base.distance;
  out.distance=base.distance===null||total===null?null:Math.max(0,base.distance-total);
  out.baseGap=base.gap;
  out.gap=out.distance===null||base.gap===null?null:out.distance-radii;
  out.required=base.required;
  out.margin=out.gap===null||out.required===null?null:out.gap-out.required;
  let code=baseCode;
  if(!code&&proof.distance!==null){
    // Unknown nonnegative contributions can only reduce the gap further.
    // This bound can prove a failure, never a pass or an exact measurement.
    const upper=Math.max(0,proof.distance-((a.maxSweep??0)+(b.maxSweep??0)))-radii;
    if(upper < -eps)code='SWEEP_OVERLAP';
    else if(upper+eps<Math.max(p.minGap??0,q.minGap??0))code='SWEEP_GAP';
  }
  out.status=code?'error':out.margin===null?'unknown':'ok';
  out.nx=base.nx;out.ny=base.ny;out.totalSweep=total;
  out.newRisk=!!code&&base.status==='ok';
  return code;
}

// On-demand lookup is independent of the capped list and works after JSON
// serialization. Argument order fixes the sign of the A-to-B normal.
function ppSpacingLookup(geometry,wireA,wireB,sweep){
  if(!geometry?.spacing||wireA===wireB||(sweep&&!geometry.sweep))return null;
  const get=id=>{
    const w=geometry.wires.find(r=>r.wire===id),r=geometry.spacing.rows.find(r=>r.wire===id);
    if(!w||!r)return null;
    return ppSpacingLine(w,geometry.projection.rows.find(t=>t.wire===id),r);
  };
  const a=get(wireA),b=get(wireB);
  if(!a||!b)return null;
  const pair={},proof=sweep?{}:null;
  const code=ppSpacingMeasure(a,b,pair,1e-7,proof);
  if(!sweep)return pair;
  const left=geometry.sweep.rows.find(r=>r.wire===wireA),right=geometry.sweep.rows.find(r=>r.wire===wireB);
  if(!left||!right)return null;
  const out={};
  ppSweepMeasure(a.r,b.r,left,right,pair,code,proof,out,1e-7);
  return out;
}

export function spacingPair(geometry,wireA,wireB){
  return ppSpacingLookup(geometry,wireA,wireB,false);
}

export function sweepPair(geometry,wireA,wireB){
  return ppSpacingLookup(geometry,wireA,wireB,true);
}

export function inspectSpacing(project,geometry,{emit,pairRoom,eps,show}){
  if(project.wireSweep!==undefined&&(!Array.isArray(project.wireSweep)||!Array.isArray(project.wireSpacing)))
    throw Error('线扫检查需要逐线线扫规则和线间距规则。');
  const rows=[],pairs=[],lines=[],rules=new Map();
  const projection=new Map(geometry.projection.rows.map(r=>[r.wire,r]));
  const summary={total:geometry.wires.length,ok:0,errors:0,unknowns:0,pairs:0,checkedPairs:0,unknownPairs:0,
    failedPairs:0,newFailures:0,minGap:null,minMargin:null,omittedPairs:0};
  const spacing={rows,summary,pairs};
  const sweep=project.wireSweep===undefined?null:{rows:[],summary:{...summary},pairs:[]};
  function mark(r,level,code){
    if(r.status!=='error')r.status=level;
    if(!r.codes.includes(code))r.codes.push(code);
  }
  for(const rule of project.wireSpacing){
    if(rules.has(rule.wire))throw Error('线间距规则重复线号 '+rule.wire);
    rules.set(rule.wire,rule);
    if(!projection.has(rule.wire))emit('unknown','SPACING_ORPHAN',
      '线间距规则中的线号 '+rule.wire+' 不在逐线表中。',[],[],[rule.wire]);
  }
  for(const w of geometry.wires){
    const {wire,pad,pin}=w,rule=rules.get(wire);
    const diameter=Number.isFinite(rule?.diameter)&&rule.diameter>0?rule.diameter:null;
    const minGap=Number.isFinite(rule?.minGap)&&rule.minGap>=0?rule.minGap:null;
    const r={wire,pad,pin,diameter,minGap,source:rule?.source??'',nearest:'',gap:null,peer:'',
      nominalGap:null,worstGap:null,required:null,margin:null,violations:0,status:'ok',codes:[]};
    const line=ppSpacingLine(w,projection.get(wire),r);
    rows.push(r);lines.push(line);
    const missing=[];
    if(!line.located)missing.push('有效投影端点');
    const t=projection.get(wire);
    if(!Number.isFinite(t?.diePosition)||!Number.isFinite(t?.landPosition))missing.push('两端位移限值');
    if(diameter===null)missing.push('最大线径');
    if(minGap===null)missing.push('最小线间净距');
    if(missing.length){
      const code=rule?'SPACING_INCOMPLETE':'SPACING_MISSING';
      mark(r,'unknown',code);
      emit('unknown',code,'键合线 '+wire+' 缺少'+(rule?missing.join('、'):'线间距规则')+'，相关线对待核对。',[pad],[pin],[wire]);
    }
  }

  if(sweep){
    const limits=new Map();
    for(const rule of project.wireSweep){
      if(limits.has(rule.wire))throw Error('线扫规则重复线号 '+rule.wire);
      limits.set(rule.wire,rule);
      if(!projection.has(rule.wire))emit('unknown','SWEEP_ORPHAN',
        '线扫规则中的线号 '+rule.wire+' 不在逐线表中。',[],[],[rule.wire]);
    }
    for(const r of rows){
      const {wire,pad,pin}=r,rule=limits.get(wire);
      const maxSweep=Number.isFinite(rule?.maxSweep)&&rule.maxSweep>=0?rule.maxSweep:null;
      const item={wire,pad,pin,maxSweep,source:rule?.source??'',nearest:'',gap:null,peer:'',
        baseGap:null,worstGap:null,required:null,margin:null,violations:0,status:r.status,codes:[...r.codes]};
      sweep.rows.push(item);
      if(maxSweep===null){
        const code=rule?'SWEEP_INCOMPLETE':'SWEEP_MISSING';
        mark(item,'unknown',code);
        emit('unknown',code,'键合线 '+wire+' 缺少'+(rule?'最大横向线扫量':'线扫规则')+'，相关线对待核对。',[pad],[pin],[wire]);
      }
    }
  }

  function compare(r,other,v,code,key){
    if(v.gap!==null&&(r.gap===null||v.gap<r.gap||v.gap===r.gap&&other.wire<r.nearest)){
      r.nearest=other.wire;r.gap=v.gap;
    }
    if(v.margin!==null&&(r.margin===null||v.margin<r.margin||v.margin===r.margin&&other.wire<r.peer)){
      r.peer=other.wire;r[key]=v[key];r.worstGap=v.gap;r.required=v.required;r.margin=v.margin;
    }
    if(code){r.violations++;mark(r,'error',code)}
  }
  function record(data,p,q,pair,code,key){
    const {summary,pairs}=data;
    summary.pairs++;
    if(pairs.length<8192)pairs.push({...pair});
    if(pair.margin!==null)summary.checkedPairs++;
    compare(p,q,pair,code,key);compare(q,p,pair,code,key);
    if(code){
      summary.failedPairs++;
      if(data===sweep?pair.newRisk:pair.nominalGap!==null&&pair.required!==null&&pair.nominalGap+eps>=pair.required)
        summary.newFailures++;
    }
  }
  // The reference lists are bounded, never the scan or its per-wire minima.
  // Evaluate the geometric distance only once for both independent reviews.
  const pair={},proof=sweep?{}:null,swept={};
  for(let i=0;i<lines.length;i++){
    const a=lines[i],p=a.r;
    for(let j=i+1;j<lines.length;j++){
      const b=lines[j],q=b.r,code=ppSpacingMeasure(a,b,pair,eps,proof);
      record(spacing,p,q,pair,code,'nominalGap');
      if(sweep){
        const left=sweep.rows[i],right=sweep.rows[j];
        const risk=ppSweepMeasure(p,q,left,right,pair,code,proof,swept,eps);
        record(sweep,left,right,swept,risk,'baseGap');
        if(!code&&risk&&pairRoom(risk,left,right,lines.length)){
          const gap=swept.gap===null?'':'，外缘净距下界 '+show(swept.gap)+' µm';
          const reason=risk==='SWEEP_OVERLAP'?'线身投影可能重叠':'外缘净距可能小于要求 '+(swept.required??p.minGap??q.minGap)+' µm';
          emit('error',risk,'键合线 '+p.wire+' 与 '+q.wire+' 计入横向线扫后，'+reason+gap+'。',[p.pad,q.pad],[p.pin,q.pin],[p.wire,q.wire]);
        }
      }
      if(!code)continue;
      if(!pairRoom(code,p,q,lines.length))continue;
      const gap=pair.gap===null?'':'，最坏外缘净距 '+show(pair.gap)+' µm';
      const reason=code==='SPACING_OVERLAP'?'线身投影重叠':'外缘净距小于要求 '+(pair.required??p.minGap??q.minGap)+' µm';
      emit('error',code,'键合线 '+p.wire+' 与 '+q.wire+' 的'+reason+gap+'。',[p.pad,q.pad],[p.pin,q.pin],[p.wire,q.wire]);
    }
  }
  function finish({summary,rows,pairs}){
    summary.unknownPairs=summary.pairs-summary.checkedPairs;
    summary.omittedPairs=summary.pairs-pairs.length;
    for(const r of rows){
      if(r.status==='error')summary.errors++;
      else if(r.status==='unknown')summary.unknowns++;
      else summary.ok++;
      if(r.gap!==null)summary.minGap=Math.min(summary.minGap??Infinity,r.gap);
      if(r.margin!==null)summary.minMargin=Math.min(summary.minMargin??Infinity,r.margin);
    }
  }
  finish(spacing);
  if(sweep){finish(sweep);geometry.sweep=sweep}
  return spacing;
}
