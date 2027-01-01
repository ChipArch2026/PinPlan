import { endpointCSV } from './dual-output.mjs';

// Stabilize computed distances across JS engines only at export. Keep the
// supplied diameters, spacing limits and full-precision decisions intact.
function ppSpacingDistance(v,precision=10){
  return Number.isFinite(v)?Number(v.toFixed(precision))||0:v;
}
function ppSpacingRows(rows){
  return rows.map(r=>({...r,gap:ppSpacingDistance(r.gap),nominalGap:ppSpacingDistance(r.nominalGap),
    worstGap:ppSpacingDistance(r.worstGap),margin:ppSpacingDistance(r.margin)}));
}
function ppSpacingPairs(pairs){
  return pairs.map(p=>({...p,nominalDistance:ppSpacingDistance(p.nominalDistance),distance:ppSpacingDistance(p.distance),
    nominalGap:ppSpacingDistance(p.nominalGap),gap:ppSpacingDistance(p.gap),margin:ppSpacingDistance(p.margin),
    nx:ppSpacingDistance(p.nx,12),ny:ppSpacingDistance(p.ny,12)}));
}
export function spacingForFile(spacing){
  const {summary,rows,pairs}=spacing;
  return {rows:ppSpacingRows(rows),pairs:ppSpacingPairs(pairs),summary:{...summary,
    minGap:ppSpacingDistance(summary.minGap),minMargin:ppSpacingDistance(summary.minMargin)}};
}
export function spacingCheckCSV(spacing){
  return endpointCSV(ppSpacingRows(spacing.rows),'wire,pad,pin,diameter,minGap,source,nearest,gap,peer,nominalGap,worstGap,required,margin,violations,status,codes');
}
export function spacingPairsCSV(spacing){
  return endpointCSV(ppSpacingPairs(spacing.pairs),'wireA,wireB,nominalDistance,distance,nominalGap,gap,required,margin,status');
}
