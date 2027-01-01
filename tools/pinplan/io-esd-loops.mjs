import { inspectRingNets } from './io-connectivity.mjs';

// A branch is a directed, extracted two-terminal witness. Its
// endpoint IDs belong to the same extraction as connections. The only paths
// accepted by this model are signal -> supply -> ground and ground -> signal.
// Searching unrestricted reachability would allow borrowing a neighbour's
// diode, taking a detour through another supply, or revisiting the signal.
const ppEsdLoops=(()=>{
 const schema='pinplan-esd-loops/1';
 const header=['schema','design','source','synthetic','branches'];
 const fields=['id','instance','kind','from','to','fromPin','toPin','connected'];
 const roles=new Map([['upper',['signal','supply']],['lower',['ground','signal']],['clamp',['supply','ground']]]);
 const label={upper:'上支路',lower:'下支路',clamp:'电源钳位支路'};
 const token=s=>typeof s==='string'&&s.length>0&&s.length<=256&&s===s.trim()&&!/[\p{Cc}\p{Cf}\p{Cs}\u2028\u2029\uFFFD]/u.test(s);
 const text=s=>token(s)?s:'';
 const absent=v=>v==null||v==='';
 const voltage=v=>typeof v==='number'||token(v)?Number(v):NaN;
 const object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
 const shape=(v,keys)=>object(v)&&Object.keys(v).every(k=>keys.includes(k));
 const list=v=>Array.isArray(v)?v:[];
 const key=(...v)=>JSON.stringify(v);
 const signal=q=>['io','clock','analog'].includes(q?.kind);
 const worst=(a,b)=>a==='error'||b==='error'?'error':a==='unknown'||b==='unknown'?'unknown':'ok';

 // The connection report saves track dimensions in nm. Recover the declared
 // partition to validate cuts, adjacency and rail ownership with the same
 // checks used by the planner. The planner still checks the model snapshot.
 function tracks(t){
  if(!Array.isArray(t)||!t.length||t.length>32)return null;
  const out=[];
  for(const a of t){
   if(!Array.isArray(a)||a.length!==5||!token(a[0])||!a.slice(1,4).every(Number.isSafeInteger)||
      !Array.isArray(a[4])||a[4].length>4096||a[4].some(r=>!Array.isArray(r)||r.length!==2||!r.every(token)))return null;
   const [id,w,o,g,regions]=a;
   out.push({id,width:w/1000,offset:o/1000,gap:g/1000,regions:regions.map(([net,start])=>({net,start}))});
  }
  return {schema:'pinplan-domains/1',tracks:out};
 }
 function example(ev){
  const branches=[],used=new Set();
  for(const [i,p] of list(ev?.paths).entries()){
   if(!object(p))continue;
   for(const [kind,[a,b]] of roles){
    if(kind==='clamp'){
     const shared=key(p.instance,p.supplyPin,p.groundPin);
     if(used.has(shared))continue;
     used.add(shared);
    }
    const id=kind==='clamp'?'CL'+used.size:(kind==='upper'?'DUP':'DLO')+(i+1);
    branches.push({id,instance:text(p.instance),kind,from:text(p[a+'Node']),to:text(p[b+'Node']),
     fromPin:text(p[a+'Pin']),toPin:text(p[b+'Pin']),connected:true});
   }
  }
  return {schema,design:text(ev?.design),source:text(ev?.source),synthetic:true,branches};
 }

 function audit(p,ev,spec){
  const issues=[],rows=[];
  const summary={ports:0,branches:list(spec?.branches).length,positive:0,negative:0,verified:0,errors:0,unknown:0,
   synthetic:ev?.synthetic===true||spec?.synthetic===true||ev?.source==='PinPlan synthetic example / no extraction',
   source:text(ev?.source)};
  const notes=[
   '正向逐端口检查信号经上支路到本域供电，再经指定实例的钳位支路到回流地。负向检查该地经下支路到信号。',
   '仅核对同次提取的连接分量、端子及支路方向。缺少支路记录时等待补证，明确断开时报告错误。',
   '须另核对候选版图与提取来源。此结果不验证器件导通特性、放电电流、耐压、寄生或 ESD 签核。'
  ];
  if(summary.synthetic)notes.unshift('含合成支路或连接记录，仅供演练。');
  let global='ok';
  function issue(level,code,message,extra={}){
   summary[level==='error'?'errors':'unknown']++;
   const item={level,code:'ESDL_'+code,message,...extra};
   if(issues.length<64)issues.push(item);
   else if(level==='error'&&!issues.some(i=>i.level==='error'))issues[63]=item;
  }
  function block(level,code,message){
   global=worst(global,level);issue(level,code,message);
  }
  function finish(){
   summary.ports=rows.length;
   for(const row of rows){
    for(const dir of ['positive','negative']){
     row[dir]=worst(row[dir],global);
     if(row[dir]==='ok'&&row[dir+'Path'].length!==(dir==='positive'?2:1)){
      row[dir]='unknown';
      issue('unknown','INCOMPLETE',row.port+' 缺少完整的有向支路证据。',{port:row.port,polarity:dir});
     }
     if(row[dir]==='ok')summary[dir]++;
     else row[dir+'Path']=[];
    }
    row.status=worst(row.positive,row.negative);
    if(row.status==='ok')summary.verified++;
   }
   const hidden=summary.errors+summary.unknown-issues.length;
   if(hidden>0)issues.push({level:summary.errors?'error':'unknown',code:'ESDL_LIMIT',message:'另有 '+hidden+' 项未列出，汇总已计入全部问题。'});
   return {summary,rows,issues,notes};
  }
  const ports=list(p?.ports),pins=list(p?.pins),declared=list(p?.policy?.paths),rails=list(p?.policy?.rails);
  const tables=[ports,pins,declared,rails,list(p?.asic?.pads),list(p?.asic?.cells)];
  if([p?.ports,p?.pins,p?.policy?.rails,p?.policy?.paths,p?.asic?.pads,p?.asic?.cells].some(t=>t!=null&&!Array.isArray(t))||
     tables.some(a=>a.length>16384||a.some(r=>!object(r)))||Math.max(ports.length,declared.length,rails.length)>4096||
     rails.some(r=>!Array.isArray(r.ports))||rails.reduce((n,r)=>n+r.ports.length,0)>16384){
   block('error','PROJECT','工程表格式或行数超限，请使用规划后的规范化工程。');return finish();
  }
  const pinMap=new Map(pins.map(q=>[q.pin,q.pad])),policy=new Map(),byPort=new Map();
  for(const a of declared){
   if(policy.has(a.port))block('error','AMBIGUOUS','同一信号端口存在多条保护声明，无法唯一选取指定实例。');
   policy.set(a.port,a);
  }
  for(const q of ports.filter(signal)){
   const a=policy.get(q.name);
   if(!token(q.name)||byPort.has(q.name))block('error','PORT','信号名称无效或重复。');
   const row={port:text(q.name),pin:text(q.pin),pad:text(pinMap.get(q.pin)),clamp:text(a?.clamp),
    supply:text(a?.supply),ground:text(a?.ground),signalNode:'',supplyNode:'',groundNode:'',
    positive:'ok',negative:'ok',status:'ok',positivePath:[],negativePath:[]};
   rows.push(row);byPort.set(q.name,row);
  }
  if(!rows.length)block('unknown','PORTS','缺少待核对的数字、模拟或时钟端口。');
  if(!token(p?.name)||!Array.isArray(p?.pins)||!Array.isArray(p?.policy?.rails)){
   block('unknown','PROJECT','缺少工程名、管脚或供电网络声明。');return finish();
  }
  // A self-consistent report cannot substitute for the candidate's actual
  // assignments. Identical footprints can belong to different voltage cells.
  if(p.asic!=null&&!object(p.asic)){
   block('error','PLACEMENT','工程中的 PAD 布局格式无效。');return finish();
  }
  const pads=new Map(list(p.asic?.pads).map(q=>[q.pad,q]));
  const cells=new Map(list(p.asic?.cells).map(q=>[q.cell,q]));
  if(!pads.size||!cells.size){
   block('unknown','PLACEMENT','缺少当前候选的 PAD 布局或单元表。');return finish();
  }
  if(pads.size!==p.asic.pads.length||cells.size!==p.asic.cells.length||pinMap.size!==pins.length)
   block('error','PLACEMENT','工程中存在重复的管脚、PAD 或单元标识。');
  for(const port of ports){
   const pad=pinMap.get(port.pin);
   if(!pad)continue;
   const assigned=pads.get(pad),cell=cells.get(assigned?.cell);
   if(!assigned||absent(assigned.cell))block('unknown','PLACEMENT',pad+' 缺少实际单元绑定。');
   else if(!token(assigned.cell)||!cell)block('error','PLACEMENT',pad+' 的绑定单元不在工程单元表中。');
   else if(!token(cell.kind)||absent(cell.voltage)||![cell.width,cell.depth].every(n=>Number.isFinite(n)&&n>0))
    block('unknown','CELL',pad+' 的单元缺少用途、电压或有效尺寸。');
   else if(cell.kind!==port.kind||!Number.isFinite(voltage(cell.voltage))||
           !absent(port.voltage)&&voltage(cell.voltage)!==voltage(port.voltage))
    block('error','CELL',pad+' 的单元类型或电压与端口不一致。');
  }
  if(ev==null||object(ev)&&!Object.keys(ev).length){
   block('unknown','CONNECTIONS','缺少本版提取的环网、实例、端口与钳位连接表。');return finish();
  }
  if(!object(ev)||!['pinplan-ring-nets/1','pinplan-ring-nets/2'].includes(ev.schema)){
   block('error','CONNECTIONS','连接证据应使用 pinplan-ring-nets/1 或 pinplan-ring-nets/2。');return finish();
  }
  for(const [name,max] of [['instances',16384],['ports',4096],['paths',4096],['segments',65536]]){
   const table=ev[name];
   if(table==null||Array.isArray(table)&&!table.length){
    block('unknown','TABLE','缺少连接证据表 '+name+'。');continue;
   }
   if(!Array.isArray(table)||table.length>max||table.some(q=>!object(q)||
      Object.values(q).some(v=>v!=null&&!['string','number','boolean'].includes(typeof v)))){
    block('error','TABLE','连接证据表 '+name+' 格式或行数无效。');
   }
  }
  if(global!=='ok')return finish();
  const partition=ev.schema==='pinplan-ring-nets/2'?tracks(ev.tracks):undefined;
  if(partition===null){
   block(ev.tracks==null?'unknown':'error','TRACKS','分区连接表需要完整、有效的轨道及隔断记录。');return finish();
  }
  const ring=inspectRingNets(p,ev.instances,ev,partition);
  if(!summary.synthetic&&(ring.summary.synthetic||ev.ports.some(t=>text(t.node).startsWith('DEMO.'))||
      ev.paths.some(t=>['signalNode','supplyNode','groundNode'].some(k=>text(t[k]).startsWith('DEMO.'))))){
   summary.synthetic=true;notes.unshift('连接表含合成示例证据。');
  }
  for(const q of ring.issues)if(q.code!=='RNET_LIMIT')issue(q.level,q.code,q.message);
  summary.errors=ring.summary.errors;summary.unknown=ring.summary.unknown;
  const checked=new Map(ring.paths.map(q=>[q.port,q])),members=new Map(ring.rails.map(q=>[q.net,q]));
  const portTable=new Map(ev.ports.map(q=>[q.port,q])),pathTable=new Map(ev.paths.map(q=>[q.port,q]));
  for(const row of rows){
   const state=checked.get(row.port)?.status??'unknown';
   row.positive=row.negative=state;
   row.signalNode=text(portTable.get(row.port)?.node);
   row.supplyNode=text(members.get(row.supply)?.node);
   row.groundNode=text(members.get(row.ground)?.node);
  }
  // An upstream error without an affected signal, such as a stale extra
  // declaration, cannot be silently hidden by 100% branch coverage.
  if(!ring.ok&&rows.every(q=>q.positive==='ok'))global=worst(global,ring.summary.errors?'error':'unknown');
  if(spec==null||object(spec)&&!Object.keys(spec).length){
   block('unknown','MISSING','缺少本次提取的有向 ESD 支路表。');return finish();
  }
  if(!shape(spec,header)||spec.schema!==schema){
   block('error','FORMAT','有向支路表应使用 '+schema+'，不接受未知字段。');return finish();
  }
  for(const k of ['source','design']){
   if(absent(spec[k]))block('unknown','SOURCE','支路表缺少 '+k+' 标识。');
   else if(!token(spec[k])||!absent(ev[k])&&spec[k]!==ev[k]||k==='design'&&spec[k]!==p.name)
    block('error','SOURCE','支路表的 '+k+' 与工程或连接提取来源不符。');
  }
  if(absent(spec.synthetic))block('unknown','SYNTHETIC','支路表未声明是否为合成数据。');
  else if(typeof spec.synthetic!=='boolean'||!absent(ev.synthetic)&&spec.synthetic!==ev.synthetic)
   block('error','SYNTHETIC','合成标识须为布尔值，且须与连接证据一致。');
  if(spec.branches==null)block('unknown','BRANCHES','缺少有向支路记录。');
  else if(!Array.isArray(spec.branches)||spec.branches.length>16384)
   block('error','BRANCHES','有向支路应为最多 16384 行的数组。');
  if(global!=='ok'||!rows.some(q=>q.positive==='ok'))return finish();

  // Index only expected edges. A signal-side node or terminal can locate an
  // erroneous report row, but acceptance below requires both pins, both
  // component IDs, the instance, witness and direction to match exactly.
  const slots=[],exact=new Map(),byPin=new Map(),byNode=new Map(),clamps=new Map();
  const unavailable=new Set(),pendingNodes=new Set(),pendingPins=new Set();
  for(const row of rows){
   const q=pathTable.get(row.port);
   if(row.positive!=='ok'){
    unavailable.add(row.clamp);
    if(row.signalNode)pendingNodes.add(row.signalNode);
    if(token(q?.signalPin))pendingPins.add(key(row.clamp,q.signalPin));
    continue;
   }
   for(const [kind,[a,b]] of roles){
    const instance=row.clamp,fromPin=q[a+'Pin'],toPin=q[b+'Pin'];
    const expected={instance,kind,from:row[a+'Node'],to:row[b+'Node'],fromPin,toPin};
    const identity=key(instance,kind,fromPin,toPin);
    if(exact.has(identity)){
     const prior=exact.get(identity);
     if(kind!=='clamp'||prior.expected.from!==expected.from||prior.expected.to!==expected.to)
      block('error','AMBIGUOUS','不同保护路径复用了冲突的端子或分量。');
     else prior.targets.push(row);
     continue;
    }
    const slot={expected,targets:[row],dir:kind==='lower'?'negative':'positive',count:0,state:'ok',id:''};
    exact.set(identity,slot);slots.push(slot);
    if(kind==='clamp')clamps.set(instance,clamps.has(instance)?null:slot);
    else{
     byPin.set(key(kind,instance,q.signalPin),slot);
     byNode.set(key(kind,row.signalNode),slot);
    }
   }
  }
  if(global!=='ok')return finish();
  function flag(slot,level,code,reason,branch=''){
   slot.state=worst(slot.state,level);
   const target=slot.targets[0],n=slot.targets.length;
   const subject=n>1?target.clamp+'（涉及 '+n+' 个端口）':target.port;
   issue(level,code,subject+'的'+label[slot.expected.kind]+reason+'。',{
    port:target.port,polarity:slot.dir,...(n>1?{affected:n}:{}),...(branch?{branch}:{})});
  }
  function locate(b){
   const {instance,kind,fromPin,toPin,from,to}=b;
   if(absent(kind)){
    // Locate incomplete evidence by its two terminals for diagnostics only.
    // The missing role still precludes a positive finding.
    const matches=[...roles.keys()].map(k=>exact.get(key(instance,k,fromPin,toPin))).filter(Boolean);
    return matches.length===1?matches[0]:undefined;
   }
   const pair=exact.get(key(instance,kind,fromPin,toPin))||exact.get(key(instance,kind,toPin,fromPin));
   if(pair||kind==='clamp')return pair||clamps.get(instance);
   // When the rail pin is corrupt it can look like another signal pin. Start
   // the diagnosis at the signal end, then try the opposite orientation.
   const [pin,node,otherPin,otherNode]=kind==='upper'?[fromPin,from,toPin,to]:[toPin,to,fromPin,from];
   return byPin.get(key(kind,instance,pin))||byNode.get(key(kind,node))||
    byPin.get(key(kind,instance,otherPin))||byNode.get(key(kind,otherNode));
  }
  const ids=new Map();
  for(const b of spec.branches){
   if(!shape(b,fields)||fields.slice(0,-1).some(k=>!absent(b[k])&&!token(b[k]))||
      !absent(b.kind)&&!roles.has(b.kind)||b.connected!=null&&typeof b.connected!=='boolean'){
    block('error','FORMAT','支路字段、用途、端子或分量格式错误，connected 须为布尔值或 null。');continue;
   }
   if(token(b.id)){
    if(ids.has(b.id)){
     block('error','DUPLICATE_ID','支路标识 '+b.id+' 重复，无法追溯唯一器件或支路。');continue;
    }
    ids.set(b.id,b);
   }
   const slot=locate(b),partial=fields.slice(0,-1).some(k=>absent(b[k]));
   if(!slot){
    if(partial)block('unknown','INCOMPLETE','存在无法定位的支路，缺少支路标识、用途、实例、端子或实际分量。');
    else if(!pendingNodes.has(b.from)&&!pendingNodes.has(b.to)&&
       !pendingPins.has(key(b.instance,b.fromPin))&&!pendingPins.has(key(b.instance,b.toPin))&&
       !(b.kind==='clamp'&&unavailable.has(b.instance)))
     block('error','UNEXPECTED','支路 '+b.id+' 无法对应到声明实例的实际端子，不能引入其他网络或中间节点。');
    continue;
   }
   if(++slot.count>1){flag(slot,'error','DUPLICATE','存在重复或相互矛盾的记录',b.id);continue}
   slot.id=text(b.id);
   const w=slot.expected;
   if(b.connected===false)flag(slot,'error','OPEN','明确报告为断开',slot.id);
   if(!absent(b.from)&&b.from===b.to||!absent(b.fromPin)&&b.fromPin===b.toPin)
    flag(slot,'error','LOOP','起止分量或端子相同，不能作为放电路径',slot.id);
   else if(!absent(b.instance)&&b.instance!==w.instance)
    flag(slot,'error','INSTANCE','不属于指定保护实例 '+w.instance,slot.id);
   else if(b.from===w.to&&b.to===w.from||b.fromPin===w.toPin&&b.toPin===w.fromPin)
    flag(slot,'error','REVERSED','方向与所需放电方向相反',slot.id);
   else if(['from','to'].some(k=>!absent(b[k])&&b[k]!==w[k]))
    flag(slot,'error','NODE','未连接到本端口及本域的指定分量',slot.id);
   else if(['fromPin','toPin'].some(k=>!absent(b[k])&&b[k]!==w[k]))
    flag(slot,'error','TERMINAL','与实例的提取端子不符',slot.id);
   if((partial||b.connected==null)&&slot.state==='ok')
    flag(slot,'unknown','INCOMPLETE','缺少支路标识、用途、端子、分量或连接记录',slot.id);
  }
  // A shared rail clamp can be registered before another signal's upper
  // diode. Emit the positive path in discharge order in both cases.
  for(const slot of slots){
   if(!slot.count)flag(slot,'unknown','MISSING_BRANCH','缺少提取记录');
   for(const row of slot.targets){
    row[slot.dir]=worst(row[slot.dir],slot.state);
    if(slot.state==='ok'){
     if(slot.expected.kind==='upper')row.positivePath.unshift(slot.id);
     else row[slot.dir+'Path'].push(slot.id);
    }
   }
  }
  return finish();
 }
 return {audit,example};
})();

export function auditEsdLoops(project,connections,spec){
 return ppEsdLoops.audit(project,connections,spec);
}

export function esdLoopsExample(connections){
 return ppEsdLoops.example(connections);
}
