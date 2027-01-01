import { prepareLevels, levelsExample } from './io-levels.mjs';
import { auditRailBudget, railBudgetExample } from './io-rail-budget.mjs';
import { auditEsdLoops, esdLoopsExample } from './io-esd-loops.mjs';

// A requested preflight is tied to the candidate after placement. Each
// evidence family keeps its own scope and its full issue counters.
export function electricalSpec(raw){
 if(!raw||Array.isArray(raw)||typeof raw!=='object'||raw.schema!=='pinplan-electrical/1')throw Error('电气预检 schema 应为 pinplan-electrical/1。');
 for(const k of Object.keys(raw)){
  if(k==='schema')continue;
  if(!['levels','rails','esd'].includes(k))throw Error('电气预检不支持字段 '+k+'。');
  if(!raw[k]||typeof raw[k]!=='object'||Array.isArray(raw[k]))throw Error('电气预检 '+k+' 需要对象。');
 }
 if(new TextEncoder().encode(JSON.stringify(raw)).length>12*1024*1024)throw Error('电气资料超过 12 MiB，请按工况拆分。');
 return raw;
}
export function electricalReview(input,after,connectivity,levels){
 const spec=electricalSpec(input.electrical),issues=[],result={schema:'pinplan-electrical-report/1',design:after.project.name};
 const notes=['工程输入仅用于规则预检。资料的来源、适用条件及版本必须另行核实，未进行器件仿真或工艺签核。'];
 let errors=0,unknown=0;
 const gap=(code,message)=>{
  unknown++;issues.push({level:'unknown',code,message});
 };
 const add=(name,review)=>{
  result[name]=review;
  const s=review.summary;
  s.status=s.errors?'error':s.unknown?'unknown':'ok';
  errors+=s.errors;unknown+=s.unknown;
  for(const item of review.issues){
   if(issues.length<256)issues.push(item);
   else if(item.level==='error'&&!issues.some(i=>i.level==='error'))issues[255]=item;
  }
 };
 if(spec.levels)add('levels',(levels||prepareLevels(after.project,spec.levels)).audit(after));
 else gap('ELEC_LEVELS','未提供数字接口工况、PAD 与对端规格。');
 if(spec.rails)add('rails',auditRailBudget(after.project,after,spec.rails));
 else gap('ELEC_RAILS','未提供负载工况和单脚额定资料。');
 if(spec.esd){
  const review=auditEsdLoops(after.project,input.connections,spec.esd);
  if(!connectivity?.ok){
   // A previous extraction can still be internally consistent after a move.
   // Its paths cannot be presented as evidence for the current placement.
   const failed=!!connectivity?.summary?.errors;
   const level=failed?'error':'unknown';
   review.summary[failed?'errors':'unknown']++;
   review.issues.unshift({level,code:'ELEC_ESD_BASE',message:'未通过当前候选与提取证据的一致性检查。请重新核对实例、环路和钳位端子。'});
   for(const r of review.rows){
    for(const k of ['positive','negative','status'])if(r[k]!=='error')r[k]=level;
    r.positivePath=[];r.negativePath=[];
   }
   Object.assign(review.summary,{verified:0,positive:0,negative:0});
  }
  add('esd',review);
 }else gap('ELEC_ESD','未提供双极性 ESD 支路资料。');
 if(errors+unknown>issues.length)notes.push('界面只列出部分问题。各项总数包含未展开的问题。');
 const synthetic=input.connections?.synthetic===true||result.esd?.summary?.synthetic===true||
  (input.masters||[]).some(t=>t.lib==='PP_DEMO');
 if(synthetic)notes.unshift('含合成演练资料，不能用于确认实际 PAD 器件能力或放电性能。');
 return {...result,summary:{status:errors?'error':unknown?'unknown':'ok',errors,unknown,synthetic},issues,notes};
}
// Compare the old PAD and the proposed one against the very same link
// and corner. Unbound originals do not count as corrected violations.
export function compareLevelChoices(before,after,levels,proposed){
 const prior=levels.audit(before);
 const old=new Map(before.rows.map(r=>[r.port,r])),next=new Map(after.rows.map(r=>[r.port,r]));
 const summary={status:proposed.summary.status,checks:proposed.rows.length,ports:proposed.summary.ports,newBindings:0,reselected:0,corrected:0,regressed:0,
  beforeErrors:0,afterErrors:0,beforeUnknown:0,afterUnknown:0};
 const changed=new Set(),fresh=new Set();
 const rows=proposed.rows.map((r,i)=>{
  const prev=prior.rows[i],a=old.get(r.port),b=next.get(r.port);
  if(!prev||prev.port!==r.port||prev.mode!==r.mode||prev.corner!==r.corner)throw Error('原方案与候选的接口检查范围不一致。');
  const bound=!!a?.pin&&!!prev.cell;
  const beforeStatus=bound?prev.status:'unbound';
  if(!bound&&b?.pin&&r.cell)fresh.add(r.port);
  if(bound&&b?.pin&&r.cell&&r.cell!==prev.cell)changed.add(r.port);
  if(beforeStatus==='error')summary.beforeErrors++;
  if(beforeStatus==='unknown')summary.beforeUnknown++;
  if(r.status==='error')summary.afterErrors++;
  if(r.status==='unknown')summary.afterUnknown++;
  if(beforeStatus==='error'&&r.status==='ok')summary.corrected++;
  if(beforeStatus==='ok'&&r.status!=='ok')summary.regressed++;
  const line={port:r.port,corner:r.corner,mode:r.mode,beforePin:a?.pin||null,pin:b?.pin||null,
   beforeCell:prev.cell,cell:r.cell,beforeStatus,status:r.status,locked:!!a?.locked,
   beforeDistance:a?.distance??null,distance:b?.distance??null,beforeCodes:bound?prev.codes:[],codes:r.codes};
  for(const field of ['lowSlackMv','highSlackMv','sinkSlackUa','sourceSlackUa','capSlackFf']){
   line['before'+field[0].toUpperCase()+field.slice(1)]=bound?prev[field]:null;
   line[field]=r[field];
  }
  return line;
 });
 summary.newBindings=fresh.size;summary.reselected=changed.size;
 return {summary,rows,issues:[],notes:['原方案与候选均使用本次端口和对端资料。原未绑定单列，不计为消除违规。','改选数按端口去重。错误和待核按端口、方向、工况的组合计数。距离为模块中心至 PAD 中心的曼哈顿距离，单位 µm。']};
}
export function electricalExampleData(connections,variant='checked'){
 if(!['checked','faults','missing','reserve'].includes(variant))throw Error('未识别的电气演练方案。');
 const levels=levelsExample(),rails=railBudgetExample(),esd=esdLoopsExample(connections);
 if(variant==='faults'||variant==='reserve')rails.nMinusOne=true;
 if(variant==='faults'){
  const output=levels.links.find(q=>q.mode==='output'&&q.ports.includes('dout[0]')&&q.corner==='S85');
  output.ports=output.ports.slice(1);
  levels.links.push({...output,ports:['dout[0]'],inputFf:10100,vihMinMv:2530});
  esd.branches[0].connected=false;
 }
 if(variant==='missing'){
  levels.ratings.find(t=>t.cell==='CLK18'&&t.corner==='S85').scope='internal-pin';
  delete rails.modes[2].currents.AFE;
  esd.branches.splice(2,1);
 }
 return {schema:'pinplan-electrical/1',levels,rails,esd};
}
