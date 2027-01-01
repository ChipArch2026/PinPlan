import { prepareBinding } from './io-binding.mjs';

// JSON.parse alone silently takes the last of two conflicting assignments.
// It checks syntax first. Scan only keys, decoding escapes before comparison.
export function parsePlanningJSON(raw){
 const text=raw.replace(/^\uFEFF/,''),data=JSON.parse(text),stack=[];
 for(let i=0;i<text.length;i++){
  const c=text[i];
  if(c==='{')stack.push(new Set());
  else if(c==='}')stack.pop();
  else if(c==='"'){
   const start=i++;
   for(;text[i]!=='"';i++)if(text[i]==='\\')i++;
   let p=i+1;
   while(p<text.length&&/\s/.test(text[p]))p++;
   if(text[p]!==':')continue;
   const key=JSON.parse(text.slice(start,i+1)),keys=stack.at(-1);
   if(keys.has(key))throw Error('JSON 对象有重复字段 '+key.slice(0,80)+'。');
   keys.add(key);
  }
 }
 return data;
}

// Board net names are local. A connection across boards needs a declared
// pair of mating contacts. No implicit links through resistors or like names.
const ppPCBFields=(()=>{
 const text=(x,n=128)=>typeof x==='string'&&x.length>0&&x.length<=n&&x===x.trim()&&!/[\p{C}\u2028\u2029\uFFFD]/u.test(x);
 const fail=msg=>{throw Error('PCB 联合规划 · '+msg)};
 function object(o,keys,what){
  if(!o||typeof o!=='object'||Array.isArray(o))fail(what+' 应为对象。');
  for(const k of Object.keys(o))if(!keys.includes(k))fail(what+' 中有未识别字段 '+k.slice(0,72)+'。');
 }
 function str(val,what,len){
  if(!text(val,len))fail(what+' 应为非空字符串，首尾不留空格，不含换行或控制符。');
  return val;
 }
 function list(x,name,max,min=1){
  if(!Array.isArray(x)||x.length<min||x.length>max)fail(name+' 需要 '+min+' 至 '+max+' 项。');
  return x;
 }
 const contactKey=(b,r,p)=>JSON.stringify([b,r,p]);
 function endpoint(x,name,netAllowed=false){
  object(x,netAllowed?['board','ref','pin','net']:['board','ref','pin'],name);
  const c={board:str(x.board,name+'板号',64)};
  if(!netAllowed||Object.hasOwn(x,'ref')||Object.hasOwn(x,'pin')||!Object.hasOwn(x,'net')){
   c.ref=str(x.ref,name+'器件位号');c.pin=str(x.pin,name+'脚号');
  }
  if(netAllowed&&Object.hasOwn(x,'net'))c.net=str(x.net,name+'要求网络',512);
  return c;
 }
 function contacts(items,label){
  const used=new Set();
  return list(items,label,65536).map((t,i)=>{
   const at=label+' 第 '+(i+1)+' 行';
   object(t,['ref','pin','net'],at);
   const ref=str(t.ref,at+'位号'),pin=str(t.pin,at+'脚号'),id=contactKey('',ref,pin);
   if(used.has(id))fail(at+' 重复触点 '+ref+'.'+pin+'。');used.add(id);
   if(typeof t.net==='string'&&/^unconnected-\(/.test(t.net))fail(at+' 是 KiCad 无网标识，请使用空网。');
   return {ref,pin,net:t.net===null?null:str(t.net,at+'网络',512)};
  });
 }
 function normalize(x){
  object(x,['schema','project','source','scope','device','boards','links','rows'],'PCB 文档');
  if(x.schema!=='pinplan-pcb/1'||!['all','listed'].includes(x.scope))fail('请使用 pinplan-pcb/1 格式，scope 取 all 或 listed。');
  object(x.device,['board','ref'],'芯片');
  const device={board:str(x.device.board,'芯片所在板号',64),ref:str(x.device.ref,'芯片位号')};
  let count=0,chars=0;
  const ids=new Set(),put=(set,key,what)=>{if(set.has(key))fail(what+' 重复，请检查同名记录。');set.add(key)};
  const boards=list(x.boards,'板表',16).map(b=>{
   object(b,['id','revision','source','format','contacts'],'板表');
   const id=str(b.id,'板号',64),revision=str(b.revision,'板卡版本'),source=str(b.source,'板卡来源',512);
   put(ids,id,'板号 '+id);
   if((count+=list(b.contacts,'触点表',65536).length)>65536)fail('触点总数超过 65536。');
   const rows=contacts(b.contacts,id+' 触点');
   for(const c of rows)chars+=c.ref.length+c.pin.length+(c.net?.length||0);
   if(chars>8*1024*1024)fail('触点文本合计超过 8 Mi 字符。');
   const format=Object.hasOwn(b,'format')?b.format:'table';
   if(!['table','kicad_pcb','kicad_net','csv','tsv'].includes(format))fail('未知板表格式。');
   return {id,revision,source,format,contacts:rows};
  });
  const ends=new Set(),seen=new Set();
  const links=list(Object.hasOwn(x,'links')?x.links:[],'连接器配对',8192,0).map((t,i)=>{
   const name='配对 '+(i+1);
   object(t,['a','b'],name);
   const a=endpoint(t.a,name+' A '),b=endpoint(t.b,name+' B ');
   if(a.board===b.board)fail(name+' 只用于两张不同板的连接器。');
   for(const e of [a,b]){
    if(e.board===device.board&&e.ref===device.ref)fail(name+' 不可将芯片本身当作连接器。');
    put(ends,contactKey(e.board,e.ref,e.pin),e.board+' / '+e.ref+'.'+e.pin+' 配对');
   }
   return {a,b};
  });
  const parts=new Map(),resistors=new Map();
  const rows=list(x.rows,'端口目标',4096).map((t,i)=>{
   const name='端口目标 '+(i+1);
   object(t,['port','target','also','series'],name);
   const port=str(t.port,name),target=endpoint(t.target,port+' 目标',true);
   put(seen,port,'端口 '+port);
   if(target.board===device.board&&target.ref===device.ref)fail(port+' 的目标不能是被检查的芯片本身。');
   const goals=new Set([contactKey(target.board,target.ref||'',target.pin||target.net)]);
   const extra={};
   if(Object.hasOwn(t,'also'))extra.also=list(t.also,name+' 并接目标',32).map((e,j)=>{
    const goal=endpoint(e,port+' 附加目标 '+(j+1)+' ',true);
    if(goal.board===device.board&&goal.ref===device.ref)fail(port+' 不可将芯片本身当作目标。');
    put(goals,contactKey(goal.board,goal.ref||'',goal.pin||goal.net),port+' 的目标');
    return goal;
   });
   if(!Object.hasOwn(t,'series'))return {port,target,...extra};
   const series=list(t.series,name+' 串联电阻',16).map((part,j)=>{
    const partLabel=port+' 第 '+(j+1)+' 个串联电阻';
    object(part,['board','ref','from','to','ohm','source'],partLabel);
    const board=str(part.board,partLabel+' 板号',64),ref=str(part.ref,partLabel+' 位号');
    const from=str(part.from,partLabel+' 输入脚'),to=str(part.to,partLabel+' 输出脚');
    const source=str(part.source,partLabel+' 来源',512),ohm=part.ohm;
    if(from===to||board===device.board&&ref===device.ref||!Number.isFinite(ohm)||ohm<0||ohm>1e9)fail(partLabel+' 必须为明确的两个不同端子，阻值范围 0 至 1 GΩ。');
    const k=contactKey(board,ref,from),m=contactKey(board,ref,to);
    if(ends.has(k)||ends.has(m))fail(partLabel+' 的端子同时被作为跨板配对。');
    if(parts.has(k)&&parts.get(k)!==m||parts.has(m)&&parts.get(m)!==k||resistors.has(k)&&resistors.get(k)!==ohm)fail(partLabel+' 的端子配对或阻值声明矛盾。');
    parts.set(k,m);parts.set(m,k);resistors.set(k,ohm);resistors.set(m,ohm);
    return {board,ref,from,to,ohm,source};
   });
   return {port,target,...extra,series};
  });
  return {schema:x.schema,project:str(x.project,'工程名',256),source:str(x.source,'接口依据及版本',512),scope:x.scope,device,boards,links,rows};
 }
 return {normalize,contacts,contactKey,fail,str};
})();
export function normalizePCB(input){return ppPCBFields.normalize(input)}
export function pcbContacts(rows){return ppPCBFields.contacts(rows,'触点表')}

function ppPCBNets(pcb){
 const {contactKey}=ppPCBFields;
 const boards=new Map(pcb.boards.map(b=>[b.id,b])),contacts=new Map(),nets=new Map(),issues=[];
 const key=(board,net)=>JSON.stringify([board,net]);
 const find=e=>contacts.get(contactKey(e.board,e.ref,e.pin));
 const label=e=>e.board+' / '+e.ref+'.'+e.pin;
 const nodeFor=(id,net)=>nets.get(key(id,net));
 let count=0,open=0;
 for(const b of pcb.boards)for(const t of b.contacts){
  const id=contactKey(b.id,t.ref,t.pin);
  const c={board:b.id,...t};
  contacts.set(id,c);
  if(t.net===null){open++;continue}
  const k=key(b.id,t.net);
  if(!nets.has(k))nets.set(k,{board:b.id,net:t.net,index:count++,adj:[],chips:[],count:0});
  const node=nets.get(k);node.count++;c.node=node;
  if(c.board===pcb.device.board&&c.ref===pcb.device.ref)node.chips.push(c);
 }
 const trouble=(level,code,message)=>issues.push({level,code:'PCB_'+code,message});
 let validLinks=0;
 for(const [i,pair] of pcb.links.entries()){
  const a=find(pair.a),b=find(pair.b);
  for(const [r,v] of [[a,pair.a],[b,pair.b]]){
   if(!r)trouble('unknown','LINK_MISSING','配对 '+(i+1)+' 缺少 '+label(v)+' 的板图触点。');
   else if(!r.node)trouble('error','LINK_NC','配对 '+(i+1)+' 的 '+label(v)+' 已明确无网。');
  }
  if(!a?.node||!b?.node)continue;
  a.node.adj.push({from:a,to:b});b.node.adj.push({from:b,to:a});validLinks++;
 }
 const groups=[];
 for(const node of nets.values()){
  if(node.group)continue;
  const group={id:groups.length,nodes:[node],chips:[],demands:[]};groups.push(group);node.group=group;
  for(let i=0;i<group.nodes.length;i++){
   const here=group.nodes[i];group.chips.push(...here.chips);
   for(const edge of here.adj)if(!edge.to.node.group){
    edge.to.node.group=group;group.nodes.push(edge.to.node);
   }
  }
 }
 const mark=c=>({board:c.board,ref:c.ref,pin:c.pin,net:c.net});
 // A shortest sequence of explicit connector hops. Equal-length alternatives
 // keep the input order. Show each board-local net on both sides of each hop.
 let visits=0;
 function route(start,target){
  if(!start?.node||!target||start.node.group!==target.group)return null;
  const q=[start.node],parents=new Map([[start.node,null]]);
  for(let i=0;i<q.length&&!parents.has(target);i++){
   const here=q[i];
   for(const edge of here.adj){
    if(++visits>4000000)ppPCBFields.fail('跨板追踪规模过大，请拆分互不相关的连接器后再核对。');
    if(!parents.has(edge.to.node)){parents.set(edge.to.node,edge);q.push(edge.to.node)}
   }
  }
  const hops=[];
  for(let at=target;at!==start.node;){
   const edge=parents.get(at);
   if(hops.length>=64)ppPCBFields.fail('单条路径超过 64 个配对。');
   hops.push({from:mark(edge.from),to:mark(edge.to)});at=edge.from.node;
  }
  return hops.reverse();
 }
 const devicePin=pin=>find({...pcb.device,pin});
 const summary={contacts:contacts.size,nets:nets.size,components:groups.length,boards:boards.size,open,links:pcb.links.length,validLinks};
 return {boards,contacts,groups,find,nodeFor,devicePin,route,issues,summary};
}

// Resolve the external intent independently of the current logical binding.
// Specifying a resistor documents a signal path; it does not short its nets.
export function preparePCB(raw,project,binding=null){
 const pcb=normalizePCB(raw),graph=ppPCBNets(pcb);
 const cfg=new Map(pcb.rows.map(t=>[t.port,t]));
 const ports=new Map(project.ports.map(t=>[t.name,t])),pins=new Map(project.pins.map(t=>[t.pin,t]));
 const allow=new Map((binding?.rows||[]).map(r=>[r.port,new Set(r.pins)]));
 const namedRails=new Map();
 for(const rail of project.policy?.rails||[])for(const name of rail.ports)namedRails.set(name,rail.net);
 const isRail=t=>['power','ground'].includes(t?.kind),original=new Map(project.ports.map(t=>[t.name,t.pin]));
 const plans=new Map(),claimed=new Set(),problems=[...graph.issues],perPort=new Map();
 const note=(level,code,message,port)=>{
  const t={level,code:'PCB_'+code,message,...(port?{port}:{})};
  problems.push(t);
  if(port){if(!perPort.has(port))perPort.set(port,[]);perPort.get(port).push(t)}
 };
 const {board,ref}=pcb.device;
 if(pcb.project!==project.name)note('error','PROJECT','板级接口表属于 '+pcb.project+'，当前工程为 '+project.name+'。');
 if(!graph.boards.has(board))note('unknown','BOARD','板表中缺少芯片所在板 '+board+'。');
 else if(!pcb.boards.find(b=>b.id===board).contacts.some(c=>c.ref===ref))note('unknown','DEVICE',board+' 上缺少芯片 '+ref+' 的触点。');
 if(pcb.scope==='all')for(const p of project.ports)if(!cfg.has(p.name))note('unknown','MISSING',p.name+' 缺少全表板级目标。',p.name);
 const endLabel=t=>t.board+' / '+(t.ref?t.ref+'.'+t.pin:t.net);
 let options=0;
 const touches=new Map();
 for(const spec of pcb.rows){
  const {port,target}=spec,r=ports.get(port);
  const rec={spec,r,expected:null,near:null,available:[],allowed:[],tail:[],component:null,wire:null};
  plans.set(port,rec);
  const flag=(level,k,msg)=>note(level,k,port+' · '+msg,port);
  if(!r){flag('error','PORT','端口不在工程中。');continue}
  if(!graph.boards.has(target.board)){flag('unknown','BOARD','缺少目标板 '+target.board+'。');continue}
  const pin=target.ref?graph.find(target):null;
  if(target.ref&&!pin){flag('unknown','TARGET_MISSING','没有找到 '+endLabel(target)+' 的记录。');continue}
  if(pin&&!pin.node){flag('error','TARGET_NC',endLabel(target)+' 明确无网。');continue}
  const dest=pin?.node||graph.nodeFor(target.board,target.net);
  if(!dest){flag('unknown','NET_MISSING','目标板没有网络 '+target.net+'。');continue}
  if(!pin&&dest.count===1&&dest.chips.length===1)flag('unknown','NO_PEER',target.board+' / '+target.net+' 仅含芯片自身触点，尚无外部端子依据。');
  rec.expected=dest;
  rec.also=[];
  for(const goal of spec.also||[]){
   const endpoint=goal.ref?graph.find(goal):null;
   const node=goal.ref?endpoint?.node:graph.nodeFor(goal.board,goal.net);
   const name=endLabel(goal);
   if(!node)flag(endpoint?'error':'unknown',endpoint?'FANOUT_NC':'FANOUT_MISSING',name+(endpoint?' 明确无网。':' 缺少并接目标资料。'));
   else if(goal.net&&node.net!==goal.net)flag('error','FANOUT_NET',name+' 要求 '+goal.net+'，板上是 '+node.net+'。');
   else if(node.group!==dest.group)flag('error','FANOUT_SPLIT',name+' 与主目标不在同一组板级网络。');
   rec.also.push({target:goal,net:node?.net??null,matched:!!node&&node.group===dest.group&&(!goal.net||node.net===goal.net)});
  }
  if(target.net&&dest.net!==target.net)flag('error','TARGET_NET',endLabel(target)+' 要求 '+target.net+'，板上是 '+dest.net+'。');
  const series=spec.series||[];
  if(series.length&&isRail(r)){flag('error','RAIL_SERIES','不能把串联电阻当作电源或地的直接连接。');continue}
  let near=dest,ok=true;
  const visited=new Set([near.group.id]);
  for(let i=series.length-1;i>=0;i--){
   const part=series[i],a=graph.find({...part,pin:part.from}),z=graph.find({...part,pin:part.to});
   if(!a||!z){flag('unknown','PART_MISSING',part.board+' / '+part.ref+' 缺少电阻端子。');ok=false;break}
   if(!a.node||!z.node){flag('error','PART_NC',part.ref+' 有电阻端子明确无网。');ok=false;break}
   if(z.node.group!==near.group){flag('error','PART_PATH',part.ref+'.'+part.to+' 接到 '+z.net+'，无法沿声明路径到达 '+near.net+'。');ok=false;break}
   if(visited.has(a.node.group.id)){flag('error','PART_BYPASS',part.ref+' 被旁路或声明形成回路。');ok=false;break}
   if(near.group.chips.length)flag('error','PART_SHARED',part.ref+' 远侧另有本芯片焊盘接入。');
   visited.add(a.node.group.id);
   rec.tail.unshift({type:'resistor',from:{board:a.board,ref:a.ref,pin:a.pin,net:a.net},to:{board:z.board,ref:z.ref,pin:z.pin,net:z.net},ohm:part.ohm,source:part.source},
    ...graph.route(z,near).map(t=>({type:'mate',...t})));
   near=a.node;
  }
  if(!ok)continue;
  rec.near=near;rec.component=near.group;near.group.demands.push(rec);
  // A logical signal that meets another after the last series part is
  // still shared even if its near-side nets have different labels.
  for(const id of visited){
   if(!touches.has(id))touches.set(id,[]);
   touches.get(id).push(rec);
  }
  const chip=near.group.chips;
  if((options+=chip.length)>65536)ppPCBFields.fail('可选芯片触点超过 65536 个，建议按接口拆分。');
  for(const c of chip)claimed.add(c.pin);
  const physical=chip.filter(c=>pins.has(c.pin));
  rec.available=physical.map(c=>c.pin);
  if(!chip.length){
   flag('unknown','NO_PATH','从 '+endLabel(target)+' 到 '+board+' / '+ref+' 没有完整的已声明路径。请核对连接器配对和串联元件。');
   continue;
  }
  if(chip.length!==physical.length){
   const unlisted=chip.filter(c=>!pins.has(c.pin)).map(c=>c.pin);
   flag('unknown','PACKAGE_PIN','板上 '+ref+' 的 '+unlisted.slice(0,8).join('、')+' 脚未收入封装表。');
  }
  if(!isRail(r)&&chip.length>1)flag('error','TIED','同一信号路径接到多个芯片脚 '+chip.slice(0,8).map(c=>c.pin).join('、')+'。');
  const permits=allow.get(port);
  rec.allowed=rec.available.filter(k=>!permits||permits.has(k));
  if(rec.available.length&&!rec.allowed.length)
   flag('error','INTERSECTION','板级可达脚号与封装允许列表没有交集。');
  if(rec.allowed.length&&r.locked&&!rec.allowed.includes(r.pin))flag('error','LOCK','当前锁定 '+(r.pin||'空白')+'，板级目标要求 '+rec.allowed.slice(0,8).join('、')+'。');
  for(const c of physical){
   const p=pins.get(c.pin);
   if(p.kind==='reserved')flag('error','RESERVED','板上目标接到保留脚 '+c.pin+'。');
   else if(isRail(r)!==isRail(p)||isRail(r)&&(r.kind!==p.kind||r.voltage&&p.voltage&&+r.voltage!==+p.voltage))
    flag('error','DOMAIN','芯片脚 '+c.pin+' 的用途或供电电压与板级目标不符。');
  }
 }
 const collided=new Set();
 for(const group of touches.values())if(group.length>1){
  const domain=namedRails.get(group[0].spec.port);
  if(!group.every(t=>isRail(t.r)&&t.r.kind===group[0].r.kind&&+t.r.voltage===+group[0].r.voltage&&domain&&namedRails.get(t.spec.port)===domain)){
   for(const t of group)if(!collided.has(t)){
    collided.add(t);
    const other=group[0]===t?group[1]:group[0];
    note('error','SHARED',t.spec.port+' 与 '+other.spec.port+' 的目标接入同一网络，缺少同一供电或地网依据。',t.spec.port);
   }
  }
 }
 const restricted=[];
 for(const rec of plans.values())if(rec.allowed.length)restricted.push({port:rec.spec.port,pins:rec.allowed});
 // A partially specified board must not donate an occupied pin to another
 // interface. Freeze all unlisted bindings and keep any unbound ones open.
 if(pcb.scope==='listed')for(const p of project.ports)if(!plans.has(p.name)&&p.pin){
  if(claimed.has(p.pin)){
   note('error','OCCUPIED',p.name+' 占用已声明路径上的 '+p.pin+' 脚，请将此端口也加入目标表。',p.name);
  }
 }
 let shortage=null;
 if(!problems.length&&restricted.length){
  const proof=prepareBinding({schema:'pinplan-binding/1',scope:'listed',project:pcb.project,source:pcb.source,rows:restricted},project);
  if(proof.blocked){
   const result=proof.audit([]);shortage=result.shortage;
   for(const t of result.issues)note(t.level,'CAPACITY',t.message,t.port);
  }
 }
 const enabled=new Map([...plans].map(([port,t])=>[port,new Set(t.allowed)]));
 const permits=(name,pin)=>enabled.has(name)?enabled.get(name).has(pin):pcb.scope==='listed'&&original.get(name)===pin&&!claimed.has(pin);
 const audit=rows=>{
  const issues=[...problems],table=[];
  const pending=new Set(ports.keys()),seen=new Set(),occupied=new Map(),doubled=new Set();
  for(const r of rows){
   if(!pending.delete(r.port))issues.push({level:'error',code:'PCB_AUDIT_PORT',port:r.port,message:'待核绑定含'+(seen.has(r.port)?'重复':'未知')+'端口 '+r.port+'。'});
   seen.add(r.port);
   if(r.pin){
    if(occupied.has(r.pin))doubled.add(r.pin);
    else occupied.set(r.pin,r.port);
   }
  }
  for(const port of pending)issues.push({level:'unknown',code:'PCB_AUDIT_MISSING',port,message:'待核绑定缺少端口 '+port+'。'});
  let stepCount=0,proven=0;
  for(const r of rows){
   const p=r.port,t=plans.get(p),current=graph.devicePin(r.pin);
   const failures=[...(perPort.get(p)||[])];
   const flag=(level,code,msg)=>{
    const x={port:p,level,code:'PCB_'+code,message:p+' · '+msg};
    issues.push(x);failures.push(x);
   };
   if(doubled.has(r.pin))flag('error','DUPLICATE_PIN','芯片脚 '+r.pin+' 同时被多个端口占用。');
   let matched=null,path=[];
   if(t){
    if(!r.pin)flag('unknown','UNBOUND','没有当前芯片脚号。');
    else if(!current)flag('unknown','CHIP_PIN','缺少 '+ref+'.'+r.pin+' 的板图记录。');
    else if(!current.node)flag('error','CHIP_NC',ref+'.'+r.pin+' 在板图中明确无网。');
    else if(t.near&&t.available.length){
     matched=current.node.group===t.component;
     if(!matched)flag('error','WRONG_NET',ref+'.'+r.pin+' 位于 '+current.net+'，目标路径接至 '+t.available.slice(0,8).join('、')+' 脚。');
     else{
      if(!t.allowed.includes(r.pin)&&t.allowed.length)flag('error','NOT_ALLOWED','网络可达，但 '+r.pin+' 不在该端口的封装允许列表内。');
      path=graph.route(current,t.near).map(h=>({type:'mate',...h})).concat(t.tail);
      if((stepCount+=path.length)>65536)ppPCBFields.fail('报告路径过长，请按接口拆分。');
      proven++;
     }
    }
   }else if(pcb.scope==='listed'&&r.pin!==original.get(p))flag('error','UNLISTED_CHANGE','未列端口的原绑定发生变化。');
   const leading=failures.find(x=>x.level==='error')||failures[0];
   if(leading&&(r.status!=='error'||leading.level==='error')){r.status=leading.level;r.reason=leading.message}
   if(!leading&&t&&matched&&r.status==='ok')r.reason+=(r.reason?'，':'')+'板级目标 '+endLabel(t.spec.target)+' 相符';
   const goal=t?.spec.target,actual=current?.net??null;
   table.push({port:p,pin:r.pin||'',kind:t?.r?.kind||'',locked:!!r.locked,listed:!!t,net:actual,target:goal||null,
    also:t?.also||[],targetNet:t?.expected?.net??null,nearNet:t?.near?.net??null,nearBoard:t?.near?.board??null,
    available:t?.available||[],allowed:t?.allowed||[],matched,path,status:leading?.level||(t?'ok':'unlisted'),
    codes:failures.map(z=>z.code),reason:leading?.message||''});
  }
  const errors=issues.filter(t=>t.level==='error').length;
  return {schema:'pinplan-pcb-audit/1',project:pcb.project,device:pcb.device,source:pcb.source,scope:pcb.scope,
   boards:pcb.boards.map(({contacts,...b})=>({...b,contacts:contacts.length})),rows:table,shortage,issues,
   summary:{...graph.summary,total:rows.length,listed:table.filter(t=>t.listed).length,matched:proven,passed:table.filter(t=>t.status==='ok').length,
    errors,unknown:issues.length-errors,status:errors?'error':issues.length?'unknown':'ok',physicalVerified:false}};
 };
 // Reverse lookup is intentionally independent of all original bindings.
 const uniquePin=name=>{
  const t=plans.get(name);
  return t&&!perPort.has(name)&&t.allowed.length===1?t.allowed[0]:'';
 };
 return {permits,audit,uniquePin,blocked:problems.length>0,issues:problems};
}
