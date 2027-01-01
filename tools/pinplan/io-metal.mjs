// Orthogonal metal precheck. Neither OA net attributes nor shape IDs join
// conductors. Same-layer edge contact needs positive length, cuts need
// positive area on both layers. The small test stack is explicit.
const ppMetalGeometry=(()=>{
 const cols=['kind','id','layer','net','x1','y1','x2','y2'],coord=cols.slice(4);
 const token=t=>typeof t==='string'&&/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(t);
 const signature=q=>[q.kind,q.layer,...coord.map(k=>q[k])].join(':');
 const key=q=>q.layer+' / '+q.id;
 const validate=shapes=>{
  if(!Array.isArray(shapes)||!shapes.length||shapes.length>16384)throw Error('金属表须包含 1 至 16384 个矩形或切口。');
  const ids=new Set();
  for(const [i,s] of shapes.entries()){
   if(!s||typeof s!=='object'||Object.keys(s).some(k=>!cols.includes(k))||!token(s.id)||ids.has(s.id)||
      s.net!==undefined&&s.net!==''&&!token(s.net)||!(s.kind==='RECT'&&['M5','M6'].includes(s.layer)||s.kind==='VIA'&&s.layer==='VIA5')||
      coord.some(k=>!Number.isSafeInteger(s[k])||Math.abs(s[k])>10000000)||s.x1>=s.x2||s.y1>=s.y2)
    throw Error('第 '+(i+1)+' 个金属图形的编号、层、范围或整数 nm 坐标不正确。');
   ids.add(s.id);
  }
 };
 function read(text){
  if(typeof text!=='string'||text.length>4*1024*1024)throw Error('请提供 4 Mi 字符以内的原生金属回读 TSV。');
  const data=text.replace(/^\uFEFF/,'').replace(/\r\n/g,'\n').replace(/\n$/,'');
  if(/[^\x20-\x7e\n\t]/.test(data))throw Error('金属 TSV 含不支持的字符。');
  const lines=data.split('\n'),header=lines.shift().split('\t'),[fmt,version,lib,cell,unit]=header;
  if(header.length!==5||fmt!=='PINPLAN_METAL'||version!=='1'||unit!=='um'||
     !/^PP_TEST_[A-Za-z0-9_]{1,48}$/.test(lib)||!/^PP_RING_[A-Za-z0-9_]{1,48}$/.test(cell)||lines.shift()!==cols.join('\t'))
    throw Error('金属 TSV 的测试库、单元、列名、版本或单位无效。');
  if(lines.pop()!=='END\t'+lines.length||!lines.length||lines.length>16384)throw Error('金属 TSV 的结束标记或行数不一致。');
  const shapes=lines.map((l,i)=>{
   const values=l.split('\t');
   if(values.length!==cols.length)throw Error('金属 TSV 第 '+(i+3)+' 行列数不符。');
   return Object.fromEntries(cols.map((k,j)=>{
    const v=values[j];if(j<4)return [k,v];
    if(!/^-?(?:0|[1-9]\d{0,4})(?:\.\d{1,3}0{0,12})?$/.test(v))throw Error('金属 TSV 第 '+(i+3)+' 行坐标必须精确到整数 nm。');
    return [k,Math.round(Number(v)*1000)];
   }));
  });
  validate(shapes);
  return {lib,cell,shapes};
 }
 function extract(shapes){
  validate(shapes);
  const a=shapes.map((s,i)=>({...s,i})).sort((u,v)=>u.x1-v.x1||u.y1-v.y1||u.i-v.i);
  const parent=shapes.map((_,i)=>i),rank=new Uint8Array(a.length),issues=[],cuts=new Map();
  let errors=0,unknown=0,rectEdges=0,comparisons=0,viaEdges=0;
  function issue(level,code,message){
   if(level==='error')errors++;else unknown++;
   if(issues.length<48||level==='error'&&!issues.some(i=>i.level==='error'))issues.push({level,code:'METAL_'+code,message});
  }
  function root(i){
   while(parent[i]!==i){parent[i]=parent[parent[i]];i=parent[i]}return i;
  }
  function union(i,j){
   let u=root(i),v=root(j);if(u===v)return;
   if(rank[u]<rank[v])[u,v]=[v,u];
   parent[v]=u;if(rank[u]===rank[v])rank[u]++;
  }
  for(const r of a){
   if(coord.some(k=>r[k]%5))issue('error','GRID',key(r)+' 偏离测试层的 5 nm 网格。');
   if(r.kind==='VIA'){
    if(r.x2-r.x1!==360||r.y2-r.y1!==360)issue('error','CUT_SIZE',r.id+' 的切口应为 360 × 360 nm。');
    cuts.set(r.i,{M5:[],M6:[]});
   }
  }
  const active=new Set();
  for(const r of a){
   for(const s of active){
    if(++comparisons>5000000)throw Error('图形局部密度超过 500 万次候选比较，未给出近似通过结果。');
    if(s.x2<r.x1){active.delete(s);continue}
    const dy=Math.min(r.y2,s.y2)-Math.max(r.y1,s.y1);
    if(dy<0)continue;
    const dx=Math.min(r.x2,s.x2)-r.x1;
    if(r.layer===s.layer){
     if(r.kind==='VIA'){issue('error','CUT_OVERLAP',r.id+' 与 '+s.id+' 的切口相交或相触。');continue}
     if(!dx&&!dy){issue('unknown','POINT',r.id+' 与 '+s.id+' 只有点接触，未合并其连接分量。');continue}
     union(s.i,r.i);rectEdges++;
    }else if(dx>0&&dy>0&&(s.kind==='VIA'||r.kind==='VIA')){
     const [v,m]=r.kind==='VIA'?[r,s]:[s,r];
     cuts.get(v.i)[m.layer].push(m.i);viaEdges++;
     union(v.i,m.i);
    }
   }
   active.add(r);
  }
  const vias=[];
  for(const [i,landings] of cuts){
   const v=shapes[i],row={id:v.id,status:'ok'};
   for(const [layer,ids] of Object.entries(landings)){
    row[layer]=ids.length;
    if(!ids.length){issue('error','VIA_OPEN',v.id+' 在 '+layer+' 没有正面积接触。');row.status='error'}
    else if(!ids.some(j=>{
     const m=shapes[j];
     return m.x1<=v.x1-80&&m.y1<=v.y1-80&&m.x2>=v.x2+80&&m.y2>=v.y2+80;
    })){
     issue('unknown','ENCLOSURE',v.id+' 在 '+layer+' 无单个矩形能确认 80 nm 包围，需复核合并后的图形。');
     if(row.status!=='error')row.status='unknown';
    }
   }
   vias.push(row);
  }
  const buckets=new Map(),nodes=new Map();
  for(const r of a){
   const k=root(r.i);
   if(!buckets.has(k))buckets.set(k,{node:'C'+(buckets.size+1),count:0,cuts:0,attributes:new Set()});
   const b=buckets.get(k);b.count++;if(r.kind==='VIA')b.cuts++;if(r.net)b.attributes.add(r.net);
   nodes.set(r.id,b.node);
  }
  const components=[...buckets.values()].map(q=>({...q,attributes:[...q.attributes].sort()}));
  return {ok:!errors&&!unknown,issues,nodes,vias,components,summary:{shapes:a.length,vias:vias.length,components:buckets.size,rectEdges,viaEdges,errors,unknown}};
 }
 function check(plan,shapes){
  if(!plan?.ok||plan.schema!=='pinplan-metal/1'||plan.units!=='nm')throw Error('请先生成有效的独立金属测试方案。');
  validate(plan.shapes);
  const raw=extract(shapes),issues=[...raw.issues],summary={...raw.summary,expected:plan.shapes.length,matched:0,extra:0,
   nets:0,connected:0,taps:0,tapped:0,breaks:plan.breaks.length,isolated:0,shorts:0};
  const byId=new Map(shapes.map(s=>[s.id,s])),expected=new Map(plan.shapes.map(s=>[s.id,s])),nodes=raw.nodes;
  function error(code,message){
   summary.errors++;
   if(issues.length<80)issues.push({code:'METAL_'+code,level:'error',message});
  }
  // Identity and exact mask fidelity are independent of electrical tests.
  // Removing one local connection on a loop may leave a single component.
  for(const r of plan.shapes){
   const q=byId.get(r.id);
   if(!q)error('MISSING',r.id+' 未回读到 '+r.net+' 的计划图形。');
   else if(signature(q)!==signature(r))error('MISMATCH',key(r)+' 的层、切口或矩形与计划不符。');
   else {summary.matched++;if(q.net&&q.net!==r.net)error('ATTRIBUTE',r.id+' 的网络属性与计划不一致。')}
  }
  for(const r of shapes)if(!expected.has(r.id)){summary.extra++;error('EXTRA','回读发现计划外图形 '+r.id+'。')}
  const netInfo=new Map(),owners=new Map();
  for(const q of plan.probes){
   if(!netInfo.has(q.net))netInfo.set(q.net,{net:q.net,segments:0,taps:0,tapped:0,matched:0,status:'ok',parts:new Set(),tapNodes:[]});
   const info=netInfo.get(q.net),nodeIds=new Set(q.ids.map(id=>nodes.get(id)).filter(Boolean));
   const exact=q.ids.every(id=>byId.has(id)&&signature(byId.get(id))===signature(expected.get(id)));
   if(nodeIds.size!==1||!exact)info.status='error';
   if(q.role==='tap'){
    info.taps++;summary.taps++;
    if(exact&&nodeIds.size===1)info.tapNodes.push([...nodeIds][0]);
   }else{
    info.segments++;if(exact&&nodeIds.size===1)info.matched++;
    for(const node of nodeIds)info.parts.add(node);
   }
   for(const node of nodeIds){
    if(!owners.has(node))owners.set(node,new Set());
    owners.get(node).add(q.net);
   }
  }
  for(const [node,netNames] of owners)if(netNames.size>1){
   for(const net of netNames)netInfo.get(net).status='error';
   summary.shorts++;error('SHORT',node+' 存在跨网金属通路，涉及 '+[...netNames].join('、')+'。');
  }
  const breaks=plan.breaks.map(b=>{
   const [x1,y1,x2,y2]=b.box;
   const overlap=shapes.find(s=>s.layer===b.layer&&s.x2>x1&&s.x1<x2&&s.y2>y1&&s.y1<y2);
   const from=netInfo.get(b.from),to=netInfo.get(b.to);
   const separated=from.parts.size===1&&to.parts.size===1&&![...from.parts].some(n=>to.parts.has(n));
   if(overlap||!separated){
    error('BRIDGE',b.before+' 的隔断'+(overlap?'被 '+overlap.id+' 侵入。':'两侧未能确认独立分量。'));
    from.status=to.status='error';
   }else summary.isolated++;
   return {...b,isolated:!overlap&&separated,overlap:overlap?.id||''};
  });
  const nets=[];
  for(const {parts,tapNodes,...q} of netInfo.values()){
   if(parts.size!==1){q.status='error';error('ISLAND',q.net+' 的轨道被分成 '+parts.size+' 个连接分量。')}
   q.tapped=tapNodes.filter(n=>parts.size===1&&parts.has(n)).length;
   if(q.tapped!==q.taps){q.status='error';error('TAP',q.net+' 有 '+(q.taps-q.tapped)+' 处测试探针未接入同一轨道。')}
   if(q.matched!==q.segments)error('COVERAGE',q.net+' 仅有 '+q.matched+' / '+q.segments+' 个局部轨道段与计划相符。');
   summary.tapped+=q.tapped;
   if(q.status==='ok')summary.connected++;
   nets.push({...q,nodes:[...parts]});
  }
  summary.nets=nets.length;
  return {ok:!summary.errors&&!summary.unknown,summary,issues,nets,breaks,components:raw.components,vias:raw.vias,
   notes:['依据 M5、VIA5、M6 实际矩形重建分量。图形编号用于和计划比对，网络属性不参与并网。','仅限独立矩形测试轨道，未包含主单元内部器件、ESD 钳位或实际 PAD 端子，不替代版图提取和工艺签核。']};
 }
 return {read,extract,check};
})();
export function readMetalTSV(text){return ppMetalGeometry.read(text)}
export function extractMetal(shapes){return ppMetalGeometry.extract(shapes)}
export function inspectSupplyMetal(plan,shapes){return ppMetalGeometry.check(plan,shapes)}
