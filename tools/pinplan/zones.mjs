// Read-only zone audit in die coordinates. Enforced intervals come exclusively
// from policy.zones. A suggestion never participates in the same audit.
export function inspectZones(project) {
  const issues=[], suggested=[];
  const sides=['W','S','E','N'];
  const names={W:'西',S:'南',E:'东',N:'北'};
  const labels={analog:'模拟',digital:'数字或时钟'};
  const axis=side=>side==='W'||side==='E'?'y':'x';
  const rows=sides.map(side=>({
    side,analog:0,digital:0,ground:0,power:0,pins:[],unplaced:0,ambiguous:0,note:''
  }));
  const edges=new Map(rows.map(row=>[row.side,{
    row,rules:[],positions:new Map(),denied:new Set(),ties:false,ambiguousSignal:false
  }]));
  const denied=new Set();
  for (const [i,z] of (project.policy?.zones||[]).entries()) {
    if (z.kind==='mixed') continue;
    const edge=edges.get(z.side);
    const blocked=z.kind==='analog'?'digital':'analog';
    denied.add(blocked);
    edge.denied.add(blocked);
    edge.rules.push({index:i,kind:z.kind,from:z.from??-Infinity,to:z.to??Infinity});
  }
  for (const {rules} of edges.values()) rules.sort((a,b)=>a.from-b.from);
  // Input normalization guarantees disjoint, closed intervals on each side.
  function lookup(rules,t) {
    let lo=0, hi=rules.length;
    while (lo<hi) {
      const mid=(lo+hi)>>1;
      if (rules[mid].to<t) lo=mid+1;
      else hi=mid;
    }
    const candidate=rules[lo];
    return candidate && candidate.from<=t ? candidate : null;
  }

  const pins=new Map(project.pins.map(p=>[p.pin,p]));
  const pads=new Map((project.asic?.pads||[]).map(p=>[p.pad,p]));
  const byPad=new Map(), occupied=new Map();
  for (const p of project.pins) if (p.pad) byPad.set(p.pad,(byPad.get(p.pad)||0)+1);
  // A package pin is one physical site, even when the electrical checks
  // separately report multiple logical owners.
  for (const p of project.ports) {
    const kind=p.kind==='clock'||p.kind==='io'?'digital':p.kind;
    if (!p.pin) {
      if (denied.has(kind)) issues.push({
        level:'unknown',code:'ZONE_MAPPING',message:`端口 ${p.name} 未绑定管脚，无法确定所在分区。`,
        ports:[p.name],pins:[],zoneIndex:-1
      });
      continue;
    }
    if (!occupied.has(p.pin)) occupied.set(p.pin,new Map());
    const owners=occupied.get(p.pin);
    if (!owners.has(kind)) owners.set(kind,[]);
    owners.get(kind).push(p.name);
  }

  for (const [id,owners] of occupied) {
    const pin=pins.get(id), pad=pin?.pad && pads.get(pin.pad);
    const edge=edges.get(pad?.side);
    const ambiguous=owners.size>1 || byPad.get(pin?.pad)>1;
    const signalKinds=[...owners.keys()].filter(k=>k==='analog'||k==='digital');
    const unresolved=(code,reason)=>{
      const relevant=signalKinds.filter(k=>(edge?.denied||denied).has(k));
      if (!relevant.length) return;
      issues.push({
        level:'unknown',code,message:`管脚 ${id} ${reason}，分区待核对。`,
        pins:[id],ports:relevant.flatMap(k=>owners.get(k)),zoneIndex:-1
      });
    };
    if (!pad) {
      unresolved('ZONE_MAPPING','缺少封装管脚到裸片 PAD 的完整映射');
      continue;
    }
    if (!edge) {
      unresolved('ZONE_SIDE',`对应的 PAD ${pad.pad} 缺少所在边`);
      continue;
    }
    const {row,positions,rules}=edge;
    row.pins.push(id);
    if (ambiguous) {
      row.ambiguous++;
      if (signalKinds.length) edge.ambiguousSignal=true;
      unresolved('ZONE_MAPPING',`对应的 PAD ${pad.pad} 或信号类型不唯一`);
      continue;
    }
    const kind=owners.keys().next().value;
    row[kind]++;
    if (!signalKinds.length) continue;
    const key=axis(row.side), t=pad[key];
    if (!Number.isFinite(t)) {
      row.unplaced++;
      unresolved('ZONE_POSITION',`对应的 PAD ${pad.pad} 缺少沿边 ${key.toUpperCase()} 坐标`);
      continue;
    }
    if (positions.has(t) && positions.get(t)!==kind) edge.ties=true;
    positions.set(t,kind);
    const zone=lookup(rules,t);
    if (!zone || zone.kind===kind) continue;
    issues.push({
      level:'error',code:'ZONE_KIND',zoneIndex:zone.index,
      message:`管脚 ${id} 的${labels[kind]}信号位于${names[row.side]}侧 ${key.toUpperCase()} = ${t} µm，落入第 ${zone.index+1} 段${labels[zone.kind]}专用区。`,
      pins:[id],ports:owners.get(kind).slice()
    });
  }

  // Group adjacent same-kind centres. Leave the middle 10% of each transition
  // open so closed intervals never share a boundary. This display convention
  // says nothing about a technology's electrical or physical keep-out rules.
  function boundary(low,high) {
    const delta=high-low;
    const rounded=t=>Number(t.toFixed(6));
    let end=rounded(low+0.45*delta), start=rounded(low+0.55*delta);
    if (end<low || start>high || end>=start) {
      end=low+0.45*delta;
      start=low+0.55*delta;
    }
    if (end>=start) return [low,high];
    return [end,start];
  }
  for (const {row,positions,ties,ambiguousSignal} of edges.values()) {
    if (ambiguousSignal || row.unplaced || ties) {
      row.note=ties?'数模信号沿边坐标重合，请先核对位置。':
        ambiguousSignal?'存在非唯一映射，请先核对端口和管脚。':'缺少沿边坐标，暂不建议分段。';
      continue;
    }
    if (!positions.size) {
      row.note='暂无可定位的数模信号。';
      continue;
    }
    const sorted=[...positions.entries()].sort((a,b)=>a[0]-b[0]);
    const sections=[];
    let from=null;
    for (let i=1;i<sorted.length;i++) {
      const [x,kind]=sorted[i-1],[y,next]=sorted[i];
      if (kind===next) continue;
      const [end,start]=boundary(x,y);
      sections.push({side:row.side,kind,from,to:end});
      from=start;
    }
    sections.push({side:row.side,kind:sorted[sorted.length-1][1],from,to:null});
    if (sections.some(s=>s.to!==null && s.from!==null && s.from>=s.to)) {
      row.note='相邻中心坐标过近，无法可靠拆分闭区间。';
      continue;
    }
    row.note=sections.length===1 ? `建议整侧作为${labels[sections[0].kind]}区。` :
      `可按 ${axis(row.side).toUpperCase()} 递增方向划分为 ${sections.length} 段。`;
    suggested.push(...sections);
  }
  return {issues,rows,suggested};
}
