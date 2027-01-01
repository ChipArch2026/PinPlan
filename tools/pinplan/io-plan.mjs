import { normalizeProject } from './inputs.mjs';
import { assessProject } from './checks.mjs';
import { planRing } from './ring.mjs';

// The assignment objective is a weighted Manhattan estimate to PAD centres,
// not a routed length. Pin and module names remain case sensitive.
const ppIoEngine=(()=>{
 const known=Number.isFinite,point=r=>known(r?.x)&&known(r?.y);
 const valid=v=>v!==''&&v!=null&&known(+v);
 const digital=p=>p?.kind==='io'||p?.kind==='clock';
 const rail=p=>p?.kind==='power'||p?.kind==='ground';
 const axes=['W','S','E','N'],eps=1e-7;
 const index=(list,k)=>new Map((list||[]).map(r=>[r[k],r]));
 const group=(list,k)=>{
  const t=new Map();
  for(const r of list)if(r[k]){if(!t.has(r[k]))t.set(r[k],[]);t.get(r[k]).push(r)}
  return t;
 };
 const reason=(level,code,message,port)=>({level,code,message,...(port?{port}:{})});
 const issueKey=t=>JSON.stringify([t.code,t.level,t.ports||[],t.pins||[],t.pads||[],t.net||'',t.port||'']);
 const dist=(a,b)=>Math.abs(a.x-b.x)+Math.abs(a.y-b.y);
 // A DEF component's oriented lower left, in the die's lower-left
 // coordinate frame, must be on the 1 nm grid. An odd difference of
 // die and instance sizes in DBU requires a half-DBU centre. Never
 // round hand-entered data or change die dimensions / library sizes.
 const manual=t=>t?.source==='manual'||t?.source==='imported';
 function grid(t,a,cell){
  if(!point(t))return t;
  function snap(value,span,extent){
   const die=Math.round(span*1000),box=Math.round(extent*1000);
   const half=die/1000===span&&box/1000===extent?Math.abs((die-box)%2):0;
   return (2*Math.round(1000*value-half/2)+half)/2000||0;
  }
  const vertical=t.side==='W'||t.side==='E';
  t.x=snap(t.x,a?.dieWidth,vertical?cell?.depth:cell?.width);
  t.y=snap(t.y,a?.dieHeight,vertical?cell?.width:cell?.depth);
  return t;
 }
 function voltage(p){
  return valid(p?.voltage)&&(p.kind==='ground'?+p.voltage===0:digital(p)?+p.voltage>0:+p.voltage!==0);
 }
 function complete(p){
  if(!p||!voltage(p)||p.kind==='reserved')return false;
  if(rail(p))return !(p.drive||p.standard||p.slew||p.pull&&p.pull!=='NONE');
  if(!['input','output','inout'].includes(p.direction))return false;
  if(p.kind==='analog')return !(p.drive||p.standard||p.slew||p.pull&&p.pull!=='NONE');
  return digital(p)&&!!p.standard&&(!p.drive||+p.drive>0)&&!(p.direction==='input'&&(p.drive||p.slew))&&
   (p.pair||!/^(?:DIFF_|(?:BLVDS|LVDS|MINI_LVDS|RSDS|TMDS|SUB_LVDS|PPDS)(?:_|$))/i.test(p.standard));
 }
 function allows(p,c,cell=false){
  if(!c||p.kind!==c.kind||!voltage(c)||+p.voltage!==+c.voltage)return false;
  if(cell&&(!(c.width>0)||!(c.depth>0)))return false;
  if(rail(p))return true;
  if(c.direction!=='inout'&&c.direction!==p.direction)return false;
  if(!digital(p))return true;
  return (cell||!!c.bank)&&!!c.standards&&c.standards.split('|').includes(p.standard)&&
   (!p.drive||+c.maxDrive>=+p.drive)&&(!cell||c.direction==='input'||+c.maxDrive>0);
 }
 function allowedZone(policy,kind,side,t){
  if(kind!=='analog'&&kind!=='clock'&&kind!=='io')return true;
  const block=kind==='analog'?'digital':'analog';
  return !(policy?.zones||[]).some(z=>z.side===side&&z.kind===block&&t>=(z.from??-Infinity)&&t<=(z.to??Infinity));
 }
 function context(p,modules,links){
  const a=p.asic||{},pins=index(p.pins,'pin'),pads=index(a.pads,'pad'),cells=index(a.cells,'cell');
  const owners=group(p.ports,'pin'),sites=group(p.pins,'pad'),mods=group(modules,'name'),linksBy=group(links,'port');
  const entries=new Map(),notes=[],issues=[],ports=index(p.ports,'name'),leads=index(a.leads,'pin');
  for(const t of links)if(!ports.has(t.port))issues.push(reason('error','IO_LINK_PORT','关联表中的端口 '+t.port+' 不在工程中。',t.port));
  for(const r of p.ports){
   const pin=pins.get(r.pin),pad=pads.get(pin?.pad),lead=leads.get(r.pin);
   const refs=linksBy.get(r.name)||[],l=refs[0]||{},group=mods.get(l.module)||[],m=group[0];
   const weight=l.weight==null||l.weight===''?1:l.weight;
   let bad;
   const fail=(k,msg,level='unknown')=>{bad=msg;issues.push(reason(level,'IO_'+k,r.name+' · '+msg,r.name))};
   if(refs.length>1)fail('LINK_REPEAT','模块关联不唯一。','error');
   else if(!l.module||!m)fail('MODULE_MISSING','请补充所属模块及中心坐标。');
   else if(group.length>1)fail('MODULE_REPEAT','模块名称不唯一。','error');
   else if(!point(m))fail('MODULE_POINT','模块中心坐标不完整。');
   else if((known(a.dieWidth)&&Math.abs(m.x)>a.dieWidth/2+eps)||(known(a.dieHeight)&&Math.abs(m.y)>a.dieHeight/2+eps))
    fail('MODULE_OUTSIDE','模块中心超出裸片范围。','error');
   else if(!(known(weight)&&weight>0&&weight<=1e7))fail('WEIGHT','权重必须为正数且不超过 10000000。','error');
   else if(l.side&&!axes.includes(l.side))fail('SIDE','目标边必须为 W、S、E、N 之一。','error');
   else if(l.cell&&!cells.has(l.cell))fail('CELL_NOT_FOUND','指定的 IO 单元 '+l.cell+' 不在库中。','error');
   const locked=!!(r.locked||pad?.locked);
   const measurable=refs.length===1&&group.length===1&&point(m)&&point(pad)&&known(weight)&&weight>0&&weight<=1e7;
   entries.set(r.name,{r,pin,pad,lead,l,m,weight,locked,bad,measurable});
  }
  return {a,pins,pads,leads,cells,owners,sites,entries,notes,issues};
 }
 function sameLocation(a,b){
  return a?.pin?.pin===b.pin?.pin&&a?.pin?.pad===b.pin?.pad&&a?.pad?.cell===b.pad?.cell&&
   a?.pad?.x===b.pad?.x&&a?.pad?.y===b.pad?.y&&a?.pad?.side===b.pad?.side;
 }
 function evaluate(p,modules,links,prior,extra=[],notes=[]){
  const c=context(p,modules,links),audit=assessProject(p);
  const issues=[...c.issues,...extra];
  const summary={total:p.ports.length,bound:0,selected:0,distance:0,weightedDistance:0,measured:0,changed:0};
  if(!p.asic)issues.push(reason('unknown','IO_ASIC','请先建立 ASIC 工程，填写裸片、封装及 IO 单元库。'));
  for(const i of audit.issues)issues.push({...i,...(i.ports?.length===1?{port:i.ports[0]}:{})});
  const rows=[];
  for(const v of c.entries.values()){
   const {r,pin,pad,lead,l,m,weight,locked,bad}=v,port=r.name;
   const d=v.measurable?dist(pad,m):null;
   const row={port,module:l.module||'',pin:r.pin||'',pad:pin?.pad||'',side:pad?.side||'',cell:pad?.cell||'',
    x:pad?.x??null,y:pad?.y??null,distance:d,weight,weightedDistance:d==null?null:d*weight,locked,
    changed:!!prior&&!sameLocation(prior.entries.get(port),v),reason:''};
   const add=(level,code,msg)=>issues.push(reason(level,'IO_'+code,port+' · '+msg,port));
   if(l.cell&&c.cells.has(l.cell)&&complete(r)&&!allows(r,c.cells.get(l.cell),true))add('error','CELL_CAPABILITY','指定单元缺少必要能力、尺寸或与端口不匹配。');
   if(l.cell&&pad&&l.cell!==pad.cell)add(pad.cell?'error':'unknown','CELL_REQUIRED','指定单元为 '+l.cell+'，当前为 '+(pad.cell||'空白')+'。');
   if(l.side&&pad&&l.side!==pad.side)add(pad.side?'error':'unknown','SIDE_REQUIRED','要求在 '+l.side+' 边，当前为 '+(pad.side||'待定')+'。');
   const cell=c.cells.get(pad?.cell);
   if(cell&&digital(cell)&&cell.direction!=='input'&&!(+cell.maxDrive>0))add('unknown','CELL_DRIVE','输出或双向单元缺少最大驱动声明。');
   if(pin&&point(lead)&&pad?.side&&known(c.a.dieWidth)&&known(c.a.dieHeight)){
    const delta=({W:-lead.x-c.a.dieWidth/2,E:lead.x-c.a.dieWidth/2,N:lead.y-c.a.dieHeight/2,S:-lead.y-c.a.dieHeight/2})[pad.side];
    if(delta<=eps)add('error','LEAD_SIDE','封装落点不在 PAD 所在边的裸片外侧。');
   }
   if(pin)summary.bound++;
   if(cell)summary.selected++;
   if(d!==null){summary.measured++;summary.distance+=d;summary.weightedDistance+=row.weightedDistance}
   if(row.changed)summary.changed++;
   rows.push(row);
  }
  const flagged=new Map();
  for(const issue of issues)for(const id of issue.port?[issue.port]:issue.ports||[]){
   if(!flagged.has(id)||flagged.get(id).level!=='error'&&issue.level==='error')flagged.set(id,issue);
  }
  for(const row of rows){
   const hit=flagged.get(row.port);
   row.reason=hit?.message||(row.locked?'保留锁定绑定':row.changed?'已按模块位置和单元能力规划':row.distance==null?'待补坐标':'保留当前绑定');
   row.status=hit?.level||'ok';
  }
  if(!summary.measured)summary.distance=summary.weightedDistance=null;
  return {project:p,rows,issues,notes,summary};
 }

 // Hungarian assignment over independent physical sites. Every group also
 // has a dummy option. One extra real match dominates the full cost range.
 function match(matrix,integerCosts=false){
  const n=matrix.length,m=(matrix[0]?.length||0),cols=m+n;
  const u=new Float64Array(n+1),v=new Float64Array(cols+1),p=new Int32Array(cols+1),way=new Int32Array(cols+1);
  let scale=1;
  for(const row of matrix)for(const t of row)if(t)scale=Math.max(scale,t.cost);
  // Fixed-site benchmark costs are bounded integer nm, below the exact
  // integer range even after accounting for a full group of dummy sites.
  // With electrical evidence, optimize coverage, then number of known
  // violations, then missing evidence, then normalized distance. A group
  // contains at most two pins. A dummy must outweigh the whole matrix.
  // A fixed violation common to every site of one port cannot be
  // repaired by moving it. Skip constant penalties to preserve exact
  // distance ties and valid extraction snapshots in that case.
  const risk=!integerCosts&&matrix.some(row=>{
   const first=row.find(Boolean);
   return first&&row.some(t=>t&&(t.failed!==first.failed||t.uncertain!==first.uncertain));
  });
  const pending=n+1,failure=(2*n+1)*pending;
  const dummy=integerCosts?(n+1)*scale:risk?(2*n+1)*failure:n+1;
  for(let i=1;i<=n;i++){
   const used=new Uint8Array(cols+1),best=new Float64Array(cols+1).fill(Infinity);
   let j=0;p[0]=i;
   do{
    used[j]=1;
    const k=p[j],row=matrix[k-1];
    let delta=Infinity,next=0;
    for(let b=1;b<=cols;b++)if(!used[b]){
     const edge=row[b-1];
     const cost=b>m?dummy:!edge?Infinity:integerCosts?edge.cost:edge.cost/scale+edge.changes*Number.EPSILON+(risk?edge.failed*failure+edge.uncertain*pending:0);
     const test=cost-u[k]-v[b];
     if(test<best[b]){best[b]=test;way[b]=j}
     if(best[b]<delta){delta=best[b];next=b}
    }
    for(let b=0;b<=cols;b++)if(used[b]){u[p[b]]+=delta;v[b]-=delta}else best[b]-=delta;
    j=next;
   }while(p[j]);
   do{const b=way[j];p[j]=p[b];j=b}while(j);
  }
  const chosen=Array(n).fill(null);
  for(let b=1;b<=m;b++)if(p[b])chosen[p[b]-1]=matrix[p[b]-1][b-1];
  return chosen;
 }
 function grouping(rows,logical){
  const groups=[],seen=new Set(),pairs=group(rows,'pair');
  for(const r of rows){
   if(!r.pair){if(!r.polarity)groups.push([r]);continue}
   if(seen.has(r.pair))continue;
   seen.add(r.pair);
   const pair=pairs.get(r.pair);
   if(pair.length!==2)continue;
   const p=pair.find(x=>x.polarity==='P'),n=pair.find(x=>x.polarity==='N');
   if(!p||!n||p.kind!==n.kind||+p.voltage!==+n.voltage||rail(p))continue;
   if(logical?(p.direction!==n.direction||p.standard!==n.standard):p.bank!==n.bank)continue;
   groups.push([p,n]);
  }
  return groups;
 }
 function generated(p,enabled){
  if(!enabled)return p.asic.leads;
  // Reuse the ring tool's strictly numbered QFN convention. No coordinates
  // are inferred for a BGA, for a partial lead row or for an ambiguous side.
  const ports=p.pins.filter(pin=>pin.kind!=='reserved').map(pin=>({pin:pin.pin,kind:pin.kind}));
  const recorded=index(p.asic.leads,'pin');
  return planRing({...p,ports},{generateLeads:true}).project.asic.leads.map(t=>recorded.has(t.pin)?t:grid(t));
 }
 function location(a,pin,lead,pad){
  if(!point(lead)||Math.abs(lead.x)>a.packageWidth/2+eps||Math.abs(lead.y)>a.packageHeight/2+eps)return null;
  const hw=a.dieWidth/2,hh=a.dieHeight/2,x=Math.abs(lead.x),y=Math.abs(lead.y);
  if(x<=hw+eps&&y<=hh+eps)return null;
  const rx=a.packageWidth/2-a.leadInset,ry=a.packageHeight/2-a.leadInset;
  const envelope=known(a.leadInset)&&rx>hw&&ry>hh;
  const fx=x/(envelope?rx:hw),fy=y/(envelope?ry:hh);
  if(x>hw&&y>hh&&Math.abs(fx-fy)<1e-12)return null;
  const vertical=x>hw&&(y<=hh||fx>fy);
  const side=vertical?(lead.x<0?'W':'E'):(lead.y<0?'S':'N');
  const span=(vertical?hh:hw)-a.inset,sign=side==='W'||side==='S'?-1:1;
  const normal=sign*((vertical?hw:hh)-a.inset),d=(vertical?x:y)-Math.abs(normal);
  if(d<=eps||d>a.maxLength+eps)return null;
  const target=vertical?lead.y:lead.x;
  const aim=span*target/(envelope?(vertical?ry:rx):Math.max(span,vertical?x:y));
  let offset=Math.sqrt(Math.max(0,a.maxLength*a.maxLength-d*d));
  if(a.maxAngle<90)offset=Math.min(offset,d*Math.tan(a.maxAngle*Math.PI/180));
  const lo=Math.max(-span,target-offset),hi=Math.min(span,target+offset);
  const t=point(pad)&&pad.side===side?(vertical?pad.y:pad.x):Math.max(lo,Math.min(hi,aim));
  if(lo>hi+eps)return null;
  return {side,vertical,t,normal,lo,hi,span,pin,lead,pad};
 }
 function planning(raw,modules,links,options){
  const p=normalizeProject(raw),c=context(p,modules,links),{a,entries,owners,sites,pads}=c;
  const notes=[],errors=[];
  const keep=(code,msg)=>evaluate(p,modules,links,c,[reason('unknown',code,msg)],notes.concat(msg));
  if(options.constraint?.blocked)return evaluate(p,modules,links,c,[],[options.pcb?'请先核对板级目标、连接器配对和封装约束。当前保留原工程。':'封装脚约束表需要修正，保留原工程。']);
  if(!p.asic)return keep('IO_NO_LIBRARY','请先导入 ASIC 单元、裸片和封装资料。');
  if(p.oa||p.landing||p.wireLoops||p.anchors)
   return keep('IO_PHYSICAL_BOUND','工程已关联 OA 或物理键合资料。请在独立的未绑定工程中规划，原绑定、坐标和线弧保持不变。');
  const anyAnalog=p.ports.some(t=>t.kind==='analog'),anyDigital=p.ports.some(digital);
  if(![a.dieWidth,a.dieHeight,a.inset,a.packageWidth,a.packageHeight,a.maxLength,a.maxAngle].every(known)||
     Math.min(a.dieWidth,a.dieHeight)<=2*a.inset||a.dieWidth>a.packageWidth||a.dieHeight>a.packageHeight||
     (Math.max(a.pads.length,p.ports.length)>1&&![a.minGap,a.minPitch].every(known))||
     (anyAnalog&&anyDigital&&!known(a.isolation)))
    return keep('IO_GEOMETRY','请补齐有效裸片与封装尺寸、中心内缩、间距、隔离及键合投影限值。');
  if(!a.cells.length)return keep('IO_LIBRARY','未提供 IO 单元库，未推断任何单元能力。');
  const banks=new Map(),badBanks=new Set();
  for(const pin of p.pins)if(digital(pin)&&pin.bank&&voltage(pin)){
   if(banks.has(pin.bank)&&banks.get(pin.bank)!==+pin.voltage)badBanks.add(pin.bank);
   banks.set(pin.bank,+pin.voltage);
  }
  const slots=new Map(),rails=new Map();
  for(const rail of p.policy?.rails||[]){
   for(const port of rail.ports)rails.set(port,rail);
   for(const id of rail.slots)slots.set(id,rail);
  }
  // A slot is a spare reserved for exactly one supply net. In an empty
  // design the ordinary primary pins have no prior owners. Use them only
  // if the entire matching voltage domain has one unambiguous owner.
  const domains=new Map(),domain=r=>JSON.stringify([r.kind,+r.voltage]);
  for(const net of p.policy?.rails||[]){
   const k=domain(net);
   domains.set(k,domains.has(k)?null:net);
  }
  for(const r of p.ports)if(rail(r)&&!rails.has(r.name))domains.set(domain(r),null);
  const leads=index(generated(p,options.generateLeads===true),'pin');
  const checked=options.audit?.rows?index(options.audit.rows,'cell'):null;
  const narrow=options.levelRank&&options.widthRetry===true;
  const library=a.cells.filter(t=>!checked||checked.get(t.cell)?.usable===true)
   .sort((u,v)=>(narrow?u.width-v.width:0)||u.width*u.depth-v.width*v.depth||+u.maxDrive- +v.maxDrive||(u.cell<v.cell?-1:1));
  const cache=new Map();
  function candidates(v){
   const {r,l}=v,key=JSON.stringify([r.kind,r.voltage,r.direction,r.standard,r.drive,l.cell,options.levelRank?r.name:null]);
   if(!cache.has(key))cache.set(key,library.filter(t=>{
    const drives=checked?.get(t.cell)?.driveOptions;
    return (!l.cell||t.cell===l.cell)&&allows(r,t,true)&&(!r.drive||!drives?.length||drives.includes(+r.drive));
   }));
   return cache.get(key);
  }
  const loc=new Map();
  for(const pin of p.pins){
   if(pin.kind==='reserved'||sites.get(pin.pad)?.length>1||owners.get(pin.pin)?.length>1||
      (digital(pin)&&badBanks.has(pin.bank)))continue;
   const site=location(a,pin,leads.get(pin.pin),pads.get(pin.pad));
   if(site)loc.set(pin.pin,site);
  }
  function allowed(v,site){
   if(!site)return null;
   const {r,l,m,weight,locked}=v,{pin,pad,side,vertical,t,normal,lo,hi,span}=site;
   if(locked&&r.pin!==pin.pin||pad?.locked&&r.pin!==pin.pin||l.side&&l.side!==side||!allows(r,pin))return null;
   if(slots.has(pin.pin)&&slots.get(pin.pin)!==rails.get(r.name))return null;
   const net=rails.get(r.name);
   if(net){
    if(net.kind!==r.kind||!valid(net.voltage)||+net.voltage!==+r.voltage)return null;
    const owner=owners.get(pin.pin)?.[0];
    if(owner&&rails.get(owner.name)!==net)return null;
    if(!owner&&!slots.has(pin.pin)&&domains.get(domain(r))!==net)return null;
   }
   if(manual(pad)&&known(pad.x)!==known(pad.y))return null;
   const fixed=(locked||manual(pad))&&point(pad);
   if(pad?.locked&&(!fixed||!pad.cell)||fixed&&pad.side!==side)return null;
   const target=candidates(v);
   let selected;
   for(const cell of target){
    if((pad?.locked||r.locked&&pad?.cell)&&cell.cell!==pad?.cell)continue;
    if(cell.depth/2>a.inset+eps&&!fixed)continue;
    const margin=span-cell.width/2-a.minGap-cell.depth/2;
    if(!fixed&&(margin<0||lo>margin+eps||hi< -margin-eps))continue;
    const along=fixed?t:Math.min(Math.min(margin,hi),Math.max(-margin,lo,t));
    if(!allowedZone(p.policy,r.kind,side,along))continue;
    const pt=fixed?pad:vertical?{x:normal,y:along}:{x:along,y:normal};
    if(options.constraint&&!options.constraint.permits(r.name,pin.pin,dist(m,pt)))continue;
    const rank=options.levelRank?options.levelRank(r,cell.cell):0;
    const chosen={v,site,cell,cost:weight*dist(m,pt),rank};
    if(cell.cell===pad?.cell&&rank===0)return chosen;
    if(!selected||rank<selected.rank||rank===selected.rank&&cell.cell===pad?.cell)selected=chosen;
   }
   return selected;
  }
  const key=members=>JSON.stringify([members.length,members[0].kind,+members[0].voltage]);
  const classes=new Map(),resources=new Map(),reserved=new Set();
  function add(map,group){
   const k=key(group);if(!map.has(k))map.set(k,[]);map.get(k).push(group);
  }
  for(const members of grouping(p.pins,false))if(members.every(pin=>loc.has(pin.pin)))add(resources,members);
  for(const members of grouping(p.ports,true)){
   if(members.some(r=>{
    const v=entries.get(r.name);
    return v.bad||!complete(r)||v.locked&&!r.pin||owners.get(r.pin)?.length>1;
   }))continue;
   add(classes,members);
  }
  const active=new Set([...classes.values()].flat(2));
  for(const {r,locked} of entries.values())if(r.pin&&(locked||!active.has(r)))reserved.add(r.pin);
  let cost=0,cellWork=0;
  for(const [k,units] of classes){
   const count=resources.get(k)?.length||0;
   cost+=units.length*(count+units.length)*units.length;
   cellWork+=units.length*count*Math.min(library.length,4096);
  }
  if(cost>50000000||cellWork>30000000)
   return keep('IO_LIMIT','候选组合超出单次规划范围，请按类型或电压域拆分工程后再规划。');
  const chosen=new Map(),blocked=new Set(),feasible=new Map();
  function block(members){
   if(blocked.has(members))return;
   blocked.add(members);
   for(const r of members){
    const v=entries.get(r.name);
    if(!r.locked&&!v.pad?.locked){
     const why=options.pcb&&candidates(v).length?'没有可用的板级路径，请核对端口目标、封装脚、锁定、差分、电压和距离约束。':options.constraint&&candidates(v).length?'请核对允许脚号、距离上限、锁定和电气条件。':!candidates(v).length?'库中没有满足要求、尺寸完整的可用单元。':'缺少满足电气、分区、锁定和封装几何约束的空闲管脚。';
     errors.push(reason('unknown','IO_NO_MATCH',r.name+' · '+why+' 保留原绑定。',r.name));
    }
   }
  }
  for(const [k,units] of classes){
   const pool=resources.get(k)||[];
   const matrix=units.map(members=>pool.map(pins=>{
    const choices=[];
    for(const [i,r] of members.entries()){
     const pin=pins[i];
     if(reserved.has(pin.pin)&&pin.pin!==r.pin)return null;
     const t=allowed(entries.get(r.name),loc.get(pin.pin));
     if(!t)return null;
     choices.push(t);
    }
    return {members,choices,failed:choices.filter(t=>t.rank===2).length,uncertain:choices.filter(t=>t.rank===1).length,changes:choices.filter(t=>t.v.r.pin&&t.v.r.pin!==t.site.pin.pin).length,cost:choices.reduce((sum,t)=>sum+t.cost,0)};
   }));
   units.forEach((unit,i)=>{const count=matrix[i].filter(Boolean).length;for(const p of unit)feasible.set(p.name,count)});
   const selected=match(matrix);
   for(const [i,s] of selected.entries()){
    if(!s){block(units[i]);continue}
    for(const item of s.choices)chosen.set(item.v.r.name,{group:s,item});
   }
  }
  // An unmatched port retains its original pin. Do not steal it by moving
  // a matched port there, including a chain of swaps or one side of a pair.
  const queue=p.ports.filter(r=>!chosen.has(r.name));
  const allocated=new Map([...chosen.values()].map(v=>[v.item.site.pin.pin,v.group]));
  for(const r of queue){
   const s=allocated.get(r.pin);
   if(!s||blocked.has(s.members))continue;
   block(s.members);
   for(const t of s.members){chosen.delete(t.name);queue.push(t)}
  }
  if(!chosen.size)return evaluate(p,modules,links,c,errors,notes);
  function stage(){
   const out=structuredClone(p),a=out.asic,byPin=index(out.pins,'pin'),byPad=index(a.pads,'pad');
   const used=new Set([...byPad.keys(),...out.pins.map(i=>i.pad)]);
   const made=[];
   for(const r of out.ports){
    const t=chosen.get(r.name)?.item;
    if(!t)continue;
    const pin=byPin.get(t.site.pin.pin);
    r.pin=pin.pin;
    if(!c.leads.has(pin.pin)){a.leads.push({...t.site.lead});made.push(pin.pin)}
    if(!pin.pad){
     const prefix=('PAD_'+pin.pin).slice(0,120);let id=prefix,i=1;
     while(used.has(id))id=prefix+'_'+i++;
     used.add(id);pin.pad=id;
    }
    let pad=byPad.get(pin.pad);
    if(!pad){
     pad={pad:pin.pad,x:null,y:null,side:t.site.side,locked:false,cell:'',source:'candidate'};
     byPad.set(pin.pad,pad);a.pads.push(pad);
    }
    if(!pad.locked)pad.cell=t.cell.cell;
   }
   if(a.pads.length>4096||a.leads.length>4096)return null;
   // Unmatched ports must not acquire even a provisional PAD. Existing
   // unmatched PAD centres are still obstacles in planRing's obstacle pass.
   // A manually supplied position can accept a new logical user if it
   // is unlocked, but its original measured centre remains an obstacle.
   for(const pad of a.pads)if(manual(pad)&&point(pad))pad.locked=true;
   const result=planRing({...out,ports:out.ports.filter(r=>chosen.has(r.name))},{reorder:true,generateLeads:false});
   for(const pad of result.project.asic.pads){
    const old=pads.get(pad.pad);
    if(manual(old)&&point(old))pad.locked=old.locked;
    else if(pad.source==='candidate'&&(!old||pad.x!==old.x||pad.y!==old.y))grid(pad,a,c.cells.get(pad.cell));
   }
   result.project.ports=out.ports;
   if(made.length)result.notes.push('依据连续编号四边封装生成 '+made.length+' 个候选落点，须用封装图复核。');
   return result;
  }
  const before=evaluate(p,modules,links);
  const old=new Set(before.issues.map(issueKey));
  const result=stage();
  if(!result)return keep('IO_TABLE_LIMIT','新增位置超出 PAD 或内引线表容量，未改动原工程。');
  const next=normalizeProject(result.project);
  const assessed=evaluate(next,modules,links,c,errors,notes.concat(result.notes));
  const introduced=assessed.issues.filter(t=>!old.has(issueKey(t))&&!errors.includes(t));
  if(introduced.length){
   // Ring packing is coupled across sites. Never return an assignment
   // which introduces a new physical conflict, even if its length is lower.
   const why=introduced[0].message;
   if(options.levelRank&&!narrow&&[...chosen.values()].some(t=>digital(t.item.v.r)&&!t.item.v.locked&&!t.item.v.l.cell&&candidates(t.item.v).length>1)){
    const retry=planning(p,modules,links,{...options,widthRetry:true});
    if(!retry.issues.some(i=>['IO_RING_REJECTED','IO_LEVEL_RISK','IO_LENGTH','IO_TABLE_LIMIT'].includes(i.code))){
     retry.notes.push('首次排环未通过。保持指定和锁定条件，按相同电气优先级优先尝试较窄单元，已复核本次物理结果。首次问题为 '+why);
     return retry;
    }
    notes.push('已尝试面积和沿边宽度两种排序，均未取得可接受的结果。未穷举所有单元组合。');
   }
   return keep('IO_RING_REJECTED','候选未通过排环后的全工程检查，保留原工程。'+why);
  }
  let safer=false;
  if(options.levelRank){
   const counts=rows=>{
    let failed=0,pending=0;
    for(const row of rows){
     const n=options.levelRank(entries.get(row.port).r,row.cell);
     if(n===2)failed++;
     else if(n===1)pending++;
    }
    return {failed,pending};
   };
   const a=counts(before.rows),b=counts(assessed.rows);
   safer=b.failed<a.failed||b.failed===a.failed&&b.pending<a.pending;
   const worse=b.failed>a.failed||b.failed===a.failed&&b.pending>a.pending;
   if(worse&&assessed.summary.selected<=before.summary.selected&&!before.issues.length)
    return keep('IO_LEVEL_RISK','候选增加了超限或缺少接口资料的端口，保留原工程。');
   if(safer)assessed.notes.push('数字接口超限端口 '+a.failed+' → '+b.failed+'，待核端口 '+a.pending+' → '+b.pending+'。在物理规则允许时优先改善电气条件。');
  }
  if(!options.repairBinding&&!safer&&assessed.summary.measured===before.summary.measured&&assessed.summary.measured&&
     assessed.summary.weightedDistance>before.summary.weightedDistance+eps&&
     assessed.summary.selected<=before.summary.selected&&!before.issues.length)
    return keep('IO_LENGTH','排环后加权距离未改善，保留原工程。');
  for(const row of assessed.rows){
   const item=chosen.get(row.port)?.item;
   if(!item||row.status!=='ok')continue;
   const {r,l}=item.v,cell=item.cell,prior=before.rows.find(t=>t.port===row.port);
   const detail=[row.locked?'保留锁定绑定':row.changed?'已调整':'保留原分配',r.pair?'差分整组':'单端',feasible.get(row.port)+' 个可行'+(r.pair?'管脚对':'管脚')];
   if(l.side)detail.push('限定 '+l.side+' 边');
   detail.push((l.cell?'指定 ':'')+cell.cell+' · '+cell.voltage+' V');
   if(r.standard)detail.push(r.standard);
   if(options.levelRank&&digital(r))detail.push(['各工况接口余量满足','接口证据待核，仅供预览','接口超限，仅供预览'][item.rank]);
   if(r.drive)detail.push('所需 '+r.drive+' / 上限 '+cell.maxDrive+' mA');
   if(prior?.distance!=null&&row.distance!=null)detail.push('距离变化 '+Number((row.distance-prior.distance).toFixed(3))+' µm');
   row.reason=detail.join('，');
  }
  assessed.notes.push('差分 P/N 整组分配，按类型和电压域优先满足绑定数，'+(options.levelRank?'接着减少超限及待核端口，':'')+'再缩短加权曼哈顿距离。已按排环后的实际 PAD 中心复测。');
  return assessed;
 }
 return {evaluate,planning,match};
})();

export function measureIO(project,modules=[],links=[]){
 return ppIoEngine.evaluate(normalizeProject(project),modules,links);
}
export function planIO(project,modules=[],links=[],options={}){
 return ppIoEngine.planning(project,modules,links,options);
}
// Reuse the planner's assignment kernel on extracted, fixed physical sites.
// This mode cannot infer IO voltages, ESD, or bonding from layout positions.
export function compareIOSites(input){
 const list=input?.ports,seen=new Set(),spots=new Set(),groups=new Map();
 const text=x=>typeof x==='string'&&x.trim()===x&&x.length>0&&x.length<=160&&!/[\p{C}\u2028\u2029]/u.test(x);
 const point=p=>[p?.x,p?.y].every(x=>Number.isFinite(x)&&Math.abs(x)<=1e7&&Math.abs(Math.round(x*1000)-x*1000)<1e-5);
 if(!text(input?.name)||!Array.isArray(list)||!list.length||list.length>4096)throw Error('受限对照需要工程名称与 1 至 4096 个端口。');
 let targets=0;
 for(const p of list){
  if(!point(p)||![p.name,p.ball,p.group].every(text)||typeof p.locked!=='boolean'||seen.has(p.name)||spots.has(p.ball))throw Error('端口与球位必须唯一，且须提供锁定、分组和 1 nm 网格上的坐标。');
  if(!Array.isArray(p.targets)||!p.targets.length||p.targets.some(t=>!point(t)||!text(t.name))||new Set(p.targets.map(t=>t.name)).size!==p.targets.length)throw Error(p.name+' 缺少有效、唯一的目标点。');
  seen.add(p.name);spots.add(p.ball);targets+=p.targets.length;
  if(targets>65536)throw Error('目标点超过 65536 个。');
  if(!p.locked){
   if(!groups.has(p.group))groups.set(p.group,[]);
   groups.get(p.group).push(p);
  }
 }
 const cost=(p,q)=>p.targets.reduce((n,t)=>n+Math.abs(Math.round(t.x*1000)-Math.round(q.x*1000))+Math.abs(Math.round(t.y*1000)-Math.round(q.y*1000)),0);
 const peakFirst=input.objective==='peak-sum-changes',peak=peakFirst||input.objective==='sum-peak-changes';
 if(input.objective!==undefined&&!peak&&input.objective!=='sum-changes')throw Error('不支持的受限对照目标。');
 if(input.guardIndividual!==undefined&&typeof input.guardIndividual!=='boolean')throw Error('guardIndividual 必须为布尔值。');
 const moved=new Map(),sets=[];
 for(const group of groups.values()){
  if(group.length>160)throw Error('单一可交换分组超过 160 个端口。');
  const before=group.map(p=>cost(p,p));
  const matrix=group.map((p,i)=>group.map(q=>{
   const distance=cost(p,q);
   if(input.guardIndividual&&distance>before[i])return null;
   const n=distance*(group.length+1)+(p===q?0:1);
   if(!Number.isSafeInteger(n)||n>1e13)throw Error('距离超出可精确比较范围。');
   return {cost:n,changes:0,to:q,distance};
  }));
  const best=ppIoEngine.match(matrix,true);
  sets.push({group,matrix,best,minimum:best.reduce((s,t)=>s+t.distance,0)});
 }
 // A common cap applies to movable rows across all groups. After finding
 // its minimum feasible value, reassign each group subject to that cap.
 // Sum-first mode also requires each group to keep its unconstrained sum.
 if(peak&&sets.length){
  const values=[...new Set(sets.flatMap(s=>s.matrix.flatMap(row=>row.filter(Boolean).map(t=>t.distance))))].sort((a,b)=>a-b);
  function constrained(s,cap){
   const result=ppIoEngine.match(s.matrix.map(row=>row.map(t=>t&&t.distance<=cap?t:null)),true);
   for(const t of result)if(!t)return null;
   return peakFirst||result.reduce((sum,t)=>sum+t.distance,0)===s.minimum?result:null;
  }
  let lo=0,hi=values.length-1;
  while(lo<hi){
   const mid=(lo+hi)>>1;
   if(sets.every(s=>constrained(s,values[mid])))hi=mid;else lo=mid+1;
  }
  for(const s of sets)s.best=constrained(s,values[lo]);
 }
 for(const {group,best} of sets)group.forEach((p,i)=>moved.set(p,best[i].to));
 let original=0,candidate=0;
 const rows=list.map(p=>{
  const q=moved.get(p)||p,b=cost(p,p),a=cost(p,q);
  original+=b;candidate+=a;
  return {name:p.name,group:p.group,locked:p.locked,original:p.ball,candidate:q.ball,targets:p.targets.length,originalDistance:b/1000,distance:a/1000,changed:p!==q};
 });
 return {name:input.name,units:'µm',total:list.length,locked:list.length-moved.size,groups:groups.size,targets,original:original/1000,candidate:candidate/1000,changed:rows.filter(r=>r.changed).length,rows,
  movablePeakBefore:Math.max(0,...rows.filter(r=>!r.locked).map(r=>r.originalDistance)),
  movablePeakAfter:Math.max(0,...rows.filter(r=>!r.locked).map(r=>r.distance)),
  limits:'仅在等价组内交换未锁定位置，逐个目标求曼哈顿距离。'+(peakFirst?'先缩短可交换端口中的最长距离，再优化总距离。':peak?'总距离最短时优先缩短可交换端口中的最长距离。':'')+(input.guardIndividual?'各端口到其目标的距离之和均不增加。':'')+'同等条件下优先保留原分配。未验证电气、封装及物理可制造性。'};
}
