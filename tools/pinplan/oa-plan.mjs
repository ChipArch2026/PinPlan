import { normalizeProject } from './inputs.mjs';
import { inspectOA, oaPortName } from './oa-audit.mjs';
import { normalizeOA } from './oa-input.mjs';
import { assessProject } from './checks.mjs';

// A replacement snapshot never silently inherits a mapping from a different top.
export function attachOA(project,source,settings={}){
 const previous=project.oa;
 const same=previous&&previous.lib===source.lib&&previous.cell===source.cell;
 const saved=same?{masters:previous.masters,bindings:previous.bindings,originX:previous.originX,originY:previous.originY,tolerance:previous.tolerance}:{};
 const hasMode=value=>['windows','openings','wires'].some(k=>Object.hasOwn(value,k));
 const next={...source,...saved};
 // Allow an independent edit of either table only against a complete pair on
 // this top. Changing mode or top must not borrow a table from the old design.
 if(previous&&!hasMode(source)&&(same||!hasMode(settings))){
  for(const key of ['windows','openings','wires']){
   if(Object.hasOwn(previous,key))next[key]=same?previous[key]:[];
  }
 }
 if(Object.hasOwn(settings,'windows')){delete next.openings;delete next.wires}
 if(Object.hasOwn(settings,'openings')||Object.hasOwn(settings,'wires'))delete next.windows;
 return normalizeProject({...project,oa:normalizeOA({...next,...settings})});
}

export function oaInventory(oa){
 const masters=new Map(oa.masters.map(m=>[m.lib+'\t'+m.cell,m]));
 const groups=new Map();
 for(const r of oa.instances){
  const key=r.lib+'\t'+r.cell;
  if(!groups.has(key))groups.set(key,{lib:r.lib,cell:r.cell,count:0,terminals:new Set(),ioCell:masters.get(key)?.ioCell||'',padTerm:masters.get(key)?.padTerm||''});
  const group=groups.get(key);group.count++;
  for(const l of r.links)group.terminals.add(l.terminal);
 }
 return [...groups.values()].map(g=>({...g,terminals:[...g.terminals]}));
}

// Suggestions are data for the editable preview. Require an exact library/master
// mapping and a unique named link to a top-level net. Never infer a PAD from XY.
export function suggestOABindings(project){
 const {oa}=project;
 if(!oa?.layout)return [];
 const logical=new Map(),pinById=new Map(project.pins.map(p=>[p.pin,p]));
 const planned=new Map((project.asic?.pads||[]).map(r=>[r.pad,r]));
 const cellByKey=new Map(oa.masters.map(r=>[r.lib+'\t'+r.cell,r]));
 const usedPads=new Set(oa.bindings.map(r=>r.pad)),usedInst=new Set(oa.bindings.map(r=>r.instance));
 const unique=(map,k,v)=>{if(k)map.set(k,map.has(k)?null:v)};
 const netForPort=new Map(),pinUsers=new Map(),padUsers=new Map(),owners=new Map();
 const ambiguous=new Set(inspectOA(project).issues.filter(i=>['OA_TERM_AMBIGUOUS','OA_BUS_UNRESOLVED','OA_BUS_MAPPING','OA_DIRECTION'].includes(i.code)).flatMap(i=>i.ports));
 const scalar=s=>/^[^,<>[\]\\]+(?:\[(?:0|[1-9]\d*)\])?$/.test(s);
 const reservedBases=new Set();
 for(const t of oa.terms)if(t.view==='layout'){
  const name=oaPortName(t.name),net=oaPortName(t.net);
  if(!scalar(net)){
   for(const base of net.replace(/<[^<>]*>|\[[^\[\]]*\]/g,'').split(','))if(base)reservedBases.add(base);
   continue;
  }
  unique(owners,net,name);
  if(scalar(name))unique(netForPort,name,net);
 }
 for(const p of project.ports)unique(pinUsers,p.pin,p.name);
 for(const p of project.pins)unique(padUsers,p.pad,p.pin);
 for(const p of project.ports){
  const site=pinById.get(p.pin),pad=planned.get(site?.pad),net=netForPort.get(p.name);
  const known=net&&owners.get(net)===p.name&&!ambiguous.has(p.name)&&!reservedBases.has(net.split('[')[0])&&
   pad?.side&&pinUsers.get(p.pin)===p.name&&padUsers.get(pad.pad)===p.pin;
  unique(logical,net,known?pad:null);
 }
 const proposals=new Map();
 for(const i of oa.instances){
  const master=cellByKey.get(i.lib+'\t'+i.cell);
  if(!master?.padTerm||!scalar(oaPortName(master.padTerm)))continue;
  const links=i.links.filter(l=>oaPortName(l.terminal)===oaPortName(master.padTerm));
  if(links.length!==1)continue;
  const pad=logical.get(oaPortName(links[0].net));
  if(!pad||usedPads.has(pad.pad))continue;
  unique(proposals,pad.pad,usedInst.has(i.name)||master.ioCell!==pad.cell?null:{instance:i.name,pad:pad.pad,side:pad.side,locked:true});
 }
 return [...proposals.values()].filter(Boolean);
}

// The OA snapshot is immutable input. Derive a separate PinPlan project, never
// an OA writer. Only move a mapped and unlocked planning position. A new
// position may be added when all its independent evidence is available.
export function planOAPads(raw){
 const p=normalizeProject(raw),{oa,asic}=p;
 const changes=[],notes=[],blocked=[];
 const result={project:p,changes,notes,blocked};
 if(!oa?.layout||!oa.schematic||!asic){notes.push('请提供原理图与版图快照，以及当前 ASIC 工程。');return result}
 if(![oa.originX,oa.originY,oa.tolerance,asic.dieWidth,asic.dieHeight].every(Number.isFinite)){
  notes.push('请确认裸片尺寸、中心原点及位置容差。');return result;
 }
 const by=(list,k)=>new Map(list.map(r=>[r[k],r]));
 const ports=by(p.ports,'name'),bindings=by(oa.bindings,'pad'),pads=by(asic.pads,'pad');
 const masters=new Map(oa.masters.map(m=>[m.lib+'\t'+m.cell,m]));
 const instances=by(oa.instances,'name'),cells=by(asic.cells,'cell');
 const audit=inspectOA(p),other=new Map();
 const exempt=new Set(['OA_POSITION','OA_PAD_MISSING','OA_POSITION_MISSING','OA_CELL_MISSING','OA_SIDE_MISSING']);
 for(const issue of audit.issues)if(!exempt.has(issue.code))for(const name of issue.ports)other.set(name,issue.message);
 const deferred=[];
 for(const r of audit.rows){
  const port=ports.get(r.port);if(!port)continue;
  const prev=pads.get(r.pad),binding=bindings.get(r.pad),inst=instances.get(r.instance);
  const master=inst&&masters.get(inst.lib+'\t'+inst.cell),cell=cells.get(master?.ioCell);
  const skip=reason=>blocked.push({port:r.port,pad:r.pad,reason});
  if(other.has(r.port)){skip(other.get(r.port));continue}
  if(!cell||!binding||!inst||!r.pin||!r.net||!r.schematic||!r.layout||![r.actualX,r.actualY].every(Number.isFinite)){
   skip('缺少主单元、实例、端口、接线或坐标证据。');continue;
  }
  const moved=!prev||prev.x!==r.actualX||prev.y!==r.actualY||prev.side!==binding.side||prev.cell!==cell.cell;
  if(moved&&(prev?.locked||port.locked&&prev&&(Number.isFinite(prev.x)||Number.isFinite(prev.y)))){
   skip('计划位置或端口已锁定。');continue;
  }
  if(Math.abs(r.actualX)>asic.dieWidth/2||Math.abs(r.actualY)>asic.dieHeight/2){skip('实例中心超出裸片范围。');continue}
  const locked=!!(binding.locked||prev?.locked||port.locked);
  if(!moved&&prev.locked===locked)continue;
  const next={pad:r.pad,side:binding.side,cell:cell.cell,x:r.actualX,y:r.actualY,locked,source:'imported'};
  deferred.push({prev,next,port:r.port,pin:r.pin,instance:r.instance,moved});
 }
 const trial={...p,asic:{...asic,pads:asic.pads.map(r=>({...r}))}},targets=by(trial.asic.pads,'pad');
 for(const {next} of deferred){
  if(targets.has(next.pad))Object.assign(targets.get(next.pad),next);
  else trial.asic.pads.push(next);
 }
 // Lock-only changes preserve any existing issues. Incident geometric or
 // electrical errors in a provisional move are displayed in the preview.
 const check=assessProject(trial);
 for(const d of deferred){
  changes.push({pin:d.pin,port:d.port,instance:d.instance,pad:d.next.pad,
   before:d.prev?[d.prev.x,d.prev.y]:null,after:[d.next.x,d.next.y],locked:d.next.locked,moved:d.moved});
 }
 if(blocked.length)notes.push(blocked.length+' 个端口因锁定、资料不足或映射矛盾保留原状。');
 if(!changes.length)notes.push('没有可更新的位置或位置锁。');
 if(check.issues.length)notes.push('候选仍有 '+check.issues.length+' 条检查记录，请逐项复核。');
 result.project=normalizeProject(trial);
 return result;
}
