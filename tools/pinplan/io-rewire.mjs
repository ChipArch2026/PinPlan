import { compareProgrammedSites } from './io-endpoints.mjs';

// Independent verification of two orthogonal fan-in wires on a measured
// 340 nm track grid. This narrowly scoped model has no device interiors.
// Boxes with equal edges have zero spacing. Never scale the local axes
// independently for measurements.
export async function auditAccessEvidence(routes,sites,programmed,expanded){
 // Python's compact source is UTF-8 JSON with a final LF. Preserve object
 // key order while allowing whitespace changes in a downloaded copy.
 if(expanded!==undefined){
  const payload=new TextEncoder().encode(JSON.stringify(routes)+'\n');
  const hash=await globalThis.crypto.subtle.digest('SHA-256',payload);
  const hex=Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('');
  if(expanded?.baseSha256!==hex)throw Error('接入布线复核 · 扩展记录未对应当前局部几何输入，请核对同一份原始文件。');
 }
 return reviewAccessRoutes(routes,sites,programmed,expanded);
}

export function reviewAccessRoutes(d,sites,programmed,extra){
 const binding=compareProgrammedSites(sites,programmed),b=sites.blocks.wrapper;
 const check=(test,msg)=>{if(!test)throw Error('接入布线复核 · '+msg)};
 const same=(a,b)=>Array.isArray(a)&&a.length===b.length&&a.every((t,i)=>t===b[i]);
 const ox=b.x,oy=b.y;
 check(d?.schema==='pinplan-mpw7-routes/1'&&d.name===binding.name&&d.revision===binding.revision&&
  d.source===binding.source&&d.frame==='user_project_wrapper'&&d.units==='nm'&&same(d.origin,[ox,oy])&&same(d.window,[14000,188000,277000,196000]),
  '请核对工程、提交、坐标系和窗口。');
 const [xl,yl,xh,yh]=d.window;
 const kinds={M1:[68,20],M2:[69,20],V1:[68,44],MC:[67,44],V2:[69,44]};
 check(Array.isArray(d.layers)&&d.layers.length===5&&Object.entries(kinds).every(([name,[l,t]])=>
  d.layers.some(p=>p?.name===name&&p.layer===l&&p.datatype===t)),'测量图层与 SKY130 提取表不一致。');
 function shapes(list,max,local=false,[left,bottom,right,top]=d.window){
  check(Array.isArray(list)&&list.length&&list.length<=max,'图形表为空或超出局部复核范围。');
  const result={M1:[],M2:[],V1:[],MC:[],V2:[]};
  for(const p of list){
   check(Object.hasOwn(kinds,p?.layer)&&(!local||['M1','M2','V1'].includes(p.layer))&&
    Array.isArray(p.box)&&p.box.length===4&&p.box.every(Number.isSafeInteger),'图层或整数坐标无效。');
   const [x,y,u,v]=p.box;
   check(x>=left&&u<=right&&y>=bottom&&v<=top&&x<u&&y<v,'局部图形越界或退化。');
   result[p.layer].push(p.box);
  }
  return result;
 }
 let obstacles=shapes(d.obstacles,1024);
 const area=a=>a.reduce((s,[x,y,u,v])=>s+(u-x)*(v-y),0);
 const overlap=(a,b)=>Math.max(0,Math.min(a[2],b[2])-Math.max(a[0],b[0]))*Math.max(0,Math.min(a[3],b[3])-Math.max(a[1],b[1]));
 const intersection=(a,b)=>a.reduce((s,r)=>s+b.reduce((t,q)=>t+overlap(r,q),0),0);
 const gap=(a,b)=>{
  let min=Infinity;
  for(const [x,y,u,v] of a)for(const [l,f,r,t] of b)min=Math.min(min,Math.max(0,x-r,l-u,y-t,f-v));
  return min;
 };
 const ids=[22,24],layers=['M1','M2','V1'];
 const rows=ids.map(i=>sites.rows.find(q=>q.gpio===i));
 const lower=rows.map(r=>r.segments.map(([l,x,y,u,v])=>[l,x-ox,y-oy,u-ox,v-oy]));
 const vias=rows.map(r=>r.vias.map(([l,x,y])=>[l,x-ox,y-oy]));
 const fixed=lower.map(segs=>segs.find(([l,x,y,u,v])=>l===68&&y===v&&y>yl&&y<yh));
 check(fixed.every(Boolean)&&binding.plans.minimal.rows.filter(p=>p.changed).length===2&&
  ids.every(g=>binding.plans.minimal.rows.some(p=>p.original==='GPIO'+g&&p.candidate==='GPIO'+(46-g))),
  '两脚换位与同版端点对照不一致。');
 const tracks=fixed.map(q=>q[2]);
 const pins=fixed.map((q,j)=>[q[1],q[3]].find(x=>{
  const [left,,right]=rows[j].controller.box;
  return x+ox>=left&&x+ox<=right;
 }));
 const trunks=fixed.map((q,j)=>q[1]===pins[j]?q[3]:q[1]);
 check(same(tracks,[192950,191250])&&same(pins,[135010,273470])&&same(trunks,[189750,17250]),
  '原始干线、接入点或轨道与提取窗口不符。');
 const canonical=list=>list.map(q=>q.join(',')).sort();
 const validList=(a,b)=>Array.isArray(a)&&a.length===b.length&&a.every(p=>Array.isArray(p)&&p.every(Number.isSafeInteger))&&same(canonical(a),canonical(b));
 const local=(j,y,initial)=>{
  const a=trunks[j],p=pins[initial?j:1-j];
  // Three non-overlapping rectangles for M1, four for M2. Explicit via
  // landings reconstruct the measured 140 nm wire and 150 nm cut.
  const metal={M1:[[Math.min(a,p)+160,y-70,Math.max(a,p)-160,y+70]],
   M2:[[a-70,y+160,a+70,yh],[p-70,yl,p+70,y-160]],V1:[]};
  for(const x of [a,p]){
   metal.M1.push([x-160,y-130,x+160,y+130]);metal.M2.push([x-130,y-160,x+130,y+160]);metal.V1.push([x-75,y-75,x+75,y+75]);
  }
  return metal;
 };
 const combine=(net,k)=>[...net[0][k],...net[1][k]];
 const base=tracks.map((t,j)=>local(j,t,true));
 const normal=layers.map(k=>combine(base,k));
 const measures=(pair,near=obstacles)=>{
  const distances={},all=layers.map(k=>combine(pair,k));
  for(let i=0;i<layers.length;i++){
   const k=layers[i];
   distances[k]=Math.min(gap(all[i],near[k]),gap(pair[0][k],pair[1][k]));
  }
  const cross={M1_MC:gap(all[0],near.MC),M1_V1:gap(all[0],near.V1),M2_V1:gap(all[1],near.V1),
   M2_V2:gap(all[1],near.V2),V1_M1:gap(all[2],near.M1),V1_M2:gap(all[2],near.M2)};
  const adjacent=Math.min(...Object.values(cross));
  let added=0,removed=0;
  for(const i of [0,1]){
   const common=intersection(normal[i],all[i]);added+=area(all[i])-common;removed+=area(normal[i])-common;
  }
  return {distances,adjacent,cross,added,removed};
 };
 const mark=measures(base).distances;
 const valid=(m,metal)=>m.adjacent>=metal&&layers.every(k=>m.distances[k]>=Math.max(k==='V1'?170:metal,mark[k]));
 const keys=['original','swap-1','swap-2','swap-3','swap-4'];
 check(Array.isArray(d.variants)&&d.variants.length===keys.length,'须提供原始方案和 4 个换位候选。');
 let search=null,expandedObstacles;
 if(extra!==undefined){
  const grid=Array.from({length:23},(_,i)=>188190+i*340),halo=[10800,184800,280200,199200];
  check(extra?.schema==='pinplan-mpw7-expanded/1'&&extra.revision===d.revision&&extra.source===d.source&&extra.name===d.name&&
   /^[a-f0-9]{64}$/.test(extra.baseSha256)&&Array.isArray(extra.layers)&&extra.layers.length===5&&Object.entries(kinds).every(([name,[l,t]])=>
    extra.layers.some(p=>p?.name===name&&p.layer===l&&p.datatype===t))&&extra.units===d.units&&
   extra.frame===d.frame&&same(extra.origin,d.origin)&&same(extra.window,d.window)&&same(extra.halo,halo)&&
   same(extra.tracks,grid)&&extra.selected==='strict-1'&&Array.isArray(extra.variants)&&extra.variants.length===1,
   '扩展搜索须在同版局部窗口外增加 3.2 µm，并使用 23 条已知轨道。');
  const enlarged=shapes(extra.obstacles,1024,false,halo);
  for(const k of Object.keys(kinds)){
   const clipped=enlarged[k].map(([x,y,u,v])=>[Math.max(x,xl),Math.max(y,yl),Math.min(u,xh),Math.min(v,yh)]).filter(([x,y,u,v])=>u>x&&v>y);
   check(enlarged[k].every((q,i,list)=>list.slice(i+1).every(t=>!overlap(q,t)))&&
    area(obstacles[k])===area(clipped)&&intersection(obstacles[k],clipped)===area(clipped),
    '扩展邻障与原窗口不一致，或重复计入同一块金属。');
  }
  const before=measures(base,enlarged);
  check(layers.every(k=>before.distances[k]===mark[k]&&extra.originalClearance?.[k]===mark[k])&&
   Object.entries(before.cross).every(([k,n])=>extra.originalCrossClearance?.[k]===(Number.isFinite(n)?n:null)),
   '原布线邻障间距或跨层间距与复算不符。');
  const limits={M1:Math.max(mark.M1,150),M2:Math.max(mark.M2,150),V1:Math.max(mark.V1,170),cross:150};
  check(Object.entries(limits).every(([k,n])=>extra.limits?.[k]===n),'加严门槛不符。');
  const summary={total:0,strict150:0,eligible:0,overlap:0,rejectedMetal:0,rejectedVia:0,rejectedCross:0};
  const cells=[],profiles=ids.map((g,j)=>grid.map(y=>local(j,y,false)));
  let best=null;
  for(let i=0;i<grid.length;i++)for(let j=0;j<grid.length;j++){
   const pair=[profiles[0][i],profiles[1][j]],m=measures(pair,enlarged),c=m.distances;
   const hit=layers.some(k=>intersection(combine(pair,k),enlarged[k])>0||intersection(pair[0][k],pair[1][k])>0);
   const strict=c.M1>=150&&c.M2>=150&&c.V1>=170&&m.adjacent>=150;
   const status=hit?'overlap':c.M1<limits.M1||c.M2<limits.M2?'rejectedMetal':
    c.V1<limits.V1?'rejectedVia':m.adjacent<limits.cross?'rejectedCross':'eligible';
   summary[status]++;summary.total++;summary.strict150+=Number(strict);
   cells.push({status,clearance:c,adjacent:m.adjacent});
   if(status!=='eligible')continue;
   const moved=4-combine(pair,'V1').filter(r=>normal[2].some(q=>same(q,r))).length,delta=m.added+m.removed;
   // For each net, the two vertical segments terminate at the same
   // y-track from opposite directions. Their combined length is constant.
   // The equal-length alternatives are visited in lexical (y22,y24) order.
   if(!best||moved<best.moved||moved===best.moved&&delta<best.delta)best={moved,delta,tracks:[grid[i],grid[j]],m};
  }
  check(best&&Object.entries(summary).every(([k,n])=>extra.summary?.[k]===n),'扩展搜索统计或候选与 529 组复算不符。');
  check(Object.entries(best.m.cross).every(([key,v])=>extra.crossClearance?.[key]===(Number.isFinite(v)?v:null)),
   '相邻层切孔距离与几何不符。');
  search={summary,limits,grid,tracks:best.tracks,selected:extra.selected,cells};
  keys.push(extra.selected);
  expandedObstacles=enlarged;
 }
 const baseline=rows[0].routeLength+rows[1].routeLength,results=[];
 for(let i=0;i<keys.length;i++){
  const initial=i===0,key=keys[i],extended=i===5;
  if(extended)obstacles=expandedObstacles;
  const v=(extended?extra:d).variants.find(t=>t?.id===key);
  const routes=initial?tracks:extended?search.tracks:[i<=2?tracks[1]:tracks[0],i%2?tracks[1]:tracks[0]];
  check(v&&same(v.tracks,routes)&&Array.isArray(v.nets)&&v.nets.length===2,key+' 轨道编号或网络数量异常。');
  const pair=routes.map((y,j)=>local(j,y,initial)),netResults=[];
  for(const j of [0,1]){
   const gpio=ids[j],r=v.nets.find(q=>q?.gpio===gpio),dest=initial?j:1-j;
   check(r&&r.userPort===rows[dest].userPort,key+' 的新绑定与管脚或用户接口不符。');
   const update=(x,y)=>[x===pins[j]?pins[dest]:x,y===tracks[j]?routes[j]:y];
   const expected=lower[j].map(([l,x,y,u,w])=>[l,...update(x,y),...update(u,w)]);
   const cuts=vias[j].map(([l,x,y])=>[l,...update(x,y)]);
   check(validList(r.segments,expected)&&validList(r.vias,cuts),key+' 走线越出允许的两处接入或过孔有误。');
   const length=expected.reduce((z,[l,x,y,u,w])=>z+Math.abs(x-u)+Math.abs(y-w),0);
   check(length===r.length&&r.viaCount===cuts.length,key+' 中心线长度或过孔数与逐段实算不符。');
   const actual=shapes(r.local,128,true);
   for(const k of layers){
    const value=area(pair[j][k]),input=actual[k];
    check(input.every((q,i)=>input.slice(i+1).every(t=>!overlap(q,t)))&&area(input)===value&&
     intersection(pair[j][k],input)===value,key+' 的 '+k+' 接入图形或过孔包围不符。');
   }
   netResults.push({gpio,userPort:r.userPort,length,change:length-rows[j].routeLength,viaCount:cuts.length});
  }
  const length=netResults[0].length+netResults[1].length,change=length-baseline;
  const allLength=sites.summary.routeLength+change,viaCount=netResults[0].viaCount+netResults[1].viaCount;
  const m=measures(pair),passes=valid(m,140),strict150=valid(m,150);
  const movedVias=4-combine(pair,'V1').filter(r=>normal[2].some(q=>same(q,r))).length;
  check(v.length===length&&v.allLength===allLength&&v.viaCount===viaCount&&v.movedVias===movedVias&&v.passes===passes&&v.strict150===strict150&&
   v.addedMetalArea===m.added&&v.removedMetalArea===m.removed&&layers.every(k=>m.distances[k]===v.clearance?.[k]),
   key+' 的线长、过孔、增删面积或间距汇总与几何不符。');
  check(v.connected===sites.summary.rows&&v.distinct===sites.summary.rows&&v.coveredSegments===sites.summary.segments&&
   v.coveredVias===sites.summary.viaCount,key+' 缺少独立复开后的 30 网对应关系及走线覆盖证据。');
  results.push({id:key,nets:netResults,tracks:[...routes],length,allLength,change,viaCount,movedVias,
   clearance:m.distances,adjacent:m.adjacent,addedMetalArea:m.added,removedMetalArea:m.removed,passes,strict150});
 }
 const selected=results.slice(1,5).filter(t=>t.passes).sort((a,b)=>a.length-b.length||a.movedVias-b.movedVias||
  (a.addedMetalArea+a.removedMetalArea)-(b.addedMetalArea+b.removedMetalArea)||a.id.localeCompare(b.id))[0]?.id||null;
 check(selected===d.selected,'推荐方案与实际排序不一致。');
 return {schema:'pinplan-access-audit/1',name:d.name,revision:d.revision,frame:d.frame,units:'nm',areaUnits:'nm²',
  status:binding.status,approved:false,selected,results,lengths:compareAccessLengths(binding,results),...(search?{search}:{}),
  limits:['只对已提供的矩形和走线重算。30 网连通来自独立布线副本复开记录。','140 nm 与 150 nm 是局部实验门槛，不能代替工艺规则。','位序改变需要更新外部约束。未进行全芯片 LVS、工艺 DRC、时序或硅后验证。']};
}

// A pad keeps its GPIO number after a swap, while a logical port moves
// to the other pad. Join both ways so a shorter sum cannot hide a longer
// signal. Each estimate and measured centreline is in integer nm.
export function compareAccessLengths(binding,results){
 const check=(ok,msg)=>{if(!ok)throw Error('接入布线复核 · '+msg)};
 const nm=n=>{
  const v=Math.round(n*1000);
  check(Number.isSafeInteger(v)&&v>=0&&Math.abs(v-n*1000)<1e-5,'距离无法换算为整数 nm。');
  return v;
 };
 const sum=(rows,f)=>rows.reduce((s,t)=>s+f(t),0);
 const unique=(rows,k)=>new Set(rows.map(r=>r[k])).size===rows.length;
 const pins=binding.entries;
 check(pins.length===30&&unique(pins,'gpio')&&unique(pins,'port')&&results[0]?.id==='original','需要同版 30 网的一一对应关系。');
 const output={units:'nm',baseline:[],alternatives:[]};
 for(const item of results){
  const original=item.id==='original',plan=binding.plans[original?'guarded':'minimal'];
  const byPort=new Map(plan.rows.map(r=>[r.name,r]));
  check(byPort.size===pins.length&&plan.rows.length===pins.length&&item.nets.length===2&&unique(item.nets,'gpio')&&
   item.nets.every(q=>q.gpio===22||q.gpio===24),'管脚或信号映射不唯一。');
  const current=pins.map(e=>{
   const net=item.nets.find(v=>v.gpio===e.gpio);
   const port=net?.userPort??e.port,r=byPort.get(port);
   const length=net?.length??nm(e.routed),vias=net?.viaCount??e.vias;
   check(r?.candidate==='GPIO'+e.gpio&&(!r.locked||port===e.port)&&
    (!original||port===e.port&&length===nm(e.routed)&&vias===e.vias),'位序、锁定管脚或原布线不一致。');
   check(Number.isSafeInteger(length)&&length>=0&&Number.isSafeInteger(vias)&&vias>=0,'走线长度或过孔数无效。');
   return {gpio:e.gpio,port,locked:r.locked,length,estimate:nm(r.distance),vias};
  });
  const estimate=sum(current,r=>r.estimate);
  check(unique(current,'port')&&estimate===nm(plan.candidate)&&sum(current,r=>r.length)===item.allLength&&
   sum(current,r=>r.vias)===binding.summary.viaCount,'逐项合计与走线、估算或过孔不符。');
  if(original)output.baseline=current;
  const alternative={id:item.id,length:item.allLength,estimate,change:item.change,estimatedChange:estimate-nm(plan.original)};
  for(const key of ['gpio','port']){
   const next=new Map(current.map(t=>[t[key],t]));
   const rows=output.baseline.map(t=>{
    const v=next.get(t[key]);
    check(v&&(!t.locked||t.gpio===v.gpio&&t.port===v.port),'保留管脚的位序发生变化。');
    return {gpio:t.gpio,port:t.port,toGPIO:v.gpio,toPort:v.port,length:v.length,delta:v.length-t.length,
     estimate:v.estimate,estimatedDelta:v.estimate-t.estimate,vias:v.vias};
   });
   const changed=rows.filter(t=>t.gpio!==t.toGPIO||t.port!==t.toPort);
   check(changed.length===(original?0:2)&&sum(changed,r=>r.delta)===item.change&&sum(changed,r=>r.estimatedDelta)===alternative.estimatedChange,
    '两种索引的线长变化不一致。');
   const longer=rows.filter(t=>t.delta>0).length,shorter=rows.filter(t=>t.delta<0).length;
   alternative[key]={longer,shorter,equal:rows.length-longer-shorter,changed};
  }
  output.alternatives.push(alternative);
 }
 return output;
}

// Return 30 rows in original pad order even when joining by signal.
export function accessLengthRows(comparison,id,key){
 const selected=comparison.alternatives.find(t=>t.id===id);
 if(!selected||!['gpio','port'].includes(key))throw Error('请选择已有布线和管脚或信号索引。');
 const moved=new Map(selected[key].changed.map(t=>[t[key],t]));
 return comparison.baseline.map(t=>{
  const q=moved.get(t[key]);
  return {gpio:t.gpio,port:t.port,locked:t.locked,toGPIO:q?.toGPIO??t.gpio,toPort:q?.toPort??t.port,
   before:t.length,after:q?.length??t.length,delta:q?.delta??0,
   estimateBefore:t.estimate,estimateAfter:q?.estimate??t.estimate,estimatedDelta:q?.estimatedDelta??0,
   viasBefore:t.vias,viasAfter:q?.vias??t.vias};
 });
}
