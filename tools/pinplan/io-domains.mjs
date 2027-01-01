// Track order follows the native perimeter. A region owns its first cell
// and stops just before the next region. The isolation gap is taken from
// that first cell, never across a neighbouring cell or the end of the die.
export function supplyTracks(p,rows,spec){
 const seq=['W','SW','S','SE','E','NE','N','NW'];
 const along=r=>r.side==='W'?-r.y:r.side==='S'?r.x:r.side==='E'?r.y:r.side==='N'?-r.x:0;
 const order=[...rows].sort((a,b)=>seq.indexOf(a.side)-seq.indexOf(b.side)||along(a)-along(b));
 const positions=new Map(order.map((r,i)=>[r.pad,i])),nets=new Map((p.policy?.rails||[]).map(r=>[r.net,r]));
 const tracks=[],regions=[],cuts=[],seen=new Set(),trackIds=new Set(),issues=[];
 const issue=(code,message)=>{if(issues.length<64)issues.push({level:'error',code:'DOMAIN_'+code,message})};
 const obj=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).every(k=>keys.includes(k));
 const text=t=>typeof t==='string'&&/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(t);
 const nm=v=>Number.isFinite(v)&&Math.abs(v)<=10000&&Math.round(v*1000)/1000===v?Math.round(v*1000):NaN;
 const result=()=>({ok:!issues.length,issues,tracks,regions,cuts,order,
  summary:{tracks:tracks.length,nets:regions.length,arcs:regions.filter(r=>!r.loop).length,loops:regions.filter(r=>r.loop).length,cuts:cuts.length,segments:tracks.length*order.length}});
 if(!obj(spec,['schema','tracks'])||spec.schema!=='pinplan-domains/1'||!Array.isArray(spec.tracks)||
    !spec.tracks.length||spec.tracks.length>32||spec.tracks.length*rows.length>65536){
  issue('FORMAT','分区表应使用 pinplan-domains/1，包含 1 至 32 条轨道，合计不超过 65536 个实例段。');return result();
 }
 if(!order.length||positions.size!==order.length||order.some(r=>!seq.includes(r.side)||!r.pad)||
    !nets.size||nets.size!==p.policy.rails.length){
  issue('BASE','请先核对环实例与供电网络声明，不能有空项或重名。');return result();
 }
 const depth=Math.min(...order.map(r=>nm(r.side==='E'||r.side==='W'?r.width:r.height)));
 for(const t of spec.tracks){
  if(!obj(t,['id','width','offset','gap','regions'])||!text(t.id)||trackIds.has(t.id)||!Array.isArray(t.regions)||
    !t.regions.length||t.regions.length>Math.min(order.length,4096)){
   issue('TRACK','轨道标识须唯一，且须明确列出所有连续供电区。');continue;
  }
  trackIds.add(t.id);
  const width=nm(t.width),offset=nm(t.offset),gap=nm(t.gap),loop=t.regions.length===1;
  if(![width,offset,gap,depth].every(Number.isFinite)||width<=0||width%2||offset<=width/2||offset+width/2>=depth||
     (loop?gap!==0:gap<=0)){
   issue('SIZE',t.id+' 请核对轨道宽度、外缘至中心偏距与隔断长度。宽度须为偶数 nm，整圈间隙为零，分区间隙为正。');continue;
  }
  for(const other of tracks)if(2*Math.abs(other.offset-offset)<=other.width+width)
   issue('SPACE',t.id+' 与 '+other.id+' 同层轨道相交或相触。');
  const list=[],starts=new Set();
  for(const a of t.regions){
   if(!obj(a,['start','net'])||!positions.has(a.start)||starts.has(a.start)||!nets.has(a.net)||seen.has(a.net)){
    issue('REGION',t.id+' 区域须指定有效且唯一的起始实例和网络，每个网络仅允许一段或一整圈。');continue;
   }
   starts.add(a.start);seen.add(a.net);
   list.push({track:t.id,net:a.net,start:a.start,index:positions.get(a.start),kind:nets.get(a.net).kind,loop});
  }
  if(list.length!==t.regions.length)continue;
  list.sort((a,b)=>a.index-b.index);
  if(list.some(r=>r.kind!==list[0].kind))issue('KIND',t.id+' 不能在同一轨道混排电源与回流网。');
  for(const [j,r] of list.entries()){
   const next=list[(j+1)%list.length],prev=list[(j+list.length-1)%list.length];
   const count=(next.index-r.index+order.length)%order.length||order.length;
   r.pads=Array.from({length:count},(_,i)=>order[(r.index+i)%order.length].pad);
   r.end=r.pads.at(-1);r.nextNet=next.net;r.next=next.start;r.count=count;
   if(!loop){
    const row=order[r.index],length=row.side.length===2?depth-offset-width/2:nm(row.side==='W'||row.side==='E'?row.height:row.width);
    if(!(length>gap))issue('GAP',t.id+' 的 '+r.start+' 不足以容纳 '+t.gap+' µm 隔断。');
    cuts.push({track:t.id,from:prev.net,to:r.net,after:order[(r.index+order.length-1)%order.length].pad,before:r.start,gap:t.gap});
   }
   regions.push(r);
  }
  tracks.push({id:t.id,width,offset,gap,regions:list});
 }
 for(const net of nets.keys())if(!seen.has(net))issue('OMITTED','分区表没有覆盖 '+net+'，不能默认补成整圈。');
 const owners=new Map(regions.map(r=>[r.net,new Set(r.pads)]));
 const padByPin=new Map(p.pins.map(q=>[q.pin,q.pad])),portPad=new Map(p.ports.map(q=>[q.name,padByPin.get(q.pin)]));
 function check(net,name){
  const pad=portPad.get(name);
  if(owners.has(net)&&!owners.get(net).has(pad))issue('OUTSIDE',name+' 位于 '+(pad||'未定位实例')+'，不在 '+net+' 的供电区。');
 }
 for(const net of nets.values())for(const name of net.ports)check(net.net,name);
 for(const q of p.policy?.paths||[]){check(q.supply,q.port);check(q.ground,q.port)}
 return result();
}

// This route is an explicit test overlay. It touches labelled test probes
// only. It never asserts a connection to a PDK device or an ESD clamp.
export function routeSupplyTracks(project,topology){
 const shapes=[],probes=[],breaks=[],issues=[],byPad=new Map(topology.order.map(q=>[q.pad,q]));
 const accepted=new Set(),fail=(code,message)=>{if(issues.length<40)issues.push({level:'error',code:'METAL_'+code,message})};
 const done=()=>({schema:'pinplan-metal/1',design:project.name,units:'nm',synthetic:true,ok:!issues.length,
  issues,shapes,probes,breaks,summary:{shapes:shapes.length,vias:shapes.filter(s=>s.kind==='VIA').length,
   probes:probes.length,tracks:topology.summary.tracks,breaks:breaks.length}});
 if(!topology.ok){issues.push(...topology.issues);return done()}
 if(topology.summary.segments+topology.summary.tracks*4>16384){fail('SIZE','分区超过独立原生测试的 16384 个矩形上限。');return done()}
 const box=r=>[r.x-r.width/2,r.y-r.height/2,r.x+r.width/2,r.y+r.height/2].map(n=>Math.round(n*1000));
 const pins=new Map(project.pins.map(q=>[q.pin,q.pad])),members=new Map();
 const port=new Map(project.ports.map(q=>[q.name,pins.get(q.pin)]));
 for(const rail of project.policy.rails)for(const name of rail.ports)members.set(port.get(name),{name,net:rail.net});
 const key=r=>r.id;
 function add(net,layer,coords){
  const [x1,y1,x2,y2]=coords,id='M'+String(shapes.length+1).padStart(5,'0');
  if(x2<=x1||y2<=y1||coords.some(v=>!Number.isSafeInteger(v)||v%5||Math.abs(v)>10000000))
   fail('GRID',net+' 的 '+id+' 不满足 5 nm 网格、正面积或坐标范围。');
  const s={kind:layer==='VIA5'?'VIA':'RECT',id,layer,net,x1,y1,x2,y2};
  shapes.push(s);return s;
 }
 for(const t of topology.tracks){
  const h=t.width/2,d=t.offset;
  if(t.width<520){fail('WIDTH',t.id+' 的示例轨道宽度至少为 0.52 µm。');continue}
  if(t.width%10||t.offset%5||t.gap%5){fail('GRID',t.id+' 的线宽一半、偏距和隔断须落在 5 nm 网格。');continue}
  for(const region of t.regions){
   const {net}=region;
   if(!/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(net)){fail('NAME','测试金属网名只接受字母、数字和下划线，不能以数字开始。');continue}
   for(const pad of region.pads){
    const r=byPad.get(pad),[l,b,u,v]=box(r),cut=pad===region.start?t.gap:0;
    const west=l+d,east=u-d,south=b+d,north=v-d,x=Math.round(r.x*1000),y=Math.round(r.y*1000);
    const drawing={
     W:[[west-h,b,west+h,v-cut]],S:[[l+cut,south-h,u,south+h]],
     E:[[east-h,b+cut,east+h,v]],N:[[l,north-h,u-cut,north+h]],
     SW:[[west-h,south-h,west+h,v-cut],[west-h,south-h,u,south+h]],
     SE:[[l+cut,south-h,east+h,south+h],[east-h,south-h,east+h,v]],
     NE:[[east-h,b+cut,east+h,north+h],[l,north-h,east+h,north+h]],
     NW:[[west-h,north-h,u-cut,north+h],[west-h,b,west+h,north+h]]
    }[r.side];
    const rects=drawing.map(c=>add(net,'M5',c));
    probes.push({net,track:t.id,pad,role:'rail',ids:rects.map(key)});
    if(cut){
     const boundary={W:[west-h,v-cut,west+h,v],S:[l,south-h,l+cut,south+h],E:[east-h,b,east+h,b+cut],N:[u-cut,north-h,u,north+h],
      SW:[west-h,v-cut,west+h,v],SE:[l,south-h,l+cut,south+h],NE:[east-h,b,east+h,b+cut],NW:[u-cut,north-h,u,north+h]}[r.side];
     const q=topology.cuts.find(c=>c.track===t.id&&c.before===pad);
     breaks.push({...q,layer:'M5',box:boundary});
    }
    const contact=members.get(pad);
    if(!contact||contact.net!==net)continue;
    const [cx,cy]={W:[west,y],E:[east,y],S:[x,south],N:[x,north]}[r.side]||[];
    const safe=rects.some(a=>cx-260>=a.x1&&cx+260<=a.x2&&cy-260>=a.y1&&cy+260<=a.y2);
    if(!safe){fail('VIA',pad+' 缺少满足示例切口和包围的轨道，不能自动跨过隔断。');continue}
    const branch=add(net,'M6',[Math.min(cx,x)-h,Math.min(cy,y)-h,Math.max(cx,x)+h,Math.max(cy,y)+h]);
    const via=add(net,'VIA5',[cx-180,cy-180,cx+180,cy+180]);
    probes.push({net,track:t.id,pad,port:contact.name,role:'tap',ids:[branch.id,via.id]});
    accepted.add(contact.name);
   }
  }
 }
 if(!issues.length&&accepted.size!==[...project.policy.rails].reduce((n,r)=>n+r.ports.length,0))fail('TAP','供电或地端子未全部接至测试探针。');
 if(shapes.length>16384)fail('SIZE','独立试验超过 16384 个矩形。');
 return done();
}
