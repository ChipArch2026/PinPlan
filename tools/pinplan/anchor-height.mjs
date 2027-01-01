// The higher endpoint is the height reference. Its extrema are the
// maxima of the respective low or high endpoint heights, even on a tie.
export function anchorHeights(g,rules){
 const summary={total:0,certified:0,witness:0,unknown:0,minMargin:null};
 const rows=g.loops.rows.map(r=>{
  const {wire,minHeight,maxHeight,height}=r;
  // Missing XY does not erase a positive measured peak relative to known Z endpoints.
  const path=r.path??(height>0&&[r.dieZ,r.landZ].every(Number.isFinite)?
    [[0,0,r.dieZ],[0,0,height+Math.max(r.dieZ,r.landZ)],[0,0,r.landZ]]:null);
  const row={wire,height,minHeight,maxHeight,low:null,high:null,margin:null,status:'unknown'};
  const valid=x=>Number.isFinite(x)&&x>=0;
  if(path?.length>=2&&valid(rules?.dieZ)&&valid(rules?.landZ)&&(path.length===2||valid(g.assembly?.rules?.loopZ))){
   const ref=k=>Math.max(path[0][2]+k*rules.dieZ,path.at(-1)[2]+k*rules.landZ);
   const z=Math.max(...path.slice(1,-1).map(q=>q[2])),dz=path.length>2?g.assembly.rules.loopZ:0;
   row.low=Math.max(0,z-dz-ref(1));row.high=Math.max(0,z+dz-ref(-1));
   if(valid(minHeight)&&valid(maxHeight)){
    row.margin=Math.min(row.low-minHeight,maxHeight-row.high);
    row.status=row.margin< -1e-7?'witness':'certified';
    summary.minMargin=Math.min(summary.minMargin??Infinity,row.margin);
   }else if(valid(minHeight)&&row.low<minHeight-1e-7||valid(maxHeight)&&row.high>maxHeight+1e-7)row.status='witness';
  }
  summary.total++;summary[row.status]++;return row;
 });
 return {summary,rows};
}
