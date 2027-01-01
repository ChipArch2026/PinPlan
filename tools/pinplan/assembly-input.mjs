import { createWireRuleTable } from './tolerance-input.mjs';

// One object per project. There is deliberately no wire or structure ID.
// A missing tolerance remains unknown, even when the other two are zero.
const ppAssemblyInput=createWireRuleTable('装配公差',{
  xy:['结构XY','XY公差','XY定位公差','结构XY公差','结构XY定位公差','水平位移','水平位移上限','水平径向位移上限','水平平移上限'],
  lidZ:['盖板Z','盖板Z公差','盖板高度公差','盖板高度偏差','盖板高度偏差上限','盖板高度','盖板偏差'],
  loopZ:['线弧Z','线弧Z公差','线弧高度公差','线弧高度偏差','弧高公差','中间点Z','中间点Z公差','中间点Z偏差','线弧中间点Z公差']
},{
  idKey:null,maxRows:1,
  validateAll(rows){
    if(rows.length!==1)throw Error('装配公差表需要且仅允许 1 行工程级数据。');
  }
});
export function normalizeAssembly(raw){return ppAssemblyInput.rows([raw])[0]}
export function parseAssemblyCSV(text){return ppAssemblyInput.read(text)[0]}
export function assemblyCSV(obj){return ppAssemblyInput.write([obj])}
