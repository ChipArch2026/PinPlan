import { endpointCSV } from './dual-output.mjs';

// Stabilize derived dimensions only. Reporting must not round user rules,
// modify classifications or change the precision of later candidate checks.
function ppSpaceFileNumber(v){
  return Number.isFinite(v)?Number(v.toFixed(10))||0:v;
}
function ppSpaceFileRows(rows){
  return rows.map(r=>({...r,gap:ppSpaceFileNumber(r.gap),worstGap:ppSpaceFileNumber(r.worstGap),
    margin:ppSpaceFileNumber(r.margin)}));
}
function ppSpaceFileDetails(details){
  const point=p=>p==null?null:p.map(ppSpaceFileNumber);
  return details.map(d=>({...d,point:point(d.point),boundary:point(d.boundary),distance:ppSpaceFileNumber(d.distance),
    gap:ppSpaceFileNumber(d.gap),margin:ppSpaceFileNumber(d.margin)}));
}
export function spaceForFile(space){
  const {rules,rows,details,summary:s}=space;
  return {rules,rows:ppSpaceFileRows(rows),details:ppSpaceFileDetails(details),
    summary:{...s,minGap:ppSpaceFileNumber(s.minGap),minMargin:ppSpaceFileNumber(s.minMargin)}};
}
export function spaceCheckCSV(space){
  return endpointCSV(ppSpaceFileRows(space.rows),'wire,pad,pin,diameter,nearest,gap,peer,worstGap,required,margin,violations,status,codes');
}
export function spaceDetailsCSV(space){
  const details=ppSpaceFileDetails(space.details).map(d=>({...d,point:d.point?.join(' '),boundary:d.boundary?.join(' ')}));
  return endpointCSV(details,'wire,id,kind,face,segment,point,boundary,distance,gap,required,margin,status');
}
