import { toleranceCSV } from './tolerance-input.mjs';
import { endpointCSV, toleranceSheet } from './dual-output.mjs';

export function toleranceCheckCSV(t){
 return endpointCSV(t.rows,'wire,pad,pin,windowId,nominalStatus,nominalMargin,dieStatus,landStatus,dieMargin,landMargin,dieGapMargin,landGapMargin,limiting,margin,status');
}

export function toleranceArtifacts(project,t){
 const ends=[],windows=new Map(t.rows.map(r=>[r.wire,r.windowId]));
 for(const side of ['die','landing'])for(const row of t[side].rows)ends.push({side,...row,windowId:windows.get(row.wire)});
 return {
  'tolerances.csv':toleranceCSV(project.tolerances),
  'tolerance-check.csv':toleranceCheckCSV(t),
  'tolerance-ends.csv':endpointCSV(ends,'side,wire,pad,pin,windowId,position,diameterPlus,source,diameter,maxDiameter,allowance,nominalEdge,edge,minEdge,margin,nominalGap,gap,nearest,gapRule,gapMargin,worstNeighbor,worstGapMargin,nominalStatus,status,codes'),
  'tolerance.svg':toleranceSheet(project,t)
 };
}
