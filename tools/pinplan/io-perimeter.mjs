// Geometric preview only. Work in integer nm relative to the die lower
// left. Centres in the public, die-centred frame can fall on half a DBU.
// Existing PADs are obstacles, never candidates for a move or a resize.
export function fillPerimeter(project,padRows,kit){
 const issues=[],rows=[],gaps=[],summary={pads:0,corners:0,fillers:0,residual:null};
 const done=()=>({ok:issues.length===0,issues,rows,gaps,summary});
 function report(code,message,level='error'){
  if(issues.length<256)issues.push({level,code:'PERIM_'+code,message});
  else if(issues.length===256)issues.push({level:'error',code:'PERIM_LIMIT',message:'只显示前 256 个问题。'});
 }
 const limit=4096,missing=v=>v==null||v==='',record=t=>t&&typeof t==='object'&&!Array.isArray(t);
 const safe=v=>typeof v==='string'&&/^[A-Za-z0-9_$][A-Za-z0-9_.$-]{0,127}$/.test(v);
 const swapped=o=>['R90','R270','MXR90','MYR90'].includes(o);
 const vertical=s=>s==='W'||s==='E',orientations=['R0','R90','R180','R270','MX','MY','MXR90','MYR90'];
 const sides={W:'west',S:'south',E:'east',N:'north'},corners=['SW','SE','NE','NW'];
 const shapes=new Map(),claimed=new Set(),cornerMap=new Map(),fillers=[],bands=new Map(Object.keys(sides).map(s=>[s,[]]));
 const a=project?.asic;
 function scalar(v,label,mode='size'){
  if(missing(v)){report('INPUT','缺少'+label+'。','unknown');return null}
  if(!Number.isFinite(v)||Math.abs(v)>1e7||mode==='size'&&v<=0||mode==='edge'&&v<0){
   report('VALUE',label+' 的数值或范围无效。');return null;
  }
  const scale=mode==='center'?2000:1000,n=Math.round(v*scale);
  if(n/scale!==v){report('GRID',label+' 无法用 1 nm 外框网格精确表示。');return null}
  return n;
 }
 function fields(t,allowed,label){
  if(!record(t)||Object.keys(t).some(k=>!allowed.includes(k))){
   report('FIELD',label+' 必须为规定字段的对象。');return false;
  }
  return true;
 }
 function identity(t,label){
  for(const field of ['lib','master'])if(!safe(t[field])){
   report('NAME',label+' 的 '+field+' 缺少有效原生标识。',missing(t[field])?'unknown':'error');return false;
  }
  return true;
 }
 function orientation(v,label){
  if(orientations.includes(v))return true;
  report('ORIENT',label+' 的朝向缺失或不受支持。',missing(v)?'unknown':'error');return false;
 }
 // Undo each declared transform to compare dimensions of a reused master.
 function shape(t,orient,width,height){
  const key=t.lib+'/'+t.master,[w,h]=swapped(orient)?[height,width]:[width,height],old=shapes.get(key);
  if(old&&(old.w!==w||old.h!==h))report('MASTER',key+' 跨实例的外框尺寸或朝向不一致。');
  else shapes.set(key,{w,h});
 }
 if(!Array.isArray(padRows)||!padRows.length){
  report('PADS','缺少已定位的 PAD 行。',padRows!=null&&!Array.isArray(padRows)?'error':'unknown');return done();
 }
 if(padRows.length>limit){report('LIMIT','PAD 表超过 4096 行。');return done()}
 for(const r of padRows)if(record(r))rows.push({...r,role:'pad'});
 summary.pads=rows.length;
 if(rows.length!==padRows.length)report('PAD','PAD 表含非对象行。');
 if(rows.length+4>limit)report('LIMIT','PAD 和四角合计超过 4096 个实例。');
 if(!kit){report('KIT','缺少四角和填充单元资料。','unknown');return done()}
 if(!fields(kit,['edge','depth','corners','fillers'],'边带资料'))return done();
 const w=scalar(a?.dieWidth,'裸片宽度'),h=scalar(a?.dieHeight,'裸片高度');
 const edge=scalar(kit.edge,'外边距','edge'),depth=scalar(kit.depth,'边带深度');
 if([w,h,edge,depth].includes(null))return done();
 const inner=edge+depth;
 if(Math.min(w,h)<=2*inner)report('DIE','扣除两侧外边距和角单元后，裸片内部没有有效空间。');
 if(!Array.isArray(kit.corners))report('CORNERS','请提供四个角的主单元及朝向。',kit.corners==null?'unknown':'error');
 else if(kit.corners.length>4)report('LIMIT','角单元表最多包含四个角。');
 else{
  for(const t of kit.corners){
   if(!fields(t,['corner','lib','master','orient'],'角单元'))continue;
   if(!corners.includes(t.corner)){report('CORNER','角名只能为 SW、SE、NE、NW。');continue}
   if(cornerMap.has(t.corner)){report('DUPLICATE',t.corner+' 角重复。');continue}
   cornerMap.set(t.corner,t);
   if(identity(t,t.corner+' 角')&&orientation(t.orient,t.corner+' 角'))shape(t,t.orient,depth,depth);
  }
  for(const k of corners)if(!cornerMap.has(k))report('CORNER','缺少 '+k+' 角。','unknown');
 }
 const fillerNames=new Set();
 if(!Array.isArray(kit.fillers))report('FILLERS','请提供填充单元宽度和四边朝向。',kit.fillers==null?'unknown':'error');
 else if(kit.fillers.length>128)report('LIMIT','填充单元表超过 128 行。');
 else for(const [i,t] of kit.fillers.entries()){
  const label='填充单元第 '+(i+1)+' 行';
  if(!fields(t,['lib','master','width',...Object.values(sides)],label)||!identity(t,label))continue;
  const key=t.lib+'/'+t.master;
  if(fillerNames.has(key)){report('DUPLICATE',key+' 填充单元重复。');continue}
  fillerNames.add(key);
  const size=scalar(t.width,key+' 的宽度'),axes=new Set();
  for(const [side,k] of Object.entries(sides)){
   if(!orientation(t[k],key+' '+side+' 边'))continue;
   axes.add(vertical(side)===swapped(t[k]));
  }
  if(axes.size>1)report('ORIENT',key+' 四边朝向的宽深轴不一致。');
  if(size!==null){shape(t,t.south,size,depth);fillers.push({t,size})}
 }
 const source=new Map();
 if(Array.isArray(a?.pads)){
  if(a.pads.length>limit)report('LIMIT','工程 PAD 表超过 4096 行。');
  else for(const t of a.pads){
   if(!record(t)||!safe(t.pad)||source.has(t.pad)){report('PAD','工程 PAD 标识无效或重复。');continue}
   source.set(t.pad,t);
  }
 }
 for(const r of rows){
  const id=r.pad;
  if(!safe(id)){report('NAME','PAD 实例名缺失或不符合原生标识要求。');continue}
  if(claimed.has(id)){report('DUPLICATE',id+' 实例名重复。');continue}
  claimed.add(id);
  const old=source.get(id);
  if(source.size&&(!old||['cell','side','x','y'].some(k=>old[k]!=null&&old[k]!==r[k])))
   report('PAD_CHANGED',id+' 与工程中的 PAD 位置、边位或单元不一致。');
  if(!identity(r,id)||!orientation(r.orient,id))continue;
  if(r.view!=='layout'||!bands.has(r.side)){report('PAD',id+' 的视图或边位无效。');continue}
  const x=scalar(r.x,id+' 中心 X','center'),y=scalar(r.y,id+' 中心 Y','center');
  const dx=scalar(r.width,id+' 宽度'),dy=scalar(r.height,id+' 高度');
  if([x,y,dx,dy].includes(null))continue;
  shape(r,r.orient,dx,dy);
  const left=(x+w-dx)/2,bottom=(y+h-dy)/2;
  if(!Number.isInteger(left)||!Number.isInteger(bottom)){report('GRID',id+' 外框不在 1 nm 网格上。');continue}
  if(left<0||left+dx>w||bottom<0||bottom+dy>h){report('BOUNDARY',id+' 外框超出裸片。');continue}
  const s=r.side,v=vertical(s),normal=v?left:bottom,start=v?bottom:left,end=start+(v?dy:dx);
  const expected=s==='W'||s==='S'?edge:(v?w:h)-inner;
  if((v?dx:dy)!==depth||normal!==expected){report('BAND',id+' 外框没有对齐 '+s+' 边的外边距和深度。');continue}
  if(start<inner||end>(v?h:w)-inner){report('CORNER_OVERLAP',id+' 侵入角单元或边带外区域。');continue}
  bands.get(s).push({start,end,id});
 }
 for(const id of source.keys())if(!claimed.has(id))report('PAD_MISSING',id+' 没有对应的原生放置行。','unknown');
 if(issues.length)return done();
 const intervals=[];
 for(const [side,band] of bands){
  const span=vertical(side)?h:w;
  let cursor=inner,previous='';
  function gap(end){
   if(end<=cursor)return;
   const size=end-cursor;
   const row={side,start:(2*cursor-span)/2000,end:(2*end-span)/2000,length:size/1000,count:0,residual:size/1000};
   gaps.push(row);intervals.push({side,start:cursor,size,row});
  }
  for(const r of band.sort((a,b)=>a.start-b.start||a.end-b.end)){
   if(r.start<cursor)report('OVERLAP',previous+' 与 '+r.id+' 在 '+side+' 边重叠。');
   gap(r.start);
   if(r.end>cursor){cursor=r.end;previous=r.id}
  }
  gap(span-inner);
 }
 if(issues.length)return done();
 function instance(base,t,side,orient,left,bottom,dx,dy,role){
  let pad=base,i=1;
  while(claimed.has(pad))pad=base+'_'+i++;
  claimed.add(pad);
  rows.push({pad,cell:t.master,side,lib:t.lib,master:t.master,view:'layout',orient,
   x:(2*left+dx-w)/2000,y:(2*bottom+dy-h)/2000,width:dx/1000,height:dy/1000,role});
 }
 for(const corner of corners){
  const t=cornerMap.get(corner);
  instance('PP_CORNER_'+corner,t,corner,t.orient,corner.endsWith('W')?edge:w-inner,corner.startsWith('S')?edge:h-inner,depth,depth,'corner');
  summary.corners++;
 }
 const total=intervals.reduce((sum,g)=>sum+g.size,0);
 summary.residual=total/1000;
 if(!total)return done();
 if(!fillers.length){report('FILLERS','存在未填满的边带，请提供填充单元。','unknown');return done()}
 const pick=ppSolveRingIntervals(intervals,fillers,limit-rows.length,report);
 if(!pick)return done();
 const ordinals={W:0,S:0,E:0,N:0};
 let residual=0;
 for(const g of intervals){
  const {side,row,size,filled}=g,v=vertical(side);
  const normal=side==='W'||side==='S'?edge:(v?w:h)-inner;
  let pos=g.start,remaining=filled;
  while(remaining>0){
   const f=pick(remaining),len=f.size;
   instance('PP_FILL_'+side+'_'+(++ordinals[side]),f.t,side,f.t[sides[side]],
    v?normal:pos,v?pos:normal,v?depth:len,v?len:depth,'filler');
   pos+=len;remaining-=len;summary.fillers++;row.count++;
  }
  residual+=size-filled;row.residual=(size-filled)/1000;
  if(row.residual)report('RESIDUAL',side+' 边 '+row.start+' 至 '+row.end+' µm 的间隙剩余 '+row.residual+' µm，无法精确填满。');
 }
 summary.residual=residual/1000;
 return done();
}
// A width-only benchmark can share the exact integer solver without
// pretending that two process libraries have the same placement rules.
function ppSolveRingIntervals(intervals,fillers,cap,report){
 // Divide by the common width unit before solving the unbounded coin
 // problem. For every attainable length, minimize instance count. For a
 // non-attainable gap use the longest attainable prefix, strictly for
 // inspection. Process sorted queries in one sweep, without per-gap scans.
 const largest=Math.max(...intervals.map(g=>g.size));
 const kinds=fillers.filter(f=>f.size<=largest).sort((a,b)=>b.size-a.size);
 const gcd=(a,b)=>{while(b){const r=a%b;a=b;b=r}return a};
 const unit=kinds.reduce((s,f)=>gcd(s,f.size),0)||1;
 const max=Math.floor(largest/unit);
 const simple=kinds.length<=1||intervals.every(g=>g.size%kinds[0].size===0);
 if(kinds.length&&intervals.reduce((s,g)=>s+Math.floor(g.size/kinds[0].size),0)>cap){
  report('LIMIT','仅按最宽填充单元估算，总实例数已超过 4096。');return null;
 }
 if(!simple&&(max>2000000||max*kinds.length>30000000)){
  report('LIMIT','精确组合超过 200 万个长度状态或 3000 万次候选比较，未近似填充。','unknown');return null;
 }
 let choice;
 if(simple){
  const size=kinds[0]?.size;
  for(const g of intervals){
   g.count=size?Math.floor(g.size/size):0;
   g.filled=size?g.count*size:0;
  }
 }else{
  const count=new Uint32Array(max+1).fill(0x7fffffff),steps=kinds.map(f=>f.size/unit);
  count[0]=0;choice=new Uint8Array(max+1);
  let progress=0,last=0;
  for(const g of [...intervals].sort((a,b)=>a.size-b.size)){
   const target=Math.floor(g.size/unit);
   while(progress<target){
    const n=++progress,bestCase=Math.ceil(n/steps[0]);
    for(let i=0;i<steps.length;i++){
     if(steps[i]>n)continue;
     const c=count[n-steps[i]]+1;
     if(c<count[n]){
      count[n]=c;choice[n]=i;last=n;
      if(c===bestCase)break;
     }
    }
   }
   g.count=count[last];g.filled=last*unit;
  }
 }
 if(intervals.reduce((s,g)=>s+g.count,0)>cap){report('LIMIT','精确组合后总实例数超过 4096。');return null}
 return remaining=>kinds[simple?0:choice[remaining/unit]];
}

export function compareRingGaps(raw){
 const token=s=>typeof s==='string'&&s.trim()===s&&s.length>0&&s.length<=256&&!/[\p{C}\u2028\u2029]/u.test(s);
 const nm=v=>{
  if(!Number.isFinite(v)||v<0||v>1e7||Math.round(v*1000)/1000!==v)throw Error('边段长度须位于 1 nm 网格。');
  return Math.round(v*1000);
 };
 if(!token(raw?.name)||!Array.isArray(raw?.gaps)||!raw.gaps.length||raw.gaps.length>4096||
   !Array.isArray(raw.widths)||!raw.widths.length||raw.widths.length>128)throw Error('请提供名称、1 至 4096 段间隙及 1 至 128 种可用宽度。');
 const fillers=raw.widths.map(v=>({size:nm(v)}));
 if(fillers.some(t=>!t.size)||new Set(raw.widths).size!==fillers.length)throw Error('可用宽度应为正数且不能重复。');
 const unique=new Set(),fixedNames=new Set(),pieces=[];
 let total=0,original=0;
 const intervals=raw.gaps.map(g=>{
  if(!['W','S','E','N'].includes(g?.side)||!token(g.from)||!token(g.to)||g.from===g.to||!Array.isArray(g.original))
   throw Error('每段须提供边、不同的起止实例与已有填充序列。');
  const key=JSON.stringify([g.side,g.from,g.to]);
  if(unique.has(key))throw Error('存在重复间隙。');unique.add(key);
  original+=g.original.length;
  if(original>4096||g.original.some(v=>!raw.widths.includes(v)))throw Error('已有填充超过 4096 个或使用未声明的宽度。');
  const size=nm(g.width);
  if(g.original.reduce((sum,v)=>sum+nm(v),0)!==size)throw Error(g.from+' 的原始填充宽度与间隙长度不相符。');
  total+=size;
  const locks=g.locks===undefined?[]:g.locks;
  if(!Array.isArray(locks)||locks.length>g.original.length)throw Error('锁定项数量无效。');
  const indices=new Set();
  for(const entry of locks){
   if(!token(entry?.instance)||fixedNames.has(entry.instance)||!Number.isInteger(entry.index)||entry.index<0||
      entry.index>=g.original.length||indices.has(entry.index))throw Error('锁定填充单元必须提供唯一实例名及有效的原始序号。');
   indices.add(entry.index);fixedNames.add(entry.instance);
  }
  const split=[];
  if(locks.length){
   // Cut at the two faces of every fixed filler. Each open interval has
   // its own length budget, even if replacing all parts together is cheaper.
   let start=0;
   for(const i of [...indices].sort((a,b)=>a-b).concat(g.original.length)){
    const seq=g.original.slice(start,i);
    const part={size:seq.reduce((v,n)=>v+nm(n),0),seq,fixed:g.original[i]};
    pieces.push(part);split.push(part);start=i+1;
   }
  }
  return {size,g,split,locks};
 });
 const pick=ppSolveRingIntervals(intervals,fillers,4096,(_,msg)=>{throw Error(msg)});
 const constrained=pieces.length?ppSolveRingIntervals(pieces,fillers,4096,(_,msg)=>{throw Error(msg)}):null;
 let candidate=0,changed=0,retained=0,retainedChanged=0;
 const rows=intervals.map(t=>{
  const {g}=t,shorter=t.count<g.original.length;
  if(t.filled!==t.size)throw Error('原序列可覆盖的间隙未填满，拒绝给出结果。');
  const proposed=[];
  if(shorter){
   changed++;
   for(let left=t.size;left>0;){const n=pick(left).size;proposed.push(n/1000);left-=n}
  }else proposed.push(...g.original);
  candidate+=proposed.length;
  const protectedPlan=[];
  for(const part of t.split){
   if(part.filled!==part.size)throw Error('保护段存在未填长度。');
   if(part.count===part.seq.length)protectedPlan.push(...part.seq);
   else for(let left=part.size;left>0;){const n=constrained(left).size;protectedPlan.push(n/1000);left-=n}
   if(part.fixed!==undefined)protectedPlan.push(part.fixed);
  }
  if(!t.locks.length)protectedPlan.push(...proposed);
  retained+=protectedPlan.length;
  if(protectedPlan.length<g.original.length)retainedChanged++;
  return {side:g.side,from:g.from,to:g.to,width:g.width,original:g.original.slice(),proposed,saved:g.original.length-proposed.length,
   locks:t.locks.map(({index,instance})=>({index,instance})),protectedPlan,protectedSaved:g.original.length-protectedPlan.length};
 });
 return {name:raw.name,units:'µm',intervals:rows.length,nonempty:rows.filter(r=>r.width>0).length,
  total:total/1000,original,candidate,changed,locked:fixedNames.size,retained,retainedChanged,rows,
  limits:'仅在已提取的沿边间隙内按原宽度集合最小化件数。未验证替换后的电气等价、分区、朝向、DRC 或金属连通，不生成或写回版图。'};
}
