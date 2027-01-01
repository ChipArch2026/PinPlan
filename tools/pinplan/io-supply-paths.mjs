import { reviewChipDomains } from './io-chip-review.mjs';

// A fixed, public Caravel revision. Cryptographic fingerprints tie the
// three local paths and the two sample rail strips to the original studies.
// The geometric tests below also run when building the offline page.
export async function auditSupplyPaths(layout,profiles,core,ring){
 const saved=["5ff591318f4385ac95454295bd2b327edc95b307473c6ee359c2aa391f0c53cf","35a032f8ee163db3b4854860a27913338507b8d45804614515ffca7bc06b5f3e","59956f10879657938f39b86589f0eecf1570ac86397a9b3a6e3b03bc88cffa5e","edeb53b94836772ecdf5752c15d8b5e566a3701b6ab6f8d9dee95fa35790c9a3"];
 const source=[layout,profiles,core,ring];
 for(const [i,d] of source.entries()){
  const data=new TextEncoder().encode(JSON.stringify(d));
  const hash=await globalThis.crypto.subtle.digest('SHA-256',data);
  const hex=Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('');
  if(saved[i]!==hex)throw Error('供电路径复核 · '+['整片提取','GPIO 资料','低层路径','Q 轨图形'][i]+'与受检归档不一致，请使用同版本资料。');
 }
 return reviewSupplyPaths(layout,profiles,core,ring);
}

export function reviewSupplyPaths(layout,profiles,core,ring){
 const ok=(v,msg)=>{if(!v)throw Error('供电路径复核 · '+msg)};
 const same=(a,b)=>Array.isArray(a)&&a.length===b.length&&a.every((x,i)=>x===b[i]);
 const point=(p,n)=>Array.isArray(p)&&p.length===n&&p.every(Number.isSafeInteger);
 const original=reviewChipDomains(layout,profiles),s=original.summary;
 ok(original.consistent&&original.revision==='27cbe49c90ba5362ad52c9968dd98e035c30c74f'&&
  [layout,profiles,core,ring].every(t=>t?.revision===original.revision),'版本或初始分量对照不一致。');
 ok(s.topConnected===14&&s.topTested===6490&&s.confirmed===304&&s.unprobed===76&&s.core===395&&s.coreMatched===392,'上层参考数量不符。');
 ok(core.schema==='pinplan-core-paths/1'&&core.unit==='nm'&&core.core==='caravel_core'&&
  same(core.window,[2820000,4750000,3070000,4900000])&&same(core.translation,[211500,210500])&&
  core.upper?.total===s.core&&core.upper?.matched===s.coreMatched&&
  Array.isArray(core.paths)&&core.paths.length===s.core-s.coreMatched,'低层窗口、单位或探点总数不符。');
 const toProbe=t=>[t.layer,t.x,t.y,t.component];
 const pending=layout.nets.flatMap(t=>t.integrated.coreOther.map(p=>({net:t.net,probe:toProbe(p)})));
 const ids=new Map(),layers=[71,70,70,69,69,68,68,68,69,69,70,70,71];
 const encloses=(a,b)=>a[2]<b[2]&&a[3]<b[3]&&a[4]>b[4]&&a[5]>b[5];
 const [xl,yl,xh,yh]=core.window;
 const hits=(p,r)=>p[0]===r[0]&&p[1]>xl&&p[1]<xh&&p[2]>yl&&p[2]<yh&&p[1]>r[2]&&p[1]<r[4]&&p[2]>r[3]&&p[2]<r[5];
 const paths=core.paths.map(t=>{
  const {start,anchor,external,rects,net}=t;
  ok(point(start,4)&&point(anchor,4)&&point(external,4)&&['vccd','vssd'].includes(net),'低层测点坐标无效。');
  const i=pending.findIndex(p=>p.net===net&&same(start,p.probe));
  ok(i!==-1,'新增路径的起点重复或不在原上层待核清单内。');pending.splice(i,1);
  const upper=layout.nets.find(q=>q.net===net).integrated;
  ok(upper.status==='connected'&&same(external,toProbe(upper.port))&&anchor[3]===external[3]&&
   anchor[3]!==start[3]&&upper.topName===net&&upper.components.includes(anchor[3]),'路径锚点没有对应同网外部供电分量。');
  ok(Array.isArray(rects)&&rects.length===layers.length,'低层导体或切孔数量不符。');
  for(const [j,r] of rects.entries()){
   ok(point(r,7)&&r[0]===layers[j]&&r[1]===(j%2?44:20)&&r[2]<r[4]&&r[3]<r[5]&&
    r[2]>=0&&r[3]>=0&&r[4]<=layout.die[2]&&r[5]<=layout.die[3]&&r[6]>0,'路径层次、坐标或边界序号无效。');
   const prev=ids.get(r[6]);
   ok(!prev||prev.net===net&&same(prev.r,r),'同一原始图形序号出现不同坐标或跨网复用。');
   ids.set(r[6],{net,r});
  }
  for(let j=1;j<rects.length;j+=2){
   const cut=rects[j];
   ok(cut[2]>xl&&cut[3]>yl&&cut[4]<xh&&cut[5]<yh&&encloses(rects[j-1],cut)&&encloses(rects[j+1],cut),
    '切孔未完全落在窗口和相邻两层金属之内。');
  }
  ok(hits(start,rects[0])&&hits(anchor,rects.at(-1)),'起点或已核锚点未落在实际 M4 内。');
  return {net,start:[...start],anchor:[...anchor],external:[...external],metal:7,cuts:6,
   m1:rects[6].slice(2,6),boundaries:rects.map(r=>r[6])};
 });
 ok(!pending.length,'原上层待核清单仍有遗漏。');
 const rails=checkQRailEvidence(ring,layout,profiles,ok,same,point);
 const summary={upperMatched:s.coreMatched,core:s.core,added:paths.length,combined:s.coreMatched+paths.length,
  primary:s.confirmed,extra:rails.reduce((v,r)=>v+r.contacts.length,0),rings:rails.length,
  seams:rails.reduce((v,r)=>v+r.seams,0),qExternalVerified:false};
 return {schema:'pinplan-supply-audit/1',name:layout.name,revision:original.revision,units:'nm',status:'partial',approved:false,
  summary,paths,rails,window:[...core.window],upperLayers:['M3','M4','M5'],
  limits:['上层测点按原整片分量统计，补充的三条低层路径只证明可达。','两条 Q 轨限于独立 chip_io 的 M4 金属，未核整片接入、外部供电及异网短接。',
   '未对真实器件放电、网络压降、噪声、工艺 DRC 或 LVS 作结论。']};
}

// Local master coordinates are unrotated. DEF positions are lower left
// corners of the final instance box. Edge directions are transformed too.
export function qrPoint(instance,p){
 const {x,y,width:w,height:h,orient}=instance,[u,v]=p;
 switch(orient){
  case 'N':return [x+u,y+v];
  case 'S':return [x+w-u,y+h-v];
  case 'W':return [x+w-v,y+u];
  case 'E':return [x+v,y+h-u];
  default:throw Error('供电路径复核 · 未支持的环实例朝向。');
 }
}

function checkQRailEvidence(ring,layout,profiles,ok,same,point){
 const {order,rails}=ring;
 ok(ring.schema==='pinplan-caravel-q/1'&&ring.units==='nm'&&ring.scope==='chip_io'&&ring.externalVerified===false&&
  ring.layer===71&&ring.datatype===20&&ring.labelType===16&&ring.baseLabelType===5&&ring.stripWidth===200&&
  same(ring.baseOffset,[0,10965])&&ring.base==='sky130_fd_io__top_gpiov2','Q 轨范围、层次或单位不符。');
 ok(Array.isArray(rails)&&rails.length===2&&new Set(rails.map(t=>t.terminal)).size===2&&
  point(order,811)&&new Set(order).size===811&&order.every(i=>layout.instances[i]&&layout.instances[i].role!=='constant'),'两条 Q 轨或环实例序列不完整。');
 const half=ring.stripWidth/2;
 const rectangle=v=>{
  ok(point(v,10)&&v[0]===v[2]&&v[1]===v[7]&&v[3]===v[5]&&v[4]===v[6]&&v[0]===v[8]&&v[1]===v[9]&&
   v[0]<v[4]&&v[1]<v[3],'Q 轨端部必须是有面积的原始闭合矩形。');
  return [v[0],v[1],v[4],v[3]];
 };
 const inside=(p,[l,b,r,t])=>p[0]>l&&p[0]<r&&p[1]>b&&p[1]<t;
 const masterCheck=m=>{
  const {ends,shapes}=m;
  ok(Array.isArray(ends)&&ends.length===2&&ends.every(p=>point(p,2))&&ends[0][0]===0&&
   Array.isArray(shapes)&&[1,3].includes(shapes.length)&&shapes.every(a=>Array.isArray(a)&&a.length<=18&&a.every(v=>Number.isSafeInteger(v)&&v>=0&&v<=250000)),'Q 轨主单元图形或端点不完整。');
  const y=ends[0][1],x=ends[1][0];
  if(m.master==='sky130_ef_io__corner_pad'){
   // The archived bend has two 45 degree edges and six axis edges.
   // Require nested nonintersecting outlines and both terminal overlaps.
   ok(shapes.length===3&&ends[1][1]===0&&point(shapes[1],18),'转角图形不足。');
   const [l,b,r,t]=rectangle(shapes[0]),[u,v,w,h]=rectangle(shapes[2]);
   const [a,f,,j,c,d,,,,e,g,,k,i]=shapes[1];
   ok(same(shapes[1],[a,f,a,j,c,d,0,d,0,e,g,e,k,i,k,f,a,f])&&
    f<j&&j<i&&i<d&&d<e&&c>0&&c<g&&g<a&&a<k&&a-c===d-j&&k-g===e-i&&
    d<=y-half&&e>=y+half&&a<=x-half&&k>=x+half&&
    l===0&&b<=y-half&&t>=y+half&&r>0&&v===0&&u<=x-half&&w>=x+half&&h>f,
    '转角折线或两端与 M4 金属的搭接不足。');
   return;
  }
  const boxes=shapes.map(rectangle).sort((a,b)=>a[0]-b[0]);let end=0;
  ok(x>0&&ends[1][1]===y,'直边接点应在同一水平线上。');
  for(const [l,b,r,t] of boxes){
   ok((end?l<end:l===0)&&b<=y-half&&t>=y+half,'直边主单元的 M4 公共条带中断。');
   end=Math.max(end,r);
  }
  ok(end===x,'M4 条带没有到达主单元右端。');
  return boxes;
 };
 return rails.map(rail=>{
  const {terminal,gateNet,defNet,masters,probes,inset,label,baseLabels}=rail;
  ok(['VDDIO_Q','VSSIO_Q'].includes(terminal)&&gateNet==='mprj_pads.'+terminal.toLowerCase()&&defNet==='gpio_pad/'+terminal&&
   inset===(terminal==='VDDIO_Q'?133690:139540),'附加供电端子与门级或 DEF 网络不符。');
  ok(Array.isArray(masters)&&masters.length===17&&Array.isArray(probes)&&probes.length===38&&
   new Set(probes.map(p=>p.gpio)).size===38&&new Set(probes.map(p=>p.index)).size===38,'主单元或探点重复或缺项。');
  const types=new Map();
  for(const m of masters){
   ok(!types.has(m.master),'重复主单元。');types.set(m.master,{ends:m.ends,boxes:masterCheck(m)});
  }
  const used=new Set();
  const segments=order.map(index=>{
   const t=layout.instances[index],m=types.get(t.master);
   ok(m,'M4 片段缺少对应主单元。');used.add(t.master);
   const contacts=m.ends.map(([x,y],j)=>{
    const p=qrPoint(t,[x,y]);
    const d=qrPoint(t,j===0?[x+1,y]:t.role==='corner'?[x,y+1]:[x-1,y]);
    ok(p[0]>=t.x&&p[0]<=t.x+t.width&&p[1]>=t.y&&p[1]<=t.y+t.height&&
     Math.min(p[0],p[1],layout.die[2]-p[0],layout.die[3]-p[1])===inset,'Q 轨接点与芯片边距不一致。');
    return {p,dx:d[0]-p[0],dy:d[1]-p[1]};
   });
   return {index,contacts};
  });
  const ends=new Set(),joins=[];
  for(const [i,t] of segments.entries()){
   const next=segments[(i+1)%segments.length];
   const pairs=t.contacts.flatMap((a,u)=>next.contacts.flatMap((b,v)=>same(a.p,b.p)&&a.dx===-b.dx&&a.dy===-b.dy?[{u,v,p:a.p}]:[]));
   ok(pairs.length===1,'相邻实例的 M4 接缝错位或方向不符。');
   const {u,v,p}=pairs[0];
   ends.add(t.index+'_'+u);ends.add(next.index+'_'+v);joins.push(p);
  }
  ok(ends.size===2*segments.length&&used.size===types.size&&new Set(joins.map(p=>p.join(','))).size===segments.length,'环中有重复接点或未访问的端部。');
  const ref=types.get(ring.master),onMetal=p=>ref.boxes.some(b=>inside(p,b));
  ok(ref?.boxes&&point(label,2)&&onMetal(label)&&Array.isArray(baseLabels)&&baseLabels.length===2&&
   baseLabels[0]?.[0]!==baseLabels[1]?.[0]&&baseLabels.every(p=>point(p,2)&&onMetal([p[0],p[1]+ring.baseOffset[1]])),
   '包装宏或底层标签没有落在已核金属内部。');
  const contacts=probes.map(p=>{
   const profile=profiles.rows.find(q=>q.gpio===p.gpio),t=layout.instances[p.index];
   ok(profile&&t&&t.name===profile.instance&&t.master===ring.master&&profile.cell===t.master&&
    profile.rails[terminal]===gateNet&&same(qrPoint(t,label),[p.x,p.y]),'Q 轨 GPIO 标签与位置或网络不符。');
   return {gpio:p.gpio,index:p.index,x:p.x,y:p.y};
  });
  return {terminal,gateNet,defNet,inset,seams:joins.length,masters:used.size,contacts,closed:true,externalVerified:false};
 });
}

// The standalone M4 paths do not establish attachment to package-facing
// supply metal. Validate an additional assembled, anonymous GDS extraction.
// Component numbers are local to the root and are never compared across roots.
export async function auditUpperSupply(layout,profiles,core,ring,upper){
 const base=await auditSupplyPaths(layout,profiles,core,ring);
 const payload=new TextEncoder().encode(JSON.stringify(upper));
 const hash=await globalThis.crypto.subtle.digest('SHA-256',payload);
 const hex=Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('');
 if(hex!=='5932d339908cb1faecbbd7139a654ffab6d6015b51c8370f567908025c5e006f')throw Error('整片供电复核 · 未匹配整片取点归档。');
 return reviewUpperSupply(layout,base,upper);
}
export function reviewUpperSupply(layout,base,u){
 const check=(v,m)=>{if(!v)throw Error('整片供电复核 · '+m)};
 const equal=(a,b)=>Array.isArray(a)&&a.length===b.length&&a.every((t,i)=>t===b[i]);
 check(u?.schema==='pinplan-upper-q/1'&&u.revision===base.revision&&u.revision===layout.revision&&
  u.units==='nm'&&equal(u.layers,['M3','VIA3','M4','VIA4','M5'])&&u.matchedRefs===layout.instances.length&&
  u.gdsSHA256==='5d129edf0d68aa4d67438a6638c9a63e964b6f4d390968275cd525bd90b5f0ad'&&
  u.qSHA256==='91f66c0833287d9c7dda72aae0420a9be8884a6cfa47db6310737335967323df'&&
  u.domainSHA256==='136eee20df13ea40c45dd0e84af9d482b7d6dba994b7b67a420044ecd440fb5f',
  '整片提取与参考提交、图层或资料不对应。');
 const count=layout.nets.reduce((n,t)=>n+t.integrated.tested,0);
 check(count===u.reference&&u.reference===6490&&u.additional===base.summary.extra&&u.external===layout.feeds.length,'上层取点数量不符。');
 function verify(scope,root){
  const all=root==='caravel',external=all?u.external:0;
  check(scope?.root===root&&scope.probes===count+u.additional+external&&Array.isArray(scope.observations)&&
   scope.observations.length===u.additional+external&&scope.groups&&Object.keys(scope.groups).length===16,'根单元或观测表错误。');
  const primary=new Map();
  for(const net of layout.nets){
   const ids=scope.groups[net.net];
   const expected=all?net.integrated.components:net.integrated.embeddedComponents;
   check(Array.isArray(ids)&&ids.length===expected.length&&ids.length>0,'参考主网分量数量不符。');
   for(const id of ids){
    check(Number.isSafeInteger(id)&&id>0&&!primary.has(id),'参考供电网络分量重复。');
    primary.set(id,net.net);
   }
  }
  check(primary.size===scope.components&&equal(scope.commonQ,[]),'分量总数或两条 Q 轨的分离证据错误。');
  const ext=new Map(),sample=new Map();
  for(const t of scope.observations){
   check(primary.has(t.component)&&['GDS5','GDS16'].includes(t.source),'没有对应的上层观测。');
   if(t.index===-1){
    const f=layout.feeds.find(t0=>t0.integrated.topName===t.net)?.integrated;
    check(all&&t.terminal===root&&f&&f.port.layer===t.layer&&f.port.x===t.x&&f.port.y===t.y&&
     t.net.replace(/_2$/,'')===primary.get(t.component)&&!ext.has(t.net),'外部标注错位、错网或重复。');
    ext.set(t.net,t);
   }else{
    const key=t.net+'/'+t.terminal;
    check(!sample.has(key)&&t.layer===71&&Number.isSafeInteger(t.index)&&t.index>=0,'Q 轨观测重复或图层错误。');
    sample.set(key,t);
   }
  }
  const rails=base.rails.map(rail=>{
   const name=rail.terminal,ids=scope.groups[name];
   check(Array.isArray(ids)&&ids.length===1&&primary.has(ids[0]),'同一条 Q 轨分裂或未命中。');
   const component=ids[0],linked=primary.get(component);
   check(equal(scope.qToPrimary?.[name],[linked])&&linked===(name==='VDDIO_Q'?'vddio':'vssio'),'Q 轨命中的主网与实测报告不符。');
   for(const p of rail.contacts){
    const key=name+'/'+p.gpio,t=sample.get(key);
    check(t&&t.index===p.index&&t.x===p.x&&t.y===p.y&&t.component===component,'Q 轨端子位置或分量不符。');
    sample.delete(key);
   }
   const ports=[...ext.values()].filter(t=>t.component===component).map(t=>({name:t.net,layer:t.layer,x:t.x,y:t.y}));
   check(ports.length===(all?2:0),'缺少对应的外部供电点。');
   return {terminal:name,declared:rail.gateNet,component,linked,contacts:rail.contacts.length,ports};
  });
  check(ext.size===external&&sample.size===0&&rails[0].component!==rails[1].component,'有遗漏或跨网观测。');
  return {root,points:scope.probes,components:primary.size,external:ext.size,rails};
 }
 const embedded=verify(u.embedded,'chip_io'),whole=verify(u.whole,'caravel');
 return {schema:'pinplan-upper-supply-audit/1',name:layout.name,revision:base.revision,units:'nm',status:'partial',approved:false,
  layers:[...u.layers],summary:{reference:count,extra:u.additional,external:u.external,reached:whole.rails.reduce((v,r)=>v+r.contacts,0),
   reachedPorts:whole.rails.reduce((v,r)=>v+r.ports.length,0),measured:true,electricalVerified:false},
  embedded,whole,limits:['提取按上层金属与过孔分组，未按网名合并。分量号只在本层级内可比。',
  'Q 轨分别与普通 IO 电源或地同分量。连接意图和工艺允许性需另核。',
  '未检查全芯片低层短路、器件级路径、ESD、EM/IR 或噪声性能。']};
}

// Prove strict containment of a rectangle in a simple GDS polygon. Reject
// self-crossing boundaries and edges entering the rectangle (including
// notches whose vertices lie far outside its four corners).
export function insideSupplyPolygon(poly,box){
 const validPoint=p=>Array.isArray(p)&&p.length===2&&p.every(q=>Number.isSafeInteger(q)&&Math.abs(q)<=1000000);
 if(!Array.isArray(poly)||poly.length<5||poly.length>2049||!poly.every(validPoint)||
  !Array.isArray(box)||box.length!==4||!validPoint(box.slice(0,2))||!validPoint(box.slice(2)))return false;
 const [l,b,r,t]=box,n=poly.length-1;
 if(l>=r||b>=t||poly[0][0]!==poly[n][0]||poly[0][1]!==poly[n][1]||
  new Set(poly.slice(0,n).map(p=>p.join(','))).size!==n)return false;
 const cross=(a,z,p)=>(z[0]-a[0])*(p[1]-a[1])-(z[1]-a[1])*(p[0]-a[0]);
 const collide=(a,z,p,q)=>{
  for(let k=0;k<2;k++)if(Math.max(a[k],z[k])<Math.min(p[k],q[k])||Math.max(p[k],q[k])<Math.min(a[k],z[k]))return false;
  return Math.sign(cross(a,z,p))*Math.sign(cross(a,z,q))<=0&&Math.sign(cross(p,q,a))*Math.sign(cross(p,q,z))<=0;
 };
 const corners=[[l,b],[l,t],[r,t],[r,b],[l,b]];
 let parity=false;
 for(let i=0;i<n;i++){
  const a=poly[i],z=poly[i+1],next=poly[(i+2)%n];
  if(!cross(a,z,next)&&(z[0]-a[0])*(next[0]-z[0])+(z[1]-a[1])*(next[1]-z[1])<=0)return false;
  for(let j=i+2;j<n;j++)if(!(i===0&&j===n-1)&&collide(a,z,poly[j],poly[j+1]))return false;
  for(let j=0;j<4;j++)if(collide(a,z,corners[j],corners[j+1]))return false;
  if((a[1]>b)!==(z[1]>b)&&(cross(a,z,corners[0])>0)===(z[1]>a[1]))parity=!parity;
 }
 return parity;
}

export async function auditClampBridges(layout,ring,assembled,d){
 const data=new TextEncoder().encode(JSON.stringify(d));
 const hash=await globalThis.crypto.subtle.digest('SHA-256',data);
 const hex=Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('');
 if(hex!=='3e29e89ed869f58defeed4d00ef2f863caa766a4bd5e00ddb5256aaea8e9a128')throw Error('钳位单元复核 · 未匹配同版主单元路径归档。');
 return reviewClampBridges(layout,ring,assembled,d);
}
export function reviewClampBridges(layout,ring,assembled,d){
 const ok=(v,m)=>{if(!v)throw Error('钳位单元复核 · '+m)};
 const same=(a,b)=>Array.isArray(a)&&a.length===b.length&&a.every((x,i)=>x===b[i]);
 const contains=([x,y,u,v],[a,b])=>x<a&&a<u&&y<b&&b<v;
 const overlap=([x,y,u,v],[a,b,c,h])=>Math.max(x,a)<Math.min(u,c)&&Math.max(y,b)<Math.min(v,h);
 ok(d?.schema==='pinplan-rail-bridges/1'&&d.revision===assembled.revision&&d.revision===layout.revision&&d.units==='nm'&&
  d.frame==='macro-local'&&d.externalVerified===false&&d.openPdks==='12df12e2e74145e31c5a13de02f9a1e176b56e67'&&
  d.wrapperSHA256==='a00588d85381a508c976b519bd626079439d74c57534f5e42e10a8f33fe98985'&&
  d.gdsSHA256==='5d129edf0d68aa4d67438a6638c9a63e964b6f4d390968275cd525bd90b5f0ad'&&
  Array.isArray(d.paths)&&d.paths.length===8,'来源、单位或路径数量错误。');
 const used=new Set();
 const paths=d.paths.map(p=>{
  const id=p.index+'-'+p.side,r=layout.instances[p.index],vdd=p.primary==='vddio';
  const u=p.primary.toUpperCase(),side=p.side==='right',type=vdd?'VDDIO_Q':'VSSIO_Q';
  ok(!used.has(id)&&[178,246,586,722].includes(p.index)&&['left','right'].includes(p.side)&&
   r.name===p.instance&&r.master===p.master&&r.master==='sky130_ef_io__'+p.primary+'_hvc_clamped_pad'&&
   ['vddio','vssio'].includes(p.primary)&&r.orient===p.orient&&p.rotation===({N:0,S:180,W:90})[r.orient]&&
   same(p.origin,qrPoint(r,[0,0])),'实例、局部朝向或左右端重复。');used.add(id);
  const a=assembled.whole.rails.find(q=>q.terminal===p.terminal),rail=ring.rails.find(q=>q.terminal===p.terminal);
  ok(p.terminal===type&&a&&a.linked===p.primary&&a.declared===p.gate?.quiet&&p.gate.primary===p.primary&&
   p.assignmentLine===(vdd?842:888),'包装宏声明、门级或整片分量不一致。');
  const label=rail.masters.find(m=>m.master===p.master);
  ok(same(p.qPoint,[side?74365:635,label.ends[0][1]])&&same(p.mainPoint,[p.qPoint[0],vdd?80482:26125])&&
   same(p.tapPoint,[side?62340:12445,-1057]),'主轨、Q 轨或 M3 原始测点不符。');
  for(const name of ['qPoint','mainPoint','tapPoint'])ok(same(p.chip?.[name],qrPoint(r,p[name])),'测点在整片坐标中的位置错误。');
  ok(Array.isArray(p.shapes)&&p.shapes.length===7,'没有完整的七图形通路。');
  const layers=[71,71,70,70,70,71,71];
  const boxes=p.shapes.map((v,i)=>{
   const q=v.box;
   ok(v.layer===layers[i]&&v.datatype===([2,4].includes(i)?44:20)&&v.derived===(i===3)&&
    Number.isSafeInteger(v.ordinal)&&v.ordinal>0&&typeof v.cell==='string'&&v.cell.length>0&&
    Array.isArray(q)&&q.length===4&&q.every(n=>Number.isSafeInteger(n)&&Math.abs(n)<1000000)&&q[0]<q[2]&&q[1]<q[3],
    '图形、层或原始序号错误。');
   return q;
  });
  ok(contains(boxes[0],p.qPoint)&&contains(boxes[6],p.mainPoint)&&contains(boxes[3],p.tapPoint)&&
   overlap(boxes[0],boxes[1])&&overlap(boxes[5],boxes[6])&&!overlap(boxes[1],boxes[5]),'M4 接片或 M3 测点不对应。');
  for(const i of [2,4]){
   const cut=boxes[i];
   ok(cut[2]-cut[0]===200&&cut[3]-cut[1]===200&&[i-1,i+1].every(j=>contains(boxes[j],cut)&&contains(boxes[j],cut.slice(2))),
    'VIA3 尺寸或上下金属覆盖不符。');
  }
  ok(insideSupplyPolygon(p.shapes[3].polygon,boxes[3]),'M3 见证矩形越出原始多边形或边界无效。');
  const tap=layout.nets.find(t=>t.net===p.primary).probes.find(z=>z[0]===p.index&&z[1]===u&&z[2]===70);
  const ref=tap&&same(p.chip.tapPoint,tap.slice(3,5));
  return {index:p.index,instance:p.instance,side:p.side,terminal:p.terminal,primary:p.primary,
   declared:p.gate.quiet,assignmentLine:p.assignmentLine,rotation:p.rotation,referenceProbe:!!ref,
   qPoint:[...p.chip.qPoint],mainPoint:[...p.chip.mainPoint],tapPoint:[...p.chip.tapPoint],
   cuts:[boxes[2].slice(),boxes[4].slice()],m3:boxes[3].slice(),m3Vertices:p.shapes[3].polygon.length-1};
 });
 const matched=paths.filter(t=>t.referenceProbe);
 ok(matched.length===4&&new Set(matched.map(q=>q.index)).size===4,'实际主网探点未在四个独立实例中命中。');
 return {schema:'pinplan-clamp-audit/1',revision:d.revision,openPdks:d.openPdks,units:'nm',frame:'chip points, macro-local boxes',
  status:'partial',approved:false,paths,summary:{instances:4,paths:paths.length,matched:matched.length,cuts:2*paths.length},
  limits:['包装宏赋值、门级连接和所列 M3–M4 路径相符。单条局部证据不用于推断全部支路。','未评估真实放电、噪声、寄生、电流承载或工艺合格性。']};
}


