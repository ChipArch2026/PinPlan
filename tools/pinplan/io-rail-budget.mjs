import { inspectRails } from './rails.mjs';

// Each load names one power rail and one return. Values in the same column
// of the operating matrix are simultaneous. An omitted value is never zero.
export function railBudgetExample(){
 const source='合成示例 · 单脚持续电流演练值，未由工艺厂或封装厂确认';
 return {
  schema:'pinplan-rail-budget/1',marginPct:10,deratePct:90,nMinusOne:false,
  ratings:[
   {net:'VDD18',padMa:55,bondMa:50,packageMa:60,source},
   {net:'VDD33',padMa:45,bondMa:50,packageMa:38,source},
   {net:'VSS',padMa:55,bondMa:60,packageMa:62,source}
  ],
  loads:[
   {name:'RX',power:'VDD18',ground:'VSS'},
   {name:'DSP',power:'VDD18',ground:'VSS'},
   {name:'TX',power:'VDD33',ground:'VSS'},
   {name:'AFE',power:'VDD33',ground:'VSS'}
  ],
  modes:[
   {name:'接收',currents:{RX:48,DSP:30,TX:20,AFE:12}},
   {name:'发送',currents:{RX:21,DSP:26,TX:48,AFE:12}},
   {name:'并发',currents:{RX:35,DSP:38,TX:45,AFE:14}}
  ]
 };
}

const ppRailBudget=(()=>{
 const axes=[...'WSEN'],labels=['PAD','键合','封装'],fields=['padMa','bondMa','packageMa'];
 const scale=1000000,percent=10000n,maximum=BigInt(Number.MAX_SAFE_INTEGER);
 const blank=()=>({W:0,S:0,E:0,N:0});
 const fail=(condition,message)=>{if(!condition)throw Error('供电预算 · '+message)};
 const safeKey=s=>!['__proto__','prototype','constructor'].includes(s);
 function object(q,fields,where){
  fail(q!==null&&typeof q==='object'&&!Array.isArray(q)&&[Object.prototype,null].includes(Object.getPrototypeOf(q)),where+' 应为 JSON 对象。');
  for(const key of Object.keys(q))fail(safeKey(key)&&(!fields||fields.includes(key)),where+' 含未知字段 '+key.slice(0,100)+'。');
 }
 function id(v,where){
  fail(typeof v==='string'&&v.length>0&&v.length<=128&&v===v.trim()&&safeKey(v)&&!/[\x00-\x1f\x7f]/.test(v),where+' 需要有效的非空名称。');
  return v;
 }
 function list(values,where,limit=4096){
  fail(Array.isArray(values)&&values.length<=limit,where+' 应为不超过 '+limit+' 项的数组。');
  return values;
 }
 function precise(x,where,min,max,multiplier){
  fail(Number.isFinite(x)&&x>=min&&x<=max&&Math.round(x*multiplier)/multiplier===x,
   where+' 应在 '+min+' 至 '+max+' 之间，最多 '+(multiplier===100?2:6)+' 位小数。');
  return BigInt(Math.round(x*multiplier));
 }
 const current=(x,label,positive=false)=>x==null?null:precise(x,label,positive?0.000001:0,1e6,scale);
 const number=(v,m=1)=>v==null?null:Number(v)/(scale*m);
 const ma=v=>number(v,10000);
 function parse(spec,rules){
  object(spec,['schema','marginPct','deratePct','nMinusOne','ratings','loads','modes'],'输入');
  fail(spec.schema==='pinplan-rail-budget/1','schema 应为 pinplan-rail-budget/1。');
  const margin=percent+precise(spec.marginPct,'marginPct',0,100,100);
  const derate=precise(spec.deratePct,'deratePct',0.01,100,100);
  fail(typeof spec.nMinusOne==='boolean','nMinusOne 应为布尔值。');
  const byNet=new Map(rules.map(t=>[t.net,t.kind])),ratings=new Map(),loads=new Map(),modes=new Map();
  function ref(name,kind,label){
   if(kind&&name==null)return null;
   id(name,label);
   fail(!rules.length||byNet.has(name),label+' 引用未声明的网络 '+name+'。');
   fail(!rules.length||!kind||byNet.get(name)===kind,label+' 与网络 '+name+' 的用途不符。');
   return name;
  }
  for(const item of list(spec.ratings,'ratings')){
   object(item,['net',...fields,'source'],'单脚额定值');
   const net=ref(item.net,null,'ratings.net');
   fail(!ratings.has(net),'重复的额定值网络 '+net+'。');
   const source=item.source??'';
   fail(typeof source==='string'&&source.length<=512&&!/[\x00-\x1f\x7f]/.test(source),net+' 的 source 应为不超过 512 字符的单行文本。');
   ratings.set(net,{source:source.trim(),values:fields.map(k=>current(item[k],net+'.'+k,true))});
  }
  for(const item of list(spec.loads,'loads')){
   object(item,['name','power','ground'],'负载');
   const name=id(item.name,'loads.name');
   fail(!loads.has(name),'负载名称重复 '+name+'。');
   loads.set(name,{name,power:ref(item.power,'power',name+'.power'),ground:ref(item.ground,'ground',name+'.ground')});
  }
  for(const item of list(spec.modes,'modes',64)){
   object(item,['name','currents'],'工况');
   const name=id(item.name,'modes.name');
   fail(!modes.has(name),'工况名称重复 '+name+'。');
   object(item.currents,null,name+'.currents');
   const values=new Map();
   for(const [k,v] of Object.entries(item.currents)){
    fail(loads.has(k),name+' 引用未声明的负载 '+k.slice(0,128)+'。');
    values.set(k,current(v,name+'.'+k));
   }
   modes.set(name,values);
  }
  return {margin,derate,ratings,loads,modes};
 }

 // Keep the topology and resource checks in the existing static rail audit.
 // Count/sides are aggregate findings, not defects on every member of a rail.
 const aggregate=new Set(['RAIL_COUNT','RAIL_SIDES','RAIL_RULE_MISSING','RAIL_BUDGET_PARTIAL','RAIL_RATIO']);
 function bindings(project,plan){
  const review=inspectRails(project);
  const map=(rows,key)=>new Map((rows||[]).map(r=>[r[key],r]));
  const ports=map(project.ports,'name'),pins=map(project.pins,'pin'),pads=map(project.asic?.pads,'pad');
  const placement=map(plan.rows,'port'),duplicates=new Set(),seen=new Set();
  for(const t of plan.rows){
   if(seen.has(t.port))duplicates.add(t.port);
   seen.add(t.port);
  }
  const byPort=new Map(),byPin=new Map(),byPad=new Map(),groupFlags=new Map();
  function mark(map,key,level){
   if(key&&map.get(key)!=='error')map.set(key,level==='error'?'error':'unknown');
  }
  for(const issue of plan.issues||[]){
   const members=issue.port?[issue.port]:(issue.ports||[]);
   if(aggregate.has(issue.code)){
    for(const name of members)mark(groupFlags,name,issue.level);
    continue;
   }
   for(const name of members)mark(byPort,name,issue.level);
   for(const pin of issue.pins||[])mark(byPin,pin,issue.level);
   for(const pad of issue.pads||[])mark(byPad,pad,issue.level);
  }
  const verified=map(review.rows,'net');
  function count(rule,add){
   const base=verified.get(rule.net),valid=new Set(base.pins);
   const contacts=[],possible=blank(),sideCounts=blank();
   let uncertain=0,unplaced=0;
   for(const name of rule.ports){
    const pin=ports.get(name)?.pin,pad=pads.get(pins.get(pin)?.pad),t=placement.get(name);
    if(!pin)continue;
    const pending=base.uncertain.includes(name);
    if(!pending&&!valid.has(pin))continue;
    const flags=[byPort.get(name),byPin.get(pin),byPad.get(pad?.pad)];
    if(t&&t.status!=='ok'&&(!t.status||groupFlags.get(name)!==t.status))flags.push(t.status==='error'?'error':'unknown');
    if(t&&pad){
     const expected={pin,pad:pad.pad,cell:pad.cell,side:pad.side,x:pad.x,y:pad.y};
     for(const [key,value] of Object.entries(expected)){
      if(value==null||value===''||t[key]==null||t[key]==='')flags.push('unknown');
      else if(value!==t[key])flags.push('error');
     }
    }
    const invalid=duplicates.has(name)||flags.includes('error');
    if(invalid||pending||!t||!axes.includes(pad?.side)||flags.includes('unknown')){
     if(!invalid){
      uncertain++;
      if(axes.includes(pad?.side))possible[pad.side]++;else unplaced++;
     }
     if(!pending||invalid)add(invalid?'error':'unknown','RB_BINDING',name+' 的规划、实物绑定或合规状态不完整或不一致，未计入有效接点。');
     continue;
    }
    contacts.push(pin);sideCounts[pad.side]++;
   }
   return {pins:contacts,sideCounts,possible,uncertain,unplaced};
  }
  return {count,issues:review.issues.filter(i=>!aggregate.has(i.code))};
 }

 function check(project,plan,spec){
  fail(project&&Array.isArray(project.ports)&&Array.isArray(project.pins)&&Array.isArray(plan?.rows),'应提供已规划的规范化工程与管脚分配表。');
  const rules=project.policy?.rails||[];
  const {margin,derate,ratings,loads,modes}=parse(spec,rules);
  const reserve=Number(spec.nMinusOne),issues=[],rows=[],notes=[
   '同一工况内累加各负载，每个负载同时计入指定电源与回流网。各网分别取峰值，不叠加不同工况的峰值。',
   '需求取工况峰值和工程已有电流预算的较大者，再加裕量。名义单脚额定值按保留比例降额，工程每脚限值已降额，不重复折减。',
   '每网按同一组最弱接点额定值和理想均流估算。并联附加键合线不增加管脚数。缺口按保留现有位置计算。',
   '只做数量与分边预检。额定值及工况由输入声明，尚需核对来源、真实电流分配、回流阻抗、噪声、ESD、EM/IR 与工艺条件。'
  ];
  if(reserve)notes.push('N−1 要求任失一脚后仍符合载流、最少数量及每个指定边至少一脚的要求。');
  function issue(net,level,code,message){issues.push({net,level,code,message:(net?net+' · ':'')+message})}
  const index=new Map(rules.map(t=>[t.net,[]])),unmapped=new Set();
  if(!rules.length)issue('','unknown','RB_NO_RAILS','尚未声明电源与地网。');
  const audit=bindings(project,plan);
  for(const i of audit.issues)issues.push({level:i.level,code:i.code,net:i.net||'',message:i.message});
  for(const load of loads.values())for(const kind of ['power','ground']){
   const net=load[kind];
   if(net)index.get(net)?.push(load.name);
   else{
    unmapped.add(kind);
    issue('','unknown','RB_UNMAPPED',load.name+' 未明确'+(kind==='power'?'电源':'回流')+'网络。');
   }
  }
  for(const rule of rules){
   const {net,kind,voltage}=rule,add=(level,code,msg)=>issue(net,level,code,msg);
   const names=index.get(net),series=[],missingLoads=new Set();
   let peak=0n;
   if(!names.length)add('unknown','RB_NO_LOAD','未提供该网负载。零负载也应显式填 0 mA。');
   if(!modes.size)add('unknown','RB_NO_MODE','缺少工况数据。');
   if(unmapped.has(kind))add('unknown','RB_INCOMPLETE_MAP','有负载未指定该类网络，无法确定该网峰值。');
   for(const [name,values] of modes){
    let sum=0n,complete=names.length>0&&!unmapped.has(kind);
    for(const key of names){
     const n=values.get(key);
     if(n==null){missingLoads.add(key);complete=false}
     else sum+=n;
    }
    if(sum>peak)peak=sum;
    series.push({name,loadMa:complete?number(sum):null,knownMa:number(sum),complete});
   }
   if(missingLoads.size)add('unknown','RB_CURRENT_MISSING',[...missingLoads].slice(0,8).join('、')+' 有工况电流待核，未将缺项按零处理。');
   const complete=modes.size>0&&series.every(t=>t.complete);
   const staticLoad=current(rule.load,net+'.load'),staticLimit=current(rule.limit,net+'.limit',true);
   const demand=(staticLoad!=null&&staticLoad>peak?staticLoad:peak)*margin;
   const rating=ratings.get(net),rated=rating?.values||[null,null,null],source=rating?.source||'';
   const limits=rated.map(v=>v==null?null:v*derate);
   limits.push(staticLimit==null?null:staticLimit*percent);
   const known=limits.filter(v=>v!=null);
   const cap=known.length?known.reduce((a,b)=>a<b?a:b):null;
   const missingLimits=labels.filter((_,i)=>rated[i]==null);
   if(missingLimits.length)add('unknown','RB_LIMIT_MISSING','缺少'+missingLimits.join('、')+'名义单脚额定值。');
   if(!source)add('unknown','RB_SOURCE_MISSING','单脚额定值缺少出处。');
   const ratedAll=!missingLimits.length;
   const tightest=[...labels,'工程限值'].filter((_,i)=>cap!=null&&limits[i]===cap);
   const {pins,sideCounts,possible,uncertain,unplaced}=audit.count(rule,add);
   const assigned=pins.length,usable=Math.max(0,assigned-reserve);
   const minPins=rule.minPins??0,requestedSides=rule.sides||'';
   const sideDeficits=blank();
   let sideGap=0,definiteSide=0;
   for(const side of requestedSides){
    sideDeficits[side]=Math.max(0,1+reserve-sideCounts[side]);
    sideGap+=sideDeficits[side];definiteSide+=Math.max(0,sideDeficits[side]-possible[side]);
   }
   const sides=axes.filter(side=>sideCounts[side]).join('');
   const missingSides=[...requestedSides].filter(side=>sideDeficits[side]).join('');
   if(sideGap)add(definiteSide>unplaced?'error':'unknown','RB_SIDES','指定边待补 '+[...missingSides].map(s=>s+' '+sideDeficits[s]+' 脚').join('、')+'。');
   // Both values are exact nA multiplied by basis points, so division
   // cannot add an extra pin at a decimal threshold.
   // A nonzero demand still requires at least one path if all ratings are missing.
   const count=cap==null?(demand>0n?1n:0n):(demand+cap-1n)/cap;
   const safe=count+BigInt(reserve)<=maximum;
   if(!safe)add('unknown','RB_RANGE','需求超出安全整数计数范围，仅给出保守下界，请核对额定值与单位。');
   const exact=complete&&ratedAll&&safe;
   const operating=Math.max(minPins,safe?Number(count):Number.MAX_SAFE_INTEGER-reserve);
   const requiredFloor=Math.max(operating+(operating?reserve:0),requestedSides.length*(1+reserve));
   const missingFloor=Math.max(0,requiredFloor-assigned,sideGap);
   if(requiredFloor>assigned)add(requiredFloor>assigned+uncertain?'error':'unknown','RB_COUNT','至少需 '+requiredFloor+' 脚，已核实 '+assigned+' 脚。');
   const available=cap==null?null:cap*BigInt(usable);
   rows.push({
    net,kind,voltage,assigned,usable,pins,sides,requestedSides,missingSides,sideCounts,sideDeficits,
    modes:series,peakMa:complete?number(peak):null,peakFloorMa:number(peak),
    worstModes:complete?series.filter(t=>t.loadMa===number(peak)).map(t=>t.name):[],
    policyLoadMa:number(staticLoad),budgetMa:complete?ma(demand):null,budgetFloorMa:ma(demand),
    padMa:number(rated[0]),bondMa:number(rated[1]),packageMa:number(rated[2]),source,
    policyLimitMa:number(staticLimit),limitMa:ratedAll?ma(cap):null,limitCeilingMa:ma(cap),
    bottlenecks:ratedAll?tightest:[],capacityMa:ratedAll?ma(available):null,
    headroomMa:complete&&ratedAll?ma(available-demand):null,
    currentPins:exact?Number(count):null,minPins,required:exact?requiredFloor:null,missing:exact?missingFloor:null,
    requiredFloor,missingFloor,uncertain
   });
  }
  const statuses=new Map();
  let errors=0;
  for(const i of issues){
   if(i.level==='error')errors++;
   if(statuses.get(i.net)!=='error')statuses.set(i.net,i.level);
  }
  for(const row of rows)row.status=statuses.get(row.net)||'ok';
  function total(key){
   let count=0;
   for(const row of rows){
    if(row[key]==null||!Number.isSafeInteger(count+row[key]))return null;
    count+=row[key];
   }
   return rows.length?count:null;
  }
  const summary={status:errors?'error':issues.length?'unknown':'ok',rails:rows.length,modes:modes.size,loads:loads.size,
   assigned:total('assigned')??0,required:total('required'),missing:total('missing'),errors,unknown:issues.length-errors,
   nMinusOne:spec.nMinusOne,marginPct:spec.marginPct,deratePct:spec.deratePct};
  return {summary,rows,issues,notes};
 }
 return check;
})();

export function auditRailBudget(project,plan,spec){
 return ppRailBudget(project,plan,spec);
}
