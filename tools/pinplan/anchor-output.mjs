import { normalizeAnchors } from './anchor-input.mjs';
import { anchorPair } from './anchor-pair.mjs';
import { anchorSpace } from './anchor-space.mjs';
import { anchorHeights } from './anchor-height.mjs';
import { endpointCSV } from './dual-output.mjs';

// Preflight both lists together before solving any case. A sliced assembly
// report cannot stand in for the full set of combinations.
function ppAnchorBatch(g){
  if(!g?.assembly||!g.projection)throw Error('双端定位联检需提供 assembly 装配公差和逐线投影公差。');
  const {summary,pairs,details}=g.assembly,loops=g.loops.rows,structures=g.space.rules;
  const n=loops.length,np=n*(n-1)/2,ns=n*structures.length;
  const note='请按线号逐项回查。';
  if(np+ns>8192||summary.pairs+summary.checks>8192||summary.omitted||summary.omittedPairs)
    throw Error('双端定位联检批量上限为线对与结构合计 8192 项，不能仅复核已列出的部分明细。'+note);
  if(np!==summary.pairs||np!==pairs.length||ns!==summary.checks||ns!==details.length)
    throw Error('双端定位联检需要完整的装配线对和结构明细。');
  const segments=loops.map(r=>Math.max(1,(r.path?.length??0)-1));
  let work=0,p=0,s=0;
  for(const [i,loop] of loops.entries()){
    for(let j=i+1;j<n;j++){
      const row=pairs[p++];
      if(!row||row.wireA!==loop.wire||row.wireB!==loops[j].wire)
        throw Error('装配线对与线弧顺序不一致。');
      work+=segments[i]*segments[j];
    }
    for(const rule of structures){
      const row=details[s++];
      if(!row||row.wire!==loop.wire||row.id!==rule.id||row.kind!==rule.kind)
        throw Error('装配结构明细与线弧或结构表顺序不一致。');
      const edges=rule.kind==='prism'?(rule.points?.length??1):
        rule.kind==='cavity'||rule.kind==='lid'?1:4;
      work+=segments[i]*edges;
    }
    if(work>100000)throw Error('双端定位联检批量上限为段×段与段×边合计 100000 个组合。'+note);
  }
  return {pairs,details};
}

export function anchorStudy(g,rules){
  const {pairs,details}=ppAnchorBatch(g),limits=normalizeAnchors(rules);
  const rows=[],summary={total:pairs.length+details.length,pairs:pairs.length,structures:details.length,
    certified:0,witness:0,unresolved:0,unknown:0,minMargin:null};
  function record(row,wire,peer,kind){
    if(!row||row.wire!==wire||row.peer!==peer||row.kind!==kind||
       !['certified','witness','unresolved','unknown'].includes(row.status)||
       (row.status!=='unknown'&&(![row.required,row.lower,row.upper,row.margin].every(Number.isFinite)||row.lower>row.upper)))
      throw Error('双端定位联检结果无效，请逐项回查 '+wire+' 与 '+peer+'。');
    rows.push(row);
    summary[row.status]++;
    if(row.status!=='unknown')summary.minMargin=Math.min(summary.minMargin??Infinity,row.margin);
  }
  for(const {wireA,wireB} of pairs)record(anchorPair(g,limits,wireA,wireB),wireA,wireB,'pair');
  for(const {wire,id,kind} of details)record(anchorSpace(g,limits,wire,id),wire,id,kind);
  const heights=anchorHeights(g,limits);
  summary.heightSummary=heights.summary;
  return {
    tool:'PinPlan 2.7.0',units:'µm',
    scope:'按线对、线与结构的顺序独立复核。端点 XY 使用逐线圆盘，端点 Z 使用双向偏差，线弧中间点 XY 固定，Z 和结构位移按装配公差。nominal 为标称值，fixed 为固定端点时的可达值，lower 为证明下界，upper 为当前可达样本值，margin 为 upper 减要求，minMargin 取最小已知样本余量。certified 为已证满足，witness 为可达超限，unresolved 为区间未决，unknown 为资料不足。peer 为对照线号或结构编号。dieShift、landShift 是裸片端和封装端平移向量，wireShift 为中间点 Z 位移，other 前缀对应对照线，shift 是结构平移向量。point 和 boundary 为最近点，段号从 1 起。弧高以两端较高者为基准，区间和状态单列于 heights，不计入净距项数。各项最不利位置可能不同。未叠加二维线扫或实际形变。',
    rules:limits,assembly:{...g.assembly.rules},
    positions:g.projection.rows.map(({wire,diePosition,landPosition})=>({wire,diePosition,landPosition})),
    summary,rows,heights
  };
}

// The fixed-end screening stays visible in baseSummary. New evidence is
// counted independently, including unresolved intervals and height checks.
export function anchorOverview(base,summary){
  const heights=summary.heightSummary;
  return {...base,errors:base.errors+summary.witness+heights.witness,
    unknowns:base.unknowns+summary.unresolved+summary.unknown+heights.unknown};
}

export function anchorJSON(study){return JSON.stringify(study,null,2)+'\n'}

export function anchorCSV(study){
  const header='wire,peer,kind,nominal,fixed,required,lower,upper,margin,status,dieShift,landShift,wireShift,otherDieShift,otherLandShift,otherWireShift,shift,segment,segmentB,point,boundary,face';
  const columns=header.split(',');
  const text=new Set(['wire','peer','kind','status','face']);
  const vectors=new Set(['dieShift','landShift','otherDieShift','otherLandShift','shift','point','boundary']);
  const rows=study.rows.map(row=>{
    const out={};
    for(const key of columns){
      const v=row[key];
      if(v==null){out[key]=null;continue}
      if(text.has(key)){
        if(typeof v!=='string'||/[\p{Cc}\p{Cf}\p{Cs}\u2028\u2029]/u.test(v)||
           /^[=+\-@]/.test(v.normalize('NFKC').trimStart()))
          throw Error('双端定位联检 CSV 的 '+key+' 含无效文本或公式前缀。');
        out[key]=v;
      }else if(vectors.has(key)){
        if(!Array.isArray(v)||v.length!==3||!Array.from(v).every(Number.isFinite))
          throw Error('双端定位联检 CSV 的 '+key+' 需要三个有限坐标。');
        out[key]=v.join(' ');
      }else{
        if(!Number.isFinite(v))throw Error('双端定位联检 CSV 的 '+key+' 应为有限数值。');
        out[key]=v;
      }
    }
    return out;
  });
  return endpointCSV(rows,header);
}
