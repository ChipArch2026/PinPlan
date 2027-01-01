import { structureStudy, structureJSON, structureCSV } from './structure-output.mjs';
import { anchorStudy, anchorCSV, anchorJSON, anchorOverview } from './anchor-output.mjs';
import { anchorsCSV } from './anchor-input.mjs';
import { assemblyCSV } from './assembly-input.mjs';
import { assemblyForFile, assemblyCheckCSV, assemblyDetailsCSV, assemblyPairsCSV } from './assembly-output.mjs';
import { spaceCSV } from './space-input.mjs';
import { spaceForFile, spaceCheckCSV, spaceDetailsCSV } from './space-output.mjs';
import { spaceSVG } from './space-drawing.mjs';
import { loopCSV } from './loop-input.mjs';
import { loopForFile, loopCheckCSV, loopPairsCSV } from './loop-output.mjs';
import { loopSheet } from './loop-drawing.mjs';
import { sweepCSV } from './sweep-input.mjs';
import { sweepForFile, sweepCheckCSV, sweepPairsCSV } from './sweep-output.mjs';
import { sweepSheet } from './sweep-drawing.mjs';
import { spacingCSV } from './spacing-input.mjs';
import { spacingForFile, spacingCheckCSV, spacingPairsCSV } from './spacing-output.mjs';
import { spacingSheet } from './spacing-drawing.mjs';
import { projectionCSV, projectionForFile } from './projection-output.mjs';
import { projectionSheet } from './projection-drawing.mjs';
import { toleranceArtifacts } from './tolerance-output.mjs';
import { dualArtifacts } from './dual-output.mjs';
import { landingArtifacts } from './landing-output.mjs';
import { normalizeProject, pinsCSV, portsCSV } from './inputs.mjs';
import { analyze, assessProject } from './checks.mjs';
import { oaArtifacts } from './oa-output.mjs';
import { policyCSV } from './policy.mjs';
import { powerSVG } from './powermap.mjs';
import { bondArtifacts, bondSources, bondAngleForFile } from './bonding.mjs';

export function overview(project, issues) {
  const valid = new Set(project.pins.map(p => p.pin));
  return {
    ports:project.ports.length, pins:project.pins.length,
    assigned:project.ports.filter(p => valid.has(p.pin)).length,
    errors:issues.reduce((n,i)=>n+(i.level==='error'?(i.count??1):0),0),
    unknowns:issues.reduce((n,i)=>n+(i.level==='unknown'?(i.count??1):0),0)
  };
}

// A one-off comparison to an independent digital top, separate from the
// electrical checks. No implicit renames, bus expansion or missing-bit guesses.
export function compareTop(project, rtlPorts) {
  const design = new Map(rtlPorts.map(row=>[row.name,row]));
  const digital = project.ports.filter(p=>['io','clock'].includes(p.kind));
  const other = project.ports.filter(p=>!['io','clock'].includes(p.kind)).map(p=>p.name);
  const differences=[];
  let matched=0;
  for (const p of digital) {
    const r=design.get(p.name);
    if (!r) differences.push({name:p.name,code:'TABLE_ONLY',table:p.direction,rtl:''});
    else if (p.direction!==r.direction) differences.push({name:p.name,code:'DIRECTION',table:p.direction,rtl:r.direction});
    else matched++;
    design.delete(p.name);
  }
  for (const r of design.values()) differences.push({name:r.name,code:'RTL_ONLY',table:'',rtl:r.direction});
  return {project:project.name, digitalPorts:digital.length, rtlPorts:rtlPorts.length, matched,
    excludedTablePorts:other, differences};
}

// A clean report only permits a draft. Never turn arbitrary input into Tcl.
export function xdcDraft(raw) {
  const project = normalizeProject(raw);
  if (project.oa) return {reason:'含 Virtuoso 快照的工程请使用 OA 对照表与检查报告。'};
  if (project.asic) return {reason:'ASIC 工程请导出键合表和 SVG 图，XDC 仅用于独立的数字管脚工程。'};
  if (analyze(project).length) return { reason:'请先解决所有冲突和待定项。' };
  const digital = project.ports.filter(p => ['io','clock'].includes(p.kind));
  if (!digital.length) return { reason:'工程没有数字 IO 或时钟端口。' };
  const omitted = project.ports.length - digital.length;
  const lines = [
    '# PinPlan 2.7.0 | DRAFT - not validated for a specific device.',
    '# Verify pinout, banks, I/O buffers, pull and drive options in Vivado.',
    '# Digital I/O and clocks only. No timing constraints. Excluded ports: ' + omitted + '.'
  ];
  for (const p of digital) {
    if (!/^[a-zA-Z_][a-zA-Z0-9_]*(\[[0-9]+\])?$/.test(p.name) ||
        !/^[A-Z0-9_]+$/.test(p.pin) || !/^[A-Z][A-Z0-9_]*$/.test(p.standard) ||
        (p.drive && !/^[1-9]\d*$/.test(p.drive)) ||
        (p.slew && !['FAST','SLOW'].includes(p.slew)) ||
        (p.pull && !['NONE','UP','DOWN'].includes(p.pull))) {
      return { reason:p.name + ' 的标识符、标准或电气值不在 XDC 安全导出范围内。' };
    }
    if (p.direction === 'input' && (p.drive || p.slew))
      return { reason:p.name + ' 是输入端口，请移除输出驱动和边沿约束。' };
    const set = (key, value) => lines.push(`set_property ${key} ${value} [get_ports {${p.name}}]`);
    lines.push('');
    set('PACKAGE_PIN', p.pin);
    set('IOSTANDARD', p.standard);
    if (p.drive) set('DRIVE', p.drive);
    if (p.slew) set('SLEW', p.slew);
    if (p.pull) set('PULLTYPE', {UP:'PULLUP',DOWN:'PULLDOWN',NONE:'{}'}[p.pull]);
  }
  return { text:lines.join('\n') + '\n', omitted, count:digital.length };
}

function pinout(project, issues) {
  const groups = new Map(), severity = new Map();
  const flag = (id, level) => severity.set(id, severity.get(id) === 'error' ? 'error' : level);
  for (const i of issues) {
    for (const name of i.ports) flag('p:'+name, i.level);
    for (const pin of i.pins) flag('i:'+pin, i.level);
  }
  for (const port of project.ports) {
    if (!groups.has(port.pin)) groups.set(port.pin, []);
    groups.get(port.pin).push(port);
  }
  const lines = ['port,direction,kind,voltage,standard,drive,slew,pull,pair,polarity,locked,pad,pin,bank,pinKind,pinVoltage,pinDirection,standards,maxDrive,pinPair,pinPolarity,status'];
  const quote = value => {
    const s = String(value ?? '');
    const unsafe = /^[\s]*[=+@-]/.test(s) && !/^-\d+(?:\.\d+)?$/.test(s);
    return '"' + (unsafe ? "'" : '') + s.replaceAll('"','""') + '"';
  };
  const wirePins = new Set((project.oa?.wires || []).map(w => w.pin));
  function add(p = {}, s = {}) {
    const flags = [severity.get('p:'+p.name), severity.get('i:'+s.pin)];
    const state = flags.includes('error') ? 'error' : flags.includes('unknown') ? 'unknown' :
      p.name ? 'mapped' : wirePins.has(s.pin) ? 'wire-only' : s.kind === 'reserved' ? 'reserved' : 'unused';
    lines.push([p.name,p.direction,p.kind,p.voltage,p.standard,p.drive,p.slew,p.pull,p.pair,
      p.polarity,p.locked,s.pad,s.pin || p.pin,s.bank,s.kind,s.voltage,s.direction,s.standards,
      s.maxDrive,s.pair,s.polarity,state].map(quote).join(','));
  }
  for (const pin of project.pins) {
    for (const port of groups.get(pin.pin) || [undefined]) add(port, pin);
    groups.delete(pin.pin);
  }
  for (const ports of groups.values()) for (const port of ports) add(port);
  return lines.join('\r\n') + '\r\n';
}

export function artifacts(raw,{verifySpace=false}={}) {
  const project=normalizeProject(raw);
  if(typeof verifySpace!=='boolean')throw Error('verifySpace 应为布尔值。');
  if(verifySpace&&!project.assembly)throw Error('结构复核需先启用 assembly 装配公差。');
  const {issues,geometry,planning,oaAudit}=assessProject(project);
  const study=verifySpace?structureStudy(geometry):null;
  const xdc = xdcDraft(project);
  const report = {
    tool:'PinPlan 2.7.0', project:project.name, summary:overview(project, issues),
    scope:geometry?'按输入资料核对单元、电气声明和二维投影。未验证三维弧高、线间净空、封装工艺、ESD 或器件安全。':'按输入的封装表和端口约束静态检查，未验证实际器件、封装几何、时序或电气安全。',
    xdc:xdc.text ? {digitalPorts:xdc.count, omitted:xdc.omitted, status:'DRAFT'} :
      {status:'BLOCKED', reason:xdc.reason}, issues
  };
  const extra={};
  if(study){
    report.structureProof=study.summary;
    extra['structure-proof.csv']=structureCSV(study);
    extra['structure-proof.json']=structureJSON(study);
  }
  if(oaAudit){
    const {oa}=project;
    report.oa={lib:oa.lib,cell:oa.cell,schematic:oa.schematic,layout:oa.layout,termCount:oa.terms.length,
      instanceCount:oa.instances.length,originX:oa.originX,originY:oa.originY,tolerance:oa.tolerance,
      scope:'仅对照已导出的顶层记录。实例外框中心不等于焊窗中心。未执行层次展开、连通性提取或 LVS。',rows:oaAudit.rows};
    if(oa.windows)report.oa.windows=oa.windows;
    if(oa.openings)Object.assign(report.oa,{openings:oa.openings,wires:oa.wires});
    Object.assign(extra,oaArtifacts(project,oaAudit));
  }
  if(planning){
    report.planning={
      scope:'电源预算按输入的每脚降额值折算。分区核对信号中心。ESD 仅核对连接声明，未提取或验证实际电路。',
      policy:project.policy,rails:planning.rails.rows,zones:planning.zones.rows,
      suggestedZones:planning.zones.suggested,paths:planning.paths.rows
    };
    for(const key of ['rails','zones','paths'])extra[key+'.csv']=policyCSV(key,project.policy[key]);
    extra['budget.csv']=['net,voltage_V,load_mA,limit_mA,loadPins,required,assigned,missing,sides,missingSides,pins,status',
      ...planning.rails.rows.map(r=>[r.net,r.voltage,r.load,r.limit,r.loadPins,r.required,r.assigned,r.missing,r.sides,r.missingSides,r.pins.join('|'),r.status].join(','))].join('\r\n')+'\r\n';
    if(geometry)extra['power.svg']=powerSVG(project)+'\n';
  }
  if(geometry){
    if(geometry.landing){
      report.landing={units:'µm',scope:'封装端矩形区域和圆形焊点的二维净距，按脚声明直径与限值。',rules:project.landing,...geometry.landing};
      if(project.regions){
        report.landing.regions=project.regions;
        report.landing.scope='封装端局部轮廓、禁入区与圆形足迹。区域逆时针旋转，球心偏移使用封装全局坐标，逐线直径优先。';
      }
      Object.assign(extra,landingArtifacts(project,geometry.landing));
    }
    if(geometry.dual){
      report.die={units:'µm',scope:'裸片计划焊窗内的圆形焊点。中心偏移沿顶视全局轴，可用范围已扣除半径与净距要求。',rules:project.die,...geometry.die};
      report.dual={units:'µm',scope:'逐线合并两端净距状态。最小已知余量取两端边距与球间余量最小值，其他投影和电气问题另列。',...geometry.dual};
      Object.assign(extra,dualArtifacts(project,geometry));
    }
    if(geometry.tolerance){
      const projectionScope=geometry.projection?'位置公差下的线长、偏角和交叉风险见 projection。':'线长、偏角和交叉仅核对标称投影。';
      report.tolerance={units:'µm',scope:'逐线、分端独立的径向位置上限和直径正公差。最坏边缘净距按圆形占用包络复核，球间净距按最不利中心距复核。'+projectionScope,rules:project.tolerances,...geometry.tolerance};
      Object.assign(extra,toleranceArtifacts(project,geometry.tolerance));
    }
    if(geometry.projection){
      const {maxLength,maxAngle}=project.asic;
      const clearance=geometry.loops?'计入最大线径后的二维净距见 spacing，标称三维线弧见 loops。':
        geometry.spacing?'计入最大线径后的二维净距见 spacing。未核对三维弧高及三维线间净空。':'未核对三维弧高及线间净空。';
      report.projection={
        units:'µm, degrees',limits:{maxLength,maxAngle},
        scope:'两端中心在各自的位置公差圆盘内独立移动。按二维直线投影核对长度、相对 PAD 外法线的偏角和向外距离。possibleCrossings 只统计计入公差后新增的可能交叉或接触线对。'+clearance,
        ...projectionForFile(geometry.projection)
      };
      extra['projection-check.csv']=projectionCSV(geometry.projection);
      extra['projection.svg']=projectionSheet(project,geometry);
    }
    if(geometry.spacing){
      report.scope='按输入资料核对单元、电气声明、二维投影和线间净距。未验证三维弧高、三维线间净空、封装工艺、ESD 或器件安全。';
      report.spacing={
        units:'µm',rules:project.wireSpacing,
        scope:'按两端位置公差和含工艺裕量的最大线径核对二维投影净距。线径与焊球直径分开声明，线对取较严的最小净距。nearest 和 gap 指最小净距，peer 和对应余量指约束最紧的邻线。逐对明细按输入顺序最多保留 8192 对，汇总覆盖全部线对。'+(geometry.loops?'标称三维净距见 loops。':'未核对三维线间净空。'),
        ...spacingForFile(geometry.spacing)
      };
      extra['wire-spacing.csv']=spacingCSV(project.wireSpacing);
      extra['spacing-check.csv']=spacingCheckCSV(geometry.spacing);
      extra['spacing-pairs.csv']=spacingPairsCSV(geometry.spacing);
      extra['spacing.svg']=spacingSheet(project,geometry);
    }
    if(geometry.sweep){
      report.spacing.scope+='此项未计横向线扫，计入后的结果见 sweep。';
      report.sweep={
        units:'µm',rules:project.wireSweep,
        scope:'在端点位置公差下，从最小中心距扣除两线的横向线扫上限之和，中心距最低取零，再减去两线最大半径之和得到二维净距下界。新增风险与线扫前的 spacing 对比。逐对明细按输入顺序最多保留 8192 对，汇总覆盖全部线对。未模拟塑封流动、三维线弧或实际变形。',
        ...sweepForFile(geometry.sweep)
      };
      extra['wire-sweep.csv']=sweepCSV(project.wireSweep);
      extra['sweep-check.csv']=sweepCheckCSV(geometry.sweep);
      extra['sweep-pairs.csv']=sweepPairsCSV(geometry.sweep);
      extra['sweep.svg']=sweepSheet(project,geometry);
    }
    if(geometry.loops){
      report.scope='按输入资料核对单元、电气声明、二维投影、标称三维线弧和线间净距。未验证实际键合轨迹、封装工艺、ESD 或器件安全。';
      report.loops={
        units:'µm',rules:project.wireLoops,
        scope:'按裸片到封装的顺序连接标称端点与绝对中间点。弧高相对较高端点计算，长度为各段空间长度之和。空间净距为分段中心线最短距离减两线最大半径之和，要求取更严的线距限值。pointA 和 pointB 为最近点，段号从 1 开始。nearest 和 gap 对应最小净距，peer 和 margin 对应最小净距余量。逐对明细按输入顺序最多保留 8192 对，汇总覆盖全部线对。此项不叠加二维位置公差或线扫，不模拟实际三维变形。',
        ...loopForFile(geometry.loops)
      };
      extra['wire-loops.csv']=loopCSV(project.wireLoops);
      extra['loop-check.csv']=loopCheckCSV(geometry.loops);
      extra['loop-pairs.csv']=loopPairsCSV(geometry.loops);
      extra['loops.svg']=loopSheet(project,geometry);
    }
    if(geometry.space){
      const extended=project.packageSpace.some(r=>r.kind==='rotated'||r.kind==='prism');
      const obstacles=extended?'实心轴对齐禁入盒、旋转禁入盒和多边形棱柱。旋转角为绕未旋转矩形中心逆时针旋转的度数。棱柱用绝对 XY 顶点沿 Z 轴挤出，侧面从输入顶点的第一条边起编号。':'实心轴对齐禁入盒。';
      report.scope='按输入资料核对单元、电气声明、二维投影、标称三维线弧、线间及封装结构净距。未验证实际键合轨迹、封装工艺、ESD 或器件安全。';
      report.loops.scope+='线身与封装结构的净距见 space。';
      report.space={
        units:'µm',
        scope:'在标称三维折线上逐线核对腔体四壁和底面、无限水平盖板下表面及'+obstacles+
          '中心线越过腔壁、底面或盖板时距离为负，进入'+(extended?'实心禁入区':'禁入盒')+'时距离为零。净距为该距离减最大线半径。nearest 和 gap 对应最小净距，peer 和 margin 对应最小余量。point 和 boundary 分别为线身中心线和结构上的对应点，段号从 1 开始。明细按线序和结构表序保留前 8192 项，汇总覆盖全部检查。未叠加二维位置公差或线扫，未模拟实际变形。',
        ...spaceForFile(geometry.space)
      };
      extra['package-space.csv']=spaceCSV(project.packageSpace);
      extra['space-check.csv']=spaceCheckCSV(geometry.space);
      extra['space-details.csv']=spaceDetailsCSV(geometry.space);
      extra['space.svg']=spaceSVG(geometry);
    }
    if(geometry.assembly){
      report.scope+='装配公差下的弧高范围和净空保守下界见 assembly。';
      report.loops.scope+='计入装配公差后的弧高范围和线间净距下界见 assembly。';
      report.space.scope+='装配公差下的结构净空下界见 assembly。';
      report.assembly={
        units:'µm',
        scope:'xy 为每个腔体或禁入结构的水平径向平移上限，lidZ 为盖板高度双向偏差，loopZ 为线弧各中间点独立的 Z 向双向偏差，两端固定。low 和 high 为弧高上下界，nominal 为标称净空，gap 为外缘净空保守下界，margin 为下界减要求。下界不足提示风险，不能据此认定实际碰撞。未叠加二维位置公差或线扫。结构与线对明细各保留前 8192 项，汇总覆盖全部检查。',
        ...assemblyForFile(geometry.assembly)
      };
      extra['assembly.csv']=assemblyCSV(project.assembly);
      extra['assembly-check.csv']=assemblyCheckCSV(geometry.assembly);
      extra['assembly-details.csv']=assemblyDetailsCSV(geometry.assembly);
      extra['assembly-pairs.csv']=assemblyPairsCSV(geometry.assembly);
      if(project.anchors){
        const anchors=anchorStudy(geometry,project.anchors);
        report.anchorProof=anchors.summary;
        report.baseSummary=report.summary;
        report.summary=anchorOverview(report.baseSummary,anchors.summary);
        report.scope+='summary 合计原检查和双端定位联检的风险及待定项。原检查见 baseSummary 和 issues，双端定位净距及弧高分别见 anchorProof 和 anchorProof.heightSummary，逐项证据见 anchor-proof.json。';
        extra['anchors.csv']=anchorsCSV(project.anchors);
        extra['anchor-proof.csv']=anchorCSV(anchors);
        extra['anchor-proof.json']=anchorJSON(anchors);
      }
    }
    const {cells,pads,leads,...rules}=project.asic;
    report.bonding={start:project.die?'die-footprint':project.oa?.openings?'explicit-wire':project.oa?.windows?'window-center':'pad-center-estimate',sources:bondSources(project.asic),units:'µm, degrees',view:'top, centered, +X right, +Y up',
      rules,cellCount:cells.length,padCount:pads.length,leadCount:leads.length,
      summary:{...geometry.summary,maxAngle:bondAngleForFile(geometry.summary.maxAngle)},
      wires:geometry.wires.map(w=>({...w,angle:bondAngleForFile(w.angle)}))};
  }
  return {
    'project.json':JSON.stringify(project, null, 2) + '\n',
    'pins.csv':pinsCSV(project.pins), 'ports.csv':portsCSV(project.ports),
    'pinout.csv':pinout(project, issues), 'report.json':JSON.stringify(report, null, 2) + '\n',
    ...extra,
    ...(geometry ? bondArtifacts(project,geometry,issues) : {}),
    ...(xdc.text ? {'draft.xdc':xdc.text} : {})
  };
}
