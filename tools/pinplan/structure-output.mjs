import { structureProof } from './structure-proof.mjs';
import { endpointCSV } from './dual-output.mjs';

// Count the entire batch before computing a single proof. An assembly list
// capped for display must never be treated as a complete certification run.
function ppStructureBatch(g){
  const assembly=g?.assembly;
  if(!assembly)throw Error('结构复核需先启用 assembly 装配公差。');
  const {summary,details}=assembly,loops=g.loops.rows,structures=g.space.rules;
  const count=loops.length*structures.length;
  const single='请改为按线号和结构编号逐项回查。';
  if(count>8192||summary.checks>8192||summary.omitted)
    throw Error('结构复核批量上限为 8192 项，不能仅复核已列出的部分明细。'+single);
  if(count!==summary.checks||count!==details.length)
    throw Error('结构复核需要完整的装配结构明细。'+single);
  let cost=0,index=0;
  for(const loop of loops){
    const segments=Math.max(1,(loop.path?.length??0)-1);
    for(const rule of structures){
      const entry=details[index++];
      if(!entry||entry.wire!==loop.wire||entry.id!==rule.id||entry.kind!==rule.kind)
        throw Error('装配明细与线弧或结构表顺序不一致。'+single);
      const edges=rule.kind==='prism'?rule.points?.length??1:
        rule.kind==='cavity'||rule.kind==='lid'?1:4;
      cost+=segments*edges;
      if(cost>100000)throw Error('结构复核批量上限为 100000 段×边。'+single);
    }
  }
  return details;
}

// Float bounds and witness coordinates are intentionally left unrounded.
// The original screening findings and exit status remain independent.
export function structureStudy(geometry){
  const details=ppStructureBatch(geometry);
  const summary={total:details.length,certified:0,witness:0,unresolved:0,unknown:0,minMargin:null};
  const rows=details.map(({wire,id,kind})=>{
    const row=structureProof(geometry,wire,id);
    if(!row||row.wire!==wire||row.id!==id||row.kind!==kind||
       !['certified','witness','unresolved','unknown'].includes(row.status))
      throw Error('结构复核结果无效，请逐项回查 '+wire+' 与 '+id+'。');
    summary[row.status]++;
    if(Number.isFinite(row.margin))summary.minMargin=Math.min(summary.minMargin??Infinity,row.margin);
    return row;
  });
  return {
    tool:'PinPlan 2.7.0',units:'µm',
    scope:'按线弧与结构顺序复核装配公差下的线身净空。nominal 为标称值，budget 为统一预留下界，lower 为证明下界，upper 为可达样本净空。margin 为 upper 减要求，minMargin 取所有已知样本余量的最小值。certified 表示已证明满足，witness 表示找到超限样本，unresolved 表示尚不能判定，unknown 表示资料不足。shift 为结构平移向量，wireShift 为各中间点统一采用的 Z 位移。point 和 boundary 为偏移后的最近点，段号和侧面编号从 1 开始。复核不改变原装配筛查或退出码。',
    rules:{...geometry.assembly.rules},summary,rows
  };
}

export function structureJSON(study){
  return JSON.stringify(study,null,2)+'\n';
}

export function structureCSV(study){
  const header='wire,id,kind,nominal,budget,required,lower,upper,margin,status,shift,wireShift,segment,point,boundary,face';
  const columns=header.split(',');
  const text=new Set(['wire','id','kind','status','face']),vectors=new Set(['shift','point','boundary']);
  const rows=study.rows.map(row=>{
    const out={};
    for(const key of columns){
      const v=row[key];
      if(v==null){out[key]=null;continue}
      if(text.has(key)){
        if(typeof v!=='string'||/[\p{Cc}\p{Cf}\p{Cs}\u2028\u2029]/u.test(v)||
           /^[=+\-@]/.test(v.normalize('NFKC').trimStart()))
          throw Error('结构复核 CSV 的 '+key+' 含无效文本或公式前缀。');
        out[key]=v;
      }else if(vectors.has(key)){
        if(!Array.isArray(v)||v.length!==3||!Array.from(v).every(Number.isFinite))
          throw Error('结构复核 CSV 的 '+key+' 需要三个有限坐标。');
        out[key]=v.join(' ');
      }else{
        if(!Number.isFinite(v))throw Error('结构复核 CSV 的 '+key+' 应为有限数值。');
        out[key]=v;
      }
    }
    return out;
  });
  return endpointCSV(rows,header);
}
