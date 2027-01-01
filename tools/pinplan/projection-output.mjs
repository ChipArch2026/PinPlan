import { bondAngleForFile } from './bonding.mjs';
import { endpointCSV } from './dual-output.mjs';

// Use the same angle serialization as bonding.csv. Keep the geometry and
// pass/fail comparisons at the original floating-point precision.
function ppProjectionRowsForFile(rows){
  return rows.map(r=>({...r,angle:bondAngleForFile(r.angle),minAngle:bondAngleForFile(r.minAngle),
    maxAngle:bondAngleForFile(r.maxAngle),angleMargin:bondAngleForFile(r.angleMargin)}));
}
export function projectionForFile(projection){
  const {rows,summary}=projection;
  return {rows:ppProjectionRowsForFile(rows),summary:{...summary,
    maxAngle:bondAngleForFile(summary.maxAngle),minAngleMargin:bondAngleForFile(summary.minAngleMargin)}};
}

export function projectionCSV(projection){
  return endpointCSV(ppProjectionRowsForFile(projection.rows),'wire,pad,pin,diePosition,landPosition,length,angle,minLength,maxLength,minAngle,maxAngle,lengthMargin,angleMargin,minOutward,crossings,possibleCrossings,firstRisk,status,codes');
}
