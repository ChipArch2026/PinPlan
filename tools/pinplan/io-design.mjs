import { normalizePCB, preparePCB, parsePlanningJSON } from './io-pcb.mjs';
import { prepareBinding } from './io-binding.mjs';
import { electricalSpec, electricalReview, electricalExampleData, compareLevelChoices } from './io-electrical.mjs';
import { prepareLevels, levelsExample } from './io-levels.mjs';
import { normalizeProject, parseRTL, parsePins, parsePorts } from './inputs.mjs';
import { parseAsicCSV } from './asic.mjs';
import { parsePolicyCSV } from './policy.mjs';
import { readPadLEF } from './lef.mjs';
import { powerExample } from './examples.mjs';
import { planSupplies } from './supply.mjs';
import { parsePlannerCSV, normalizePlannerRows, auditIOLibrary } from './io-library.mjs';
import { measureIO, planIO } from './io-plan.mjs';
import { assessProject } from './checks.mjs';
import { nativeRing } from './io-native.mjs';
import { auditCapabilities } from './io-capability.mjs';
import { refineCandidate, refineLimits, bondProjection } from './io-refine.mjs';
import { supplyTracks, routeSupplyTracks } from './io-domains.mjs';
import { inspectSupplyMetal } from './io-metal.mjs';
import { inspectRingNets, demoRingEvidence } from './io-connectivity.mjs';

export function plannerExample(oa=''){
 const project=planSupplies(powerExample()).project;
 project.name='Bridge_Plan32';
 const modules=[['CTRL',-340,-630],['RX',-580,420],['BUF',-600,-190],['TX',510,400],['DSP',510,-520],['AFE',230,625],['CORE',0,-25]].map(([name,x,y])=>({name,x,y}));
 const links=project.ports.map(p=>{
  const n=p.name;
  if(n.startsWith('ain_'))for(const r of [p,project.pins.find(t=>t.pin===p.pin)])Object.assign(r,{pair:'AIN',polarity:n==='ain_p'?'P':'N'});
  const module=n.startsWith('ain_')?'AFE':n.startsWith('din')?(+n[4]<4?'RX':'BUF'):n.startsWith('dout')?(+n[5]<4?'TX':'DSP'):p.kind==='io'?'CTRL':'CORE';
  return {port:n,module,weight:1,side:'',cell:''};
 });
 const masters=project.asic.cells.map(({cell})=>({cell,lib:'PP_DEMO',master:cell,west:'R90',south:'R180',east:'R270',north:'R0'}));
 return {project,modules,links,masters,oa,lef:'',noise:{fast:project.ports.filter(t=>t.name.startsWith('dout')).map(t=>t.name),isolation:300,returnLimit:1500},generateLeads:false};
}

function ppIoObject(r,keys,name){
 if(!r||typeof r!=='object'||Array.isArray(r))throw Error(name+' 应是 JSON 对象');
 for(const k of Object.keys(r))if(!keys.includes(k))throw Error(name+' 含未知字段 '+k);
}
export function normalizeWorkspace(raw){
 if(raw&&Object.hasOwn(raw,'ports'))raw={project:raw};
 ppIoObject(raw,['project','modules','links','masters','oa','lef','noise','generateLeads','kit','capabilities','domains','refine','connections','electrical','binding','pcb'],'规划工程');
 const {project,modules=[],links=[],masters=[],oa='',lef='',noise={},generateLeads=false}=raw;
 ppIoObject(noise,['fast','isolation','returnLimit'],'敏感性规则');
 const {fast=null,isolation=null,returnLimit=null}=noise;
 if(fast!==null&&(!Array.isArray(fast)||fast.length>4096||fast.some(x=>typeof x!=='string'||!x||x.length>128)||new Set(fast).size!==fast.length))throw Error('fast 应是无重复的高速端口名称列表。');
 for(const val of [isolation,returnLimit])if(val!==null&&(!Number.isFinite(val)||val<=0||val>1e7))throw Error('隔离与回流距离应为正数，单位 µm。');
 if(typeof generateLeads!=='boolean'||typeof oa!=='string'||typeof lef!=='string'||oa.length>24*1024*1024||lef.length>24*1024*1024)throw Error('检查落点开关及 LEF / OA 文本大小。');
 const extra={};
 for(const k of ['kit','capabilities','domains','refine','connections','electrical','binding','pcb'])if(raw[k]!==undefined){
  if(!raw[k]||typeof raw[k]!=='object'||Array.isArray(raw[k]))throw Error(k+' 应为 JSON 对象。');
  extra[k]=structuredClone(raw[k]);
 }
 if(extra.electrical)electricalSpec(extra.electrical);
 if(extra.pcb)extra.pcb=normalizePCB(extra.pcb);
 if(extra.refine)extra.refine=refineLimits(extra.refine);
 if((extra.connections||extra.domains||extra.refine)&&!extra.kit)throw Error('核对连接证据前请提供角单元与填充单元资料。');
 return {...extra,project:normalizeProject(project),modules:normalizePlannerRows('modules',modules),links:normalizePlannerRows('links',links),masters:normalizePlannerRows('masters',masters),oa,lef,noise:{fast,isolation,returnLimit},generateLeads};
}

// Merge only explicitly provided tables. An input engineering project never
// inherits the sample's cells, dimensions, side masks or safety declarations.
export function readWorkspace(parts={},base){
 const json=parsePlanningJSON;
 const w=normalizeWorkspace(parts.input!==undefined?json(parts.input):base||{project:{name:'IO_Plan',ports:[],pins:[]}});
 const p=w.project;
 if(parts.name!==undefined)p.name=parts.name;
 if(parts.ports!==undefined)p.ports=parsePorts(parts.ports);
 if(parts.pins!==undefined)p.pins=parsePins(parts.pins);
 if(parts.rtl!==undefined){
  const rtl=parseRTL(parts.rtl,parts.top||''),table=new Map(rtl.map(r=>[r.name,r]));
  if(!p.ports.length)p.ports=rtl;
  else{
   for(const port of p.ports){
    const t=table.get(port.name);
    if(!t||port.direction&&t.direction!==port.direction)throw Error('顶层端口缺失或方向不符 · '+port.name);
    port.direction=t.direction;table.delete(t.name);
   }
   if(table.size)throw Error('约束表缺少顶层端口 · '+table.keys().next().value);
  }
 }else if(parts.top)throw Error('指定顶层名时请同时提供 Verilog 文件。');
 if(parts.dimensions!==undefined){
  const dim=json(parts.dimensions);
  ppIoObject(dim,['dieWidth','dieHeight','inset','packageWidth','packageHeight','leadInset','minPitch','minGap','maxLength','maxAngle','isolation'],'几何参数');
  p.asic={...p.asic,...dim};
 }
 for(const k of ['cells','pads','leads'])if(parts[k]!==undefined)(p.asic??={})[k]=parseAsicCSV(k,parts[k]);
 for(const k of ['rails','paths','zones'])if(parts[k]!==undefined)(p.policy??={})[k]=parsePolicyCSV(k,parts[k]);
 for(const k of ['modules','links','masters'])if(parts[k]!==undefined)w[k]=parsePlannerCSV(k,parts[k]);
 for(const k of ['lef','oa','generateLeads'])if(parts[k]!==undefined)w[k]=parts[k];
 for(const k of ['kit','capabilities','domains','refine','connections','electrical','binding','pcb','noise'])if(parts[k]!==undefined){
  const value=json(parts[k]);
  if(value===null&&k!=='noise')delete w[k];else w[k]=value;
 }
 return normalizeWorkspace(w);
}

function ppIoNoise(p,rows,rules){
 const issues=[],distances=[],grounds=[],pins=new Map(rows.map(r=>[r.port,r]));
 const byName=new Map(p.ports.map(r=>[r.name,r])),signals=p.ports.filter(r=>['clock','io','analog'].includes(r.kind));
 const fast=new Set([...signals.filter(t=>t.kind==='clock').map(t=>t.name),...(rules.fast||[])]);
 const add=(level,code,message,port)=>issues.push({level,code,message,...(port?{port}:{})});
 const d=(a,b)=>[a?.x,a?.y,b?.x,b?.y].every(Number.isFinite)?Math.hypot(a.x-b.x,a.y-b.y):null;
 if(signals.length&&!rules.fast)add('unknown','IO_FAST_LIST','未声明高速数字端口列表。时钟始终纳入检查。');
 const analog=signals.filter(t=>t.kind==='analog');
 if(analog.length&&fast.size&&!rules.isolation)add('unknown','IO_ISOLATION_LIMIT','请声明模拟与高速 PAD 中心的最小隔离距离。');
 if(signals.length&&!rules.returnLimit)add('unknown','IO_RETURN_LIMIT','请声明到回流地 PAD 的最大距离。');
 if(signals.length&&!p.policy?.zones?.length)add('unknown','IO_ZONES','未提供数模分区表。');
 if(p.ports.length&&!p.policy?.rails?.length)add('unknown','IO_RAILS','未提供电源地数量与分布约束。');
 for(const id of fast){
  if(!['clock','io'].includes(byName.get(id)?.kind)){add('error','IO_FAST_PORT',id+' 不是工程内的数字或时钟端口。',id);continue}
  let nearest=null,incomplete=false;
  for(const a of analog){
   const distance=d(pins.get(a.name),pins.get(id));
   if(distance==null){incomplete=true;continue}
   if(!nearest||distance<nearest.distance)nearest={fast:id,analog:a.name,distance};
  }
  if(incomplete)add('unknown','IO_FAST_POINT',id+' 与模拟端口之间存在未定位的 PAD。',id);
  if(nearest){
   distances.push(nearest);
   if(nearest.distance<rules.isolation)add('error','IO_FAST_GAP',id+' 与 '+nearest.analog+' 相距 '+nearest.distance.toFixed(2)+' µm，低于隔离限值 '+rules.isolation+' µm。',id);
  }
 }
 const paths=new Map((p.policy?.paths||[]).map(t=>[t.port,t])),rails=new Map((p.policy?.rails||[]).map(t=>[t.net,t]));
 for(const s of signals){
  const route=paths.get(s.name),rail=rails.get(route?.ground);
  if(!route?.clamp||!route.supply||!route.ground)add('unknown','IO_ESD_PATH',s.name+' 缺少完整的钳位、电源或回流网声明。',s.name);
  let nearest=null;
  for(const id of rail?.kind==='ground'?rail.ports:[]){
   if(byName.get(id)?.kind!=='ground')continue;
   const distance=d(pins.get(s.name),pins.get(id));
   if(distance!==null&&(!nearest||distance<nearest.distance))nearest={port:s.name,net:rail.net,ground:id,distance};
  }
  if(!nearest)add('unknown','IO_RETURN_POINT',s.name+' 无法定位同一回流网上的地 PAD。',s.name);
  else{
   grounds.push(nearest);
   if(rules.returnLimit&&nearest.distance>rules.returnLimit)add('error','IO_RETURN_FAR',s.name+' 距最近的 '+rail.net+' 地 PAD '+nearest.distance.toFixed(2)+' µm，超过 '+rules.returnLimit+' µm。',s.name);
  }
 }
 return {distances,grounds,issues};
}

// Make a one-port copy of a shared peer declaration. Editing a measurement
// never silently carries its previous evidence source into the new trial.
export function trialPeer(input,target,edits){
 if(!input?.electrical?.levels||!target||!edits||typeof edits!=='object'||Array.isArray(edits))throw Error('试算需要已有的接口资料、端口、方向和工况。');
 const {port,mode,corner}=target;
 const keys=['source','traceFf','noiseLowMv','noiseHighMv','reserveMv',...(mode==='input'?
  ['volMaxMv','vohMinMv','iolUa','iohUa','maxLoadFf']:['vilMaxMv','vihMinMv','iilUa','iihUa','inputFf'])];
 for(const k of Object.keys(edits))if(!keys.includes(k))throw Error('不能在对端试算中修改 '+k+'。');
 const w=structuredClone(input),list=w.electrical.levels.links;
 const matches=list.filter(t=>t.mode===mode&&t.corner===corner&&t.ports.includes(port));
 if(matches.length!==1)throw Error('需要唯一的端口、工况和方向组合。');
 const prior=matches[0];
 const next={...prior,...edits,ports:[port]};
 if(!Object.hasOwn(edits,'source')&&Object.keys(edits).some(k=>edits[k]!==prior[k]))next.source=null;
 if(prior.ports.length===1)list[list.indexOf(prior)]=next;
 else{prior.ports=prior.ports.filter(t=>t!==port);list.push(next)}
 return evaluateIO(w);
}
export function evaluateIO(raw){
 const input=normalizeWorkspace(raw),{modules,links,masters,oa,lef,noise,generateLeads}=input;
 const project=structuredClone(input.project);
 const external=input.binding?prepareBinding(input.binding,project):null;
 const pcb=input.pcb?preparePCB(input.pcb,project,input.binding):null;
 const constraint=pcb&&external?{blocked:pcb.blocked||external.blocked,permits:(name,pin,distance)=>
  external.permits(name,pin,distance)&&pcb.permits(name,pin)}:pcb||external;
 if(lef.trim()&&!project.asic?.cells?.length)(project.asic??={}).cells=readPadLEF(lef).cells.map(({cell})=>({cell}));
 const declarations=project.asic?.cells||[];
 const capabilities=input.capabilities?auditCapabilities(declarations,input.capabilities):null;
 const library=auditIOLibrary(capabilities?.cells||declarations,masters,{oa:oa||null,lef});
 const byCell=new Map();
 if(capabilities){
  for(const row of capabilities.rows)byCell.set(row.cell,row);
  for(const row of library.rows){
   const proof=byCell.get(row.cell);
   row.usable=row.usable&&!!proof?.usable;
   row.driveOptions=proof?.driveOptions||[];
   if(!row.usable){row.nativeSides=[];if(row.status!=='error')row.status=proof?.status==='error'?'error':'unknown'}
  }
  library.issues.push(...capabilities.issues);
  library.notes.push(...capabilities.notes);
 }
 if(project.asic)project.asic.cells=library.cells;
 function check(report){
  const p=report.project,extra=ppIoNoise(p,report.rows,noise),result=assessProject(p);
  const issues=[...report.issues,...extra.issues,...library.issues];
  if(capabilities){
   const assignments=new Map(report.rows.map(t=>[t.port,t]));
   for(const port of p.ports){
    const row=assignments.get(port.name),proof=byCell.get(row?.cell);
    if(!row?.cell)continue;
    if(!proof?.usable)issues.push({level:'unknown',code:'IO_UNPROVEN_CELL',port:port.name,message:port.name+' 使用的 '+row.cell+' 缺少完整能力证据。'});
    if(port.drive&&proof?.driveOptions?.length&&!proof.driveOptions.includes(+port.drive))
     issues.push({level:'error',code:'IO_DRIVE_STEP',port:port.name,message:port.name+' 要求的 '+port.drive+' mA 不在 '+row.cell+' 支持的档位内。'});
   }
  }
  if(external){report.binding=external.audit(report.rows);issues.push(...report.binding.issues)}
  if(pcb){report.pcb=pcb.audit(report.rows);issues.push(...report.pcb.issues)}
  if(!p.ports.length)issues.push({level:'unknown',code:'IO_EMPTY',message:'请导入顶层端口或端口约束表。'});
  if(!p.asic)issues.push({level:'unknown',code:'IO_GEOMETRY',message:'请补充裸片和封装尺寸。'});
  const errors=issues.filter(t=>t.level==='error').length;
  return {...report,issues,summary:{...report.summary,errors,unknown:issues.length-errors},isolation:extra.distances,returns:extra.grounds,rails:result.planning?.rails?.rows||[],bonding:result.geometry?.summary||null};
 }
 const before=check(measureIO(project,modules,links));
 const levels=input.electrical?.levels?prepareLevels(project,input.electrical.levels):null;
 let after=check(planIO(project,modules,links,{audit:library,generateLeads,levelRank:levels?.rank,constraint,repairBinding:!!(external&&before.binding.summary.status!=='ok'||pcb&&before.pcb.summary.status!=='ok'),pcb:!!pcb})),refinement=null;
 if(input.refine){
  const base=nativeRing(after.project,masters,input.kit);
  let trial=refineCandidate(input,after,base.perimeter);
  let measured=trial.project?check(measureIO(trial.project,modules,links)):null;
  if(measured?.isolation.length){
   const initial=trial.result.before.isolation;
   const minimum=input.refine.preserveReturn?initial:input.noise?.isolation;
   const observed=Math.min(...measured.isolation.map(q=>q.distance));
   if(minimum>0&&observed<minimum-1e-7){
    const first=trial.result;
    trial=refineCandidate(input,after,base.perimeter,{minimum,observed,firstTransitions:first.transitions,firstLocations:first.locations});
    measured=trial.project?check(measureIO(trial.project,modules,links)):null;
   }
  }
  refinement=trial.result;
  if(trial.project){
   const n=nativeRing(trial.project,masters,input.kit);
   const {summary:b,bonding:o}=after,{summary:s,bonding:q}=measured;
   let reason=measured.issues[0]?.message||n.issues[0]?.message;
   const projectedFrom=bondProjection(after),projectedTo=bondProjection(measured);
   if(!reason&&(!projectedFrom||!projectedTo||
    [...projectedFrom.lengths].some(([port,length])=>!projectedTo.lengths.has(port)||
      input.refine.preserveBond&&projectedTo.lengths.get(port)>length+1e-8)))
     reason='键合投影无法逐根核对或出现增长。';
   const returnPeak=measured.returns.length?Math.max(...measured.returns.map(r=>r.distance)):null,
    isolation=measured.isolation.length?Math.min(...measured.isolation.map(r=>r.distance)):null;
   if(!reason&&input.refine.preserveReturn&&((returnPeak??0)>(refinement.before.returnPeak??0)+1e-7||
      (isolation??Infinity)<(refinement.before.isolation??Infinity)-1e-7))reason='最远回流或最小隔离距离退步。';
   if(!reason&&(!n.script||!n.perimeter?.ok||s.total!==b.total||s.measured!==b.measured||s.bound!==b.bound||s.selected!==b.selected||
    s.weightedDistance>b.weightedDistance+1e-6||s.distance>b.distance+1e-6||!q||!o||q.complete!==o.complete||
    q.crossings>o.crossings||q.longest>o.longest+1e-7||q.maxAngle>o.maxAngle+1e-7||
    input.refine.objective==='fillers'&&n.perimeter.summary.fillers>base.perimeter.summary.fillers))
     reason='完整排环复核发现退步。';
   if(!reason&&input.domains){
    const t=supplyTracks(trial.project,n.rows,input.domains);
    if(!t.ok)reason=t.issues[0].message;
    else{
     const plan=routeSupplyTracks(trial.project,t);
     if(!plan.ok)reason=plan.issues[0].message;
     else try{
      const g=inspectSupplyMetal(plan,plan.shapes);if(!g.ok)reason=g.issues[0].message;
     }catch(e){reason=e.message}
    }
   }
   if(reason){
    refinement.reason='候选未通过整体验证，保留初排。'+reason;refinement.changes=[];
   }else{
    const previous=new Map(after.rows.map(row=>[row.port,row])),changes=new Map(refinement.changes.map(r=>[r.port,r]));
    measured.summary.changed=0;
    for(const row of measured.rows){
     const prior=previous.get(row.port),initial=before.rows.find(o=>o.port===row.port),d=changes.get(row.port);
     row.changed=!initial||['pin','pad','side','cell','x','y'].some(k=>row[k]!==initial[k]);
     if(row.changed)measured.summary.changed++;
     row.reason=prior.reason+(d?'，沿 '+d.axis.toUpperCase()+' 移动 '+d.shift+' µm，重新核对键合及填充':'');
    }
    measured.notes=[...after.notes,'位置优化保留绑定、单元、边位与既有锁定，供电端子不动。原有提取记录必须与最终实例逐项核对。'];
    for(const d of refinement.changes){
     d.bondBefore=projectedFrom.lengths.get(d.port);d.bondAfter=projectedTo.lengths.get(d.port);
    }
    refinement.accepted=true;
    refinement.reason=(refinement.isolationRetry?'隔离受限，已从初排保守重排。':'')+'位置和约束复核通过。变更后的实际连通性须依据同版提取核对。';
    refinement.after={distance:s.distance,weightedDistance:s.weightedDistance,fillers:n.perimeter.summary.fillers,
     longest:q.longest,maxAngle:q.maxAngle,crossings:q.crossings,returnPeak,isolation,bondTotal:projectedTo.total};
    after=measured;
   }
  }
  if(!refinement.accepted)after.notes.push(refinement.reason);
 }
 const s=after.summary,planned=!after.issues.length&&s.total>0&&s.total===s.bound&&s.total===s.measured&&s.total===s.selected;
 const native=nativeRing(after.project,masters,input.kit);
 const perimeter=native.perimeter||null;
 let connectivity=null,topology=null,metal=null,geometry=null;
 if(input.kit){
  after.issues.push(...native.issues);
  if(native.script){
   if(input.domains){
    topology=supplyTracks(after.project,native.rows,input.domains);
    if(topology.ok){
     metal=routeSupplyTracks(after.project,topology);
     if(metal.ok){
      try{geometry=inspectSupplyMetal(metal,metal.shapes)}
      catch(e){geometry={ok:false,issues:[{code:'METAL_COMPLEXITY',level:'error',message:e.message}]}}
     }
     after.issues.push(...(geometry||metal).issues);
    }
   }
   connectivity=inspectRingNets(after.project,native.rows,input.connections,input.domains);
   after.issues.push(...connectivity.issues);
  }
  // The connectivity inspector caps its detail list, but retains complete
  // counters. A long blank extraction must not be reported as 65 findings.
  const baseCount=after.issues.length-(connectivity?.issues.length||0);
  const baseErrors=after.issues.slice(0,baseCount).filter(t=>t.level==='error').length;
  s.errors=baseErrors+(connectivity?.summary.errors||0);
  s.unknown=baseCount-baseErrors+(connectivity?.summary.unknown||0);
 }
 const electrical=input.electrical?electricalReview(input,after,connectivity,levels):null;
 if(electrical){
  if(levels)electrical.selection=compareLevelChoices(before,after,levels,electrical.levels);
  after.issues.push(...electrical.issues);
  const binding=new Map(after.rows.map(r=>[r.port,r]));
  for(const section of [electrical.levels,electrical.esd])for(const entry of section?.rows||[]){
   const row=binding.get(entry.port);
   if(!row||entry.status==='ok'||row.status==='error')continue;
   row.status=entry.status;
   const why=entry.corner?entry.corner+' · '+entry.codes.join(' / '):'ESD 双向回路';
   row.reason=(row.status==='error'?'电气冲突':'电气待核')+' · '+why;
  }
  s.errors+=electrical.summary.errors;s.unknown+=electrical.summary.unknown;
 }
 const cleared=!electrical||electrical.summary.status==='ok';
 const ready=cleared&&planned&&(!input.kit||!!(perimeter?.ok&&connectivity?.ok&&!after.issues.length));
 // An unwired test placement is needed before extraction. It is allowed
 // with missing connection evidence, never with contradictory evidence.
 const nativeReady=cleared&&planned&&!!native.script&&!s.errors;
 return {input,before,after,library,native,ready,nativeReady,capabilities,perimeter,connectivity,topology,metal,geometry,refinement,...(electrical?{electrical}:{})};
}
// Synthetic evidence is constructed only for a newly opened built-in example.
// Replanning never relabels old connectivity as a fresh extraction.
export function domainExample(oa='',mode='linked'){
 const w=ringExample(oa,'missing');
 w.project.name='Bridge_Domains32';
 w.domains={schema:'pinplan-domains/1',tracks:[
  {id:'P',width:4,offset:45,gap:6,regions:[{net:'VDD18',start:'PP_CORNER_NW'},{net:'VDD33',start:'PP_CORNER_SE'}]},
  {id:'G',width:4,offset:100,gap:0,regions:[{net:'VSS',start:'PP_CORNER_SW'}]}
 ]};
 if(mode==='missing')return w;
 const result=evaluateIO(w);
 if(!result.topology?.ok||!result.geometry?.ok)throw Error('分区示例生成失败。'+result.after.issues[0]?.message);
 w.connections=demoRingEvidence(result.after.project,result.native.rows,w.domains);
 if(mode==='bridged')w.connections.segments.find(t=>!t.joined).joined=true;
 return w;
}
// This synthetic fixture starts with a fully bound ring. Four receivers
// demand a larger load and a higher high-level threshold at the slow corner.
export function selectionExample(){
 const w=domainExample('','missing');
 w.project.name='Bridge_Select32';
 w.project=evaluateIO(w).after.project;
 const base=w.project.asic.cells.find(r=>r.cell==='DIO33'),cell='DIO33_PLUS';
 w.project.asic.cells.push({...base,cell});
 w.masters.push({...w.masters.find(t=>t.cell===base.cell),cell,master:cell});
 w.capabilities.records.push(...w.capabilities.records.filter(r=>r.cell===base.cell).map(r=>({...r,cell,ref:cell+'.'+r.field})));
 const levels=levelsExample();
 levels.ratings.push(...levels.ratings.filter(t=>t.cell===base.cell).map(t=>({...t,cell,source:'PP_DEMO 合成增强型 PAD / '+t.corner})));
 const slow=name=>levels.ratings.find(t=>t.cell===name&&t.corner==='S85');
 slow(base.cell).maxLoadFf=11500;
 Object.assign(slow(cell),{vohMinMv:2790,maxLoadFf:13000});
 const peer=levels.links.find(t=>t.ports.includes('dout[0]')&&t.corner==='S85');
 levels.links.push({...peer,ports:peer.ports.slice(0,4),inputFf:9500,vihMinMv:2550,source:'PP_DEMO 合成高负载对端 / S85'});
 peer.ports=peer.ports.slice(4);
 w.electrical={schema:'pinplan-electrical/1',levels};
 const result=evaluateIO(w);
 if(!result.topology?.ok||!result.geometry?.ok||result.electrical.levels.summary.errors)throw Error('合成选型示例未通过物理与接口复核。');
 w.connections=demoRingEvidence(result.after.project,result.native.rows,w.domains);
 w.electrical={...electricalExampleData(w.connections),levels};
 return w;
}
export function electricalExample(oa='',variant='checked'){
 const w=domainExample(oa);
 w.electrical=electricalExampleData(w.connections,variant);
 return w;
}
export function isolationExample(oa=''){
 const w=domainExample(oa,'missing');
 w.project.name='Bridge_Isolation32';
 const points={CTRL:[-369,-627],RX:[-678,327],BUF:[-535,-339],TX:[441,403],DSP:[623,-577],AFE:[341,740],CORE:[-25,58]};
 for(const p of w.modules)[p.x,p.y]=points[p.name];
 w.refine={step:.25,radius:250,objective:'tradeoff',preserveReturn:true,preserveBond:true,fillCost:10};
 return w;
}
export function ringExample(oa='',mode='linked'){
 const w=plannerExample(oa);
 w.project.name='Bridge_Ring32';
 w.project.asic.pads=[];
 for(const t of w.project.ports)if(!t.locked)t.pin='';
 const records=[];
 for(const c of w.project.asic.cells){
  for(const field of ['kind','direction','voltage','standards','maxDrive','driveOptions']){
   const value=field==='driveOptions'?(c.maxDrive?[4,8,12]:null):c[field];
   if(value==null||value==='')continue;
   records.push({cell:c.cell,scope:'pad',field,value,source:'PP_DEMO 合成电气表',ref:c.cell+'.'+field});
  }
 }
 w.capabilities={schema:'pinplan-capabilities/v1',records};
 w.kit={edge:32.5,depth:155,corners:['SW','SE','NE','NW'].map((corner,i)=>({corner,lib:'PP_EDGE',master:'CORNER155',orient:'R'+90*i})),
  fillers:[100,50,20,12.5,10,5,2.5,2,1,0.5,0.25].map(width=>({lib:'PP_EDGE',master:'FILL_'+width*1000,width,west:'R90',south:'R180',east:'R270',north:'R0'}))};
 if(mode==='missing')return w;
 const result=evaluateIO(w);
 if(!result.native.script||!result.perimeter?.ok)throw Error('示例外框生成失败。'+result.native.issues[0]?.message);
 w.connections=demoRingEvidence(result.after.project,result.native.rows);
 if(mode==='broken')w.connections.segments[0].joined=false;
 return w;
}

export function bindingExample(mode='checked'){
 const w=plannerExample();
 w.project.name='Bridge_Binding32';
 // Existing board pinout is fixed except for the two output banks.
 w.binding={schema:'pinplan-binding/1',project:w.project.name,source:'PP_DEMO 合成转接板 · B 版',scope:'all',
  rows:w.project.ports.map(t=>({port:t.name,pins:t.name.startsWith('dout')?
   (+t.name[5]<4?['22','23','24','25']:['18','19','20','21']):[t.pin]}))};
 const row=n=>w.binding.rows.find(t=>t.port==='dout['+n+']');
 row(2).maxDistanceUm=490;
 if(mode==='shortage')for(const i of [0,1,2])row(i).pins=['22','23'];
 if(mode==='missing'){
  w.project=evaluateIO(w).after.project;
  w.binding.rows=w.binding.rows.filter(t=>t.port!=='clk_in');
 }
 return w;
}

// Synthetic board design intent and physical observations are intentionally
// separate. No input chip pin is used to infer the desired output permutation.
export function pcbExample(mode='checked'){
 if(!['checked','missing','short','revision','locked'].includes(mode))throw Error('未知板级演练。');
 const w=bindingExample(),p=w.project;
 p.name=w.binding.project='Bridge_PCB32';
 const board='MOD',device={board,ref:'U1'},rows=[],links=[],card=[],base=[];
 const endpoint=(board,ref,pin)=>({board,ref,pin});
 const outputs=['24','23','22','25','18','19','20','21'];
 const nets=new Map();
 for(const [i,t] of p.ports.entries()){
  const lead=String(i+1).padStart(2,'0'),signal=t.name;
  const chipPin=signal.startsWith('dout')?outputs[+signal[5]]:t.pin;
  const power=p.policy.rails.find(r=>r.ports.includes(signal))?.net;
  const wire=power||'M_'+(i+1),remote=power==='VDD18'?'+1V8':power==='VDD33'?'+3V3':power?'GND':'IO_'+(i+1);
  const target={...endpoint('BASE','J7',lead),net:remote};
  const item={port:signal,target};
  nets.set(chipPin,wire);
  card.push({ref:'J2',pin:lead,net:wire});
  links.push({a:endpoint('MOD','J2',lead),b:endpoint('BASE','P1',lead)});
  if(signal==='dout[1]'||signal==='din[0]'){
   const ref=signal==='dout[1]'?'R2':'R1',incoming=remote+'_IN';
   base.push({ref:'P1',pin:lead,net:incoming},{ref,pin:'1',net:incoming},{ref,pin:'2',net:remote});
   item.series=[{board:'BASE',ref,from:'1',to:'2',ohm:33,source:'PP_DEMO 合成 BOM · Rev B'}];
  }else base.push({ref:'P1',pin:lead,net:remote});
  base.push({ref:'J7',pin:lead,net:remote});
  rows.push(item);
 }
 for(const pin of p.pins)card.push({ref:'U1',pin:pin.pin,net:nets.get(pin.pin)??null});
 const pcb={schema:'pinplan-pcb/1',project:p.name,source:'PP_DEMO 接口约定 B · 合成演练',scope:'all',device,
  boards:[{id:'MOD',source:'PP_DEMO 合成子板',revision:'B',contacts:card},{id:'BASE',source:'PP_DEMO 合成底板',revision:'B',contacts:base}],links,rows};
 w.pcb=pcb;
 if(mode==='locked')p.ports.find(t=>t.name==='dout[2]').locked=true;
 if(mode==='missing'){
  w.project=evaluateIO(w).after.project;
  links.splice(rows.findIndex(r=>r.port==='dout[2]'),1);
 }
 if(mode==='revision'){
  w.project=evaluateIO(w).after.project;
  const at=n=>base.find(t=>t.ref==='J7'&&t.pin===rows.find(r=>r.port===n).target.pin);
  const a=at('dout[0]'),b=at('dout[2]');
  [a.net,b.net]=[b.net,a.net];pcb.boards[1].revision='C';
 }
 if(mode==='short'){
  w.project=evaluateIO(w).after.project;
  const v=card.find(t=>t.ref==='U1'&&t.pin==='24');
  v.net=nets.get('22');
 }
 return w;
}
