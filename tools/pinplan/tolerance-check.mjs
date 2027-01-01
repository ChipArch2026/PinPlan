import { combineEndpoints } from './die-check.mjs';

// Each ball centre may move independently within a disk in the top view.
// These envelopes affect edge and pair clearances, never the nominal wires.
export function inspectTolerances(project,geometry,{emit,pairRoom,eps,show}){
  const rules=new Map(),ids=new Set(geometry.dual.rows.map(r=>r.wire));
  const known=Number.isFinite;
  const valid=v=>known(v)&&v>=0?v:null;
  const minimum=(a,b)=>a===null?b:b===null?a:Math.min(a,b);
  const pairs=n=>n*(n-1)/2||0;
  const sides=['left','right','bottom','top'];
  const distances=[...sides,'edge','outerEdge','keepoutEdge'];
  const violation=(gap,limit)=>gap < -eps||(known(limit)&&gap+eps<limit);
  function mark(r,level,code){
    if(r.status!=='error')r.status=level;
    if(!r.codes.includes(code))r.codes.push(code);
  }
  for(const t of project.tolerances){
    if(rules.has(t.wire))throw Error('公差表重复线号 '+t.wire);
    rules.set(t.wire,t);
    if(!ids.has(t.wire))emit('unknown','TOL_RULE_ORPHAN','公差表中的线号 '+t.wire+' 不在逐线表中。',[],[],[t.wire]);
  }

  function review(nominal,side){
    const die=side==='die',prefix=die?'TOL_DIE_':'TOL_LAND_',name=die?'裸片端':'封装端';
    const rows=[],balls=[];
    const summary={total:nominal.rows.length,ok:0,errors:0,unknowns:0,minMargin:null,minGap:null,minGapMargin:null};
    const label=r=>'键合线 '+r.wire+'（'+name+'）';
    for(const n of nominal.rows){
      const t=rules.get(n.wire),position=valid(t?.[side+'Position']),diameterPlus=valid(t?.[side+'DiameterPlus']);
      const allowance=position!==null&&diameterPlus!==null?position+diameterPlus/2:null;
      const maxDiameter=known(n.diameter)&&diameterPlus!==null?n.diameter+diameterPlus:null;
      const r={...n,codes:[...n.codes],position,diameterPlus,source:t?.source??'',maxDiameter,allowance,
        nominalEdge:n.edge,nominalGap:n.gap,nominalStatus:n.status,
        gap:null,nearest:'',gapRule:null,gapMargin:null,worstNeighbor:'',worstGapMargin:null};
      if(n.edgePoint)r.edgePoint=[...n.edgePoint];
      rows.push(r);
      function issue(level,code,why){
        mark(r,level,code);
        emit(level,code,label(r)+'　'+why,[r.pad],[r.pin],[r.wire]);
      }
      if(!t){
        // One missing row concerns both ends, but warrants only one message.
        mark(r,'unknown','TOL_RULE_MISSING');
        if(die)emit('unknown','TOL_RULE_MISSING','键合线 '+r.wire+' 缺少两端公差记录。',[r.pad],[r.pin],[r.wire]);
      }else if(allowance===null){
        const missing=[];
        if(position===null)missing.push('最大中心位移');
        if(diameterPlus===null)missing.push('直径正公差');
        issue('unknown',prefix+'INCOMPLETE','缺少'+missing.join('、')+'，最坏净距待核对。');
      }

      for(const field of distances)if(field in n)
        r[field]=known(n[field])&&allowance!==null?n[field]-allowance:null;
      r.margin=known(r.edge)&&known(r.minEdge)?r.edge-r.minEdge:null;
      // Incomplete nonnegative inputs supply a lower bound on consumption,
      // never an exact clearance or evidence of passing a rule.
      const consumed=(position??0)+(diameterPlus??0)/2;
      if(die){
        r.usableWidth=r.usableHeight=r.fits=null;
        if(n.fits!==null){
          const need=n.diameter+2*(n.minEdge+consumed);
          const fits=Math.min(n.width,n.height)/2+eps>=need/2;
          if(allowance!==null){
            r.usableWidth=Math.max(0,n.width-need);
            r.usableHeight=Math.max(0,n.height-need);
            r.fits=fits;
          }else if(!fits)r.fits=false;
        }
      }
      // Check outer boundary and exclusions independently. A nominal issue
      // on one must not hide a new violation on the other or a new pair.
      function edgeCheck(edge,code,what){
        if(!known(edge)||violation(edge,n.minEdge)||!violation(edge-consumed,n.minEdge))return false;
        const value=show(edge-consumed),note=allowance===null?'至多为 ':'为 ';
        const why=edge-consumed < -eps?'，焊球外缘越界。':'，小于要求 '+n.minEdge+' µm。';
        issue('error',prefix+code,'计入公差后，'+what+'净距'+note+value+' µm'+why);
        return true;
      }
      const outer=n.outerEdge??sides.reduce((v,k)=>minimum(v,n[k]),null);
      const boundary=edgeCheck(outer,'EDGE',die?'窗边':'外框');
      if(die&&r.fits===false&&n.fits===true&&!boundary&&(!known(outer)||!violation(outer,n.minEdge)))
        issue('error',prefix+'NO_FIT','计入公差后，焊窗无法容纳焊球和要求的边距。');
      if(!die)edgeCheck(n.keepoutEdge,'KEEPOUT_EDGE','至禁入区 '+n.keepoutId+' 的');
      if([n.x,n.y,n.diameter].every(known))
        balls.push({row:r,move:position??0,size:maxDiameter??n.diameter,exact:allowance!==null});
    }

    function compare(r,other,gap,required,margin){
      if(r.gap===null||gap<r.gap||gap===r.gap&&other.wire<r.nearest){
        r.gap=gap;r.nearest=other.wire;r.gapRule=required;r.gapMargin=margin;
      }
      if(margin!==null&&(r.worstGapMargin===null||margin<r.worstGapMargin||
        margin===r.worstGapMargin&&other.wire<r.worstNeighbor)){
        r.worstGapMargin=margin;r.worstNeighbor=other.wire;
      }
    }
    const overlapCode=prefix+'OVERLAP',gapCode=prefix+'GAP';
    // The nearest neighbour may change. Scan every pair once and keep only
    // per-wire minima. Beyond coincident centres no further approach is possible.
    for(let i=0;i<balls.length;i++){
      const a=balls[i],p=a.row;
      for(let j=i+1;j<balls.length;j++){
        const b=balls[j],q=b.row,dx=p.x-q.x,dy=p.y-q.y;
        const distance=Math.sqrt(dx*dx+dy*dy);
        const gap=Math.max(0,distance-(a.move+b.move))-(a.size+b.size)/2;
        const limit=Math.max(p.minGap??0,q.minGap??0),exact=a.exact&&b.exact;
        if(exact){
          const required=p.minGap===null||q.minGap===null?null:limit;
          const margin=required===null?null:gap-required;
          compare(p,q,gap,required,margin);compare(q,p,gap,required,margin);
        }
        // Suppress only the identical nominal pair, not every pair involving
        // a ball which already failed elsewhere. A known one-sided limit counts.
        if(!violation(gap,limit)||violation(distance-(p.diameter+q.diameter)/2,limit))continue;
        const overlap=gap < -eps,code=overlap?overlapCode:gapCode;
        mark(p,'error',code);mark(q,'error',code);
        if(!pairRoom(code,p,q,balls.length))continue;
        const reason=overlap?'，焊球重叠。':'，小于要求 '+limit+' µm。';
        emit('error',code,label(p)+' 与 '+label(q)+' 计入公差后，焊球净距'+(exact?'为 ':'至多为 ')+
          show(gap)+' µm'+reason,[p.pad,q.pad],[p.pin,q.pin],[p.wire,q.wire]);
      }
    }
    for(const r of rows){
      summary.minMargin=minimum(summary.minMargin,r.margin);
      summary.minGap=minimum(summary.minGap,r.gap);
      summary.minGapMargin=minimum(summary.minGapMargin,r.worstGapMargin);
      if(r.status==='error')summary.errors++;
      else if(r.status==='unknown')summary.unknowns++;
      else summary.ok++;
    }
    summary.pairs=pairs(rows.length);
    summary.measuredPairs=pairs(balls.filter(b=>b.exact).length);
    summary.ruledPairs=pairs(balls.filter(b=>b.exact&&known(b.row.minGap)).length);
    summary.unknownPairs=summary.pairs-summary.ruledPairs;
    return {rows,summary};
  }

  const die=review(geometry.die,'die'),landing=review(geometry.landing,'land');
  const {rows,summary}=combineEndpoints(die,landing);
  const original=new Map(geometry.dual.rows.map(n=>[n.wire,n]));
  summary.newErrors=0;
  for(const r of rows){
    const n=original.get(r.wire);
    r.nominalStatus=n.status;r.nominalMargin=n.margin;
    if(n.status==='ok'&&r.status==='error')summary.newErrors++;
  }
  return {die,landing,rows,summary};
}
