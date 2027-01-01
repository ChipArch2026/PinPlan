// An observation belongs to exactly one binary layout and one request.
// Recompute the requested classifications from the point records; this
// checks report consistency and does not replace re-extraction of the GDS.
export async function auditProbeFiles(requestBytes,reportBytes){
 const check=(condition,text)=>{if(!condition)throw Error('GDS 复核 · '+text)};
 const data=(v,n)=>{
  const raw=v instanceof Uint8Array?v:v instanceof ArrayBuffer?new Uint8Array(v):typeof v==='string'?new TextEncoder().encode(v):null;
  check(raw&&raw.length>0&&raw.length<=n*1024*1024,'请提供不超过 '+n+' MiB 的原始 JSON 文件。');
  const obj=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw));
  return {raw,obj};
 };
 const {raw,obj:q}=data(requestBytes,8),{obj:r}=data(reportBytes,32);
 const exact=(obj,fields)=>obj&&typeof obj==='object'&&!Array.isArray(obj)&&Object.keys(obj).length===fields.length&&fields.every(k=>Object.hasOwn(obj,k));
 const hash=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
 const label=(s,n=128)=>typeof s==='string'&&s.length>0&&s.length<=n&&s.trim()===s&&!/[\p{Cc}\p{Cf}\p{Cs}\u2028\u2029]/u.test(s)&&!/^[=+@-]/.test(s.normalize('NFKC'));
 const array=(xs,limit,min=0)=>Array.isArray(xs)&&xs.length<=limit&&xs.length>=min;
 const integer=(n,max,min=0)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
 const same=(a,b)=>a.length===b.length&&a.every((v,i)=>v===b[i]);
 const equalRow=(a,b)=>exact(a,Object.keys(b))&&Object.entries(b).every(([k,v])=>Array.isArray(v)?Array.isArray(a[k])&&same(a[k],v):a[k]===v);
 check(exact(q,'schema source top dbu sha256 layers vias points isolation'.split(' '))&&q.schema==='pinplan-gds-request/v1'&&
  r?.schema==='pinplan-gds-probe/v1'&&hash(q.sha256)&&hash(r.fileSha256)&&hash(r.requestSha256)&&label(r.engine,160),'协议版本、引擎或来源标识无效。');
 check(globalThis.crypto?.subtle,'当前环境无法核对原文件摘要，请使用离线命令行。');
 const digest=await globalThis.crypto.subtle.digest('SHA-256',raw);
 const actual=Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('');
 check(actual===r.requestSha256,'请求文件与提取报告的 SHA-256 不符，请选择提取时的原始文件。');
 check(label(q.source,512)&&label(q.top,256)&&Number.isFinite(q.dbu)&&q.dbu>=1e-9&&q.dbu<=1e3&&
  ['top','source','dbu','sha256'].every(k=>r[k]===q[k]),'设计标识、顶层、数据库单位或版图摘要不一致。');
 const names=new Set(),metals=new Set(),used=new Set(),missingLayers=[];
 for(const field of ['layers','vias']){
  const rows=q[field],observed=r[field],via=field==='vias';
  check(array(rows,32,via?0:1)&&array(observed,32)&&rows.length===observed.length,'图层数量或顺序不符。');
  for(const [i,t] of rows.entries()){
   const o=observed[i];
   check(exact(t,via?['name','layer','datatype','lower','upper']:['name','layer','datatype'])&&integer(o?.shapes,12000000)&&
    equalRow(o,{...t,shapes:o.shapes})&&label(t.name,64)&&/^[A-Za-z_][A-Za-z0-9_.-]*$/.test(t.name)&&!names.has(t.name)&&
    integer(t.layer,65535)&&integer(t.datatype,65535)&&!used.has(t.layer+'/'+t.datatype),'图层定义或形状数无效。');
   if(via)check(t.lower!==t.upper&&metals.has(t.lower)&&metals.has(t.upper),'过孔未绑定到两个不同导体层。');
   else metals.add(t.name);
   names.add(t.name);used.add(t.layer+'/'+t.datatype);if(!o.shapes)missingLayers.push(t.name);
  }
 }
 check(array(q.points,50000,1)&&array(r.points,50000)&&q.points.length===r.points.length&&array(r.components,8192),'探点或已命中分量的数量有误。');
 const components=new Map(),nets=new Map(),ids=new Set(),locations=new Set(),xy=n=>integer(n,2147483647,-2147483647);
 for(const c of r.components){
  check(integer(c?.id,8192,1)&&!components.has(c.id)&&integer(c.points,q.points.length,1)&&array(c.bbox,4,4)&&c.bbox.every(Number.isSafeInteger)&&
   c.bbox[0]<c.bbox[2]&&c.bbox[1]<c.bbox[3],'连接分量编号、外框或计数有误。');
  components.set(c.id,{...c,count:0,owners:new Set()});
 }
 for(const [i,p] of q.points.entries()){
  const m=r.points[i],id=m?.component,loc=JSON.stringify([p?.net,p?.layer,p?.x,p?.y]);
  check(exact(p,['id','net','terminal','layer','x','y'])&&label(p.id)&&!ids.has(p.id)&&label(p.net)&&label(p.terminal)&&!locations.has(loc)&&
    xy(p.x)&&xy(p.y)&&metals.has(p.layer)&&equalRow(m,{...p,component:id})&&(id===null||components.has(id)),'第 '+(i+1)+' 个探点缺失、重复或与请求不符。');
  ids.add(p.id);locations.add(loc);
  if(!nets.has(p.net))nets.set(p.net,{terminals:new Set(),points:0,missing:0,nodes:new Set()});
  const net=nets.get(p.net);
  net.terminals.add(p.terminal);net.points++;
  if(id===null){net.missing++;continue}
  const bucket=components.get(id),[x1,y1,x2,y2]=bucket.bbox;
  check(p.x>=x1&&p.y>=y1&&p.x<=x2&&p.y<=y2,'探点 '+p.id+' 不在所报分量的范围内。');
  bucket.count++;bucket.owners.add(p.net);net.nodes.add(id);
 }
 check([...components.values()].every(t=>t.points===t.count),'分量探点计数不一致。');
 check(array(r.nets,2048,1)&&nets.size===r.nets.length&&array(q.isolation,4096)&&array(r.isolation,4096)&&q.isolation.length===r.isolation.length,'网络或隔离对数量不符。');
 const summary={points:q.points.length,missing:0,nets:nets.size,connected:0,open:0,unknown:0,isolated:0,short:0,unchecked:0,components:components.size};
 const table=[],pairs=[],seenPairs=new Set();
 for(const [net,n] of nets){
  const terminals=n.terminals.size,missing=n.missing,nodes=[...n.nodes].sort((a,b)=>a-b);
  const status=missingLayers.length?'unknown':nodes.length>1?'open':missing||terminals<2?'unknown':'connected';
  const record={net,terminals,points:n.points,missing,components:nodes,status};
  check(equalRow(r.nets[table.length],record),net+' 的逐网结论与探点不符。');
  table.push(record);summary[status]++;summary.missing+=missing;
 }
 for(const p of q.isolation){
  const {a,b}=p||{},key=JSON.stringify([a,b].sort());
  check(exact(p,['a','b'])&&a!==b&&nets.has(a)&&nets.has(b)&&!seenPairs.has(key),'隔离对无效、重名或引用未知网络。');
  seenPairs.add(key);
  const u=nets.get(a),v=nets.get(b),nodes=[...u.nodes].filter(k=>v.nodes.has(k)).sort((a,b)=>a-b);
  const status=nodes.length?'short':missingLayers.length||u.missing||v.missing?'unknown':'isolated';
  const record={a,b,components:nodes,status};
  check(equalRow(r.isolation[pairs.length],record),'隔离对的分量结论不符。');
  pairs.push(record);summary[status==='unknown'?'unchecked':status]++;
 }
 check(equalRow(r.summary,summary),'汇总与各探点和隔离对不符。');
 const status=summary.short?'short':summary.open?'open':summary.unknown||summary.unchecked?'unknown':'ok';
 const shared=[...components.values()].filter(c=>c.owners.size>1).map(c=>({id:c.id,nets:[...c.owners]}));
 return {schema:'pinplan-gds-audit/v1',source:q.source,top:q.top,engine:r.engine,dbu:q.dbu,sha256:q.sha256,
  fileSha256:r.fileSha256,requestSha256:actual,status,summary,missingLayers,nets:table,isolation:pairs,shared,
  untestedPairs:nets.size*(nets.size-1)/2-pairs.length,
  notes:['仅重算两份文件中的探点、端子和声明的隔离对。图形来源和工艺层表仍需由原始版图复验。','局部分离只描述所选层级与图层。跨网共分量是否允许须依据隔离声明。未验证器件、放电电流或工艺规则。']};
}
