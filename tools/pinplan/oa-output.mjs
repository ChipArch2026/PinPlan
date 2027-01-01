import { oaSnapshotTSV, oaMapCSV } from './oa-input.mjs';
import { oaComparisonSVG } from './oa-map.mjs';
import { resolveOpenings } from './multi.mjs';
import { resolveWindows } from './windows.mjs';
import { oaInventory } from './oa-plan.mjs';

export function oaArtifacts(project,audit){
 const {oa}=project;
 const csv=(fields,rows)=>{
  const quoted=value=>{
    if(typeof value==='number')return String(value);
    const s=String(value??'');
    return '"'+(/^[=+\-@]/.test(s.normalize('NFKC').trimStart())?"'":'')+s.replaceAll('"','""')+'"';
  };
  return [fields.join(','),...rows.map(row=>fields.map(k=>quoted(row[k])).join(','))].join('\r\n')+'\r\n';
 };
 const inventory=oaInventory(oa).map(r=>({...r,terminals:r.terminals.join(' | ')}));
 const inst=new Map(oa.instances.map(i=>[i.name,i]));
 const rows=audit.rows.map(r=>({...r,orient:inst.get(r.instance)?.orient||''}));
 return {
  ...(oa.openings?{
   'openings.csv':oaMapCSV('openings',oa.openings),
   'wires.csv':oaMapCSV('wires',oa.wires),
   'window-centers.csv':csv(['pad','windowId','instance','lib','cell','orient','layer','purpose','dx','dy','offsetX','offsetY','width','height','x','y','actualX','actualY','code','message'],resolveOpenings(project))
  }:{}),
  ...(oa.windows?{
   'windows.csv':oaMapCSV('windows',oa.windows),
   'window-centers.csv':csv(['pad','instance','lib','cell','orient','layer','purpose','dx','dy','offsetX','offsetY','width','height','x','y','actualX','actualY','code','message'],[...resolveWindows(project).values()])
  }:{}),
  'oa-snapshot.tsv':oaSnapshotTSV(oa),
  'masters.csv':oaMapCSV('masters',oa.masters),
  'bindings.csv':oaMapCSV('bindings',oa.bindings),
  'oa-inventory.csv':csv(['lib','cell','count','terminals','ioCell','padTerm'],inventory),
  'oa-ports.csv':csv(['view','name','direction','net'],oa.terms),
  'oa-compare.csv':csv(['port','schematic','layout','pin','pad','instance','master','orient','net','actualX','actualY','dx','dy','distance','status'],rows),
  'oa-compare.svg':oaComparisonSVG(project,audit)
 };
}
