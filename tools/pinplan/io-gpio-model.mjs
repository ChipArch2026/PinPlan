// Offline lookup of the pinned SKY130 wrapped GPIO Liberty release.
// The catalog is deliberately isolated from the external PAD ratings engine.
const ppGpioEngine=(()=>{
 const digest='42bbc74df2af740dd196241a848cf5d387d0a2b9c32f02e459cbbd3532fb4093';
 function bracket(axis,x){
  if(x<axis[0]||x>axis.at(-1))return [];
  const hi=axis.findIndex(n=>n>=x);
  if(x===axis[hi])return [[hi,1]];
  const lo=hi-1,d=axis[hi]-axis[lo];
  return [[lo,(axis[hi]-x)/d],[hi,(x-axis[lo])/d]];
 }
 function probe(r,arc,slewNs,loadPf){
  const grid=r.arcs[arc.id],a=bracket(grid.slew,slewNs),b=bracket(grid.load,loadPf);
  const transitionLimitNs=r.pins[arc.from].maxTransition,loadLimitPf=r.pins[arc.to].maxCap;
  const limits=(x,y)=>[...(x>transitionLimitNs?['SLEW_LIMIT']:[]),...(y>loadLimitPf?['CAP_LIMIT']:[])];
  const flags=limits(slewNs,loadPf),points=[];
  if(!a.length)flags.push('SLEW_RANGE');
  if(!b.length)flags.push('LOAD_RANGE');
  for(const [i,p] of a)for(const [j,q] of b){
   const x=grid.slew[i],y=grid.load[j],weight=p*q;
   if(weight>0)points.push({row:i+1,column:j+1,slewNs:x,loadPf:y,weight,riseNs:grid.rise[i][j],fallNs:grid.fall[i][j],flags:limits(x,y)});
  }
  if(points.some(t=>t.flags.length))flags.push('GRID_LIMIT');
  const value=k=>points.length?points.reduce((s,n)=>s+n[k]*n.weight,0):null;
  const file=r.files.find(f=>!f.noInternalPower);
  return {id:r.id,condition:r.condition,corner:r.corner,temperatureC:r.temperature,vccd:r.vccd,vcchib:r.vcchib,vddio:r.vddio,vddioQ:r.vddioQ,
   arc:arc.id,from:arc.from,to:arc.to,when:arc.when,slewNs,loadPf,transitionLimitNs,loadLimitPf,
   minSlewNs:grid.slew[0],maxSlewNs:grid.slew.at(-1),minLoadPf:grid.load[0],maxLoadPf:grid.load.at(-1),
   kind:!points.length?'outside':points.length===1?'node':points.length===2?'linear':'bilinear',
   status:!points.length?'outside':flags.length?'limited':'model',riseNs:value('riseNs'),fallNs:value('fallNs'),
   flags,points,file:file.file,sha256:file.sha256,padLevels:{...r.padLevels},coreLevels:{...r.coreLevels}};
 }
 async function prepare(catalog){
  if(!globalThis.crypto?.subtle)throw Error('当前环境无法核验 GPIO 模型，请用本地现代浏览器或 Node.js 22 及以上。');
  const raw=JSON.stringify(catalog);
  if(!raw||raw.length>200000)throw Error('GPIO 模型大小异常。');
  const bytes=await globalThis.crypto.subtle.digest('SHA-256',new TextEncoder().encode(raw));
  if(Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('')!==digest)
   throw Error('GPIO 模型与随附版本不一致，请使用本版原始 gpio-corners.json。');
  // Compute using the very snapshot whose hash was checked, including when
  // a caller changes its original object while the async digest is pending.
  const table=JSON.parse(raw);
  function query(input){
   const {corner,arc,slewNs,loadPf}=input||{};
   if(!input||typeof input!=='object'||Array.isArray(input)||input.schema!=='pinplan-gpio-query/1'||
     Object.keys(input).some(k=>!['corner','arc','slewNs','loadPf','schema'].includes(k)))throw Error('GPIO 查询需要 pinplan-gpio-query/1 和明确的工况、弧、时间与电容。');
   if(![slewNs,loadPf].every(n=>Number.isFinite(n)&&n>=0&&n<=1e9))throw Error('输入转换时间 (ns) 与输出总负载 (pF) 应为非负数。');
   const path=table.arcs.find(r=>r.id===arc),current=table.rows.find(r=>r.id===corner);
   if(!path||!current)throw Error('未识别的 GPIO 模型工况或时序弧。');
   const rows=table.rows.map(r=>probe(r,path,slewNs,loadPf));
   const selected=rows.find(r=>r.id===corner),valid=rows.filter(r=>r.status==='model');
   const worst=field=>valid.reduce((a,r)=>a&&a.ns>=r[field]?a:{corner:r.id,ns:r[field]},null);
   return {schema:'pinplan-gpio-report/1',cell:table.cell,baseCell:table.baseCell,revision:table.revision,baseRevision:table.baseRevision,
    catalogDigest:digest,scope:'liberty-model',dontUse:table.dontUse,units:{...table.units},
    query:{schema:input.schema,corner,arc,slewNs,loadPf},selected,rows,
    summary:{corners:rows.length,model:valid.length,limited:rows.filter(r=>r.status==='limited').length,outside:rows.filter(r=>r.status==='outside').length,
     maxRise:worst('riseNs'),maxFall:worst('fallNs')},
    notes:['仅查询指定 when 条件下的 Liberty 传播延迟。不同工况使用相同物理转换时间与总负载，逐表定位，不在工况间插值。',
     '原表坐标直接取值，轴内使用一次或双线性插值。越界不外推。参与点或查询点超过引脚模型限制时保留数值并排除在最大值统计外。',
     '统计包含不同供电组合，仅用于模型对照。dont_use 为 true。模型的电平和负载字段不能代替外部 PAD 电气保证值、驱动档位、STA 或工艺签核。']};
  }
  return {query};
 }
 return {prepare};
})();
export async function prepareGpioModel(catalog){return ppGpioEngine.prepare(catalog)}
export function gpioQueryExample(){return {schema:'pinplan-gpio-query/1',corner:'tt_tt_025C_1v80_3v30',arc:'tx0',slewNs:0.25,loadPf:5}}
export function gpioModelFiles(report){
 const fields='id condition corner temperatureC vccd vcchib vddio vddioQ arc from to when slewNs loadPf transitionLimitNs loadLimitPf minSlewNs maxSlewNs minLoadPf maxLoadPf status kind riseNs fallNs flags file sha256'.split(' ');
 // The catalog is hash-pinned. No free text from the caller is written to CSV.
 const csv=[fields.join(','),...report.rows.map(r=>fields.map(k=>'"'+String(k==='flags'?r.flags.join('|'):r[k]??'').replaceAll('"','""')+'"').join(','))].join('\r\n')+'\r\n';
 return {'gpio-report.json':JSON.stringify(report,null,2)+'\n','gpio-delays.csv':csv,'gpio-query.json':JSON.stringify(report.query,null,2)+'\n'};
}
