import { endpointCSV } from './dual-output.mjs';

// Round only derived dimensions in exported files. Preserve user limits,
// missing fields, full-precision decisions and the unmodified solver data.
function ppAssemblyFileNumber(v){
  return Number.isFinite(v)?Number(v.toFixed(10))||0:v;
}
function ppAssemblyFileRows(rows){
  const n=ppAssemblyFileNumber;
  return rows.map(r=>({...r,height:n(r.height),low:n(r.low),high:n(r.high),heightMargin:n(r.heightMargin),
    pairMargin:n(r.pairMargin),spaceMargin:n(r.spaceMargin)}));
}
function ppAssemblyFileGaps(data){
  const n=ppAssemblyFileNumber;
  return data.map(r=>({...r,nominal:n(r.nominal),gap:n(r.gap),margin:n(r.margin)}));
}
export function assemblyForFile(data){
  const {summary:s,rows,details,pairs}=data,n=ppAssemblyFileNumber;
  return {...data,summary:{...s,minHeightMargin:n(s.minHeightMargin),minMargin:n(s.minMargin),
    minPairMargin:n(s.minPairMargin)},rows:ppAssemblyFileRows(rows),
    details:ppAssemblyFileGaps(details),pairs:ppAssemblyFileGaps(pairs)};
}
export function assemblyCheckCSV(data){
  return endpointCSV(ppAssemblyFileRows(data.rows),'wire,pad,pin,height,low,high,minHeight,maxHeight,heightMargin,heightStatus,peer,pairMargin,structure,spaceMargin,status,codes');
}
export function assemblyDetailsCSV(data){
  return endpointCSV(ppAssemblyFileGaps(data.details),'wire,id,kind,nominal,gap,required,margin,status');
}
export function assemblyPairsCSV(data){
  return endpointCSV(ppAssemblyFileGaps(data.pairs),'wireA,wireB,nominal,gap,required,margin,status');
}
