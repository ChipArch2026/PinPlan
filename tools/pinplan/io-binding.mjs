// Optional external package contract. Never infer bond coordinates from a
// number, or silently repair a board net list from the planner's output.
export function prepareBinding(spec,project){
 const error=s=>{throw Error('封装脚约束 · '+s)};
 const object=(x,keys)=>{if(!x||typeof x!=='object'||Array.isArray(x)||Object.keys(x).some(k=>!keys.includes(k)))error('对象或字段不正确。')};
 const text=(x,n=128)=>typeof x==='string'&&x.trim()===x&&x.length>0&&x.length<=n&&!/[\p{C}\u2028\u2029\uFFFD]/u.test(x);
 object(spec,['schema','project','scope','source','rows']);
 if(spec.schema!=='pinplan-binding/1'||!['all','listed'].includes(spec.scope)||!text(spec.project,256)||!text(spec.source,512))
  error('请声明 pinplan-binding/1、工程名、范围 all 或 listed，并填写来源与版次。');
 if(!Array.isArray(spec.rows)||!spec.rows.length||spec.rows.length>4096)error('请提供 1 至 4096 条规则。');
 const byName=new Map(),issues=[],slots=new Set(project.pins.map(t=>t.pin)),ports=new Set(project.ports.map(t=>t.name));
 const note=(level,code,message,port)=>issues.push({level,code:'IO_BIND_'+code,message,...(port?{port}:{})});
 if(project.name!==spec.project)note('error','PROJECT','封装表属于 '+spec.project+'，当前工程为 '+project.name+'。请核对工程名和版次。');
 let total=0;
 for(const r of spec.rows){
  object(r,['port','pins','maxDistanceUm']);
  if(!text(r.port)||byName.has(r.port))error('端口为空、格式有误或重复。'+(r.port??''));
  if(!Array.isArray(r.pins)||!r.pins.length||r.pins.length>4096||(total+=r.pins.length)>65536||
    r.pins.some(t=>!text(t))||new Set(r.pins).size!==r.pins.length)error(r.port+' 的脚号应为非空、无重复的字符串列表。总选项最多 65536 个。');
  const limit=r.maxDistanceUm;
  if(Object.hasOwn(r,'maxDistanceUm')&&(!Number.isFinite(limit)||limit<0||limit>1e7||Math.round(limit*1000)/1000!==limit))
   error(r.port+' 的最大距离须为 0 至 10000000 µm 的数值，精度 0.001 µm。');
  if(!ports.has(r.port))note('error','PORT','封装表端口 '+r.port+' 不在当前工程中。',r.port);
  const missing=r.pins.filter(k=>!slots.has(k));
  if(missing.length)note('error','PIN',r.port+' 引用了封装表中不存在的脚号 '+missing.join('、')+'。',r.port);
  byName.set(r.port,{pins:new Set(r.pins),max:limit??null});
 }
 if(spec.scope==='all')for(const p of project.ports)if(!byName.has(p.name))note('unknown','MISSING',p.name+' 缺少全表约束。',p.name);
 // Detect package-only bottlenecks before cell, voltage and geometry checks.
 // Alternating paths give a concrete deficient set, including overlapping
 // lists that contain no individually duplicated singleton. No recursion.
 const taken=new Map(),assigned=new Map();
 let shortage=null;
 if(!issues.length){
  for(const name of byName.keys()){
   const queue=[name],seen=new Set(queue),parent=new Map();
   let free=null;
   for(let i=0;i<queue.length&&free===null;i++){
    const port=queue[i];
    for(const pin of byName.get(port).pins){
     if(parent.has(pin))continue;
     parent.set(pin,port);
     if(!taken.has(pin)){free=pin;break}
     const owner=taken.get(pin);
     if(!seen.has(owner)){seen.add(owner);queue.push(owner)}
    }
   }
   if(free===null){
    shortage={ports:queue,pins:[...parent.keys()]};
    const names=queue.slice(0,8).join('、')+(queue.length>8?'等':'');
    note('error','CAPACITY',names+' 共 '+queue.length+' 个端口只能使用 '+parent.size+' 个封装脚。请核对引脚表。',name);
    break;
   }
   while(free!==undefined){
    const owner=parent.get(free),prior=assigned.get(owner);
    assigned.set(owner,free);taken.set(free,owner);free=prior;
   }
  }
 }
 const permits=(name,pin,distance)=>{
  const t=byName.get(name);
  return t?!!(t.pins.has(pin)&&(t.max===null||distance!=null&&distance<=t.max+1e-8)):spec.scope==='listed';
 };
 function audit(rows){
  const found=[...issues],table=[];
  for(const r of rows){
   const t=byName.get(r.port);
   const pinOk=t&&r.pin?t.pins.has(r.pin):null,margin=t?.max!=null&&r.distance!=null?Number((t.max-r.distance).toFixed(9)):null;
   const faults=issues.filter(x=>x.port===r.port);
   const add=(level,code,message)=>{
    const x={level,code:'IO_BIND_'+code,port:r.port,message:r.port+' · '+message};
    found.push(x);faults.push(x);
   };
   if(t){
    if(!r.pin)add('unknown','UNBOUND','尚未分配封装脚。');
    else if(!pinOk)add('error','DISALLOWED',(r.locked?'已锁定的 ':'')+r.pin+' 脚不在允许列表 '+[...t.pins].join('、')+' 内。');
    if(t.max!==null&&margin===null)add('unknown','POINT','缺少模块或 PAD 中心，无法复核距离。');
    if(margin!==null&&margin< -1e-8)add('error','DISTANCE','模块至 PAD 的中心距离超出 '+Number((-margin).toFixed(9))+' µm。');
   }
   const first=faults.find(x=>x.level==='error')||faults[0];
   if(first&&(r.status!=='error'||first.level==='error')){r.status=first.level;r.reason=first.message}
   table.push({port:r.port,pin:r.pin,locked:r.locked,pins:t?[...t.pins]:[],pinOk,maxDistanceUm:t?.max??null,distanceUm:r.distance,marginUm:margin,
    status:first?.level||(t?'ok':'unlisted'),reason:first?.message||''});
  }
  const status=found.some(x=>x.level==='error')?'error':found.length?'unknown':'ok';
  return {project:spec.project,scope:spec.scope,source:spec.source,shortage,issues:found,rows:table,
   summary:{status,total:rows.length,listed:table.filter(r=>r.pins.length).length,passed:table.filter(r=>r.status==='ok').length,
    errors:found.filter(x=>x.level==='error').length,unknown:found.filter(x=>x.level==='unknown').length}};
 }
 return {permits,audit,blocked:issues.length>0};
}
