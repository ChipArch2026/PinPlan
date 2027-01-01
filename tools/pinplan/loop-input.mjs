import { createWireRuleTable } from './tolerance-input.mjs';

// The intermediate coordinates are absolute µm, in bond order. Their
// endpoints are supplied by the existing die and lead landing calculations.
function ppLoopPoints(value,label,csv,measure){
  if(value==null)return null;
  if(csv){
    if(!value.trim())return null;
    value=value.split('|').map(s=>s.trim().split(/ +/));
  }
  if(!Array.isArray(value)||!value.length||value.length>16)
    throw Error(label+' points 需要 1 至 16 个中间点，资料未知时留空');
  return Array.from(value,(p,i)=>{
    const where=label+' points 第 '+(i+1)+' 点';
    if(!Array.isArray(p)||p.length!==3)throw Error(where+' 需要 x y z 三个坐标');
    return Array.from(p,(v,j)=>{
      const x=measure(v,'xyz'[j],where,true);
      if(x===null)throw Error(where+' 的坐标不能留空');
      return x;
    });
  });
}
export function loopPathText(points){
  return points==null?'':points.map(p=>p.join(' ')).join('|');
}
const ppLoopInput=createWireRuleTable('三维线弧规则',{
  dieZ:['裸片Z','裸片端Z','裸片高度','裸片端高度','起点Z','起点高度'],
  landZ:['封装Z','封装端Z','封装高度','封装端高度','终点Z','终点高度'],
  minHeight:['最小弧高','最低弧高','弧高下限','最小线弧高度'],
  maxHeight:['最大弧高','最高弧高','弧高上限','最大线弧高度'],
  points:['中间点','控制点','三维中间点','线弧中间点','线弧控制点','中间点坐标']
},{
  signed:['dieZ','landZ'],parse:{points:ppLoopPoints},format:{points:loopPathText},
  validate({minHeight,maxHeight},label){
    if(minHeight!==null&&maxHeight!==null&&minHeight>maxHeight)
      throw Error(label+' minHeight 最小弧高不能大于 maxHeight 最大弧高');
  }
});
export function normalizeWireLoops(raw){return ppLoopInput.rows(raw)}
export function parseLoopCSV(text){return ppLoopInput.read(text)}
export function loopCSV(rows){return ppLoopInput.write(rows)}
