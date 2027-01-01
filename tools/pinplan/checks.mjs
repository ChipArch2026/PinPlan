import { inspectOA } from './oa-audit.mjs';
import { inspectCells } from './asic.mjs';
import { inspectBonds } from './bondcheck.mjs';
import { inspectRails } from './rails.mjs';
import { inspectZones } from './zones.mjs';
import { inspectProtection } from './protection.mjs';
// PinPlan checks only evidence in the supplied tables. No device-family defaults.
const pinRules = (() => {
  const digital = row => row.kind === 'io' || row.kind === 'clock';
  const supply = row => row.kind === 'power' || row.kind === 'ground';
  const directions = new Set(['input', 'output', 'inout']);
  const polarities = new Set(['P', 'N']);
  const unique = values => [...new Set(values.filter(Boolean))];
  const standards = pin => new Set((pin.standards || '').split('|').map(s => s.trim()).filter(Boolean));
  const number = value => /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(value) && Number.isFinite(+value) ? +value : NaN;
  const validVoltage = row => {
    const v = number(row.voltage);
    return row.kind === 'ground' ? v === 0 : (digital(row) ? v > 0 : Number.isFinite(v) && v !== 0);
  };
  function group(rows, key) {
    const groups = new Map();
    for (const row of rows) {
      if (!row[key]) continue;
      if (!groups.has(row[key])) groups.set(row[key], []);
      groups.get(row[key]).push(row);
    }
    return groups;
  }

  function analyze({ports, pins}) {
    const issues = [];
    const byPin = new Map(pins.map(pin => [pin.pin, pin]));
    const users = group(ports, 'pin');
    const usedBy = ids => ids.flatMap(id => (users.get(id) || []).map(p => p.name));
    const emit = (level, code, message, names = [], ids = []) => {
      issues.push({level, code, message, ports: unique(names), pins: unique(ids)});
    };
    const physical = (level, code, message, rows) => {
      const ids = rows.map(r => r.pin);
      emit(level, code, message, usedBy(ids), ids);
    };
    if (!ports.length) emit('unknown', 'NO_PORTS', '请添加端口或导入端口表。');
    if (!pins.length) emit('unknown', 'NO_PINS', '请导入封装管脚表。');

    for (const [id, rows] of users) {
      if (rows.length > 1) {
        emit('error', 'PIN_CONFLICT', `管脚 ${id} 同时分配给 ${rows.length} 个端口，请保留一个绑定。`, rows.map(r => r.name), [id]);
      }
    }
    for (const [pad, rows] of group(pins, 'pad')) {
      if (rows.length > 1) physical('error', 'PAD_CONFLICT', `PAD ${pad} 对应多个封装管脚，请核对映射。`, rows);
    }

    // Only digital banks share a declared IO supply. An assignment can fill a
    // gap for detecting contradictions, never for proving a missing voltage.
    for (const [bank, rows] of group(pins.filter(digital), 'bank')) {
      const values = new Set(), requested = new Set();
      for (const pin of rows) {
        if (validVoltage(pin)) values.add(number(pin.voltage));
        for (const port of users.get(pin.pin) || []) {
          if (!digital(port) || !validVoltage(port)) continue;
          requested.add(number(port.voltage));
          if (!validVoltage(pin)) values.add(number(port.voltage));
        }
      }
      if (values.size > 1 || requested.size > 1) {
        physical('error', 'BANK_VOLTAGE', `Bank ${bank} 的 IO 供电要求不一致，请核对供电分组。`, rows);
      }
    }

    function checkPairs(rows, logical) {
      const side = logical ? '端口' : '管脚';
      function report(level, code, message, members) {
        if (logical) emit(level, code, message, members.map(m => m.name), members.map(m => m.pin));
        else physical(level, code, message, members);
      }
      for (const row of rows) {
        if (row.polarity && !row.pair) {
          report('unknown', 'PAIR_MISSING', `${side} ${logical ? row.name : row.pin} 已有极性，请补充差分组名。`, [row]);
        }
      }
      for (const [pair, members] of group(rows, 'pair')) {
        const label = `${side}差分组 ${pair}`;
        if (members.length !== 2) {
          report(members.length > 2 ? 'error' : 'unknown', 'PAIR_SIZE', `${label} 需要一对 P/N，当前有 ${members.length} 个成员。`, members);
          continue;
        }
        const [a, b] = members;
        if (!a.polarity || !b.polarity) {
          report('unknown', 'POLARITY_MISSING', `${label} 缺少 P/N 极性。`, members);
        } else if (a.polarity === b.polarity || !members.every(r => polarities.has(r.polarity))) {
          report('error', 'PAIR_POLARITY', `${label} 需要一个 P 端和一个 N 端。`, members);
        }
        if (logical) {
          if (members.some(supply) || ['kind','direction','standard'].some(key => a[key] && b[key] && a[key] !== b[key]) ||
              (members.every(validVoltage) && number(a.voltage) !== number(b.voltage))) {
            report('error', 'PAIR_PROPERTIES', `${label} 请核对信号类型、方向、电压和 IO 标准是否一致。`, members);
          }
          const first = byPin.get(a.pin), second = byPin.get(b.pin);
          if (first?.pair && second?.pair && first.pair !== second.pair) {
            report('error', 'PAIR_SPLIT', `${label} 分别绑定到 ${first.pair} 和 ${second.pair}，请使用同一对管脚。`, members);
          }
        } else if (a.bank && b.bank && a.bank !== b.bank) {
          report('error', 'PAIR_BANK', `${label} 跨越 Bank ${a.bank} 和 ${b.bank}，请核对分组。`, members);
        }
      }
    }
    checkPairs(pins, false);
    checkPairs(ports, true);

    for (const port of ports) {
      const pin = byPin.get(port.pin);
      const error = (code, message) => emit('error', code, message, [port.name], [port.pin]);
      const unknown = (code, message) => emit('unknown', code, message, [port.name], [port.pin]);
      const require = (value, code, label) => {
        if (!value) unknown(code, `${label} 未声明，请补充资料。`);
      };
      const checkFields = (row, isPort) => {
        const label = isPort ? `端口 ${port.name}` : `管脚 ${pin.pin}`;
        require(row.kind, 'KIND_MISSING', `${label} 的类型`);
        if (!row.kind || row.kind === 'reserved') return;
        if (!digital(row) && !supply(row) && row.kind !== 'analog') error('INVALID_KIND', `${label} 的类型无法识别。`);
        if (!row.voltage) unknown('VOLTAGE_MISSING', `${label} 缺少明确电压。`);
        else if (!validVoltage(row)) {
          const rule = row.kind === 'ground' ? '应为 0 V' : digital(row) ? '应为正电压' : '应为非零电压';
          error('INVALID_VOLTAGE', `${label} 的电压无效，${rule}。`);
        }
        if (!supply(row)) {
          require(row.direction, 'DIRECTION_MISSING', `${label} 的方向`);
          if (row.direction && !directions.has(row.direction)) error('INVALID_DIRECTION', `${label} 的方向无法识别。`);
        }
        if (digital(row)) {
          if (isPort) require(row.standard, 'STANDARD_MISSING', `${label} 的 IO 标准`);
          else {
            require(row.bank, 'BANK_MISSING', `${label} 的 Bank`);
            require(standards(row).size, 'STANDARDS_MISSING', `${label} 支持的 IO 标准`);
          }
        }
      };
      checkFields(port, true);
      if (digital(port) && !port.pair && !port.polarity &&
          /^(?:DIFF_|(?:BLVDS|LVDS|MINI_LVDS|RSDS|TMDS|SUB_LVDS|PPDS)(?:_|$))/i.test(port.standard)) {
        unknown('DIFF_GROUP_REQUIRED', `端口 ${port.name} 使用 ${port.standard}，请补齐差分组与 P/N 两端。`);
      }
      if (port.kind === 'reserved') error('RESERVED', `端口 ${port.name} 不可声明为保留脚。`);
      if (port.drive && !(number(port.drive) > 0)) error('INVALID_DRIVE', `端口 ${port.name} 的驱动电流应为正数，单位 mA。`);
      if (port.slew && !['FAST', 'SLOW'].includes(port.slew)) error('INVALID_SLEW', `端口 ${port.name} 的转换速率应为 FAST 或 SLOW。`);
      if (port.pull && !['UP', 'DOWN', 'NONE'].includes(port.pull)) error('INVALID_PULL', `端口 ${port.name} 的上下拉选项无效。`);
      if (port.direction === 'input' && (port.drive || port.slew)) {
        error('INPUT_DRIVE', `输入端口 ${port.name} 不可设置输出驱动或转换速率。`);
      }
      if ((supply(port) || port.kind === 'analog') && (port.standard || port.drive || port.slew || (port.pull && port.pull !== 'NONE'))) {
        error('NON_DIGITAL', `端口 ${port.name} 为模拟、电源或地，请移除数字 IO 属性。`);
      }
      if (!port.pin) {
        unknown('UNASSIGNED', `端口 ${port.name} 尚未分配管脚。`);
        continue;
      }
      if (!pin) {
        error('UNKNOWN_PIN', `封装表中找不到 ${port.name} 绑定的管脚 ${port.pin}。`);
        continue;
      }
      if (pin.kind === 'reserved') {
        error('RESERVED', `管脚 ${pin.pin} 已保留，请改绑 ${port.name}。`);
        continue;
      }
      checkFields(pin, false);
      if (port.kind && pin.kind && port.kind !== pin.kind) {
        error('KIND', `${port.name} 需要 ${port.kind} 管脚，${pin.pin} 为 ${pin.kind}。`);
      }
      if (!supply(port) && !supply(pin) && port.direction && pin.direction && pin.direction !== 'inout' && pin.direction !== port.direction) {
        error('DIRECTION', `${port.name} 的方向为 ${port.direction}，${pin.pin} 仅支持 ${pin.direction}。`);
      }
      if (validVoltage(port) && validVoltage(pin) && number(port.voltage) !== number(pin.voltage)) {
        error('VOLTAGE', `${port.name} 要求 ${port.voltage} V，${pin.pin} 标注为 ${pin.voltage} V。`);
      }
      if (digital(port) && digital(pin)) {
        const allowed = standards(pin);
        if (port.standard && allowed.size && !allowed.has(port.standard)) {
          error('STANDARD', `管脚 ${pin.pin} 支持的标准中没有 ${port.standard}。`);
        }
        if (port.drive) {
          if (!pin.maxDrive) unknown('MAX_DRIVE_MISSING', `管脚 ${pin.pin} 未提供最大驱动电流。`);
          else if (!(number(pin.maxDrive) > 0)) error('INVALID_MAX_DRIVE', `管脚 ${pin.pin} 的驱动上限应为正数，单位 mA。`);
          else if (number(port.drive) > number(pin.maxDrive)) error('DRIVE', `${port.name} 要求 ${port.drive} mA，超过 ${pin.pin} 的 ${pin.maxDrive} mA 上限。`);
        }
      }
      if (port.pair) {
        if (!pin.pair || !pin.polarity) unknown('PAIR_CAPABILITY', `管脚 ${pin.pin} 缺少完整差分组及极性信息。`);
        if (pin.polarity && port.polarity && pin.polarity !== port.polarity) {
          error('POLARITY', `${port.name} 为 ${port.polarity} 端，${pin.pin} 为 ${pin.polarity} 端。`);
        }
      }
    }
    return issues;
  }

  function disputedBanks({pins,ports}) {
    const byPin = new Map(pins.map(pin => [pin.pin, pin]));
    const disputed = new Set();
    for (const port of ports) {
      const pin = byPin.get(port.pin);
      if (pin && digital(port) && digital(pin) && validVoltage(port) && validVoltage(pin) && +port.voltage !== +pin.voltage) {
        disputed.add(pin.bank);
      }
    }
    return disputed;
  }
  // This is a conservative first fit in file order. Reuse the same checks to
  // disqualify bad source rows, then compare cached capabilities per candidate.
  function suggest(project) {
    const compatible = padMatcher(project);
    const ports = project.ports.map(port => ({...port}));
    const pins = project.pins.map(pin => ({...pin}));
    const blockedPorts = new Set();
    const blockedPins = new Set(ports.map(port => port.pin).filter(Boolean));
    for(const w of project.oa?.wires||[])blockedPins.add(w.pin);
    for (const issue of analyze(project)) {
      if (issue.code === 'UNASSIGNED') continue;
      for (const name of issue.ports) blockedPorts.add(name);
      for (const id of issue.pins) blockedPins.add(id);
    }
    const byPin = new Map(pins.map(pin => [pin.pin, pin]));
    const disputed = disputedBanks(project);
    const available = new Map();
    for (const pin of pins) {
      if (blockedPins.has(pin.pin) || !digital(pin) || !pin.bank || disputed.has(pin.bank) || !validVoltage(pin) || !directions.has(pin.direction)) continue;
      const allowed = standards(pin);
      if (allowed.size) available.set(pin.pin, {pin, allowed, voltage: number(pin.voltage), max: number(pin.maxDrive)});
    }
    const unbound = p => digital(p) && !p.locked && !p.pin && !blockedPorts.has(p.name);
    function fits(port, entry) {
      return entry && port.kind === entry.pin.kind && +port.voltage === entry.voltage &&
        (entry.pin.direction === 'inout' || entry.pin.direction === port.direction) &&
        entry.allowed.has(port.standard) && (!port.drive || +port.drive <= entry.max) && compatible(port,entry.pin);
    }
    function assign(port, pin) {
      port.pin = pin.pin;
      available.delete(pin.pin);
    }
    const pairs = group(pins, 'pair');
    for (const members of group(ports, 'pair').values()) {
      if (members.length !== 2 || members.some(p => !digital(p) || blockedPorts.has(p.name) || (!p.pin && p.locked))) continue;
      const [a,b] = members;
      if (a.pin && b.pin) continue;
      const fixed = byPin.get(a.pin || b.pin);
      const candidates = fixed ? [pairs.get(fixed.pair)] : pairs.values();
      for (const pair of candidates) {
        if (pair?.length !== 2) continue;
        const x = pair[0].polarity === a.polarity ? pair[0] : pair[1];
        const y = x === pair[0] ? pair[1] : pair[0];
        if ((a.pin ? a.pin === x.pin : fits(a, available.get(x.pin))) &&
            (b.pin ? b.pin === y.pin : fits(b, available.get(y.pin)))) {
          if (!a.pin) assign(a, x);
          if (!b.pin) assign(b, y);
          break;
        }
      }
    }
    // Available pins only decrease. Repeating an unsuccessful search for
    // identical bus lanes cannot yield a different answer.
    const failed = new Set();
    for (const port of ports) {
      if (!unbound(port) || port.pair) continue;
      const key = JSON.stringify([port.kind, port.voltage, port.direction, port.standard, port.drive]);
      if (failed.has(key)) continue;
      for (const entry of available.values()) {
        if (fits(port, entry)) {
          assign(port, entry.pin);
          break;
        }
      }
      if (!port.pin) failed.add(key);
    }
    return {...project, pins, ports};
  }
  return {analyze, suggest, disputedBanks};
})();

// Physical designs with a pad table have a second, independent electrical
// contract. Reuse the library checks for both manual and automatic choices.
export function padMatcher(project) {
  const a=project.asic;
  const zones=(project.policy?.zones||[]).filter(z=>z.kind!=='mixed');
  if(!a?.pads.length)return port=>!zones.some(z=>z.kind===(port.kind==='analog'?'digital':'analog')&&['io','clock','analog'].includes(port.kind));
  const pads=new Map(a.pads.map(p=>[p.pad,p])),cells=new Map(a.cells.map(c=>[c.cell,c]));
  const prohibited=new Map();
  for(const z of zones){
    if(!prohibited.has(z.side))prohibited.set(z.side,[]);
    prohibited.get(z.side).push(z);
  }
  const zoneCache=new Map();
  function inZone(pad,port){
    if(!zones.length||!['io','clock','analog'].includes(port.kind))return true;
    const kind=port.kind==='analog'?'analog':'digital',key=pad.pad+'|'+kind;
    if(!zoneCache.has(key)){
      const t='NS'.includes(pad.side)?pad.x:pad.y;
      const rules=pad.side?prohibited.get(pad.side)||[]:zones;
      zoneCache.set(key,!rules.some(r=>r.kind!==kind&&(!pad.side||!Number.isFinite(t)||
        t>=(r.from??-Infinity)&&t<=(r.to??Infinity))));
    }
    return zoneCache.get(key);
  }
  const cache=new Map();
  return (port,pin)=>{
    const pad=pads.get(pin.pad),cell=cells.get(pad?.cell);
    if(!pad||!cell||!inZone(pad,port))return false;
    let group=cache.get(port);
    if(!group){group=new Map();cache.set(port,group)}
    if(!group.has(cell)){
      const sample={pins:[pin],ports:[{...port,pin:pin.pin}],asic:{pads:[pad],cells:[cell]}};
      group.set(cell,inspectCells(sample).length===0);
    }
    return group.get(cell);
  };
}

// A bad spare declaration is a problem with the input table. It cannot
// invalidate the count of an already wired contact on this rail.
function checkSpareSites(project,review){
  const owners=new Map(project.ports.filter(p=>p.pin).map(p=>[p.pin,p.name]));
  const pins=new Map(project.pins.map(p=>[p.pin,p]));
  for(const [index,rail] of project.policy.rails.entries()){
    const members=new Set(rail.ports),row=review.rows[index];
    for (const id of rail.slots||[]) {
      const pin=pins.get(id),owner=owners.get(id);
      function flag(code,reason,level='error'){
        if(row.status==='ok'||level==='error')row.status=level;
        review.issues.push({level,code:'RAIL_SLOT_'+code,net:rail.net,pins:[id],
          ports:owner?[owner]:[],message:rail.net+'　备用管脚 '+id+reason});
      }
      if(!pin)flag('UNKNOWN',' 不在封装表中。');
      else if(owner&&!members.has(owner))flag('OCCUPIED',' 已被其他网络或信号占用。');
      else if(pin.kind!==rail.kind||rail.voltage&&pin.voltage&&Number(pin.voltage)!==Number(rail.voltage))
        flag('TYPE',' 的用途或声明电压不匹配。');
      else if(!pin.voltage)flag('VOLTAGE',' 缺少电压声明。','unknown');
    }
  }
}

export function assessProject(project) {
  const issues=pinRules.analyze(project);
  const geometry=project.asic?inspectBonds(project):null;
  if(geometry)for(const issue of [...inspectCells(project),...geometry.issues])issues.push({...issue,scope:'asic'});
  if(!geometry&&project.oa?.openings)issues.push({level:'unknown',code:'MULTI_NO_ASIC',message:'需补充 ASIC 资料才能核对逐线焊窗及封装落点。',scope:'oa',ports:[],pins:[]});
  const checked={issues,geometry};
  if(project.oa){
    checked.oaAudit=inspectOA(project);
    for(const i of checked.oaAudit.issues)issues.push({...i,scope:'oa'});
  }
  if(!project.policy)return checked;
  const planning={rails:inspectRails(project,geometry),zones:inspectZones(project),paths:inspectProtection(project)};
  checkSpareSites(project,planning.rails);
  for(const [section,{issues:findings}] of Object.entries(planning)){
    for(const issue of findings){
      const result={...issue,scope:'policy',section};
      if(section==='paths'&&issue.pathIndices?.length>1){
        const affected=issue.pathIndices.map(i=>planning.paths.rows[i]);
        result.ports=[...new Set([...issue.ports,...affected.map(r=>r.port)].filter(Boolean))];
        result.pins=[...new Set([...issue.pins,...affected.map(r=>r.pin)].filter(Boolean))];
      }
      issues.push(result);
    }
  }
  return {...checked,planning};
}

export function analyze(project) {
  return assessProject(project).issues;
}

export function suggest(project) {
  return pinRules.suggest(project);
}

export function disputedBanks(project) {
  return pinRules.disputedBanks(project);
}

