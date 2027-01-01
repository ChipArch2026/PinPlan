import { endpointCSV } from './dual-output.mjs';
import { loopPathText } from './loop-input.mjs';

// Preserve declared limits, absolute path coordinates and status. Stabilize
// only derived dimensions and closest points, after all checks are complete.
function ppLoopFileNumber(v){
  return Number.isFinite(v)?Number(v.toFixed(10))||0:v;
}
function ppLoopFileRows(rows){
  return rows.map(r=>({...r,height:ppLoopFileNumber(r.height),heightMargin:ppLoopFileNumber(r.heightMargin),
    length:ppLoopFileNumber(r.length),gap:ppLoopFileNumber(r.gap),worstGap:ppLoopFileNumber(r.worstGap),
    margin:ppLoopFileNumber(r.margin)}));
}
function ppLoopFilePairs(pairs){
  const point=p=>p==null?null:p.map(ppLoopFileNumber);
  return pairs.map(p=>({...p,distance:ppLoopFileNumber(p.distance),gap:ppLoopFileNumber(p.gap),
    margin:ppLoopFileNumber(p.margin),pointA:point(p.pointA),pointB:point(p.pointB)}));
}
export function loopForFile(loops){
  const {rows,pairs,summary:s}=loops;
  return {rows:ppLoopFileRows(rows),pairs:ppLoopFilePairs(pairs),summary:{...s,
    maxHeight:ppLoopFileNumber(s.maxHeight),minHeightMargin:ppLoopFileNumber(s.minHeightMargin),
    minGap:ppLoopFileNumber(s.minGap),minMargin:ppLoopFileNumber(s.minMargin)}};
}
export function loopCheckCSV(loops){
  const rows=ppLoopFileRows(loops.rows).map(r=>({...r,path:loopPathText(r.path)}));
  return endpointCSV(rows,'wire,pad,pin,dieZ,landZ,minHeight,maxHeight,source,path,height,heightMargin,length,nearest,gap,peer,worstGap,required,margin,violations,status,codes');
}
export function loopPairsCSV(loops){
  const pairs=ppLoopFilePairs(loops.pairs).map(p=>({...p,pointA:p.pointA?.join(' '),pointB:p.pointB?.join(' ')}));
  return endpointCSV(pairs,'wireA,wireB,distance,gap,required,margin,status,pointA,pointB,segmentA,segmentB');
}
