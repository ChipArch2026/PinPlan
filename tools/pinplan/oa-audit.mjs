// Only normalize one explicit bit. Do not equate hierarchy, case, global-net
// punctuation, escaped identifiers or bus slices with each other.
export function oaPortName(name) {
  return String(name??'').replace(/^([^\s,<>\[\]\\]+)<(0|[1-9]\d*)>$/,'$1[$2]');
}

// A comparison of imported declarations, instance bboxes and terminal links.
// This is not a connectivity extractor. Net identities are local to a view.
export function inspectOA(project) {
  const issues=[], rows=[], result={issues,rows};
  const oa=project.oa;
  if (!oa) return result;
  const asic=project.asic||{}, ports=project.ports||[], pins=project.pins||[];
  const by=(list,key)=>new Map((list||[]).map(r=>[r[key],r]));
  const grouped=(list,key)=>{
    const groups=new Map();
    for(const entry of list||[]) {
      const id=typeof key==='function'?key(entry):entry[key];
      if (!id) continue;
      if (!groups.has(id)) groups.set(id,[]);
      groups.get(id).push(entry);
    }
    return groups;
  };
  const cellKey=r=>JSON.stringify([r.lib,r.cell]);
  const pinMap=by(pins,'pin'), padMap=by(asic.pads,'pad'), cellMap=by(asic.cells,'cell');
  const pinUsers=grouped(ports,'pin'), padUsers=grouped(pins,'pad');
  const bindings=grouped(oa.bindings,'pad'), references=grouped(oa.bindings,'instance');
  const instances=grouped(oa.instances,'name'), masters=grouped(oa.masters,cellKey);
  const names=new Set(ports.map(p=>p.name));
  const stem=name=>name.split(/[<\[]/,1)[0];
  const bit=/^[^\s,<>\[\]\\]+\[(?:0|[1-9]\d*)\]$/;
  function range(name) {
    const m=/^([^\s,<>\[\]\\]+)(?:<(0|[1-9]\d*):(0|[1-9]\d*)>|\[(0|[1-9]\d*):(0|[1-9]\d*)\])$/.exec(name);
    if (!m) return null;
    const start=+(m[2]??m[4]),end=+(m[3]??m[5]);
    if (!Number.isSafeInteger(start)||!Number.isSafeInteger(end)) return null;
    return {base:m[1],start,end,width:Math.abs(start-end)+1};
  }
  function ambiguous(s) {
    return /[,<>\[\]\\]/.test(s)&&!bit.test(oaPortName(s));
  }
  function matchingNet(bus,net) {
    const r=range(net);
    return r&&r.start===bus.start&&r.end===bus.end?r.base:'';
  }
  const views={
    schematic:{label:'原理图',terms:new Map(),unresolved:new Set(),remaining:4096},
    layout:{label:'版图',terms:new Map(),unresolved:new Set(),remaining:4096}
  };
  const tags=new Set();
  function add(view,name,direction,net) {
    const key=oaPortName(name);
    names.add(key);
    // Duplicate aliases, including foo<3> and foo[3], have no unique link.
    if(view.terms.has(key)) view.terms.set(key,{duplicate:true});
    else view.terms.set(key,{direction,net});
  }
  for(const term of oa.terms||[]) {
    const view=views[term.view];
    if(!view||!oa[term.view]) continue;
    const bus=range(term.name);
    if(bus&&bus.width<=view.remaining) {
      // Only a net with the same explicit bounds and bit order identifies
      // the corresponding member. A base name alone is not bit evidence.
      const prefix=matchingNet(bus,term.net);
      for(let k=0;k<bus.width;k++) {
        const suffix='['+(bus.start+k*Math.sign(bus.end-bus.start))+']';
        add(view,bus.base+suffix,term.direction,prefix?prefix+suffix:'');
      }
      view.remaining-=bus.width;
    } else if(ambiguous(term.name)) {
      // A comma can denote a bundle of multiple signals or a list of bits
      // inside a subscript. Track the affected bases without inventing bits.
      const bases=term.name.replace(/<[^<>]*>|\[[^\[\]]*\]/g,'').split(',');
      for (const base of bases) view.unresolved.add(stem(base));
      tags.add(term.name);
      add(view,term.name,term.direction,'');
    } else add(view,term.name,term.direction,term.net);
  }
  function report(row,level,code,message,instance) {
    if (row && (row.status==='consistent'||level==='error')) row.status=level;
    const issue={level,code:'OA_'+code,message:(row?row.port+'　':'')+message,
      ports:row?[row.port]:[],pins:row?.pin?[row.pin]:[]};
    if (instance) issue.instance=instance;
    issues.push(issue);
  }
  for(const [key,v] of Object.entries(views)) {
    if(!oa[key]) report(null,'unknown','VIEW_MISSING','没有'+v.label+'快照，该视图待核对。');
    else if(!v.terms.size) report(null,'unknown','NO_TERMS',v.label+'没有可读的顶层端口记录。');
  }
  if(!names.size) report(null,'unknown','NO_PORTS','缺少可对照的工程和 OA 端口。');
  const instanceLinks=new Map();
  function padLink(inst,terminal) {
    if(!instanceLinks.has(inst)) instanceLinks.set(inst,grouped(inst.links,l=>oaPortName(l.terminal)));
    const links=instanceLinks.get(inst),id=oaPortName(terminal);
    if(!id||ambiguous(id)) return '';
    const hits=links.get(id);
    return hits?.length===1?hits[0].net||'':'';
  }
  const usedPads=new Set();
  const finite=Number.isFinite;
  const centered=(lo,hi,origin)=>[lo,hi,origin].every(finite)&&lo<=hi?(lo/2+hi/2)-origin:null;
  const fmt=n=>String(+n.toPrecision(10));
  const portMap=by(ports,'name');
  for(const name of names) {
    const p=portMap.get(name), pin=pinMap.get(p?.pin), pad=padMap.get(pin?.pad);
    const row={port:name,pin:p?.pin||'',pad:pin?.pad||'',instance:'',master:'',
      schematic:'',layout:'',net:'',actualX:null,actualY:null,dx:null,dy:null,distance:null,status:'consistent'};
    rows.push(row);
    const problem=(code,msg)=>report(row,'error',code,msg,row.instance);
    const unknown=(code,msg)=>report(row,'unknown',code,msg,row.instance);
    const pending=()=>{if(row.status==='consistent')row.status='unknown'};
    const directions=new Set();
    if (p?.direction) directions.add(p.direction);
    else if(p&&!['power','ground'].includes(p.kind)) unknown('DIRECTION_MISSING','工程端口缺少方向。');
    const unresolved=tags.has(name);
    if (unresolved) unknown('BUS_UNRESOLVED','总线范围、转义名称或展开规模无法可靠逐位对应。');
    else if (!p) {
      if(ports.length) problem('EXTRA_PORT','OA 顶层端口未在工程端口表中声明。');
      else unknown('NO_PROJECT_PORTS','没有工程端口表可供核对。');
    }
    for(const [key,v] of Object.entries(views)) {
      if(!oa[key]||!v.terms.size) {pending();continue;}
      const t=v.terms.get(name);
      if (!t) {
        if (unresolved||v.unresolved.has(stem(name))) unknown('BUS_MAPPING',v.label+'中的总线位对应关系待确认。');
        else problem('TERM_MISSING',v.label+'顶层未声明该端口。');
        continue;
      }
      row[key]=t.direction||'?';
      if (t.duplicate) unknown('TERM_AMBIGUOUS',v.label+'中有多条同位端口记录，无法唯一对应。');
      else if (!t.direction) unknown('DIRECTION_MISSING',v.label+'端口缺少方向。');
      else directions.add(t.direction);
    }
    if (directions.size>1) problem('DIRECTION','方向不一致，工程 '+(p?.direction||'—')+
      '，原理图 '+(row.schematic||'—')+'，版图 '+(row.layout||'—')+'。');
    if (!p) continue;
    if (!row.pin) {unknown('PIN_UNBOUND','未指定封装管脚。');continue;}
    if (!pin) {problem('PIN_MISSING','封装表中不存在管脚 '+row.pin+'。');continue;}
    if (pinUsers.get(row.pin)?.length>1) problem('PIN_SHARED','管脚 '+row.pin+' 对应多个工程端口。');
    if (!row.pad) {unknown('PAD_UNBOUND','封装管脚缺少 PAD 名。');continue;}
    usedPads.add(row.pad);
    if (padUsers.get(row.pad)?.length>1) problem('PAD_SHARED','多个封装管脚指向 '+row.pad+'。');
    if (!pad) unknown('PAD_MISSING','缺少 '+row.pad+' 的计划位置与 IO 单元资料。');
    if (!oa.layout) continue;
    const links=bindings.get(row.pad)||[];
    if (!links.length) {unknown('BINDING_MISSING','尚未把 '+row.pad+' 映射到版图实例。');continue;}
    if (links.length!==1) {problem('BINDING_DUPLICATE',row.pad+' 对应多个版图实例。');continue;}
    const binding=links[0];row.instance=binding.instance||'';
    if (references.get(row.instance)?.length>1) {
      problem('INSTANCE_SHARED','实例 '+row.instance+' 被多个 PAD 引用。');continue;
    }
    if (pad) {
      if (!binding.side||!pad.side) unknown('SIDE_MISSING','缺少映射边或计划边，不能从实例朝向推断。');
      else if (binding.side!==pad.side) problem('SIDE','映射边 '+binding.side+' 与计划边 '+pad.side+' 不同。');
    }
    const matches=instances.get(row.instance)||[];
    if (matches.length!==1) {
      unknown('INSTANCE_MISSING',matches.length?'快照中实例名不唯一。':'未在版图快照中找到映射实例 '+row.instance+'。');
      continue;
    }
    const inst=matches[0];
    row.master=inst.lib+'/'+inst.cell;
    row.actualX=centered(inst.x1,inst.x2,oa.originX);
    row.actualY=centered(inst.y1,inst.y2,oa.originY);
    if (finite(row.actualX)&&finite(pad?.x)) row.dx=row.actualX-pad.x;
    if (finite(row.actualY)&&finite(pad?.y)) row.dy=row.actualY-pad.y;
    if (finite(row.dx)&&finite(row.dy)) row.distance=Math.hypot(row.dx,row.dy);
    else unknown('POSITION_MISSING','缺少有效的实例外框、坐标原点或计划中心，无法比较位置。');
    if (!finite(oa.tolerance)||oa.tolerance<0) unknown('TOLERANCE_MISSING','缺少有效的中心距离容差，单位 µm。');
    else if (finite(row.distance)) {
      const roundoff=4*Number.EPSILON*Math.max(1,Math.abs(inst.x1),Math.abs(inst.x2),Math.abs(inst.y1),Math.abs(inst.y2));
      if (row.distance-oa.tolerance>roundoff)
        problem('POSITION','实例 '+row.instance+' 中心偏移 '+fmt(row.distance)+' µm，超过 '+fmt(oa.tolerance)+' µm。');
    }
    const mappings=masters.get(cellKey(inst))||[];
    if (mappings.length!==1) {
      unknown('MASTER_MISSING',row.master+(mappings.length?' 有多个主单元映射。':' 缺少精确的主单元映射。'));
      continue;
    }
    const m=mappings[0];
    if (!m.ioCell||!pad?.cell) unknown('CELL_MISSING','映射或计划 PAD 缺少 IO 单元名称。');
    else if (m.ioCell!==pad.cell) problem('CELL','主单元映射为 '+m.ioCell+'，计划单元为 '+pad.cell+'。');
    else if (!cellMap.has(m.ioCell)) unknown('CELL_LIBRARY','IO 单元库中缺少 '+m.ioCell+' 的资料。');
    const cell=cellMap.get(m.ioCell),vertical=['W','E'].includes(binding.side);
    if(cell&&finite(cell.width)&&finite(cell.depth)&&binding.side){
      const width=vertical?inst.y2-inst.y1:inst.x2-inst.x1;
      const depth=vertical?inst.x2-inst.x1:inst.y2-inst.y1;
      if(Math.abs(width-cell.width)>1e-6||Math.abs(depth-cell.depth)>1e-6)
        unknown('EXTENT','实例沿边外框 '+fmt(width)+' × '+fmt(depth)+' µm 与单元库 '+
          cell.width+' × '+cell.depth+' µm 不同，请核对朝向和边界定义。');
    }
    if (!m.padTerm) {unknown('PAD_TERM_MISSING','主单元未指定外部焊点端名。');continue;}
    row.net=padLink(inst,m.padTerm);
    const top=views.layout.terms.get(name)?.net;
    if (!top||!row.net||ambiguous(top)||ambiguous(row.net)) {
      unknown('NET_MISSING','缺少版图顶层网或 '+row.instance+'.'+m.padTerm+' 的唯一逐位连接记录。');
    } else if (oaPortName(top)!==oaPortName(row.net)) {
      problem('NET','版图顶层网 '+top+' 与 '+row.instance+'.'+m.padTerm+' 的网 '+row.net+' 不一致。');
    }
  }
  if (oa.layout) {
    // Internal instances are not PADs by default. Only declared master types
    // and explicit bindings participate in the remainder of this audit.
    for (const i of oa.instances||[]) {
      if (masters.has(cellKey(i))&&!references.has(i.name)) {
        report(null,'unknown','INSTANCE_UNBOUND','已声明的 IO 主单元实例 '+i.name+' 未指定 PAD 映射。',i.name);
      }
    }
    for (const b of oa.bindings||[]) {
      if (usedPads.has(b.pad)) continue;
      if (!padMap.has(b.pad)||!padUsers.has(b.pad)) {
        report(null,'unknown','BINDING_ORPHAN','实例映射中的 '+b.pad+' 缺少对应的 PAD 或封装记录。',b.instance);
      } else if (!instances.has(b.instance)) {
        report(null,'unknown','INSTANCE_MISSING','未在版图快照中找到备用 PAD 的实例 '+b.instance+'。',b.instance);
      }
    }
  }
  return result;
}
