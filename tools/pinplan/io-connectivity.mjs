import { supplyTracks } from './io-domains.mjs';
import { inspectProtection } from './protection.mjs';

// The input is an explicit connectivity report. Node IDs are global connected
// component IDs from a single extraction, not net labels or local coordinates.
// A common node alone cannot distinguish a closed loop from a broken loop
// reached from the other direction. Require both through and joined witnesses.
const ppRingNets=(()=>{
 const schema='pinplan-ring-nets/1',maxSegments=65536,maxRows=16384;
 const fields={
  instances:'pad role side lib master orient x y width height',
  segments:'net pad next inPin outPin inNode outNode through joined',
  ports:'port pin pad terminal node',
  paths:'port clamp supply ground instance signalPin signalNode supplyPin supplyNode groundPin groundNode'
 };
 const sequence=['W','SW','S','SE','E','NE','N','NW'];
 const along=r=>r.side==='W'?-r.y:r.side==='S'?r.x:r.side==='E'?r.y:r.side==='N'?-r.x:0;
 const order=(a,b)=>sequence.indexOf(a.side)-sequence.indexOf(b.side)||along(a)-along(b)||(a.pad<b.pad?-1:a.pad>b.pad?1:0);
 const snapshot=r=>({pad:r.pad,role:r.role??'pad',side:r.side,lib:r.lib,master:r.master,orient:r.orient,x:r.x,y:r.y,width:r.width,height:r.height});
 const index=(rows,key)=>new Map(rows.map(q=>[q[key],q]));
 const signal=p=>['io','clock','analog'].includes(p.kind);
 const segmentKey=r=>JSON.stringify([r.net,r.pad]);
 const pathKey=r=>JSON.stringify([r.port,r.clamp,r.supply,r.ground]);
 const absent=v=>v==null||v==='';
 const token=v=>typeof v==='string'&&v.length>0&&v.length<=256&&!/[\p{Cc}\p{Cf}\p{Cs}\u2028\u2029\uFFFD]/u.test(v)&&v===v.trim();
 const demoSource='PinPlan synthetic example / no extraction';
 const asList=v=>Array.isArray(v)?v:[];
 const trackSchema='pinplan-ring-nets/2';
 const fingerprint=t=>t.tracks.map(a=>[a.id,a.width,a.offset,a.gap,a.regions.map(r=>[r.net,r.start])]).sort((a,b)=>a[0]<b[0]?-1:1);
 function template(p,rows,demo,domains){
  const topology=domains?supplyTracks(p,rows,domains):null;
  if(topology&&!topology.ok)throw Error(topology.issues[0].message);
  const regions=index(topology?.regions||[],'net');
  const instances=asList(rows).filter(Boolean).map(snapshot).sort(order),segments=[];
  const rails=asList(p?.policy?.rails),paths=asList(p?.policy?.paths),pins=index(asList(p?.pins),'pin');
  const owner=new Map();
  for(const r of rails)for(const port of asList(r.ports))owner.set(port,r.net);
  const component=n=>demo&&n?'DEMO.R.'+n:'',wire=n=>demo?'DEMO.S.'+n:'';
  if(instances.length<=maxRows&&(topology?.summary.segments??instances.length*rails.length)<=maxSegments){
   for(const {net} of rails){
    const region=regions.get(net),pads=region?.pads||instances.map(r=>r.pad);
    for(const [i,pad] of pads.entries()){
    const next=pads[i+1]??region?.next??pads[0],cut=region&&!region.loop&&pad===region.end;
    segments.push({net,pad,next,inPin:demo?net+'.IN':'',outPin:demo?net+'.OUT':'',
     inNode:component(net),outNode:component(net),through:demo?true:null,joined:demo?!cut:null});
    }
   }
  }
  return {schema:topology?trackSchema:schema,...(topology?{tracks:fingerprint(topology)}:{}),design:p?.name||'',source:demo?demoSource:'',synthetic:demo,instances,segments,
   ports:asList(p?.ports).map(({name:port,pin})=>({port,pin:pin||'',pad:pins.get(pin)?.pad||'',
    terminal:demo?'PAD':'',node:owner.has(port)?component(owner.get(port)):wire(port)})),
   paths:paths.map(({port,clamp,supply,ground})=>({port,clamp,supply,ground,instance:demo?clamp:'',
    signalPin:demo?'SIG.'+port:'',signalNode:wire(port),supplyPin:demo?'PWR':'',supplyNode:component(supply),
    groundPin:demo?'GND':'',groundNode:component(ground)}))};
 }
 function inspect(p,rows,ev,domains){
  const topology=domains?supplyTracks(p,rows,domains):null;
  const regions=index(topology?.regions||[],'net');
  const place=new Map((topology?.regions||[]).map(r=>[r.net,new Set(r.pads)]));
  const declarations=asList(p?.policy?.rails),policyPaths=asList(p?.policy?.paths);
  const ports=asList(p?.ports),pins=index(asList(p?.pins),'pin'),members=new Map();
  const rails=declarations.map(r=>({net:r.net,kind:r.kind,status:'ok',closed:false,segments:0,
   ...(topology?{topology:regions.get(r.net)?.loop?'loop':'arc',track:regions.get(r.net)?.track,verified:false}:{}),
   expected:regions.get(r.net)?.count??asList(rows).length,members:asList(r.ports).length,connected:0,node:''}));
  const paths=policyPaths.map(({port,clamp,supply,ground})=>({port,clamp,supply,ground,status:'ok',instance:''}));
  const byNet=index(rails,'net'),byPort=index(ports,'name'),declared=new Set(paths.map(q=>q.port));
  const signals=new Map(ports.map(r=>[r.name,{status:'ok',node:''}]));
  const issues=[],global={status:'ok'},notes=[
   '仅检查同次提取的连接分量编号、实例贯通和相邻接点证据。实例顺序只定义待查邻接关系。',
   topology?'分区轨道逐段核对，隔断要求局部断开且两侧实际分量不同。':'每条电源或地网按完整一圈核对。',
   '无法据此确认原始提取质量、钳位器件性能、放电电流或 ESD 签核。'
  ];
  const summary={rails:rails.length,closed:0,...(topology?{verifiedRails:0,arcs:topology.summary.arcs,verifiedArcs:0,cuts:topology.cuts.length,isolated:0}:{}),paths:0,verified:0,segments:0,ports:0,errors:0,unknown:0,
   synthetic:ev?.synthetic===true||ev?.source===demoSource,source:token(ev?.source)?ev.source:''};
  const mark=(q,level)=>{if(q&&(level==='error'||level==='unknown'&&q.status==='ok'))q.status=level};
  function issue(q,level,code,message){
   mark(q,level);
   if(level==='error')summary.errors++;else summary.unknown++;
   const item={code:'RNET_'+code,level,message};
   if(issues.length<64)issues.push(item);
   else if(level==='error'&&!issues.some(i=>i.level==='error'))issues[63]=item;
  }
  const error=(q,code,msg)=>issue(q,'error',code,msg),missing=(q,code,msg)=>issue(q,'unknown',code,msg);
  function result(){
   for(const r of rails){
    mark(r,global.status);const verified=r.status==='ok'&&r.expected>0&&r.segments===r.expected&&r.members===r.connected&&r.members>0;
    r.closed=verified&&r.topology!=='arc';
    if(r.closed)summary.closed++;
    if(topology){
     r.verified=verified;
     if(verified){summary.verifiedRails++;if(!r.closed)summary.verifiedArcs++}
    }
    summary.segments+=r.segments;
   }
   for(const t of paths){
    for(const a of [global,signals.get(t.port),byNet.get(t.supply),byNet.get(t.ground)])mark(t,a?.status);
    if(t.status==='ok')summary.verified++;
   }
   summary.paths=paths.length;
   const hidden=summary.errors+summary.unknown-issues.length;
   if(hidden>0)issues.push({level:summary.errors?'error':'unknown',code:'RNET_LIMIT',message:'另有 '+hidden+' 项未列出，汇总已计入全部问题。'});
   if(summary.synthetic)notes.unshift('合成示例证据，仅用于检查软件流程，未从实际版图提取。');
   return {ok:!issues.length&&(summary.verifiedRails??summary.closed)===rails.length&&summary.verified===paths.length,issues,rails,paths,summary,notes};
  }
  if(topology&&!topology.ok){
   for(const q of topology.issues)error(global,q.code,q.message);
   return result();
  }
  if(!declarations.length)missing(global,'NO_RAILS','缺少电源及地网声明，无法核对连续供电环。');
  if(!ports.length)missing(global,'NO_PORTS','缺少端口与实际管脚的绑定。');
  if(!asList(rows).length)missing(global,'NO_ROWS','缺少待核对的环实例。');
  if(asList(rows).length>maxRows||(topology?.summary.segments??rails.length*asList(rows).length)>maxSegments||Math.max(paths.length,ports.length,rails.length)>4096){
   error(global,'SIZE','连接核对上限为 16384 个实例、65536 个环段和各 4096 条端口、网络或路径。');return result();
  }
  for(const [i,r] of declarations.entries()){
   const out=rails[i];
   if(!token(r.net)||byNet.get(r.net)!==out||!['power','ground'].includes(r.kind))
    error(global,'RAIL','网络名、类型无效或网络重复。');
   if(!out.members)missing(out,'EMPTY',r.net+' 未声明任何实际供电或回流端口。');
   if(absent(r.voltage))missing(out,'VOLTAGE',r.net+' 缺少电压声明。');
   for(const name of asList(r.ports)){
    if(members.has(name))error(global,'SHARED_PORT',name+' 被重复归入供电网络。');
    members.set(name,out);
    const port=byPort.get(name);
    if(!port||port.kind!==r.kind)error(out,'MEMBER',r.net+' 的成员 '+name+' 未声明或用途不符。');
    else if(absent(port.voltage))missing(out,'VOLTAGE',name+' 缺少电压声明。');
    else if(!absent(r.voltage)&&+port.voltage!==+r.voltage)error(out,'VOLTAGE',name+' 的电压与 '+r.net+' 不一致。');
   }
  }
  for(const port of ports){
   if(signal(port)&&!declared.has(port.name)){
    const row={port:port.name,clamp:'',supply:'',ground:'',status:'unknown',instance:''};
    paths.push(row);missing(row,'NO_PATH',port.name+' 未声明 ESD 钳位和电源回流路径。');
   }
   if(!signal(port)&&!members.has(port.name))missing(global,'NO_MEMBER',port.name+' 未归入明确的供电或地网。');
  }
  if(policyPaths.length){
   const review=inspectProtection(p);
   for(const [i,row] of review.rows.entries())mark(paths[i],row.status);
   for(const it of review.issues)if(it.pathIndex>=0)issue(paths[it.pathIndex],it.level,it.code,it.message);
  }
  const obj=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
  if(ev==null||obj(ev)&&!Object.keys(ev).length){missing(global,'MISSING','请导入本版实例、端口、相邻接点和钳位连接证据。');return result()}
  if(!obj(ev)){error(global,'FORMAT','连接证据须为 JSON 对象。');return result()}
  const badShape=(v,allowed)=>!obj(v)||Object.keys(v).some(k=>!allowed.includes(k));
  if(badShape(ev,['schema','design','source','synthetic',...(topology?['tracks']:[]),...Object.keys(fields)])||ev.schema!==(topology?trackSchema:schema)){
   error(global,'FORMAT','连接证据须使用 '+schema+' 格式，且不得含未知字段。');return result();
  }
  if(topology&&JSON.stringify(ev.tracks)!==JSON.stringify(fingerprint(topology))){
   error(global,'STALE','轨道、分区起点或隔断尺寸已变化，请按本版模板重新提取。');return result();
  }
  if(absent(ev.design))missing(global,'DESIGN','证据未注明工程名。');
  else if(ev.design!==p?.name||!token(ev.design))error(global,'DESIGN','证据工程名与当前工程不一致。');
  if(absent(ev.source))missing(global,'SOURCE','缺少本次连接提取的来源或报告标识。');
  else if(!summary.source)error(global,'SOURCE','来源应为不超过 256 字符的单行文本。');
  if(absent(ev.synthetic))missing(global,'SYNTHETIC','请明确声明是否使用合成证据。');
  else if(typeof ev.synthetic!=='boolean'||ev.source===demoSource&&!ev.synthetic)error(global,'SYNTHETIC','合成标识应为布尔值，示例来源不能标为实际提取。');
  const ordered=asList(rows).filter(Boolean).map(snapshot).sort(order);
  const instances=index(ordered,'pad'),pads=index(asList(p?.asic?.pads),'pad'),cells=index(asList(p?.asic?.cells),'cell');
  const assigned=new Map(asList(rows).filter(Boolean).map(r=>[r.pad,r.cell]));
  if(ordered.length!==asList(rows).length||instances.size!==ordered.length)error(global,'INSTANCE','存在空实例或重复实例名。');
  if(ordered.length<3)missing(global,'NO_CYCLE','闭环至少需要三个可区分的实例。');
  for(const name of pads.keys())if(instances.get(name)?.role!=='pad')error(global,'PLACEMENT',name+' 没有对应的环 PAD 实例。');
  for(const [i,r] of ordered.entries()){
   const prev=ordered[i-1];
   if(!token(r.pad)||!['pad','corner','filler'].includes(r.role)||!sequence.includes(r.side)||(r.role==='corner')!==(r.side.length===2))
    error(global,'INSTANCE','实例名称、角色或边位无效。');
   if(![r.x,r.y,r.width,r.height].every(Number.isFinite)||r.width<=0||r.height<=0||![r.lib,r.master,r.orient].every(token))
    missing(global,'PLACEMENT',r.pad+' 需要有效的实际主单元、朝向、位置和尺寸。');
   if(prev&&prev.side===r.side&&along(prev)===along(r))error(global,'ORDER',r.pad+' 与 '+prev.pad+' 的沿边顺序不明确。');
   if(r.role==='pad'&&Array.isArray(p?.asic?.pads)){
    const a=pads.get(r.pad),c=cells.get(a?.cell),swap=r.side==='W'||r.side==='E';
    const wrongSize=Number.isFinite(c?.width)&&Number.isFinite(c?.depth)&&
     (r.width!==(swap?c.depth:c.width)||r.height!==(swap?c.width:c.depth));
    if(!a||wrongSize||a.x!==r.x||a.y!==r.y||a.side!==r.side||assigned.get(r.pad)&&assigned.get(r.pad)!==a.cell)
     error(global,'PLACEMENT',r.pad+' 的位置、尺寸或单元与工程 PAD 表不符。');
   }
  }
  const tables={};
  function table(name,key,expected,limit=4096){
   const input=ev[name],cols=fields[name].split(' '),map=new Map();tables[name]=map;
   if(input==null){missing(global,'TABLE','缺少连接证据表 '+name+'。');return}
   if(!Array.isArray(input)||input.length>limit){error(global,'TABLE',name+' 应是行数不超过 '+limit+' 的数组。');return}
   for(const q of input){
    if(badShape(q,cols)||Object.values(q).some(v=>v!=null&&!['string','number','boolean'].includes(typeof v))){
     error(global,'FORMAT',name+' 存在非法行或未知字段。');continue
    }
    const id=key(q);
    if(!expected(q))error(global,'STALE',name+' 中的记录不属于当前工程，请按本版模板重新提取。');
    else if(map.has(id))error(global,'DUPLICATE',name+' 含重复记录。');
    else map.set(id,q);
   }
  }
  const allowedPaths=new Set(policyPaths.map(pathKey));
  table('instances',q=>q.pad,q=>instances.has(q.pad),maxRows);
  table('segments',segmentKey,q=>byNet.has(q.net)&&instances.has(q.pad)&&(!topology||place.get(q.net)?.has(q.pad)),maxSegments);
  table('ports',q=>q.port,q=>byPort.has(q.port));
  table('paths',pathKey,q=>allowedPaths.has(pathKey(q)));
  for(const r of ordered){
   const snapshot=tables.instances.get(r.pad);
   if(!snapshot||Object.keys(r).some(k=>absent(snapshot[k])))missing(global,'SNAPSHOT',r.pad+' 缺少实例快照字段。');
   else if(Object.keys(r).some(k=>snapshot[k]!==r[k]))error(global,'STALE',r.pad+' 的库、主单元、角色或布局发生了变化。');
  }
  const components=new Map(),contacts=new Map();
  // Check names globally, including observations shared by multiple clamps.
  function observe(target,instance,terminal,node,logical){
   if(token(node)){
    if(node.startsWith('DEMO.')&&!ev.synthetic)error(global,'SYNTHETIC','合成连接分量不能用作真实提取证据。');
    if(!components.has(node))components.set(node,new Map());
    const owners=components.get(node);
    if(!owners.has(logical))owners.set(logical,new Set());
    owners.get(logical).add(target);
   }
   if(![instance,terminal,node].every(token))return;
   const key=JSON.stringify([instance,terminal]),last=contacts.get(key);
   if(!last){contacts.set(key,{node,target});return}
   if(last.conflict){mark(target,'error');return}
   if(last.node!==node){
    last.conflict=true;mark(last.target,'error');
    for(const t of last.shared||[])mark(t,'error');
    error(target,'CONTACT',instance+' 的同一端子 '+terminal+' 出现多个实际分量编号。');
   }else if(last.target!==target)(last.shared??=new Set()).add(target);
  }
  function filled(target,q,keys,label){
   if(!q||keys.some(k=>absent(q[k]))){missing(target,'INCOMPLETE',label+' 缺少实例端子或实际连接分量。');return false}
   if(!keys.every(k=>token(q[k]))){error(target,'FORMAT',label+' 含无效端子名或连接分量编号。');return false}
   return true;
  }
  const railKey=net=>'rail:'+net,signalKey=name=>'signal:'+name;
  for(const r of rails){
   const nodes=new Set(),logical=railKey(r.net);
   const region=regions.get(r.net),pads=region?.pads||ordered.map(q=>q.pad);
   for(const [i,pad] of pads.entries()){
    const cut=region&&!region.loop&&pad===region.end;
    const next=pads[i+1]??region?.next??pads[0],q=tables.segments.get(segmentKey({net:r.net,pad})),label=r.net+' · '+pad;
    if(!q){missing(r,'SEGMENT',label+' 缺少该段的提取记录。');continue}
    const nextNet=cut?region.nextNet:r.net,other=byNet.get(nextNet);
    const adjacent=tables.segments.get(segmentKey({net:nextNet,pad:next}));
    let complete=filled(r,q,['inPin','outPin','inNode','outNode'],label);
    if(absent(q.next)){missing(r,'ADJACENCY',label+' 缺少下一实例标识。');complete=false}
    else if(q.next!==next){error(r,'ADJACENCY',label+' 的下一实例应为 '+next+'。');complete=false}
    if(token(q.inPin)&&q.inPin===q.outPin){error(r,'CONTACT',label+' 的入口和出口须标识两个独立接点。');complete=false}
    for(const [key,what] of [['through','内部接点'],['joined','与 '+next+' 的相邻接点']]){
     if(cut&&key==='joined'){
      if(q.joined===false)continue;
      complete=false;
      if(absent(q.joined)){missing(r,'ISOLATION',label+' 缺少与 '+nextNet+' 的隔断证据。');mark(other,'unknown')}
      else {error(r,'BRIDGE',label+' 至 '+nextNet+' 的隔断必须明确断开。');mark(other,'error')}
      continue;
     }
     if(q[key]===true)continue;
     complete=false;
     if(absent(q[key]))missing(r,'WITNESS',label+' 缺少'+what+'证据。');
     else if(q[key]===false)error(r,'OPEN',label+' '+what+'未连通。');
     else error(r,'FORMAT',label+' 的'+key+' 应为布尔值或 null。');
    }
    for(const [pin,node] of [[q.inPin,q.inNode],[q.outPin,q.outNode]]){
     if(token(node))nodes.add(node);
     observe(r,pad,pin,node,logical);
    }
    if(cut){
     if(!token(q.outNode)||!token(adjacent?.inNode)){missing(r,'ISOLATION',label+' 隔断两侧缺少实际连接分量。');complete=false;mark(other,'unknown')}
     else if(q.outNode===adjacent.inNode){error(r,'BRIDGE',label+' 与 '+nextNet+' 共用连接分量，隔断已旁路。');complete=false;mark(other,'error')}
     else if(q.joined===false)summary.isolated++;
    }else if(token(q.outNode)&&token(adjacent?.inNode)&&q.outNode!==adjacent.inNode){
     error(r,'OPEN',label+' 与 '+next+' 的实际连接分量不同。');complete=false;
    }
    if(complete&&q.inNode===q.outNode&&token(adjacent?.inNode))r.segments++;
   }
   if(nodes.size===1)r.node=nodes.values().next().value;
   if(nodes.size>1)error(r,'ISLAND',r.net+' 分裂为 '+nodes.size+' 个连接分量，存在断网或孤岛。');
  }
  const used=new Set();
  for(const port of ports){
   const name=port.name,pin=pins.get(port.pin),q=tables.ports.get(name),r=members.get(name),target=r||signals.get(name);
   const inst=instances.get(pin?.pad);
   if(!pin||!inst||inst.role!=='pad'){missing(target,'BINDING',name+' 缺少可核对的端口、封装管脚或 PAD 实例。');continue}
   if(r){
    if(!pin.kind||absent(pin.voltage))missing(r,'MEMBER',name+' 所绑定的管脚缺少用途或电压。');
    else if(pin.kind!==r.kind||!absent(r.voltage)&&+pin.voltage!==+r.voltage)error(r,'MEMBER',name+' 所绑定的管脚用途或电压与供电网不符。');
   }
   if(used.has(pin.pad))error(global,'BINDING',pin.pad+' 被多个端口占用。');
   used.add(pin.pad);
   if(!q){missing(target,'PORT',name+' 缺少实际端口连接记录。');continue}
   if(absent(q.pin)||absent(q.pad)){missing(target,'BINDING',name+' 的证据缺少管脚或实例标识。');continue}
   if(q.pin!==port.pin||q.pad!==pin.pad){error(target,'STALE',name+' 的管脚或实例绑定已变化。');continue}
   const ok=filled(target,q,['terminal','node'],name);
   observe(target,q.pad,q.terminal,q.node,r?railKey(r.net):signalKey(name));
   if(!ok)continue;
   summary.ports++;
   if(r){
    if(!r.node)continue;
    if(q.node===r.node)r.connected++;
    else error(r,'ISLAND',name+' 所在的实际分量未接入 '+r.net+' 环。');
   }else target.node=q.node;
  }
  for(const t of paths){
   if(!t.clamp)continue;
   const q=tables.paths.get(pathKey(t)),label=t.port+' · '+t.clamp;
   if(!q){missing(t,'PATH',label+' 缺少钳位、供电和回流提取记录。');continue}
   filled(t,q,['instance','signalPin','signalNode','supplyPin','supplyNode','groundPin','groundNode'],label);
   if(token(q.instance)){
    t.instance=q.instance;
    if(q.instance!==t.clamp)error(t,'CLAMP',label+' 与实际钳位实例 '+q.instance+' 不一致。');
   }
   for(const [kind,target,logical,desc] of [
    ['signal',signals.get(t.port),signalKey(t.port),'信号'],
    ['supply',byNet.get(t.supply),railKey(t.supply),'供电'],
    ['ground',byNet.get(t.ground),railKey(t.ground),'回流']
   ]){
    const node=q[kind+'Node'];
    observe(t,q.instance,q[kind+'Pin'],node,logical);
    if(target?.node&&token(node)&&target.node!==node)error(t,'PATH_'+kind.toUpperCase(),label+' 的'+desc+'接点不在声明的连接分量中。');
   }
  }
  for(const [node,owners] of components)if(owners.size>1){
   const affected=new Set();
   for(const targets of owners.values())for(const t of targets)affected.add(t);
   for(const t of affected)mark(t,'error');
   error(affected.values().next().value,'SHORT','实际连接分量 '+node+' 同时出现于 '+[...owners.keys()].slice(0,4).join('、')+'，存在短接。');
  }
  return result();
 }
 return {template,inspect};
})();

export function inspectRingNets(project,rows,evidence,domains){
 return ppRingNets.inspect(project,rows,evidence,domains);
}
export function ringEvidenceTemplate(project,rows,domains){
 return ppRingNets.template(project,rows,false,domains);
}
export function demoRingEvidence(project,rows,domains){
 return ppRingNets.template(project,rows,true,domains);
}
