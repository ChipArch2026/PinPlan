import { inspectBonds } from './bondcheck.mjs';

// Per-rail, static allocation only. A matching voltage never establishes net
// identity. Neither a digital output's drive strength nor a cell's maxDrive
// is a derated current limit for a package connection.
export function inspectRails(project,geometry) {
  const rows=[], issues=[], result={rows,issues};
  if (!project.policy) return result;
  const rules=project.policy.rails||[], a=project.asic||{};
  // Count each independently assigned primary site at most once. An
  // additional landing never increases the per-pin budget.
  const covered=project.oa?.openings?new Set((geometry||inspectBonds(project)).wires
    .filter(w=>w.pin===w.primaryPin&&!w.code&&Number.isFinite(w.length)&&w.length>0).map(w=>w.pin)):null;
  const unique=list=>[...new Set(list.filter(Boolean))];
  const known=value=>value!==null&&value!==undefined&&value!=='';
  const point=r=>Number.isFinite(r?.x)&&Number.isFinite(r?.y);
  const position=r=>point(r)?r.x+','+r.y:'';
  const directions=[...'WSEN'];
  const sideOf=pad=>directions.includes(pad?.side)?pad.side:'';
  const by=(list,key)=>new Map((list||[]).map(r=>[r[key],r]));
  const ports=by(project.ports,'name'), pins=by(project.pins,'pin');
  const pads=by(a.pads,'pad'),cells=by(a.cells,'cell'),leads=by(a.leads,'pin');
  function counts(list,read) {
    const out=new Map();
    for (const r of list||[]) {
      const key=read(r);
      if (key) out.set(key,(out.get(key)||0)+1);
    }
    return out;
  }
  const claims=counts(rules.flatMap(r=>r.ports),name=>name);
  const pinUsers=counts(project.ports,r=>r.pin);
  const padUsers=counts(project.pins,r=>r.pad);
  const startUsers=counts(a.pads,position),endUsers=counts(a.leads,position);
  // Both mA values have at most six fractional digits after normalization.
  // Use integer nA so 0.07/0.01 needs 7 contacts, while 0.070001 needs 8.
  function minimum(load,limit) {
    const n=Math.round(load*1e6), d=Math.round(limit*1e6);
    if (!Number.isSafeInteger(n)||!Number.isSafeInteger(d)||d===0||(load>0&&n===0)) return null;
    return Number((BigInt(n)+BigInt(d)-1n)/BigInt(d));
  }
  for (const rule of rules) {
    const {net,kind,voltage,load,limit,minPins}=rule;
    const requestedSides=unique([...(rule.sides||'')]).join('');
    const members=unique(rule.ports);
    const allPins=unique(members.map(name=>ports.get(name)?.pin));
    const valid=[], unbound=[], uncertain=[], occupied=new Set(), possibleSides=new Set(), seenVoltages=new Set();
    let unknownSides=0, status='ok';
    function emit(level,code,text,names=members,ids=allPins) {
      if (level==='error'||status==='ok') status=level;
      issues.push({level,code,net,message:net+'　'+text,ports:names,pins:ids});
    }
    const bounds=[];
    if (requestedSides) bounds.push(requestedSides.length);
    if (known(minPins)) {
      if (Number.isSafeInteger(minPins)&&minPins>=0) bounds.push(minPins);
      else emit('error','RAIL_MIN_PINS','最少管脚数应为非负整数。');
    }
    const loadKnown=known(load), limitKnown=known(limit);
    let loadPins=null;
    if ((loadKnown&&(!Number.isFinite(load)||load<0))||(limitKnown&&(!Number.isFinite(limit)||limit<=0))) {
      emit('error','RAIL_BUDGET_VALUE','总预算应为非负数，每脚降额限值应为正数，单位 mA。');
    } else if (loadKnown&&limitKnown) {
      loadPins=minimum(load,limit);
      if (loadPins===null) emit('unknown','RAIL_RATIO','预算与限值的比值超出可安全计数范围，请核对单位。');
      else bounds.push(loadPins);
    } else if (loadKnown!==limitKnown) {
      emit('unknown','RAIL_BUDGET_PARTIAL','缺少'+(loadKnown?'每脚降额限值':'总电流预算')+'，无法核对电流需求。');
    } else if (!bounds.length) {
      emit('unknown','RAIL_RULE_MISSING','没有给出最少管脚数、分边要求或完整的电流预算。');
    }
    const required=bounds.length?Math.max(...bounds):null;
    const voltageKnown=known(voltage);
    const validVoltage=v=>Number.isFinite(Number(v))&&(kind==='ground'?Number(v)===0:Number(v)!==0);
    if (!voltageKnown) emit('unknown','RAIL_VOLTAGE_MISSING','未声明网络电压，无法确认供电归属。');
    else if (!validVoltage(voltage)) emit('error','RAIL_VOLTAGE','地网必须为 0 V，电源网必须为非零电压。');
    if (!members.length) emit('unknown','RAIL_MEMBERS_MISSING','未指定该网络的端口。');
    for (const name of members) {
      const port=ports.get(name), id=port?.pin, pin=pins.get(id);
      const pad=pads.get(pin?.pad),cell=cells.get(pad?.cell),lead=leads.get(id);
      const side=sideOf(pad);
      let invalid=false, pending=false;
      function flag(level,code,text) {
        if (level==='error') invalid=true;
        else pending=true;
        emit(level,code,name+'　'+text,[name],id?[id]:[]);
      }
      if (claims.get(name)>1) flag('error','RAIL_MEMBER_SHARED','同一端口被重复列入供电规则。');
      if (!port) {
        flag('error','RAIL_PORT_MISSING','约束表中不存在该端口。');
        unbound.push(name);
        continue;
      }
      const sources=[['端口',port],['管脚',pin],['单元',cell]].filter(([,r])=>r);
      const conflicts=sources.filter(([,r])=>r.kind&&r.kind!==kind).map(([label])=>label);
      if (conflicts.length) flag('error','RAIL_KIND',conflicts.join('、')+'的类型与网络不一致。');
      const values=sources.map(([,r])=>r.voltage).concat(voltage).filter(known);
      if (!voltageKnown) for (const v of values) seenVoltages.add(Number(v));
      if (values.some(v=>!validVoltage(v))||new Set(values.map(Number)).size>1) {
        flag('error','RAIL_VOLTAGE','端口、管脚、IO 单元或网络电压无效或不一致。');
      }
      if (!id||!pin) {
        if (!id) flag('unknown','RAIL_UNBOUND','尚未分配管脚。');
        else flag('error','RAIL_PIN_MISSING','找不到管脚 '+id+'。');
        unbound.push(name);
        continue;
      }
      if (pinUsers.get(id)>1||padUsers.get(pin.pad)>1||
          startUsers.get(position(pad))>1||endUsers.get(position(lead))>1) {
        flag('error','RAIL_RESOURCE_SHARED','管脚、PAD 或键合端点重复占用，未计入有效接点。');
      }
      const missing=[];
      if (covered&&!covered.has(id)) missing.push('主脚的有效逐线落点');
      if (!pin.pad||!pad) missing.push('PAD 绑定');
      else {
        if (!cell) missing.push('IO 单元资料');
        if (!point(pad)) missing.push('PAD 中心');
      }
      if (!point(lead)) missing.push('内引线落点');
      else if (point(pad)&&position(lead)===position(pad)) {
        flag('error','RAIL_ENDPOINT','PAD 与内引线落点重合。');
      }
      for (const [label,r] of sources) {
        if (!r.kind) missing.push(label+'类型');
        if (!known(r.voltage)) missing.push(label+'电压');
      }
      if (missing.length) flag('unknown','RAIL_EVIDENCE','缺少'+missing.join('、')+'，暂不计入有效接点。');
      if (!voltageKnown) pending=true;
      if (invalid||pending) {
        unbound.push(name);
        if (!invalid) {
          uncertain.push(name);
          if (side) possibleSides.add(side);
          else unknownSides++;
        }
        continue;
      }
      valid.push(id);
      if (side) occupied.add(side);
      else {
        unknownSides++;
        emit('unknown','RAIL_SIDE_MISSING',name+'　缺少 PAD 所在边，无法核实分布。',[name],[id]);
      }
    }
    if (seenVoltages.size>1) emit('error','RAIL_VOLTAGE_MIXED','同一网络各接点的电压声明不一致。');
    const assigned=valid.length;
    const missing=required===null?null:Math.max(required-assigned,0);
    const sides=directions.filter(s=>occupied.has(s)).join('');
    const missingSides=[...requestedSides].filter(s=>!occupied.has(s)).join('');
    if (missing) {
      const certain=uncertain.length<missing;
      emit(certain?'error':'unknown','RAIL_COUNT','至少需要 '+required+' 根，已核实 '+assigned+' 根。'+
        (certain?'当前有效绑定不足。':'其余接点资料不全，数量待核实。'));
    }
    if (missingSides) {
      const certain=[...missingSides].filter(s=>!possibleSides.has(s)).length>unknownSides;
      emit(certain?'error':'unknown','RAIL_SIDES',missingSides.split('').join('、')+
        (certain?' 边未满足每边至少一根的要求。':' 边的接点覆盖尚未核实。'));
    }
    rows.push({net,kind,voltage,load,limit,minPins,loadPins,requestedSides,assigned,required,missing,
      sides,missingSides,pins:valid,unbound,uncertain,status});
  }
  for (const port of project.ports) {
    if (!['power','ground'].includes(port.kind)||claims.has(port.name)) continue;
    issues.push({level:'unknown',code:'RAIL_NOT_COVERED',net:'',message:port.name+' 未纳入任何电源或地网，请明确网络归属。',
      ports:[port.name],pins:port.pin?[port.pin]:[]});
  }
  return result;
}
