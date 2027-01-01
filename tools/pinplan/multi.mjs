import { createWindowResolver } from './windows.mjs';

// Physical identities use the master plus the local window ID. The same
// master may be placed on many pads, each with its own OA transform.
function ppMultiOpenings(project) {
  const {oa,asic}=project, rows=[];
  const {keyForPad,resolve}=createWindowResolver(project);
  const defs=new Map(), unsafe=new Set();
  for(const d of oa.openings||[]){
    const key=d.lib+'\t'+d.cell;
    if(!defs.has(key))defs.set(key,[]);
    defs.get(key).push(d);
  }
  // Check once in the untransformed master. The SKILL exporter rejects a
  // whole group when two closed rectangles touch or overlap on the LPP.
  for(const [key,items] of defs){
    const sorted=items.slice().sort((a,b)=>(a.dx-a.width/2)-(b.dx-b.width/2));
    const seen=new Set();
    outer:for(const [i,p] of sorted.entries()){
      if(seen.has(p.window)){unsafe.add(key);break}
      seen.add(p.window);
      for(let j=i+1;j<sorted.length;j++){
        const q=sorted[j];
        if(q.dx-q.width/2>p.dx+p.width/2+1e-9)break;
        if(Math.abs(q.dy-p.dy)<=(p.height+q.height)/2+1e-9){unsafe.add(key);break outer}
      }
    }
  }
  for(const p of asic.pads||[]){
    const key=keyForPad(p), items=defs.get(key)||[];
    if(rows.length+items.length>65536)throw Error('实例展开后的焊窗数量超过 65536。');
    for(const d of items){
      const row={...resolve(p,d),windowId:d.window};
      if(unsafe.has(key))Object.assign(row,{x:null,y:null,actualX:null,actualY:null,
        code:'WINDOW_OVERLAP',message:'PAD '+p.pad+' 的主单元焊窗接触、重叠或编号不唯一，请重新核对整组焊窗。'});
      rows.push(row);
    }
  }
  function missing(p,id){
    const row={...resolve(p,null),windowId:id};
    if(row.code==='WINDOW_MISSING')row.message='PAD '+p.pad+' 的主单元 '+row.lib+'/'+row.cell+' 缺少焊窗 '+id+'。';
    return row;
  }
  return {rows,missing};
}

export function resolveOpenings(project) {
  return project.asic&&project.oa?.openings!==undefined?ppMultiOpenings(project).rows:[];
}

// Build explicit endpoints before evaluating lengths and intersections. In
// particular, reserve each opening and landing for the complete wire table
// before accepting any one of its rows: input order cannot grant priority.
export function multiBondWires(project,context,emit) {
  const {pins,pads,cells,leads,users,byPad,eps}=context,{oa,asic:a}=project;
  const {rows,missing}=ppMultiOpenings(project);
  const list=[],byWindow=new Map(),bySource=new Map(),byTarget=new Map(),claims=new Map();
  const id=(pad,window)=>pad+'\t'+window;
  const index=(map,key,value)=>{
    if(!map.has(key))map.set(key,[]);
    map.get(key).push(value);
  };
  const names=new Map(),slots=new Map(),bindings=new Set(oa.bindings.map(b=>b.pad));
  for(const rail of project.policy?.rails||[]){
    for(const port of rail.ports||[])index(names,port,rail);
    for(const pin of rail.slots||[])index(slots,pin,rail);
  }
  for(const row of rows)byWindow.set(id(row.pad,row.windowId),row);
  const finite=Number.isFinite;
  const issue=(group,level,code,message,point)=>{
    for(const w of group){
      if(point!=='end')w.x1=w.y1=null;
      if(point!=='start')w.x2=w.y2=null;
      if(!w.code||level==='error'&&w.level!=='error'){w.code=code;w.level=level;w.message=message}
    }
    const ids=group.map(w=>w.wire);
    const label=ids.length>4?ids.slice(0,4).join('、')+' 等 '+ids.length+' 根':ids.join('、');
    const pads=[...new Set(group.map(w=>w.pad))],pins=[...new Set(group.map(w=>w.pin))];
    emit(level,code,'键合线 '+label+'　'+message,pads,pins,ids);
  };
  const error=(group,...args)=>issue(group,'error',...args);
  const pending=(group,...args)=>issue(group,'unknown',...args);
  const volt=v=>v!==''&&v!=null&&Number.isFinite(Number(v));
  function checkSupply(group,parts,kind){
    if(parts.some(r=>r?.kind&&r.kind!==kind)){
      error(group,'WIRE_SUPPLY_KIND','主端口、IO 单元、管脚或电源网的类型不一致。');
      return;
    }
    const values=parts.filter(r=>volt(r?.voltage)).map(r=>Number(r.voltage));
    if(new Set(values).size>1||values.some(v=>kind==='ground'?v!==0:v===0)){
      error(group,'WIRE_SUPPLY_VOLTAGE','并联打线的类型与电压声明不一致。');
    }else if(values.length!==parts.length||parts.some(r=>!r?.kind)){
      pending(group,'WIRE_SUPPLY_DATA','缺少并联打线所需的管脚、端口、IO 单元或电源网类型及电压。');
    }
  }
  const ends=[];
  for(const def of oa.wires||[]){
    const {wire,pad,pin,dx,dy}=def, windowId=def.window;
    const source=byPad.get(pad)||[],primaryPin=source.length===1?source[0].pin:'';
    const ports=users.get(primaryPin)||[],body=pads.get(pad),lead=leads.get(pin);
    const window=byWindow.get(id(pad,windowId))||(body?missing(body,windowId):null);
    const located=finite(lead?.x)&&finite(lead?.y)&&finite(dx)&&finite(dy);
    const w={wire,pad,pin,primaryPin,ports:ports.length===1?[ports[0].name]:[],windowId,window,leadDx:dx,leadDy:dy,
      x1:window?.x??null,y1:window?.y??null,x2:located?lead.x+dx:null,y2:located?lead.y+dy:null,
      length:null,angle:null,crossings:0,code:'',level:'',message:''};
    list.push(w);
    index(claims,id(pad,windowId),w);index(bySource,pad,w);index(byTarget,pin,w);
    if(located)ends.push({x:w.x2,y:w.y2,w});
    if(!body)error([w],'WIRE_PAD_MISSING','计划中找不到 PAD '+pad+'。','start');
    else if(window.code){
      const flag=['WINDOW_OVERLAP','WINDOW_BOUNDARY','WINDOW_DIE_BOUNDARY'].includes(window.code)?error:pending;
      flag([w],window.code,window.message,'start');
    }
    if(!pins.has(pin))error([w],'WIRE_PIN_MISSING','封装表中不存在管脚 '+pin+'。','end');
    else if(!located)pending([w],'WIRE_LEAD_MISSING','管脚 '+pin+' 缺少有效的内引线基准点或偏移。','end');
    else if((a.packageWidth>0&&Math.abs(w.x2)>a.packageWidth/2+eps)||(a.packageHeight>0&&Math.abs(w.y2)>a.packageHeight/2+eps))
      error([w],'WIRE_LEAD_BOUNDARY','偏移后的落点超出封装外框。','end');
    else if(a.dieWidth>0&&a.dieHeight>0&&Math.abs(w.x2)<=a.dieWidth/2+eps&&Math.abs(w.y2)<=a.dieHeight/2+eps)
      error([w],'WIRE_LEAD_ON_DIE','偏移后的落点进入裸片或位于裸片边界。','end');
  }

  for(const [pad,group] of bySource){
    const source=byPad.get(pad)||[],primary=source[0],ports=users.get(primary?.pin)||[];
    if(source.length!==1||ports.length!==1){
      const multiple=source.length>1||ports.length>1;
      (multiple?error:pending)(group,'WIRE_SOURCE','PAD '+pad+' 缺少唯一的主脚与已绑定端口。');
      continue;
    }
    const port=ports[0],kind=port.kind,cell=cells.get(pads.get(pad)?.cell);
    const extra=group.filter(w=>w.pin!==primary.pin);
    if(group.length>1||extra.length){
      if(!['power','ground'].includes(kind)){
        error(group,'WIRE_SIGNAL_PARALLEL','只有电源或地 PAD 可以并联打线或使用同网备用脚。');
        continue;
      }
      checkSupply(group,[port,primary,cell],kind);
    }
    const rules=names.get(port.name)||[];
    for(const w of extra){
      const target=pins.get(w.pin);
      if(!target)continue;
      if(users.has(w.pin)||target.pad&&(pads.has(target.pad)||bindings.has(target.pad))){
        error([w],'WIRE_SLOT_BUSY','附加管脚 '+w.pin+' 已被其他端口或 PAD 占用。');
        continue;
      }
      const candidates=slots.get(w.pin)||[];
      if(rules.length!==1||candidates.length!==1||rules[0]!==candidates[0]){
        error([w],'WIRE_SLOT_NET','主端口与附加管脚 '+w.pin+' 必须在同一条供电规则中唯一声明。');
        continue;
      }
      checkSupply([w],[port,primary,cell,target,rules[0]],kind);
    }
  }
  for(const [pin,ports] of users){
    const pad=pins.get(pin)?.pad,group=bySource.get(pad)||[];
    // A conflicting source already reports all pins and ports together.
    if(group.length&&byPad.get(pad)?.length>1)continue;
    if(!pad||!group.some(w=>w.pin===pin)){
      const message='主脚 '+pin+'（'+ports.map(p=>p.name).join('、')+'）缺少从对应 PAD 出发的显式键合线。';
      if(group.length)pending(group,'WIRE_PRIMARY_MISSING',message);
      else emit('unknown','WIRE_PRIMARY_MISSING',message,pad?[pad]:[],[pin],[]);
    }
  }
  for(const [key,row] of byWindow){
    if(row.code&&!claims.has(key)){
      const level=['WINDOW_OVERLAP','WINDOW_BOUNDARY','WINDOW_DIE_BOUNDARY'].includes(row.code)?'error':'unknown';
      emit(level,row.code,row.message,[row.pad],[],[]);
    }
  }
  for(const group of claims.values())if(group.length>1)
    error(group,'WIRE_WINDOW_REUSE','同一 PAD 上的同一焊窗被重复占用。','start');
  // An illegal supplemental route to an occupied primary was rejected above.
  // Preserve the owner's valid wire; there is no such owner on a free spare.
  for(const [pin,group] of byTarget){
    if(users.has(pin))continue;
    const attempts=group.filter(w=>w.primaryPin&&w.pin!==w.primaryPin);
    if(new Set(attempts.map(w=>w.pad)).size>1)
      error(attempts,'WIRE_TARGET_SHARED','同一备用管脚被不同 PAD 的键合线占用。','end');
  }

  // Use the physical coordinates, not only the target pin identifier.
  // Union-find keeps a dense group of repeated endpoints to one diagnostic.
  const parent=ends.map((_,i)=>i);
  function root(i){
    while(parent[i]!==i){parent[i]=parent[parent[i]];i=parent[i]}
    return i;
  }
  ends.sort((p,q)=>p.x-q.x);
  for(let i=0;i<ends.length;i++){
    for(let j=i+1;j<ends.length&&ends[j].x-ends[i].x<=eps;j++){
      if(Math.abs(ends[j].y-ends[i].y)<=eps)parent[root(j)]=root(i);
    }
  }
  const repeated=new Map();
  ends.forEach((v,i)=>index(repeated,root(i),v.w));
  for(const group of repeated.values())if(group.length>1)
    error(group,'WIRE_LEAD_REUSE','两根或更多键合线的实际封装落点重合。','end');
  return list;
}
