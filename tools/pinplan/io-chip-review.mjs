// Join extracted terminal observations with instance-specific configuration
// evidence. All component numbers are scoped to one extraction and hierarchy.
// Even an exact match is not a library drive rating or an ESD signoff.
export function reviewChipDomains(layout,profiles){
 const fail=msg=>{throw Error('芯片复核 · '+msg)};
 const valid=s=>typeof s==='string'&&s.length&&s.length<=200&&!/[\p{C}\u2028\u2029]/u.test(s);
 const check=(test,msg)=>{if(!test)fail(msg)};
 const list=(a,n)=>Array.isArray(a)&&a.length<=n;
 const positive=n=>Number.isSafeInteger(n)&&n>0;
 const xy=t=>Number.isSafeInteger(t?.x)&&Number.isSafeInteger(t?.y);
 const ident=(i,n)=>JSON.stringify([i,n]);
 check(layout?.schema==='pinplan-gds-domains/1'&&profiles?.schema==='pinplan-io-instances/v1'&&valid(layout.name)&&
  layout.name===profiles.name&&valid(layout.revision)&&layout.revision===profiles.revision,'版图和电气表须来自同一个工程、同一个提交。');
 check(layout.units==='nm'&&profiles.units?.distance==='um'&&profiles.stage==='rtl-reset','缺少 nm、µm 或 RTL 复位阶段声明。');
 const {instances,nets,isolation}=layout,rows=profiles.rows;
 check(list(instances,16384)&&instances.length&&list(nets,256)&&nets.length&&list(isolation,4096)&&list(rows,4096)&&rows.length,'请核对实例、网络、分区与配置表。');
 check(list(layout.die,4)&&layout.die.length===4&&layout.die.every(Number.isSafeInteger)&&layout.die[2]>layout.die[0]&&layout.die[3]>layout.die[1],'裸片范围无效。');
 const index=new Map(),byNet=new Map(),byPin=new Map(),pins=new Set(),topNodes=new Map(),localNodes=new Map(),findings=[];
 let inconsistent=0;
 const report=(level,code,message)=>{
  if(level==='error')inconsistent++;
  if(findings.length<256)findings.push({level,code,message});
  else if(level==='error'&&!findings.some(q=>q.level==='error'))findings[255]={level,code,message};
 };
 for(const [i,t] of instances.entries()){
  check(valid(t?.name)&&!index.has(t.name)&&valid(t.master)&&xy(t)&&positive(t.width)&&positive(t.height),'实例坐标、尺寸或名称有误。');
  index.set(t.name,i);
 }
 const networks=[];
 let points=0,probes=0,integrated=0,covered=0,expected=0,core=0,coreMatched=0;
 const keepNode=(map,id,net)=>{
  if(!map.has(id))map.set(id,new Set());
  map.get(id).add(net);
 };
 for(const t of nets){
  check(valid(t?.net)&&!byNet.has(t.net)&&positive(t.declared)&&list(t.probes,65536)&&
   (probes+=t.probes.length)<=131072,'网络缺少端子、重名或超过可复核的 131072 个端子。');
  const components=new Set();let internal=0;
  for(const a of t.probes){
   check(Array.isArray(a)&&a.length===7,'探针列数无效。');
   const [idx,terminal,layer,x,y,id,samples]=a;
   const q=instances[idx],pin=ident(idx,terminal);
   check(Number.isInteger(idx)&&q&&valid(terminal)&&[67,68,69,70,71,72].includes(layer)&&xy({x,y})&&positive(id)&&positive(samples)&&!byPin.has(pin),t.net+' 的端子重复或缺少坐标、层号和分量。');
   byPin.set(pin,{net:t.net,layer,x,y,id});components.add(id);points+=samples;
   if(q.role==='constant')internal++;
   keepNode(localNodes,id,t.net);
  }
  const a=t.integrated;
  check(a&&list(a.components,65536)&&a.components.every(positive)&&new Set(a.components).size===a.components.length&&
   Number.isSafeInteger(a.tested)&&a.tested>=0&&a.tested<=t.declared&&Number.isInteger(a.coreSamples)&&Number.isInteger(a.coreMatching)&&
   a.coreMatching>=0&&a.coreMatching<=a.coreSamples,'整片级分量或端子数无效。');
  for(const id of a.components)keepNode(topNodes,id,t.net);
  expected+=t.declared;covered+=t.probes.length;integrated+=a.tested;core+=a.coreSamples;coreMatched+=a.coreMatching;
  const localPort=t.port?.component,topPort=a.port?.component;
  const local=t.probes.length!==t.declared?'unknown':components.size>1?'split':components.size===1&&components.has(localPort)?'connected':'unknown';
  const assembled=a.tested!==t.declared-internal||a.tested===0?'unknown':a.components.length>1?'split':
   a.components.length===1&&a.components[0]===topPort&&a.topName===t.net?'connected':'unknown';
  if(local!==t.status||assembled!==a.status||t.observed!==t.probes.length||!Array.isArray(t.components)||
     t.components.length!==components.size||!t.components.every(v=>components.has(v))||a.excludedConstants!==internal)
   report('error','SUMMARY',t.net+' 的探针、端口与汇总记录不一致。');
  if(localPort==null)report('unknown','OLD_PORT',t.net+' 的独立 DEF 端口在对应版图层上无命中，不能沿用该坐标。');
  if(assembled!=='connected')report('unknown','TOP',t.net+' 整片级覆盖不足或存在分离分量。');
  if(a.coreMatching<a.coreSamples)report('unknown','CORE',t.net+' 有 '+(a.coreSamples-a.coreMatching)+' 个内核探点未由本次层范围确认。');
  const row={net:t.net,declared:t.declared,observed:t.probes.length,local,localNodes:[...components],localPort:localPort??null,
   tested:a.tested,top:assembled,topNodes:a.components,topPort:topPort??null,internal,core:a.coreSamples,coreMatched:a.coreMatching};
  byNet.set(t.net,row);networks.push(row);
 }
 for(const [scope,map] of [['PAD 子模块',localNodes],['整片',topNodes]])for(const [id,names] of map)if(names.size>1){
  for(const net of names)byNet.get(net)[scope==='整片'?'top':'local']='short';
  report('error','SHORT',scope+'分量 '+id+' 被 '+[...names].join('、')+' 共用。');
 }
 const cuts=[],cutIds=new Set(),sections=new Set();
 check(list(layout.isolationProbes,65536),'缺少隔断两侧的逐点观测记录。');
 for(const a of layout.isolationProbes){
  check(Array.isArray(a)&&a.length===6,'隔断探点列数有误。');
  const [idx,terminal,layer,x,y,node]=a,ref=byPin.get(ident(idx,terminal));
  check(ref&&positive(layer)&&xy({x,y})&&ref.id===node,'隔断探点未与同一实例端子的提取分量对齐。');
  sections.add(JSON.stringify(a));
 }
 for(const b of isolation){
  check(Number.isInteger(b.index)&&instances[b.index]?.name===b.name&&instances[b.index].role==='disconnect'&&list(b.cuts,128)&&b.cuts.length,'隔断实例或截面明细不符。');
  for(const c of b.cuts){
   const key=ident(b.index,c.terminal),a=c.from,z=c.to;
   check(valid(c.terminal)&&!cutIds.has(key)&&a&&z&&byNet.has(a.net)&&byNet.has(z.net)&&list(c.gaps,32)&&c.gaps.length,'隔断重复或缺失两侧网络。');
   cutIds.add(key);
   const hit=q=>{
    const ref=byPin.get(ident(q.index,c.terminal));
    return !!ref&&ref.net===q.net&&ref.id===q.component&&sections.has(JSON.stringify([q.index,c.terminal,q.layer,q.x,q.y,q.component]));
   };
   const gaps=c.gaps.map(g=>{
    const [a,b]=g.fromExtent||[],[c,d]=g.toExtent||[];
    check([a,b,c,d].every(Number.isSafeInteger)&&a<b&&c<d&&positive(g.layer),'金属截面缺少范围或层号。');
    const gap=Math.max(c-b,a-d,0);
    if(gap!==g.gap)report('error','GAP',key+' 的金属截面与摘要不符。');
    return {layer:g.layer,gap};
   });
   const separated=hit(a)&&hit(z)&&a.net!==z.net&&a.component!==z.component&&gaps.every(g=>g.gap>0);
   if(!separated||!c.separate)report('error','ISOLATION',b.name+' 的 '+c.terminal+' 隔断证据不一致。');
   cuts.push({name:b.name,index:b.index,side:b.side,terminal:c.terminal,from:a.net,to:z.net,gaps,separated});
  }
 }
 const ids=new Set(),slots=new Set(),devices=[];
 const bits=s=>{check(typeof s==='string'&&/^13h[01][\da-fA-F]{3}$/.test(s),'配置须为 13 位十六进制值。');return parseInt(s.slice(3),16)};
 const terminals=['VDDIO','VSSIO','VCCD','VSSD','VDDA','VSSA','VCCHIB','VSWITCH'];
 for(const q of rows){
  const idx=index.get(q.instance),inst=instances[idx];
  check(Number.isSafeInteger(q.gpio)&&q.gpio>=0&&!ids.has(q.gpio)&&valid(q.ball)&&!slots.has(q.ball)&&valid(q.instance)&&
    !pins.has(q.instance)&&valid(q.cell)&&valid(q.port)&&valid(q.domain)&&q.rails&&[q.x,q.y,q.padX,q.padY].every(Number.isFinite),'GPIO 编号、球位、网络或坐标不完整或重复。');
  ids.add(q.gpio);slots.add(q.ball);pins.add(q.instance);
  const position=!!inst&&inst.master===q.cell&&inst.x/1000===q.x&&inst.y/1000===q.y&&inst.side===q.side&&inst.orient===q.orient;
  const contacts=terminals.map(terminal=>{
   const net=q.rails[terminal],item=byPin.get(ident(idx,terminal)),n=byNet.get(net);
   return {terminal,declared:net||'',extracted:item?.net||'',match:!!item&&item.net===net&&n?.local==='connected'&&n.top==='connected'};
  });
  const a=bits(q.profile),b=bits(q.gateProfile),c=bits(q.gdsProfile),diff=[];
  for(let i=0;i<13;i++)if(((a^c)>>i)&1)diff.push(i);
  if(!position||contacts.some(q=>!q.match))report('error','GPIO_BINDING',q.instance+' 的放置或供电关联不一致。');
  if(JSON.stringify(diff)!==JSON.stringify(q.changedBits))report('error','BITS',q.instance+' 的配置位差异与来源不一致。');
  if(b!==c)report('error','GATE_GDS',q.instance+' 的门级和版图配置不一致。');
  devices.push({gpio:q.gpio,instance:q.instance,ball:q.ball,index:idx,domain:q.domain,side:q.side,
   profile:q.profile,gate:q.gateProfile,gds:q.gdsProfile,changedBits:diff,gateMatches:b===c,position,contacts,
   confirmed:contacts.filter(t=>t.match).length,unprobed:Object.keys(q.rails).filter(t=>!terminals.includes(t)),selected:false});
 }
 const sum=(arr,key)=>arr.reduce((s,t)=>s+t[key],0);
 const summary={instances:instances.length,rails:nets.length,expected,covered,points,localConnected:networks.filter(q=>q.local==='connected').length,
  topTested:integrated,topConnected:networks.filter(q=>q.top==='connected').length,core,coreMatched,unmatchedPorts:networks.filter(q=>q.localPort==null).length,
  boundaries:isolation.length,cuts:cuts.length,separated:cuts.filter(q=>q.separated).length,profiles:devices.length,
  placed:devices.filter(q=>q.position).length,confirmed:sum(devices,'confirmed'),checked:devices.length*terminals.length,
  unprobed:devices.reduce((n,q)=>n+q.unprobed.length,0),gateMatches:devices.filter(q=>q.gateMatches).length,
  differingDevices:devices.filter(q=>q.changedBits.length).length,changedBits:devices.reduce((n,q)=>n+q.changedBits.length,0),bits:13*devices.length,selected:0};
 if(summary.differingDevices)report('unknown','CONFIG',summary.differingDevices+' 个实例的复位意图与通用版图模板不同，需取得实际编程版本。');
 if(summary.unprobed)report('unknown','OTHER_CONTACTS',summary.unprobed+' 个额外供电端未纳入上述主网探针。');
 return {schema:'pinplan-chip-review/1',name:layout.name,revision:layout.revision,consistent:inconsistent===0,
  summary,networks,cuts,devices,findings,limits:['对照固定提交内的资料，分量号只在各自提取层级内有效。','芯片内核只取指定上层图形。未覆盖的端子、噪声、ESD 和驱动工况仍需核对。','这里的配置核对不会生成可直接选型的宏，也不推断出厂芯片配置。']};
}
