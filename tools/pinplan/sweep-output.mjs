import { endpointCSV } from './dual-output.mjs';

// Keep the declared maxSweep, required gap and original decisions unchanged.
// Only derived distances and direction cosines are rounded for interchange.
function ppSweepFileNumber(v,digits=10){
  return Number.isFinite(v)?Number(v.toFixed(digits))||0:v;
}
function ppSweepRows(rows){
  return rows.map(r=>({...r,gap:ppSweepFileNumber(r.gap),baseGap:ppSweepFileNumber(r.baseGap),
    worstGap:ppSweepFileNumber(r.worstGap),margin:ppSweepFileNumber(r.margin)}));
}
function ppSweepPairs(pairs){
  return pairs.map(p=>({...p,baseDistance:ppSweepFileNumber(p.baseDistance),totalSweep:ppSweepFileNumber(p.totalSweep),
    distance:ppSweepFileNumber(p.distance),baseGap:ppSweepFileNumber(p.baseGap),gap:ppSweepFileNumber(p.gap),
    margin:ppSweepFileNumber(p.margin),nx:ppSweepFileNumber(p.nx,12),ny:ppSweepFileNumber(p.ny,12)}));
}
export function sweepForFile(sweep){
  const {rows,pairs,summary}=sweep;
  return {rows:ppSweepRows(rows),pairs:ppSweepPairs(pairs),summary:{...summary,
    minGap:ppSweepFileNumber(summary.minGap),minMargin:ppSweepFileNumber(summary.minMargin)}};
}
export function sweepCheckCSV(sweep){
  return endpointCSV(ppSweepRows(sweep.rows),'wire,pad,pin,maxSweep,source,nearest,gap,peer,baseGap,worstGap,required,margin,violations,status,codes');
}
export function sweepPairsCSV(sweep){
  return endpointCSV(ppSweepPairs(sweep.pairs),'wireA,wireB,baseDistance,totalSweep,distance,baseGap,gap,required,margin,newRisk,status');
}
