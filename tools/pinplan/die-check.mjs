import { reviewBallPairs } from './landing-check.mjs';

// Opening centres and extents have already been transformed to the top view.
// Apply global ball offsets once, to the derived wire only. An invalid source
// stays suppressed even if its window object retains reference coordinates.
export function inspectDie(project,wires,{emit,pairRoom,eps,show}) {
  const known=Number.isFinite;
  const number=v=>known(v)?v:null;
  const positive=v=>known(v)&&v>0?v:null;
  const limit=v=>known(v)&&v>=0?v:null;
  const rows=[],balls=[],rules=new Map(),ids=new Set(wires.map(w=>w.wire));
  const summary={total:wires.length,ok:0,errors:0,unknowns:0,minMargin:null,minGap:null,minGapMargin:null};
  const boundsKnown=positive(project.asic.dieWidth)!==null&&positive(project.asic.dieHeight)!==null;
  const label=r=>'键合线 '+r.wire+'（裸片端 '+r.pad+' / '+r.windowId+'）';
  function mark(r,level,code) {
    if(r.status!=='error')r.status=level;
    if(!r.codes.includes(code))r.codes.push(code);
  }
  for(const rule of project.die){
    const {wire}=rule;
    if(rules.has(wire))throw Error('裸片落点规则重复线号 '+wire);
    rules.set(wire,rule);
    if(!ids.has(wire))emit('unknown','DIE_RULE_ORPHAN','裸片落点规则中的线号 '+wire+' 不在逐线表中。',[],[],[wire]);
  }
  for(const w of wires){
    const {wire,pad,pin,windowId,window}=w,rule=rules.get(wire);
    const cx=number(window?.x),cy=number(window?.y);
    const width=positive(window?.width),height=positive(window?.height);
    const valid=!window?.code&&[w.x1,w.y1,cx,cy,width,height].every(known);
    const dx=number(rule?.dx),dy=number(rule?.dy),diameter=positive(rule?.diameter);
    const minEdge=limit(rule?.minEdge),minGap=limit(rule?.minGap);
    const x=valid&&dx!==null?cx+dx:null,y=valid&&dy!==null?cy+dy:null;
    if(x===null||y===null)w.x1=w.y1=null;
    else {w.x1=x;w.y1=y}
    const r={wire,pad,pin,windowId,x,y,cx,cy,dx,dy,width,height,diameter,minEdge,minGap,
      left:null,right:null,bottom:null,top:null,edge:null,margin:null,
      usableWidth:null,usableHeight:null,fits:null,
      gap:null,nearest:'',gapRule:null,gapMargin:null,worstGapMargin:null,worstNeighbor:'',
      status:'ok',codes:[]};
    rows.push(r);
    function report(level,code,why){
      mark(r,level,code);
      emit(level,code,label(r)+'　'+why,[pad],[pin],[wire]);
    }
    const pending=(code,why)=>report('unknown',code,why);
    const problem=(code,why)=>report('error',code,why);
    if(!valid)pending('DIE_ENDPOINT','缺少可核对的独立焊窗或有效的键合线起点。');
    if(!rule){
      pending('DIE_RULE_MISSING','没有对应的裸片落点规则。请补充焊球偏移、直径与净距。');
      continue;
    }
    const missing=[];
    for(const [v,k] of [[dx,'球心偏移 X'],[dy,'球心偏移 Y'],[diameter,'焊球直径'],
      [minEdge,'最小窗边净距'],[minGap,'球间净距']])if(v===null)missing.push(k);
    if(missing.length)pending('DIE_RULE_INCOMPLETE','裸片落点规则缺少'+missing.join('、')+'。');
    if(!boundsKnown)pending('DIE_BOUNDS_UNKNOWN','缺少裸片尺寸，焊窗边界待核对。');
    if(!valid)continue;

    // A zero-size centre interval permits one exact coordinate. A negative
    // interval is clamped for display only, never for deciding feasibility.
    if(diameter!==null&&minEdge!==null){
      const need=diameter+2*minEdge;
      r.usableWidth=Math.max(0,width-need);
      r.usableHeight=Math.max(0,height-need);
      r.fits=Math.min(width,height)/2+eps>=need/2;
    }
    if(dx!==null&&diameter!==null){
      r.left=width/2+dx-diameter/2;
      r.right=width/2-dx-diameter/2;
    }
    if(dy!==null&&diameter!==null){
      r.bottom=height/2+dy-diameter/2;
      r.top=height/2-dy-diameter/2;
    }
    const edges=[r.left,r.right,r.bottom,r.top].filter(known);
    const tight=edges.length?Math.min(...edges):null;
    if(edges.length===4){
      r.edge=tight;
      if(minEdge!==null)r.margin=tight-minEdge;
      balls.push(r);
    }
    if((dx!==null&&Math.abs(dx)>width/2+eps)||(dy!==null&&Math.abs(dy)>height/2+eps))
      problem('DIE_CENTER_OUTSIDE','焊球中心超出焊窗。');
    else if(tight!==null&&tight < -eps)
      problem('DIE_BALL_OUTSIDE','焊球外缘越出焊窗，窗边净距 '+show(tight)+' µm。');
    else if(tight!==null&&minEdge!==null&&tight+eps<minEdge)
      problem('DIE_EDGE','焊球窗边净距 '+show(tight)+' µm，小于要求 '+minEdge+' µm。');
    else if(r.fits===false)
      problem('DIE_NO_FIT','焊窗无法容纳指定直径及最小窗边净距的焊球。');
  }
  return reviewBallPairs(rows,balls,summary,{prefix:'DIE',mark,label,emit,pairRoom,eps,show});
}

// Only the two endpoint assessments contribute to status. Projection checks
// remain independent. Known margins remain useful even for incomplete rows.
export function combineEndpoints(die,landing) {
  const byWire=new Map(landing.rows.map(r=>[r.wire,r]));
  const rows=[],summary={total:die.rows.length,ok:0,errors:0,unknowns:0,minMargin:null};
  for(const d of die.rows){
    const {wire,pad,pin,windowId}=d,l=byWire.get(wire);
    const dieStatus=d.status,landStatus=l?.status??'unknown';
    const states=[dieStatus,landStatus];
    const status=states.includes('error')?'error':states.includes('unknown')?'unknown':'ok';
    const dieMargin=d.margin,landMargin=l?.margin??null;
    const dieGapMargin=d.worstGapMargin,landGapMargin=l?.worstGapMargin??null;
    let limiting='',margin=null;
    for(const [key,value] of [['dieEdge',dieMargin],['dieGap',dieGapMargin],
      ['landEdge',landMargin],['landGap',landGapMargin]]){
      if(Number.isFinite(value)&&(margin===null||value<margin)){limiting=key;margin=value}
    }
    rows.push({wire,pad,pin,windowId,dieStatus,landStatus,status,
      dieMargin,landMargin,dieGapMargin,landGapMargin,limiting,margin});
    if(margin!==null&&(summary.minMargin===null||margin<summary.minMargin))summary.minMargin=margin;
    if(status==='error')summary.errors++;
    else if(status==='unknown')summary.unknowns++;
    else summary.ok++;
  }
  return {rows,summary};
}
