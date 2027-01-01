// Only declaration consistency is observable here. Pin continuity, device
// connectivity, discharge behaviour and ESD qualification require other data.
export function inspectProtection(project) {
  const paths=project.policy?.paths||[], rails=project.policy?.rails||[];
  const result={issues:[],rows:[]};
  if (!paths.length) return result;
  const {issues,rows}=result;
  const signals=new Set(['io','clock','analog']);
  const ports=new Map(project.ports.map(p=>[p.name,p]));
  const pins=new Map(project.pins.map(p=>[p.pin,p]));
  const nets=new Map(), ambiguous=new Set(), membership=new Map();
  const declared=new Set(), clamps=new Map();
  const unique=list=>[...new Set(list.filter(Boolean))];
  const voltage=v=>v==null||v===''||!Number.isFinite(Number(v)) ? null : Number(v);
  function duplicates(data,key) {
    const seen=new Set(), repeated=new Set();
    for (const r of data) if (r[key]) {
      if (seen.has(r[key])) repeated.add(r[key]);
      seen.add(r[key]);
    }
    return repeated;
  }
  const sharedPins=duplicates(project.ports,'pin'), sharedPads=duplicates(project.pins,'pad');
  for (const rail of rails) {
    if (nets.has(rail.net)) ambiguous.add(rail.net);
    nets.set(rail.net,rail);
    for (const name of rail.ports) {
      if (!membership.has(name)) membership.set(name,new Set());
      membership.get(name).add(rail.net);
    }
  }
  for (const path of paths) {
    if (path.port) declared.add(path.port);
    if (!path.clamp) continue;
    if (!clamps.has(path.clamp)) clamps.set(path.clamp,{supplies:new Set(),grounds:new Set()});
    const group=clamps.get(path.clamp);
    if (path.supply) group.supplies.add(path.supply);
    if (path.ground) group.grounds.add(path.ground);
  }

  // Verify a logical endpoint against its explicit physical binding only.
  // Empty fields are evidence gaps. A named but absent object is a conflict.
  function binding(port) {
    if (!port.pin) return ['unknown','UNBOUND',`端口 ${port.name} 还未分配管脚`];
    const pin=pins.get(port.pin);
    if (!pin) return ['error','PIN_UNKNOWN',`端口 ${port.name} 所指的管脚 ${port.pin} 不在封装表中`];
    if (sharedPins.has(port.pin)) return ['error','PIN_SHARED',`管脚 ${port.pin} 被多个端口占用`];
    if (sharedPads.has(pin.pad)) return ['error','PAD_SHARED',`管脚 ${pin.pin} 的 PAD ${pin.pad} 对应多个管脚`];
    if (!pin.kind) return ['unknown','PIN_KIND_MISSING',`管脚 ${pin.pin} 的类型未声明`];
    if (pin.kind!==port.kind)
      return ['error','PIN_KIND',`管脚 ${pin.pin} 为 ${pin.kind}，端口 ${port.name} 需要 ${port.kind}`];
    return null;
  }

  // Inspect each referenced rail once. Keep a representative endpoint for
  // each fault type so a shared rail cannot amplify a long member list for
  // every signal. The complete member lists remain in the policy table.
  const railCache=new Map();
  function railReview(rail) {
    if (railCache.has(rail.net)) return railCache.get(rail.net);
    const faults=new Map(), nominal=voltage(rail.voltage);
    let usable=0;
    function remember(level,code,reason,port,pin) {
      if (!faults.has(code)) faults.set(code,{level,code,reason,port,pin,count:0});
      faults.get(code).count++;
    }
    if (nominal===null) remember('unknown','VOLTAGE_MISSING','网络未声明电压');
    else if ((rail.kind==='ground')!==(nominal===0))
      remember('error','VOLTAGE',`${rail.kind==='ground'?'地网应为 0 V':'电源网应为非零电压'}，声明值为 ${nominal} V`);
    if (!rail.ports.length) remember('unknown','EMPTY','没有声明电源或地端口');
    for (const name of new Set(rail.ports)) {
      const port=ports.get(name);
      if (!port) {
        remember('error','PORT_UNKNOWN',`引用的端口 ${name} 不在端口表中`,name);
        continue;
      }
      const note=(level,code,reason)=>remember(level,code,reason,name,port.pin);
      if (port.kind!==rail.kind) {
        note('error','PORT_KIND',`成员 ${name} 的类型为 ${port.kind}，需要 ${rail.kind}`);
        continue;
      }
      if (membership.get(name).size>1) {
        note('error','PORT_SHARED',`端口 ${name} 同时归入不同网络`);
        continue;
      }
      const problem=binding(port), pv=voltage(port.voltage), pin=pins.get(port.pin);
      if (problem) note(...problem);
      const kv=voltage(pin?.voltage);
      const known=[nominal,pv,kv].filter(v=>v!==null);
      if (new Set(known).size>1) {
        note('error','MEMBER_VOLTAGE',`端口 ${name}、管脚与网络声明电压不一致（${[...new Set(known)].join(' / ')} V）`);
        continue;
      }
      if (!problem && (pv===null || kv===null))
        note('unknown','MEMBER_VOLTAGE_MISSING',`端口 ${name} 或管脚 ${port.pin} 缺少电压声明`);
      else if (!problem && nominal!==null) usable++;
    }
    const review={usable,faults:[...faults.values()]};
    railCache.set(rail.net,review);
    return review;
  }

  // One upstream diagnosis per named rail and fault, even when many signal
  // paths share it. The row-local count and severity still include the fault.
  const sharedFaults=new Map();
  for (const [pathIndex,path] of paths.entries()) {
    const {port,clamp,supply,ground}=path;
    const signal=ports.get(port), pin=signal?.pin||'';
    const row={port,clamp,supply,ground,pin,pathIndex,status:'consistent',issueCount:0};
    rows.push(row);
    function add(level,code,reason,member,memberPin,group) {
      if (level==='error' || row.status==='consistent') row.status=level;
      row.issueCount++;
      if (group && sharedFaults.has(group)) {
        sharedFaults.get(group).pathIndices.push(pathIndex);
        return;
      }
      const finding={level,code:'ESD_'+code,message:`ESD 声明第 ${pathIndex+1} 行，${reason}。`,
        ports:unique([port,member]),pins:unique([pin,memberPin]),pathIndex};
      if (group) {
        finding.pathIndices=[pathIndex];
        sharedFaults.set(group,finding);
      }
      issues.push(finding);
    }
    const sigOK=signal && signals.has(signal.kind);
    const sv=voltage(signal?.voltage), kv=voltage(pins.get(pin)?.voltage);
    if (!port) add('unknown','PORT_MISSING','请填写信号端口');
    else if (!signal) add('error','PORT_UNKNOWN',`信号端口 ${port} 不在端口表中`);
    else if (!sigOK) add('error','PORT_KIND',`${port} 不是数字 IO、时钟或模拟端口`);
    else {
      const problem=binding(signal);
      if (problem) add(...problem);
      if (sv===null || (!problem && kv===null)) add('unknown','SIGNAL_VOLTAGE_MISSING',`${port} 的端口或管脚电压未声明`);
      if (sv!==null && kv!==null && sv!==kv)
        add('error','SIGNAL_VOLTAGE',`信号 ${port} 为 ${sv} V，管脚 ${pin} 声明为 ${kv} V`);
    }
    if (!clamp) add('unknown','CLAMP_MISSING','请填写保护单元实例标识');
    else {
      const group=clamps.get(clamp);
      if ((supply && group.supplies.size>1) || (ground && group.grounds.size>1))
        add('error','CLAMP_DOMAIN',`同一保护实例 ${clamp} 被声明在不同的电源网或地网上`);
    }
    for (const [net,kind,title] of [[supply,'power','电源网'],[ground,'ground','地网']]) {
      const rail=nets.get(net);
      const upstream=(level,code,message,member,memberPin)=>
        add(level,'RAIL_'+code,message,member,memberPin,JSON.stringify([net,kind,code]));
      if (!net) add('unknown','RAIL_MISSING',`请填写${title}名称`);
      else if (!rail) upstream('error','UNKNOWN',`${title} ${net} 在电源与地表中没有定义`);
      else if (ambiguous.has(net)) upstream('error','AMBIGUOUS',`网络 ${net} 存在多个定义`);
      else if (rail.kind!==kind) upstream('error','KIND',`${title}引用了 ${rail.kind} 类型的 ${net}`);
      else {
        const {usable,faults}=railReview(rail);
        for (const f of faults) {
          const more=f.count>1 ? `（同类 ${f.count} 项）` : '';
          upstream(f.level,f.code,`${title} ${net}，${f.reason}${more}，表内匹配绑定 ${usable} 个`,f.port,f.pin);
        }
        const nv=voltage(rail.voltage);
        const signalV=sv??kv;
        if (kind==='power' && sigOK && nv!==null && signalV!==null && nv!==signalV)
          add('error','DOMAIN_VOLTAGE',`${sv===null?'管脚 '+pin:'信号 '+port} 声明 ${signalV} V，所引电源网 ${net} 声明 ${nv} V，请核对电压域`);
      }
    }
  }
  for (const finding of sharedFaults.values()) {
    if (finding.pathIndices.length>1) finding.message+='影响 '+finding.pathIndices.length+' 条 ESD 声明。';
  }
  for (const p of project.ports) {
    if (signals.has(p.kind) && !declared.has(p.name)) {
      issues.push({level:'unknown',code:'ESD_UNDECLARED',message:`信号 ${p.name} 缺少 ESD 连接声明，需补充资料。`,
        ports:[p.name],pins:p.pin?[p.pin]:[],pathIndex:-1});
    }
  }
  return result;
}
