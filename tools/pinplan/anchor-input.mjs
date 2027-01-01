import { createWireRuleTable } from './tolerance-input.mjs';

// dieZ and landZ are unsigned tolerances. The per-wire reference heights
// remain in wireLoops and the lateral radii remain in tolerances.
const ppAnchorInput=createWireRuleTable('双端定位公差',{
  dieZ:['裸片Z','裸片端Z','裸片端Z公差','裸片端Z偏差','裸片端高度偏差','裸片端高度公差','裸片端高度偏差上限'],
  landZ:['封装Z','封装端Z','封装端Z公差','封装端Z偏差','封装端高度偏差','封装端高度公差','封装端高度偏差上限']
},{
  idKey:null,maxRows:1,
  validateAll(rows){
    if(rows.length!==1)throw Error('双端定位公差表需要且仅允许 1 行工程级数据。');
  }
});
export function normalizeAnchors(raw){return ppAnchorInput.rows([raw])[0]}
export function parseAnchorsCSV(text){return ppAnchorInput.read(text)[0]}
export function anchorsCSV(obj){return ppAnchorInput.write([obj])}
