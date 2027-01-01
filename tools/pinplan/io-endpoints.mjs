import { reviewProgrammed } from './io-programmed.mjs';
import { compareIOSites } from './io-plan.mjs';

// This check uses the complete DEF polylines, the LEF pin rectangles and
// the listed inter-layer cuts. A centreline witness is deliberately kept
// separate from the OASIS metal extraction (and from any new assignment).
function endpointRouteGraph(r){
 const n=r.segments.length,adj=Array.from({length:n+2},()=>[]);
 const boxes=r.segments.map(([l,x,y,u,v])=>[l,Math.min(x,u),Math.min(y,v),Math.max(x,u),Math.max(y,v)]);
 boxes.push([r.controller.layer,...r.controller.box],[r.wrapper.layer,...r.wrapper.box]);
 const link=(a,b)=>{adj[a].push(b);adj[b].push(a)};
 const intersects=([l,x,y,u,v],[m,a,b,c,d])=>l===m&&Math.max(x,a)<=Math.min(u,c)&&Math.max(y,b)<=Math.min(v,d);
 for(let i=0;i<n;i++)for(let j=i+1;j<boxes.length;j++)if(intersects(boxes[i],boxes[j]))link(i,j);
 for(const [l,x,y] of r.vias){
  const found=[[],[]];
  for(let i=0;i<boxes.length;i++){
   const k=boxes[i][0];
   if((k===l||k===l+1)&&intersects(boxes[i],[k,x,y,x,y]))found[k-l].push(i);
  }
  if(!found[0].length||!found[1].length)return false;
  for(const a of found[0])for(const b of found[1])link(a,b);
 }
 const visited=new Set([n]);
 for(const i of visited)for(const j of adj[i])visited.add(j);
 return visited.size===boxes.length;
}

export function compareProgrammedSites(data,source,holds=[]){
 const audit=reviewProgrammed(source);
 const check=(test,msg)=>{if(!test)throw Error('模块端点对照 · '+msg)};
 const nm=v=>Number.isSafeInteger(v)&&Math.abs(v)<=1e8;
 const xy=p=>nm(p?.x)&&nm(p?.y);
 const flag=v=>v===null||typeof v==='boolean';
 const count=(v,n)=>Number.isInteger(v)&&v>=0&&v<=n;
 const point=(p,pin)=>p?.pin===pin&&xy(p)&&[69,70].includes(p.layer);
 const inside=(p,b)=>p.x>=b.x&&p.x<=b.x+b.width&&p.y>=b.y&&p.y<=b.y+b.height;
 const rect=(p,b)=>{
  const a=p.box;
  if(!Array.isArray(a)||a.length!==4||!a.every(nm))return false;
  const [x,y,u,v]=a;
  return u>x&&v>y&&u+x===p.x*2&&v+y===p.y*2&&x<=b.x+b.width&&u>=b.x&&y<=b.y+b.height&&v>=b.y;
 };
 check(data?.schema==='pinplan-mpw7-sites/1'&&data.name===audit.name&&data.revision===audit.revision&&
  data.units==='nm'&&data.frame==='caravel'&&data.oasisRoot===audit.oasisRoot&&data.source===audit.source&&
  Array.isArray(data.oasisOffset)&&data.oasisOffset.length===2&&data.oasisOffset.every((q,i)=>q===audit.oasisOffset[i])&&!audit.warnings.length,'两份资料必须来自同一提交，使用相同原点和 nm 单位，附带标记须与逐位复算相符。');
 const {controller:sc,wrapper:up}=data.blocks||{};
 for(const b of [sc,up])check(xy(b)&&[b.width,b.height].every(v=>nm(v)&&v>0)&&b.orient==='N','缺少模块范围或朝向有误。');
 check(sc.name==='scan_controller'&&up.name==='mprj'&&sc.master==='scan_controller'&&up.master==='user_project_wrapper'&&inside(sc,up)&&
  inside({x:sc.x+sc.width,y:sc.y+sc.height},up),'控制器应位于用户模块内。');
 const expected=audit.rows.filter(t=>t.userPort!==null);
 check(Array.isArray(data.rows)&&data.rows.length===30&&expected.length===data.rows.length,'须提供 30 个用户数据端。');
 check(Array.isArray(holds),'保留列表须为 GPIO 整数数组。');
 const ids=new Set(expected.map(q=>q.gpio)),locked=new Set(holds);
 check(holds.length===locked.size&&holds.every(i=>ids.has(i)),'保留列表只能包含无重复的用户数据 GPIO 编号。');
 const seen=new Set(),ends=new Set(),segments=new Set(),vias=new Set(),entries=[];
 const totals={rows:0,inputs:0,outputs:0,connected:0,userConnected:0,padConnected:0,segments:0,coveredSegments:0,viaCount:0,coveredVias:0,routeLength:0};
 for(const r of data.rows){
  const gpio=r?.gpio,rec=audit.rows[gpio],tag='GPIO'+gpio;
  check(ids.has(gpio)&&!seen.has(gpio),'用户数据端缺少编号或重复。');seen.add(gpio);
  check(['userPort','userDirection','area','analogSupply','analogReturn','owner','resetDirection','layoutDirection','match','control','pad','master','userOeb'].every(k=>rec[k]===r[k]),
   tag+' 与复位表中的端口、控制关系或电气区域不一致。');
  const dir=r.userDirection==='input'?'in':'out',net='io_'+dir+'['+gpio+']';
  check(r.net===net&&r.userNet==='user_'+net&&r.padNet==='mprj_'+net&&point(r.controller,r.userPort)&&point(r.wrapper,net)&&
   point(r.controlUser,'user_gpio_'+dir)&&point(r.controlPad,'pad_gpio_'+dir)&&point(r.padSignal,dir.toUpperCase())&&
   rect(r.controller,sc)&&rect(r.wrapper,up),tag+' 的层次边界、引脚框或信号端与网名不符。');
  for(const p of [r.controller,r.wrapper,r.controlUser,r.controlPad,r.padSignal]){
   const key=[p.layer,p.x,p.y].join();check(!ends.has(key),tag+' 信号端点重叠。');ends.add(key);
  }
  check([r.connected,r.padConnected,r.userConnected].every(flag)&&Array.isArray(r.segments)&&
   r.segments.length>0&&r.segments.length<=256&&Array.isArray(r.vias)&&r.vias.length<=256&&
   r.viaCount===r.vias.length&&count(r.coveredSegments,r.segments.length)&&count(r.coveredVias,r.vias.length),
   tag+' 缺少走线、过孔或独立连接证据字段。');
  let length=0;
  for(const s of r.segments){
   check(Array.isArray(s)&&s.length===5&&s.every(nm)&&[68,69,70,71].includes(s[0]),tag+' DEF 段坐标或层异常。');
   const [l,x,y,u,v]=s,key=[l,Math.min(x,u),Math.min(y,v),Math.max(x,u),Math.max(y,v)].join();
   check((x===u)!==(y===v)&&!segments.has(key),tag+' 存在斜线、零长段或重复走线。');segments.add(key);
   length+=Math.abs(x-u)+Math.abs(y-v);
  }
  for(const v of r.vias){
   check(Array.isArray(v)&&v.length===3&&v.every(nm)&&[68,69,70].includes(v[0])&&!vias.has(v.join()),tag+' 过孔坐标、层或数量异常。');
   vias.add(v.join());
  }
  check(r.routeLength===length&&endpointRouteGraph(r),tag+' DEF 中心线长度或沿走线到引脚框的连通关系不符。');
  totals.rows++;totals[r.userDirection+'s']++;totals.segments+=r.segments.length;
  for(const key of ['connected','padConnected','userConnected'])totals[key]+=Number(r[key]===true);
  for(const key of ['routeLength','viaCount','coveredVias','coveredSegments'])totals[key]+=r[key];
  const bus=/^([A-Za-z_][A-Za-z0-9_]*)\[\d+\]$/.exec(r.userPort)?.[1];
  const local=r.connected===true&&r.segments.length===r.coveredSegments&&r.viaCount===r.coveredVias;
  const outer=r.userConnected===true&&r.padConnected===true;
  const reasons=[];
  if(!rec.match)reasons.push('复位码不一致');
  if(!bus)reasons.push('独立功能端口');
  if(!local)reasons.push('用户区连接待核');
  if(!outer)reasons.push('控制器外部连接待核');
  if(locked.has(gpio))reasons.push('手动保留');
  // Group by exact code as well as direction. Control ownership and
  // switching domains are not interchangeable, even for one bus.
  const family=/^(gpio_control_(?:bidir|in)_[12]a?)\[\d+\]$/.exec(rec.control)?.[1];
  check(family,tag+' 缺少可核对的控制实例分组。');
  const group=[bus||r.userPort,r.userDirection,r.area,r.owner,rec.rtl,r.userOeb,family].join(' · ');
  entries.push({gpio,port:r.userPort,net,group,reasons,local,outer,reset:rec.rtl,layout:rec.layout,
   x:r.wrapper.x/1000,y:r.wrapper.y/1000,targetX:r.controller.x/1000,targetY:r.controller.y/1000,
   routed:r.routeLength/1000,vias:r.viaCount,segments:r.segments.length});
 }
 check(Object.entries(totals).every(([k,n])=>data.summary?.[k]===n),'附带汇总与逐网统计不符。');
 entries.sort((a,b)=>a.gpio-b.gpio);
 const groups=new Map();
 for(const r of entries)if(!r.reasons.length)groups.set(r.group,(groups.get(r.group)||0)+1);
 for(const r of entries)if(!r.reasons.length&&groups.get(r.group)<2)r.reasons.push('无同组可交换端');
 const ports=entries.map(r=>({name:r.port,ball:'GPIO'+r.gpio,x:r.x,y:r.y,group:r.group,locked:r.reasons.length>0,
  targets:[{name:r.port,x:r.targetX,y:r.targetY}]}));
 const solve=(objective,guardIndividual)=>{
  const q=compareIOSites({name:audit.name,objective,guardIndividual,ports});
  const larger=q.rows.filter(t=>t.distance>t.originalDistance);
  return {...q,objective,guardIndividual,larger:larger.length,
   maxIncrease:Math.max(0,...larger.map(t=>Math.round((t.distance-t.originalDistance)*1000)))/1000,
   peakBefore:Math.max(...q.rows.map(t=>t.originalDistance)),peakAfter:Math.max(...q.rows.map(t=>t.distance))};
 };
 const plans={guarded:solve('sum-peak-changes',true),minimal:solve('sum-changes',false),sum:solve('sum-peak-changes',false),peak:solve('peak-sum-changes',false)};
 return {schema:'pinplan-mpw7-comparison/1',name:audit.name,revision:audit.revision,source:audit.source,frame:data.frame,units:'µm',
  holds:[...locked].sort((a,b)=>a-b),status:audit.status,approved:false,entries,plans,
  summary:{...totals,routeLength:totals.routeLength/1000,matched:audit.summary.matched,conflicts:entries.filter(q=>q.reset!==q.layout).length,
   eligible:ports.filter(q=>!q.locked).length,unverified:entries.filter(q=>!q.local||!q.outer).length},
  limits:['原方案按用户模块 DEF 走线段求中心线总长，不包括过孔高度。仅在对应 OASIS 证据范围内核对。',
   '候选比较控制器引脚中心到用户模块边界引脚中心的曼哈顿距离。控制单元的有源路径不计入。',
   '同一总线的位交换将改变外部编号含义。保留原方案，复核约束、固件、封装与重新布线后再决定是否采用。']};
}
