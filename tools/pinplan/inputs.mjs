import { normalizeOA } from './oa-input.mjs';
import { normalizePolicy } from './policy.mjs';
import { normalizeAsic } from './asic.mjs';
import { normalizeLanding, normalizeDie } from './landing-input.mjs';
import { normalizeRegions } from './region-input.mjs';
import { normalizeTolerances } from './tolerance-input.mjs';
import { normalizeWireSpacing } from './spacing-input.mjs';
import { normalizeWireSweep } from './sweep-input.mjs';
import { normalizeWireLoops } from './loop-input.mjs';
import { normalizePackageSpace } from './space-input.mjs';
import { normalizeAssembly } from './assembly-input.mjs';
import { normalizeAnchors } from './anchor-input.mjs';
// PinPlan's input boundary. No eval, macro expansion, device database or hidden defaults.
const ppRows = 4096;
const ppText = 4 * 1024 * 1024;
const ppPortFields = 'name direction kind voltage standard drive slew pull pair polarity pin locked'.split(' ');
const ppPinFields = 'pin pad bank voltage kind direction standards pair polarity maxDrive'.split(' ');
const ppAliases = {
  name: ['port','portname','signal','端口名','端口','端口名称','信号','信号名','信号名称'],
  pin: ['packagepin','pinno','pinnumber','管脚','管脚号','管脚编号','引脚','引脚号','引脚编号','封装管脚','封装引脚','球号'],
  pad: ['padname','焊盘','焊盘名','焊盘号','焊垫'],
  bank: ['iobank','组','电压域','电源域','分组','管脚组'],
  voltage: ['voltagev','vccio','vcciov','电压','电压v','供电电压','供电电压v'],
  kind: ['type','类型','用途','类别','管脚类型','引脚类型','信号类型','io类型'],
  direction: ['dir','方向','信号方向','端口方向','管脚方向'],
  standard: ['iostandard','standards','标准','io标准','电平标准','接口标准'],
  standards: ['iostandards','iostandard','standard','标准','io标准','电平标准','支持标准','支持的io标准','允许标准','允许的io标准','可用标准'],
  pair: ['diffpair','差分组','差分对','差分对名','差分对组'],
  polarity: ['极性','差分极性'],
  drive: ['drivema','驱动','驱动ma','驱动电流','驱动电流ma'],
  maxDrive: ['maxdrivema','最大驱动','最大驱动ma','最大驱动电流','最大驱动电流ma'],
  slew: ['slewrate','转换速率','边沿','压摆率','边沿速率'],
  pull: ['上下拉','上拉/下拉','拉电阻','偏置'],
  locked: ['lock','锁定','已锁定','是否锁定']
};
const ppPortPattern = /^[A-Za-z_][A-Za-z0-9_$]*(?:\[(?:0|[1-9]\d*)\])?$/;
const ppTypeNames = { '数字':'io','普通':'io','时钟':'clock','模拟':'analog','电源':'power','地':'ground','地线':'ground','保留':'reserved' };
const ppDirNames = { '输入':'input','输出':'output','双向':'inout', in:'input',out:'output','i/o':'inout',bidir:'inout' };

function ppSource(text) {
  if (typeof text !== 'string' || text.length > ppText) throw Error('需要不超过 4 Mi 字符的 UTF-8 文本');
  if (text.includes('\uFFFD') || text.includes('\0')) throw Error('文本含无效字符，请另存为 UTF-8');
  return text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
}
function ppObject(raw, fields, label) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw Error(label + '应为对象');
  for (const key of Object.keys(raw)) {
    if (!fields.includes(key)) throw Error(label + '含未知字段 ' + key.slice(0, 60));
  }
}
function ppValue(raw, field, label) {
  const err = why => { throw Error(label + ' ' + field + ' ' + why); };
  if (typeof raw === 'number' && Number.isFinite(raw) && ['bank','pad','pin','drive','maxDrive','voltage','locked','pair'].includes(field)) raw = String(raw);
  if (field === 'locked' && typeof raw === 'boolean') return raw;
  if (typeof raw !== 'string') err('应为文本');
  let s = raw.trim();
  if (s.length > (field === 'standards' ? 512 : 128)) err('过长');
  if (/[\x00-\x1f\x7f-\x9f\u200B-\u200F\u2028-\u202E\u2066-\u2069\uFEFF\uFFFD]/.test(s) ||
      (/^[=+\-@]/.test(s.normalize('NFKC').trimStart()) && field !== 'voltage')) err('含控制字符或公式前缀');
  if (field === 'locked') {
    if (/^(?:true|yes|1|是|锁定)$/i.test(s)) return true;
    if (/^(?:false|no|0|否|未锁定)?$/i.test(s)) return false;
    err('应为 true 或 false');
  }
  if (!s) return field === 'kind' ? 'io' : '';
  switch (field) {
    case 'name':
      if (!ppPortPattern.test(s)) err('应为普通端口名或逐位名称，例如 data[3]');
      break;
    case 'pin':
      if (!/^[A-Za-z0-9_][A-Za-z0-9_.-]*$/.test(s)) err('应为管脚编号，例如 A1 或 12');
      s = s.toUpperCase();
      break;
    case 'direction':
      s = s.toLowerCase();
      if (Object.hasOwn(ppDirNames, s)) s = ppDirNames[s];
      if (!['input','output','inout'].includes(s)) err('应为 input、output 或 inout');
      break;
    case 'kind':
      s = s.toLowerCase();
      if (Object.hasOwn(ppTypeNames, s)) s = ppTypeNames[s];
      if (!['io','clock','analog','power','ground','reserved'].includes(s)) err('应为 io、clock、analog、power、ground 或 reserved');
      break;
    case 'standard':
    case 'standards': {
      const names = (field === 'standards' ? s.split('|') : [s]).map(x => x.trim());
      if (names.some(x => x.length > 128 || !/^[A-Za-z0-9_][A-Za-z0-9_.-]*$/.test(x))) err('标准名无效，多个可用标准用 | 分隔');
      s = [...new Set(names.map(x => x.toUpperCase()))].join('|');
      break;
    }
    case 'drive':
    case 'maxDrive':
    case 'voltage': {
      const isV = field === 'voltage';
      s = s.replace(isV ? /\s*v$/i : /\s*ma$/i, '');
      if (!/^-?(?:\d+(?:\.\d{0,6}0*)?|\.\d{1,6}0*)$/.test(s) || Math.abs(Number(s)) > 1e6 ||
          (!isV && Number(s) <= 0)) err(isV ? '应为十进制电压，单位 V，最多六位小数' : '应为正数，单位 mA，最多六位小数');
      s = String(Number(s));
      break;
    }
    case 'pull':
    case 'slew':
    case 'polarity': {
      const options = {pull:['UP','DOWN','NONE'],slew:['FAST','SLOW'],polarity:['P','N']}[field];
      s = s.toUpperCase();
      if (!options.includes(s)) err('应为 ' + options.join(' 或 '));
      break;
    }
  }
  return s;
}

function ppNormalizeRows(rows, ports, lines = null) {
  const fields = ports ? ppPortFields : ppPinFields;
  const title = ports ? '端口表' : '封装表';
  const id = ports ? 'name' : 'pin';
  if (!Array.isArray(rows) || rows.length > ppRows) throw Error(title + '应为不超过 4096 行的数组');
  const seen = new Map();
  const declarations = new Map();
  return Array.from(rows, (raw, i) => {
    const n = lines ? lines[i] : i + 1;
    const label = title + '第 ' + n + ' 行';
    ppObject(raw, fields, label);
    const row = {};
    for (const k of fields) row[k] = ppValue(Object.hasOwn(raw,k) ? raw[k] : '', k, label);
    if (!row[id]) throw Error(label + '缺少 ' + id);
    if (ports && row.kind === 'reserved') throw Error(label + '不能将端口设为保留脚');
    if (seen.has(row[id])) throw Error(label + '与第 ' + seen.get(row[id]) + ' 行重复 ' + row[id]);
    if (ports) {
      const base = row.name.split('[')[0], vector = base !== row.name;
      if (declarations.has(base) && declarations.get(base) !== vector)
        throw Error(label + ' 中的 ' + base + ' 不能同时作为标量和总线名称');
      declarations.set(base, vector);
    }
    seen.set(row[id],n);
    return row;
  });
}

export function normalizeProject(raw) {
  ppObject(raw, ['name','ports','pins','asic','policy','oa','landing','regions','die','tolerances','projection','wireSpacing','wireSweep','wireLoops','packageSpace','assembly','anchors'], '工程');
  const name = ppValue(raw.name, '工程名', '工程');
  if (!name) throw Error('工程名不能为空');
  const project={name, ports:ppNormalizeRows(raw.ports,true), pins:ppNormalizeRows(raw.pins,false)};
  if (Object.hasOwn(raw,'oa')) project.oa=normalizeOA(raw.oa);
  if (Object.hasOwn(raw,'policy')) project.policy=normalizePolicy(raw.policy);
  if (Object.hasOwn(raw,'asic')) project.asic=normalizeAsic(raw.asic);
  if (Object.hasOwn(raw,'landing')) {
    if (!project.asic) throw Error('启用封装落点规则需提供 ASIC 资料。');
    project.landing=normalizeLanding(raw.landing);
  }
  if(Object.hasOwn(raw,'regions')){
    if(!project.landing)throw Error('启用封装区域需先提供 landing 落点规则。');
    project.regions=normalizeRegions(raw.regions);
  }
  if(Object.hasOwn(raw,'die')){
    if(!project.landing)throw Error('启用裸片落点需先提供 landing 封装落点规则。');
    if(!project.oa?.openings||!project.oa.wires)throw Error('启用裸片落点需提供 oa.openings 焊窗表和 oa.wires 逐线表。');
    project.die=normalizeDie(raw.die);
  }
  if(Object.hasOwn(raw,'tolerances')){
    if(!project.die)throw Error('启用公差联检需先提供 die 裸片逐线规则。');
    project.tolerances=normalizeTolerances(raw.tolerances);
  }
  if(Object.hasOwn(raw,'projection')){
    if(typeof raw.projection!=='boolean')throw Error('projection 应为布尔值 true 或 false。');
    if(raw.projection){
      if(!project.tolerances)throw Error('启用投影联检需先提供 tolerances 逐线公差表。');
      project.projection=true;
    }
  }
  if(Object.hasOwn(raw,'wireSpacing')){
    if(!project.projection)throw Error('启用 wireSpacing 线距规则需先设定 projection 为 true。');
    project.wireSpacing=normalizeWireSpacing(raw.wireSpacing);
  }
  if(Object.hasOwn(raw,'wireSweep')){
    if(!project.wireSpacing)throw Error('启用 wireSweep 线扫规则需先提供 wireSpacing 线距规则。');
    project.wireSweep=normalizeWireSweep(raw.wireSweep);
  }
  if(Object.hasOwn(raw,'wireLoops')){
    if(!project.wireSpacing)throw Error('启用 wireLoops 三维线弧需先提供 wireSpacing 线距规则。');
    project.wireLoops=normalizeWireLoops(raw.wireLoops);
  }
  if(Object.hasOwn(raw,'packageSpace')){
    if(!project.wireLoops)throw Error('启用 packageSpace 封装结构需先提供 wireLoops 三维线弧。');
    project.packageSpace=normalizePackageSpace(raw.packageSpace);
  }
  if(Object.hasOwn(raw,'assembly')){
    if(!project.packageSpace)throw Error('启用 assembly 装配公差需先提供 packageSpace 封装结构。');
    project.assembly=normalizeAssembly(raw.assembly);
  }
  if(Object.hasOwn(raw,'anchors')){
    if(!project.assembly)throw Error('启用 anchors 双端定位联检需先提供 assembly 装配公差。');
    project.anchors=normalizeAnchors(raw.anchors);
  }
  return project;
}

// CSV allows a quoted cell with escaped double quotes. Embedded controls are not valid pin metadata.
function ppParseTable(text, ports) {
  const source = ppSource(text);
  const fields = ports ? ppPortFields : ppPinFields;
  const header = new Map();
  for (const k of fields) for (const alias of [k.toLowerCase(), ...ppAliases[k]]) header.set(alias,k);
  let columns;
  const rows = [], lines = [];
  let delimiter;
  let lineNo = 0;
  let start = 0;
  while (start < source.length) {
    let end = source.indexOf('\n',start);
    if (end < 0) end = source.length;
    const line = source.slice(start,end);
    lineNo++;
    start = end + 1;
    if (!line.trim() && !line.includes('\t')) continue;
    if (!delimiter) delimiter = line.includes('\t') && !line.includes(',') ? '\t' : ',';
    const cells = [];
    const fail = why => { throw Error('CSV 第 ' + lineNo + ' 行' + why); };
    if (line.length > 16384) fail('过长');
    let i = 0;
    for (;;) {
      if (cells.length >= fields.length) fail('列数过多');
      let value = '';
      while (line[i] === ' ') i++;
      if (line[i] === '"') {
        i++;
        for (;;) {
          if (i >= line.length) fail('有未闭合引号，字段不能跨行');
          if (line[i] !== '"') { value += line[i++]; continue; }
          i++;
          if (line[i] !== '"') break;
          value += '"';
          i++;
        }
        while (line[i] === ' ') i++;
        if (i < line.length && line[i] !== delimiter) fail('引号后有多余字符');
      } else {
        const pos = line.indexOf(delimiter,i);
        value = line.slice(i,pos < 0 ? line.length : pos);
        if (value.includes('"')) fail('引号位置错误');
        i += value.length;
      }
      cells.push(value.trim());
      if (i >= line.length) break;
      i++;
    }
    if (!columns) {
      columns = cells.map(x => {
        const key = header.get(x.toLowerCase().replace(/[\s_()（）-]/g,''));
        if (!key) fail('含未知列 ' + (x.slice(0,60) || '（空）'));
        return key;
      });
      if (new Set(columns).size !== columns.length) fail('有重复表头');
      if (!columns.includes(fields[0])) fail('缺少 ' + fields[0] + ' 列');
    } else {
      if (cells.length !== columns.length) fail('列数与表头不符');
      if (rows.length >= ppRows) fail('超出 4096 行上限');
      rows.push(Object.fromEntries(columns.map((key,j) => [key,cells[j]])));
      lines.push(lineNo);
    }
  }
  if (!columns) throw Error('CSV 缺少表头');
  return ppNormalizeRows(rows,ports,lines);
}
export function parsePorts(text) { return ppParseTable(text,true); }
export function parsePins(text) { return ppParseTable(text,false); }

function ppWriteTable(rows, ports) {
  const fields = ports ? ppPortFields : ppPinFields;
  const lines = [fields.join(',')];
  for (const row of ppNormalizeRows(rows,ports)) {
    lines.push(fields.map(key => {
      const value = String(row[key]);
      return /[",]/.test(value) ? '"' + value.replaceAll('"','""') + '"' : value;
    }).join(','));
  }
  const csv = lines.join('\r\n') + '\r\n';
  if (csv.length > ppText) throw Error('导出 CSV 超过 4 Mi 字符，请分表处理');
  return csv;
}
export function portsCSV(ports) { return ppWriteTable(ports,true); }
export function pinsCSV(pins) { return ppWriteTable(pins,false); }

// RTL port reader only. Refuse ambiguous declarations instead of guessing widths or dropping signals.
function ppCleanRTL(raw) {
  const text = ppSource(raw);
  const fragments = [];
  const tokens = /\/\/|\/\*|"/g;
  let mark = 0;
  let hit;
  while ((hit = tokens.exec(text))) {
    fragments.push(text.slice(mark,hit.index));
    let end;
    if (hit[0] === '//') {
      end = text.indexOf('\n',tokens.lastIndex);
      if (end < 0) end = text.length;
    } else if (hit[0] === '/*') {
      end = text.indexOf('*/',tokens.lastIndex);
      if (end < 0) throw Error('RTL 块注释未闭合');
      end += 2;
    } else {
      end = tokens.lastIndex;
      while (end < text.length && text[end] !== '"') {
        if (text[end] === '\n') throw Error('RTL 字符串未闭合');
        end += text[end] === '\\' ? 2 : 1;
      }
      if (end >= text.length) throw Error('RTL 字符串未闭合');
      end++;
    }
    fragments.push(hit[0] === '"' ? ' "" ' : ' ');
    tokens.lastIndex = mark = end;
  }
  fragments.push(text.slice(mark));
  const code = fragments.join('').replace(/^[ \t]*\x60(?:timescale[ \t]+\d+[ \t]*[munpf]?s[ \t]*\/[ \t]*\d+[ \t]*[munpf]?s|default_nettype[ \t]+\w+|resetall)[ \t]*$/gm,'');
  if (code.includes('\x60')) throw Error('RTL 包含宏或编译指令，请先预处理或提供端口 CSV');
  return code;
}
function ppSelectModule(code, top) {
  const modules = new Map();
  let active;
  for (const token of code.matchAll(/[A-Za-z0-9_$]+/g)) {
    if (token[0] === 'module') {
      if (active) throw Error('RTL 模块缺少 endmodule');
      const start = token.index + token[0].length;
      const name = /^\s*(?:(?:automatic|static)\s+)?([A-Za-z_][A-Za-z0-9_$]*)(?=\s|#|\(|;)/.exec(code.slice(start));
      if (!name) throw Error('无法识别 RTL 模块名');
      if (modules.has(name[1])) throw Error('重复模块 ' + name[1]);
      active = {name:name[1], start:start + name[0].length};
    } else if (token[0] === 'endmodule') {
      if (!active) throw Error('RTL 出现孤立的 endmodule');
      modules.set(active.name,code.slice(active.start,token.index));
      active = null;
    }
  }
  if (active) throw Error('模块 ' + active.name + ' 缺少 endmodule');
  if (!modules.size) throw Error('未找到 RTL module');
  if (!top && modules.size > 1) throw Error('存在多个模块，请指定顶层模块名，例如 ' + [...modules.keys()].slice(0,5).join('、'));
  if (top && !modules.has(top)) throw Error('未找到顶层模块 ' + top);
  return (top ? modules.get(top) : modules.values().next().value).trim();
}

function ppReadGroup(source) {
  if (source[0] !== '(') throw Error('RTL 模块需要括号包围的端口或参数表');
  let depth = 1;
  for (let i=1; i<source.length; i++) {
    if (source[i] === '(') depth++;
    if (source[i] === ')' && --depth === 0) return [source.slice(1,i),source.slice(i+1).trimStart()];
  }
  throw Error('RTL 模块括号未闭合');
}

const ppDirection = /^(input|output|inout)(?![A-Za-z0-9_$])/;
const ppIdentifier = /^[A-Za-z_][A-Za-z0-9_$]*$/;
const ppKeywords = new Set('input output inout wire tri logic bit reg signed unsigned var const integer real shortreal int time module endmodule parameter localparam ref interface always assign begin end'.split(' '));
function ppCheckName(name) {
  if (!ppIdentifier.test(name) || ppKeywords.has(name) || name.length > 128) {
    throw Error('不支持的 RTL 端口声明 ' + (name.slice(0,64) || '（空名称）') + '，请使用普通标识符和常数单维范围');
  }
  return name;
}
function ppDeclarations(text, table, ansi) {
  let prev;
  const items = text.split(',',ppRows + 1);
  if (items.length > ppRows) throw Error('RTL 端口超过 4096 行上限');
  for (const raw of items) {
    let name = raw.trim();
    const prefix = ppDirection.exec(name);
    if (prefix) {
      if (!ansi && prev) throw Error('非 ANSI 端口声明应分别以分号结束');
      name = name.slice(prefix[0].length).trimStart();
      for (const type of [/^(?:wire|tri|var)(?![A-Za-z0-9_$])/, /^(?:reg|logic|bit)(?![A-Za-z0-9_$])/, /^(?:signed|unsigned)(?![A-Za-z0-9_$])/]) {
        name = name.replace(type,'').trimStart();
      }
      prev = {direction:prefix[0]};
      if (name.startsWith('[')) {
        const range = /^\[\s*(\d+)\s*:\s*(\d+)\s*\]/.exec(name);
        if (!range) throw Error('不支持参数化或非常量位宽，请改用整数范围 [7:0] 或逐位端口 CSV');
        const left = Number(range[1]), right = Number(range[2]);
        if (Math.max(left,right) > 2147483647) throw Error('RTL 位索引超出范围');
        prev = {direction:prefix[0],left,right};
        name = name.slice(range[0].length).trimStart();
      }
    }
    if (!prev) throw Error('端口缺少方向，无法混用 ANSI 与非 ANSI 声明');
    ppCheckName(name);
    if (table.has(name)) throw Error('端口重复声明 ' + name);
    if (table.size === ppRows) throw Error('RTL 端口超过 4096 行上限');
    table.set(name,prev);
  }
}

// A legacy output can be declared separately as a reg or net. Never silently
// turn an ambiguous vector into a scalar port, even when the width appears later.
function ppNetPortRanges(statement, names, storage) {
  const type = /^(wire|tri|var|reg|logic|bit|int|integer|time)(?![A-Za-z0-9_$])/.exec(statement);
  if (!type) return;
  const tail = statement.slice(type[0].length).trimStart().replace(/^(?:(?:logic|bit|signed|unsigned)(?![A-Za-z0-9_$])\s*)*/,'');
  const dims = /^(?:\[[^\]]*\]\s*)+/.exec(tail)?.[0] || '';
  const range = /^\[\s*(\d+)\s*:\s*(\d+)\s*\]\s*$/.exec(dims);
  for (const part of tail.slice(dims.length).split(',')) {
    const ref = /^\s*([A-Za-z_][A-Za-z0-9_$]*)\s*(.*)/.exec(part);
    if (!ref || !names.has(ref[1])) continue;
    if (storage.has(ref[1]) || (dims && !range) || ['int','integer','time'].includes(type[0]) || ref[2].startsWith('[')) {
      throw Error('端口 ' + ref[1] + ' 的独立存储声明无法确定位宽，请改用完整的 ANSI 端口声明');
    }
    storage.set(ref[1],range ? {left:Number(range[1]),right:Number(range[2])} : {});
  }
}

// Function/task parameters are local, not members of a non-ANSI module's port list.
function ppBodyPorts(body, table, names) {
  let start = 0;
  let local = '';
  const storage = new Map();
  for (const tok of body.matchAll(/[A-Za-z0-9_$]+|;/g)) {
    const word = tok[0];
    if (word === 'task' || word === 'function') { local = 'end' + word; continue; }
    if (local) {
      if (word === local) { local = ''; start = tok.index + word.length; }
      continue;
    }
    if (word !== ';') continue;
    const statement = body.slice(start,tok.index).trim();
    start = tok.index + 1;
    if (ppDirection.test(statement)) {
      if (!names) throw Error('ANSI 端口列表与模块体混合声明，请核对方向');
      ppDeclarations(statement,table,false);
    } else if (names) ppNetPortRanges(statement,names,storage);
  }
  if (local) throw Error('RTL 模块缺少 ' + local);
  if (ppDirection.test(body.slice(start).trim())) throw Error('RTL 端口声明缺少分号');
  for (const [name,range] of storage) {
    const declared = table.get(name);
    if (declared && (declared.left !== range.left || declared.right !== range.right)) {
      throw Error('端口 ' + name + ' 的方向声明与独立存储声明位宽或范围不一致');
    }
  }
}

export function parseRTL(text,top='') {
  if (typeof top !== 'string') throw Error('顶层模块名称应为文本');
  let source = ppSelectModule(ppCleanRTL(text),top.trim());
  if (source.startsWith('#')) [,source] = ppReadGroup(source.slice(1).trimStart());
  if (source.startsWith(';')) throw Error('顶层模块没有端口');
  const [header,tail] = ppReadGroup(source);
  if (!tail.startsWith(';')) throw Error('模块端口表后缺少分号');
  if (!header.trim()) throw Error('顶层模块没有端口');
  if (header.length > ppRows * 256) throw Error('RTL 端口表过长');
  const ansi = ppDirection.test(header.trimStart());
  const table = new Map();
  if (ansi) ppDeclarations(header,table,true);
  const order = ansi ? [...table.keys()] : header.split(',',ppRows+1).map(s => ppCheckName(s.trim()));
  if (order.length > ppRows) throw Error('RTL 端口超过 4096 行上限');
  const names = new Set(order);
  if (names.size !== order.length) throw Error('模块头包含重复端口');
  ppBodyPorts(tail.slice(1),table,ansi ? null : names);
  for (const name of order) if (!table.has(name)) throw Error('顶层端口 ' + name + ' 缺少方向声明');
  if (order.length !== table.size) throw Error('模块体声明了模块头以外的端口');
  const rows = [];
  for (const name of order) {
    const {direction,left,right} = table.get(name);
    const count = left === undefined ? 1 : Math.abs(left-right) + 1;
    if (rows.length + count > ppRows) throw Error('端口展开后超过 4096 行上限');
    if (left === undefined) rows.push({name,direction});
    else for (let n=0; n<count; n++) rows.push({name:name+'['+(left+n*Math.sign(right-left))+']',direction});
  }
  return ppNormalizeRows(rows,true);
}
