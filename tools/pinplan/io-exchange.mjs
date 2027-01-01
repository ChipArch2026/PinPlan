import { compareProgrammedSites } from './io-endpoints.mjs';
import { auditAccessEvidence } from './io-rewire.mjs';

// PinPlan 2.4's independent MPW7 exchange study, rebuilt from the same
// four product inputs. Hash compact JSON plus LF, independent of indentation.
// Parse our snapshots before awaiting so callers cannot replace checked data.
export async function prepareExchange(routes,sites,programmed,expanded){
 const names=['routes','sites','programmed','expanded'];
 const digests=[
  '4317b450371983bd9f8e38a4257139c37267bf32fa46f3d679ca1be107acf0ef',
  '913fa3297b140e7181161f8df599734a6b642537cfa55bf04007027964e964a9',
  '389a191ba40d70902f22db8b1617ab66f6e3233ef8e3f5ca75eccfa63c248c76',
  '88a07b3a915651992d2f795db5b57a07265011ab478fa1a3fd3ac49689da52a8'
 ];
 const snapshots=[routes,sites,programmed,expanded].map(t=>JSON.stringify(t)+'\n');
 await Promise.all(snapshots.map(async (s,i)=>{
  const digest=await globalThis.crypto.subtle.digest('SHA-256',new TextEncoder().encode(s));
  if(Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('')!==digests[i])
   throw Error('MPW7 换位试算 · mpw7-'+names[i]+' 与内置归档不一致。');
 }));
 const [r,s,p,x]=snapshots.map(t=>JSON.parse(t));
 const base=compareProgrammedSites(s,p),access=await auditAccessEvidence(r,s,p,x);
 const strict=access.results.find(t=>t.id==='strict-1');
 if(!strict?.strict150||!strict.passes||strict.change!==-109480||strict.nets.length!==2)
  throw Error('MPW7 换位试算 · 无法核实 strict-1 副本。');
 const rows=base.entries.map(t=>({...t,...Object.fromEntries(['x','y','targetX','targetY','routed'].map(k=>[k,Math.round(t[k]*1000)]))}));
 const fixed=rows.filter(t=>t.reasons.length).map(t=>t.gpio);
 if(fixed.join()!=='10,11,29,37'||rows.length!==30||rows.some((t,i)=>t.gpio!==i+8))throw Error('MPW7 换位试算 · 固定端口与归档不符。');
 const data={revision:base.revision,entries:rows,swap:strict.nets,
  limits:['仅比较 MPW7 用户区的 30 个数据端口。GPIO10、11、37 为独立功能，GPIO29 复位位不一致，始终保留。','估算取端点曼哈顿距离。已布线对照只含原版和 strict-1 局部副本的中心线，不含过孔高度。','交换会改变外部 GPIO 含义。电气、封装、固件、DRC/LVS 和时序仍待核，未写入工程。']};
 const schema='pinplan-exchange-parameters/1';
 function plan(options){
  if(!options||typeof options!=='object'||Array.isArray(options)||
    Object.keys(options).some(k=>!['schema','revision','basis','limitNm','holds','evidence'].includes(k)))throw Error('换位试算参数包含无效字段。');
  const {basis,limitNm,holds=[],evidence}=options;
  if(Object.hasOwn(options,'schema')||Object.hasOwn(options,'revision')){
   if(options.schema!==schema||options.revision!==data.revision||!Object.hasOwn(options,'holds'))throw Error('请核对试算参数版本和 MPW7 提交。');
  }
  if(!['estimate','routed'].includes(evidence))throw Error('请选择估算或已布线对照。');
  const result=ppExchangePlan(data,basis,limitNm,holds,evidence);
  result.holds=result.holds.filter(k=>!fixed.includes(k));
  result.fixed=[...fixed];
  result.parameters={schema,revision:data.revision,basis,evidence,limitNm,holds:[...result.holds]};
  result.compactSha256=Object.fromEntries(names.map((k,i)=>[k,digests[i]]));
  return result;
 }
 return {revision:data.revision,plan};
}
// Distances and comparisons stay in integer nm. Mapping is original port -> assigned GPIO.
function ppExchangePlan(d,basis,limitNm,holds=[],evidence='estimate'){
 if(!['gpio','signal'].includes(basis)||!Number.isSafeInteger(limitNm)||limitNm<0||limitNm>1000000000||!['estimate','routed'].includes(evidence)||
    !Array.isArray(holds)||holds.length>30||[...holds].some(k=>!Number.isInteger(k)||k<8||k>37)||new Set(holds).size!==holds.length)throw Error('检查比较方式、长度上限及保留管脚。');
 const locked=new Set(holds),rows=d.entries,byPin=new Map(rows.map(t=>[t.gpio,t]));
 const length=(r,q)=>Math.abs(r.targetX-q.x)+Math.abs(r.targetY-q.y);
 const groups=new Map(),assignment=new Map(),fixed=t=>!!t.reasons.length||locked.has(t.gpio);
 for(const r of rows){
  if(fixed(r)){assignment.set(r.gpio,r.gpio);continue}
  if(!groups.has(r.group))groups.set(r.group,[]);
  groups.get(r.group).push(r);
 }
 let enumerated=0;
 const originalNm=rows.reduce((s,r)=>s+length(r,r),0);
 if(evidence==='estimate'){
  for(const g of groups.values()){
   if(g.length>7)throw Error('固定归档的等价组超出范围。');
   const targets=[],used=new Set();
   let best=null;
   // The groups are independent. Additive length, number of edits, then
   // ascending GPIO vector uniquely determine the tie-break.
   function visit(i,cost,moved){
    if(i===g.length){
     enumerated++;
     if(!best||cost<best.cost||cost===best.cost&&moved<best.moved)best={cost,moved,targets:[...targets]};
     return;
    }
    const p=g[i];
    for(const q of g){
     if(used.has(q.gpio))continue;
     const n=length(p,q),base=basis==='signal'?p:q;
     if(n-length(base,base)>limitNm)continue;
     targets.push(q.gpio);used.add(q.gpio);visit(i+1,cost+n,moved+Number(q!==p));targets.pop();used.delete(q.gpio);
    }
   }
   visit(0,0,0);
   if(!best)throw Error('原设计应始终可行。');
   g.forEach((p,i)=>assignment.set(p.gpio,best.targets[i]));
  }
 }else{
  // Restrict selection to the archived original and the existing strict-1
  // local layout copy. Never estimate routed length for other permutations.
  const allowed=[22,24].every(i=>!fixed(byPin.get(i))&&
   d.swap.find(t=>t.gpio===46-i).length-byPin.get(basis==='signal'?i:46-i).routed<=limitNm);
  for(const r of rows)assignment.set(r.gpio,allowed&&[22,24].includes(r.gpio)?46-r.gpio:r.gpio);
  enumerated=allowed?2:1;
 }
 const targets=rows.map(t=>assignment.get(t.gpio)),moved=rows.filter(t=>assignment.get(t.gpio)!==t.gpio).length;
 if(new Set(targets).size!==30)throw Error('目标管脚重复。');
 const route=moved===0?'original':moved===2&&assignment.get(22)===24&&assignment.get(24)===22?'strict-1':null;
 const details=rows.map(t=>{
  const q=byPin.get(assignment.get(t.gpio)),basisRow=basis==='signal'?t:q;
  const before=length(basisRow,basisRow),after=length(t,q);
  const wireBefore=basisRow.routed,wireAfter=!route?null:t===q?t.routed:d.swap.find(n=>n.gpio===q.gpio).length;
  return {port:t.port,from:t.gpio,to:q.gpio,baselinePort:basisRow.port,baselineGPIO:basisRow.gpio,locked:fixed(t),reason:t.reasons.join('、')||(locked.has(t.gpio)?'手动保留':''),
   beforeNm:before,afterNm:after,deltaNm:after-before,wireBeforeNm:wireBefore,wireAfterNm:wireAfter,wireDeltaNm:wireAfter==null?null:wireAfter-wireBefore};
 });
 const totalNm=details.reduce((s,t)=>s+t.afterNm,0),maxRiseNm=Math.max(0,...details.map(t=>t.deltaNm));
 const wireOriginalNm=rows.reduce((s,t)=>s+t.routed,0),wireTotalNm=route?details.reduce((s,t)=>s+t.wireAfterNm,0):null;
 const wireRiseNm=route?Math.max(0,...details.map(t=>t.wireDeltaNm)):null;
 if((evidence==='routed'?wireRiseNm:maxRiseNm)>limitNm)throw Error('候选未满足单端增量限制。');
 return {schema:'pinplan-mpw7-limits/1',revision:d.revision,basis,evidence,limitNm,holds:[...holds].sort((a,b)=>a-b),
  originalNm,totalNm,moved,targets,maxRiseNm,route,wireOriginalNm,wireTotalNm,wireRiseNm,enumerated,
  wireWithinLimit:route?wireRiseNm<=limitNm:null,approved:false,details,limits:[...d.limits]};
}


export function exchangeFiles(result){
 if(result?.schema!=='pinplan-mpw7-limits/1'||result.approved!==false||result.details?.length!==30)throw Error('仅可下载已复核的 30 口试算记录。');
 const common=['revision','basis','evidence','limitNm','route','approved'];
 const fields=[...common,'port','from','to','baselinePort','baselineGPIO','locked','reason','beforeNm','afterNm','deltaNm','wireBeforeNm','wireAfterNm','wireDeltaNm'];
 const quote=n=>'"'+String(n??'').replaceAll('"','""')+'"';
 const rows=result.details.map(r=>fields.map(k=>quote(common.includes(k)?result[k]:r[k])).join(','));
 return {'mpw7-exchange.json':JSON.stringify(result,null,2)+'\n',
  'mpw7-exchange-parameters.json':JSON.stringify(result.parameters,null,2)+'\n',
  'mpw7-exchange.csv':[fields.join(','),...rows].join('\r\n')+'\r\n'};
}
