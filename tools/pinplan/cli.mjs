#!/usr/bin/env node
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { normalizeProject, parsePins, parsePorts, parseRTL } from './inputs.mjs';
import { assessProject, suggest } from './checks.mjs';
import { parseOASnapshot,parseOAMap } from './oa-input.mjs';
import { swapLandings } from './wire-plan.mjs';
import { fitLanding } from './landing-plan.mjs';
import { fitDual } from './dual-plan.mjs';
import { fitTolerance } from './tolerance-plan.mjs';
import { fitProjection } from './projection-plan.mjs';
import { fitSpacing } from './spacing-plan.mjs';
import { fitSweep } from './sweep-plan.mjs';
import { fitLoop } from './loop-plan.mjs';
import { fitAnchor } from './anchor-plan.mjs';
import { attachOA,planOAPads } from './oa-plan.mjs';
import { planSupplies } from './supply.mjs';
import { parsePolicyCSV } from './policy.mjs';
import { planRing } from './ring.mjs';
import { parseAsicCSV } from './asic.mjs';
import { parseLandingCSV, parseDieCSV } from './landing-input.mjs';
import { parseRegionCSV } from './region-input.mjs';
import { parseToleranceCSV } from './tolerance-input.mjs';
import { parseSpacingCSV } from './spacing-input.mjs';
import { parseSweepCSV } from './sweep-input.mjs';
import { parseLoopCSV } from './loop-input.mjs';
import { parseSpaceCSV } from './space-input.mjs';
import { parseAssemblyCSV } from './assembly-input.mjs';
import { parseAnchorsCSV } from './anchor-input.mjs';
import { anchorStudy, anchorOverview } from './anchor-output.mjs';
import { structureStudy } from './structure-output.mjs';
import { readPadLEF } from './lef.mjs';
import { artifacts, overview } from './outputs.mjs';

const help = `PinPlan · 芯片 IO 管脚约束
  node cli.mjs --project anchor32.json [--fit-anchor B17A] [--out 新目录]
  node cli.mjs --project anchor-base32.json --anchors anchors.csv [--verify-space] [--out 新目录]
  node cli.mjs --project reach32.json --verify-space [--fit-loop B17B] [--out 新目录]
  node cli.mjs --project reach-base32.json --assembly reach.csv --verify-space [--out 新目录]
  node cli.mjs --project assembly-base32.json --assembly assembly.csv [--fit-loop B17B] [--out 新目录]
  node cli.mjs --project prism-base32.json --package-space prism-space.csv [--fit-loop B17B] [--out 新目录]
  node cli.mjs --project space32.json [--package-space package-space.csv] [--fit-loop B17B] [--out 新目录]
  node cli.mjs --project loop32.json [--wire-loops wire-loops.csv] [--fit-loop B17A] [--out 新目录]
  node cli.mjs --project sweep32.json [--wire-sweep wire-sweep.csv] [--fit-sweep B17A] [--out 新目录]
  node cli.mjs --project spacing32.json [--wire-spacing wire-spacing.csv] [--fit-spacing B26A] [--out 新目录]
  node cli.mjs --project projection32.json [--projection] [--fit-projection B08] [--out 新目录]
  node cli.mjs --project tolerance32.json [--tolerances tolerances.csv] [--fit-tolerance B04B] [--out 新目录]
  node cli.mjs --project region32.json --die die.csv [--fit-dual B04B] [--out 新目录]
  node cli.mjs --project landing32.json [--shapes shapes.csv] [--keepouts keepouts.csv] [--balls balls.csv] [--out 新目录]
  node cli.mjs --project landing32.json [--landing landing.csv] [--fit-landing B04B] [--out 新目录]
  node cli.mjs --project multi32.json [--openings openings.csv --wires wires.csv] [--swap-landings B04A,B04B] [--out 新目录]
  node cli.mjs --project project.json [--suggest] [--out 新目录]
  node cli.mjs --project asic.json --oa top.tsv --masters masters.csv --bindings bindings.csv
               --origin-x 1000 --origin-y 1000 --tolerance 1 [--windows windows.csv] [--use-oa-pads] [--out 新目录]
  node cli.mjs --project asic.json [--cells cells.csv] [--lef io.lef] [--pads pads.csv] [--leads leads.csv]
               [--rails rails.csv] [--zones zones.csv] [--paths paths.csv] [--plan-supplies]
               [--plan-ring [--reorder] [--generate-leads]] [--out 新目录]
  node cli.mjs --ports ports.csv --pins pins.csv [--suggest] [--out 新目录]
  node cli.mjs --ports top.sv --top top --pins pins.csv [--suggest] [--out 新目录]

输入采用 UTF-8。--ports 接受 CSV、.v 或 .sv，多模块 RTL 必须用 --top 指定模块。
--oa 读入 Virtuoso 顶层快照。--origin-x、--origin-y 是裸片中心在 OA 中的坐标，单位 µm。
--openings 和 --wires 声明多个焊窗与逐线落点，首次启用时须同时提供。不能与 --windows 混用。
--swap-landings 交换同 PAD 同脚两根线的落点偏移，线号、焊窗、管脚与原始输入不变。
--landing 导入封装落点规则，按 pin,dx,dy,width,height,diameter,minEdge,minGap 填写。单位 µm，空值待定。
--shapes 读取 pin,angle,points。角度为逆时针度数，points 留空时旋转原矩形。
--keepouts 读取 pin,id,points。顶点采用局部坐标，按 x y|x y|x y 书写，禁入区随本脚轮廓旋转。
--balls 读取 wire,diameter，按线号覆盖该脚默认焊球直径。尺寸单位均为 µm，三表均需已有落点规则。
--die 导入裸片逐线规则 wire,dx,dy,diameter,minEdge,minGap，需已有封装落点规则、焊窗表和逐线表。
  线号区分大小写。dx、dy 是相对变换后焊窗中心的全局偏移，单位 µm，空值待定。
--tolerances 需先有裸片规则。按 wire,diePosition,dieDiameterPlus,landPosition,landDiameterPlus,source 导入逐线公差。
  两端 Position 各为独立圆盘内最大中心位移，DiameterPlus 为直径正公差。均为 µm，空值待定，来源可留空。
  --tolerance 仍用于核对 OA 实例中心偏差，和 --tolerances 分开设置。
--projection 按两端位置公差检查投影长度、偏角、朝向及线对交叉或接触风险。需提供逐线公差表。
--wire-spacing 需启用投影联检。按 wire,diameter,minGap,source 导入逐线最大线径和最小线间净距。
  线径应包含工艺裕量，与焊球直径分开。尺寸单位 µm，空值待定，来源可留空。
--wire-sweep 需先有线距规则。按 wire,maxSweep,source 导入逐线最大横向线扫量，单位 µm，空值待定。
--wire-loops 需先有线距规则。按 wire,dieZ,landZ,minHeight,maxHeight,points,source 导入三维线弧。
              points 从裸片端到封装端依次填入 1 至 16 个绝对中间点，格式为 x y z|x y z，单位 µm。
              弧高以两端中较高的端点为基准，空值待定，三维检查独立于二维线扫。
--package-space 需先有三维线弧。按 id,kind,xMin,xMax,yMin,yMax,zMin,zMax,minGap,angle,points,source 导入。
                腔体 cavity 不填 zMax，盖板 lid 只填 zMax 和净距，禁入盒 keepout 填三轴边界。
                旋转盒 rotated 填未旋转范围及 angle，绕矩形中心逆时针旋转，允许 −360 至 360°。
                棱柱 prism 填 zMin、zMax 和 3 至 64 个绝对顶点 points，格式 x y|x y|x y，可凹。
                旧表可省略 angle 和 points。不适用字段须留空。
                必须各有一个腔体和盖板，共计最多 256 项，尺寸单位 µm，适用的空值待定。
--assembly 需先有封装结构。按 xy,lidZ,loopZ,source 填写一行工程级装配公差，单位 µm，来源可留空。
           xy 为腔体和禁入结构的水平径向位移上限。lidZ 为盖板高度偏差，loopZ 为线弧中间点
           独立的 Z 向偏差，均按双向考虑，两端固定。0 表示无偏差，空值待定。下界不足提示风险。
--anchors 需先有装配公差。按 dieZ,landZ,source 填写一行双端高度公差，单位 µm，来源可留空。
          两端 Z 分别在 ±公差内独立变化，0 表示固定高度，空值待定。水平偏移按逐线位置公差。
          工程含 anchors 时自动联检全部三维线距、结构净空和弧高。可达超限退出 2，仅待定或未决退出 3。
          线对和结构合计上限 8192 项，段×段与段×边合计上限 100000。逐线弧高单独计数。
          使用 --out 时增加 anchors.csv、anchor-proof.csv 和 anchor-proof.json。
--verify-space 需先有装配公差。按线弧与结构逐项复核可达净空，原筛查结果和退出码保持不变。
               使用 --out 时额外导出 structure-proof.csv 和 structure-proof.json。
               批量最多 8192 项、100000 段×边，超出时请在离线页按线号和结构编号逐项回查。
一次只能指定一项 --fit-* 调整。
--fit-anchor 需先启用双端定位联检。只调整指定线中间点的 Z 坐标，核对联检结果。不能与 --suggest 同用。
--fit-loop 按线号仅调整线弧中间点的 Z 坐标，复查弧高、空间净距、封装结构和已启用的装配公差。
--fit-sweep 按线号调整落点并复核计入横向线扫后的线间净距。
--fit-spacing 按线号调整落点并复核线间净距。
--fit-projection 在启用投影联检的工程中按线号调整落点。
--fit-tolerance 按线号调整公差下的双端落点。
--fit-dual 按线号调整一个双端落点候选。
--fit-landing 按线号调整一个封装落点。若同时指定 --swap-landings，先交换再调整。
--windows 导入未旋转主单元的矩形焊窗表。缺少匹配焊窗时跳过对应键合线并报告待核对。
--use-oa-pads 将已核对的实例中心和映射锁应用到本地候选，不写 OA。
--plan-supplies 仅从显式列入各网的备用脚为未锁定的空白电源地端口建议绑定。\n--suggest 只尝试分配未锁定的空白端口，并在检查前打印分配建议。
--plan-ring 为已绑定的端口补 PAD 位置，--reorder 允许重排未锁定项。
--generate-leads 仅为连续编号的四边等分封装尝试生成候选内引线落点。
替换 CSV 代表使用新资料，按整张表替换工程中已有的对应表，含原锁定项。
--lef 在读入 CSV 后合并外围 PAD 宏尺寸。同名只替换宽深，不推断电气属性。
默认仅读取并检查。--out 的父目录须已存在，已有目录和文件均不会覆盖。
退出码 0 本次检查无问题，1 命令或文件错误，2 存在冲突或风险，3 仅有待定项。`;

function options(args) {
  const { values, tokens } = parseArgs({
    args, tokens: true,
    options: {
      project: { type: 'string' }, pins: { type: 'string' }, ports: { type: 'string' },
      top: { type: 'string' }, out: { type: 'string' }, suggest: { type: 'boolean' },
      pads:{type:'string'}, cells:{type:'string'}, leads:{type:'string'},lef:{type:'string'},
      landing:{type:'string'},'fit-landing':{type:'string'},
      die:{type:'string'},'fit-dual':{type:'string'},
      tolerances:{type:'string'},'fit-tolerance':{type:'string'},
      projection:{type:'boolean'},'fit-projection':{type:'string'},
      'wire-spacing':{type:'string'},'fit-spacing':{type:'string'},
      'wire-sweep':{type:'string'},'fit-sweep':{type:'string'},
      'wire-loops':{type:'string'},'fit-loop':{type:'string'},
      'package-space':{type:'string'},
      assembly:{type:'string'},'verify-space':{type:'boolean'},
      anchors:{type:'string'},'fit-anchor':{type:'string'},
      shapes:{type:'string'},keepouts:{type:'string'},balls:{type:'string'},
      'plan-supplies':{type:'boolean'},rails:{type:'string'},zones:{type:'string'},paths:{type:'string'},
      'plan-ring':{type:'boolean'},reorder:{type:'boolean'},'generate-leads':{type:'boolean'},
      oa:{type:'string'},openings:{type:'string'},wires:{type:'string'},'swap-landings':{type:'string'},windows:{type:'string'},masters:{type:'string'},bindings:{type:'string'},
      'origin-x':{type:'string'},'origin-y':{type:'string'},tolerance:{type:'string'},'use-oa-pads':{type:'boolean'},
      help: { type: 'boolean', short: 'h' },
    },
  });
  const seen = new Set();
  for (const { name, value } of tokens) {
    if (seen.has(name)) throw Error(`请勿重复指定 --${name}`);
    if (typeof value === 'string' && !value.trim()) throw Error(`--${name} 不能为空`);
    seen.add(name);
  }
  if (values.help) return values;
  const fits=Object.keys(values).filter(k=>k.startsWith('fit-'));
  if(values['fit-anchor']&&values.suggest)throw Error('--fit-anchor 和 --suggest 不能同时指定。');
  if (fits.length>1) throw Error(fits.map(k=>'--'+k).join(' 和 ')+' 不能同时指定。');
  if (values.project ? values.ports || values.pins || values.top : !values.ports || !values.pins) {
    throw Error('请单独使用 --project，或同时指定 --ports 和 --pins');
  }
  if (values.ports && !/\.(csv|sv|v)$/i.test(values.ports)) throw Error('--ports 仅支持 .csv、.v、.sv 文件');
  if (values.top && !/\.(sv|v)$/i.test(values.ports)) throw Error('--top 只用于 RTL 输入');
  if ((values.reorder||values['generate-leads'])&&!values['plan-ring']) throw Error('重排和生成内引线落点需同时使用 --plan-ring');
  return values;
}

async function load(file,limit=32) {
  const info = await stat(file);
  if (!info.isFile() || info.size > limit * 1024 * 1024) throw Error(`请提供不超过 ${limit} MiB 的普通文件 · ${file}`);
  const bytes = await readFile(file);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw Error(`文件不是有效的 UTF-8 文本 · ${file}`);
  }
}

async function readProject({ project, ports, pins, top }) {
  if (project) {
    const text = await load(project,128);
    let data;
    try { data = JSON.parse(text); }
    catch { throw Error(`工程 JSON 格式有误 · ${project}`); }
    return normalizeProject(data);
  }
  const text = await load(ports);
  return normalizeProject({
    name: top || path.parse(ports).name,
    ports: /\.csv$/i.test(ports) ? parsePorts(text) : parseRTL(text, top),
    pins: parsePins(await load(pins)),
  });
}

async function save(out, files) {
  try { await mkdir(out); }
  catch (error) {
    if (error.code === 'EEXIST') throw Error(`输出路径已存在，请改用新目录 · ${out}`);
    throw error;
  }
  for (const [file, text] of Object.entries(files)) {
    await writeFile(path.join(out, file), text, { flag: 'wx' });
  }
  console.log(`已写入 ${path.resolve(out)} · ${Object.keys(files).join('、')}`);
}

async function run(args) {
  const opts = options(args);
  if (opts.help) { console.log(help); return 0; }
  let input = await readProject(opts);
  for(const key of ['cells','pads','leads']){
    if(opts[key])input=normalizeProject({...input,asic:{...input.asic,[key]:parseAsicCSV(key,await load(opts[key]))}});
  }
  if(opts.lef){
    const merged=readPadLEF(await load(opts.lef),input.asic?.cells||[]);
    input=normalizeProject({...input,asic:{...input.asic,cells:merged.cells}});
    for(const note of merged.notes)console.log('LEF · '+note);
  }
  if(opts.landing){
    input=normalizeProject({...input,landing:parseLandingCSV(await load(opts.landing,4))});
  }
  if(opts.shapes||opts.keepouts||opts.balls){
    if(!input.landing)throw Error('请先提供 --landing 或含落点规则的工程。');
    const regions={...input.regions};
    for(const k of ['shapes','keepouts','balls'])if(opts[k])regions[k]=parseRegionCSV(k,await load(opts[k],4));
    input=normalizeProject({...input,regions});
  }
  for(const key of ['rails','zones','paths'])if(opts[key]){
    input=normalizeProject({...input,policy:{...input.policy,[key]:parsePolicyCSV(key,await load(opts[key]))}});
  }
  if(opts.windows&&(opts.openings||opts.wires))throw Error('单窗和多窗模式不能同时指定。');
  const settings={};
  for(const k of ['masters','bindings','windows','openings','wires'])if(opts[k])settings[k]=parseOAMap(k,await load(opts[k]));
  for(const [k,v] of [['origin-x','originX'],['origin-y','originY'],['tolerance','tolerance']])if(opts[k]!=null)settings[v]=opts[k];
  if(opts.oa)input=attachOA(input,parseOASnapshot(await load(opts.oa)),settings);
  else if(Object.keys(settings).length){
    if(!input.oa)throw Error('请先提供 --oa 快照或含 OA 数据的工程。');
    input=attachOA(input,input.oa,settings);
  }
  if(opts.die){
    if(!input.landing)throw Error('--die 需同时提供 --landing 或含封装落点规则的工程。');
    if(!input.oa?.openings||!input.oa.wires)throw Error('--die 需同时提供 --openings 和 --wires 或含多焊窗逐线表的工程。');
    input=normalizeProject({...input,die:parseDieCSV(await load(opts.die,4))});
  }
  if(opts.tolerances){
    if(!input.die)throw Error('--tolerances 需同时提供 --die 或含裸片逐线规则的工程。');
    input=normalizeProject({...input,tolerances:parseToleranceCSV(await load(opts.tolerances,4))});
  }
  if(opts.projection){
    if(!input.tolerances)throw Error('--projection 需提供 --tolerances 或含逐线公差的工程。');
    input=normalizeProject({...input,projection:true});
  }
  if(opts['wire-spacing']){
    if(!input.projection)throw Error('--wire-spacing 需指定 --projection 或使用已启用投影联检的工程。');
    input=normalizeProject({...input,wireSpacing:parseSpacingCSV(await load(opts['wire-spacing'],4))});
  }
  if(opts['wire-sweep']){
    if(!input.wireSpacing)throw Error('--wire-sweep 需提供 --wire-spacing 或含逐线线距规则的工程。');
    input=normalizeProject({...input,wireSweep:parseSweepCSV(await load(opts['wire-sweep'],4))});
  }
  if(opts['wire-loops']){
    if(!input.wireSpacing)throw Error('--wire-loops 需提供 --wire-spacing 或含逐线线距规则的工程。');
    input=normalizeProject({...input,wireLoops:parseLoopCSV(await load(opts['wire-loops'],4))});
  }
  if(opts['package-space']){
    if(!input.wireLoops)throw Error('--package-space 需提供 --wire-loops 或含三维线弧的工程。');
    input=normalizeProject({...input,packageSpace:parseSpaceCSV(await load(opts['package-space'],4))});
  }
  if(opts.assembly){
    if(!input.packageSpace)throw Error('--assembly 需提供 --package-space 或含封装结构的工程。');
    input=normalizeProject({...input,assembly:parseAssemblyCSV(await load(opts.assembly,4))});
  }
  if(opts.anchors){
    if(!input.assembly)throw Error('--anchors 需提供 --assembly 或含装配公差的工程。');
    input=normalizeProject({...input,anchors:parseAnchorsCSV(await load(opts.anchors,4))});
  }
  if(opts['fit-anchor']&&!input.anchors)throw Error('--fit-anchor 需提供 --anchors 或含双端定位公差的工程。');
  if(opts['verify-space']&&!input.assembly)throw Error('--verify-space 需提供 --assembly 或含装配公差的工程。');
  if(opts['use-oa-pads']&&!input.oa)throw Error('请先提供 --oa 快照或含 OA 数据的工程。');
  let project = opts.suggest ? suggest(input) : input;
  if (opts.suggest) {
    const unassigned = new Set(input.ports.filter(port => !port.pin).map(port => port.name));
    const added = project.ports.filter(port => port.pin && unassigned.has(port.name));
    console.log(`建议分配 ${added.length} 个端口`);
    for (const port of added) console.log(`  ${port.name} → ${port.pin}`);
  }
  if(opts['use-oa-pads']){
    const proposal=planOAPads(project);
    for(const c of proposal.changes.filter(x=>x.moved))console.log('OA 中心 · '+c.instance+' → '+c.pad+' ('+c.after.join(', ')+') µm');
    console.log('OA 候选 · 坐标或锁变更 '+proposal.changes.length+' · 保留待核对 '+proposal.blocked.length);
    for(const n of proposal.notes)console.log('提示 · '+n);
    project=proposal.project;
  }
  if(opts['plan-ring']){
    if(!project.asic) throw Error('请提供含尺寸和坐标的 ASIC 工程。');
    const plan=planRing(project,{reorder:!!opts.reorder,generateLeads:!!opts['generate-leads']});
    project=normalizeProject(plan.project);
    for(const text of plan.notes)console.log('规划 · '+text);
  }
  if(opts['plan-supplies']){
    if(!project.policy?.rails.length||!project.asic)throw Error('电源规划需提供 ASIC 资料和供电规则。');
    const proposed=planSupplies(project);
    for(const c of proposed.changes)console.log('补入 · '+c.net+' · '+c.port+' → '+c.pin+' · '+c.side);
    for(const n of proposed.notes)console.log('提示 · '+n);
    project=proposed.project;
  }
  if(opts['swap-landings']){
    const pair=opts['swap-landings'].split(',').map(s=>s.trim());
    if(pair.length!==2)throw Error('请用英文逗号分隔两个线号。');
    project=swapLandings(project,...pair);
    console.log('已交换同脚落点偏移 · '+pair.join(' ↔ '));
  }
  if(opts['fit-landing']){
    project=fitLanding(project,opts['fit-landing']).project;
    console.log('已调整封装落点 · '+opts['fit-landing']);
  }
  if(opts['fit-dual']){
    if(!project.die)throw Error('--fit-dual 需提供 --die 或含裸片逐线规则的工程。');
    project=fitDual(project,opts['fit-dual']).project;
    console.log('已调整双端落点 · '+opts['fit-dual']);
  }
  if(opts['fit-tolerance']){
    if(!project.tolerances)throw Error('--fit-tolerance 需提供 --tolerances 或含逐线公差的工程。');
    project=fitTolerance(project,opts['fit-tolerance']).project;
    console.log('已调整公差落点 · '+opts['fit-tolerance']);
  }
  if(opts['fit-projection']){
    if(!project.projection)throw Error('--fit-projection 需指定 --projection 或使用已启用投影联检的工程。');
    project=fitProjection(project,opts['fit-projection']).project;
    console.log('已调整投影落点 · '+opts['fit-projection']);
  }
  if(opts['fit-spacing']){
    if(!project.wireSpacing)throw Error('--fit-spacing 需提供 --wire-spacing 或含逐线线距规则的工程。');
    project=fitSpacing(project,opts['fit-spacing']).project;
    console.log('已调整线距落点 · '+opts['fit-spacing']);
  }
  if(opts['fit-sweep']){
    if(!project.wireSweep)throw Error('--fit-sweep 需提供 --wire-sweep 或含逐线线扫规则的工程。');
    project=fitSweep(project,opts['fit-sweep']).project;
    console.log('已调整线扫落点 · '+opts['fit-sweep']);
  }
  if(opts['fit-loop']){
    if(!project.wireLoops)throw Error('--fit-loop 需提供 --wire-loops 或含三维线弧规则的工程。');
    project=fitLoop(project,opts['fit-loop']).project;
    console.log('已调整三维线弧 · '+opts['fit-loop']);
  }
  let candidate;
  if(opts['fit-anchor']){
    candidate=fitAnchor(project,opts['fit-anchor']);
    project=candidate.project;
    console.log('已调整双端定位联检线弧 · '+opts['fit-anchor']+' · 中间点 ΔZ '+candidate.offset+' µm');
  }
  const {issues,geometry,planning,oaAudit} = candidate?.review??assessProject(project);
  // Run the proof batch once. With --out, print the same summary that is
  // saved in the dedicated proof file, without recalculating any witnesses.
  const verified=(opts['verify-space']||project.anchors)&&opts.out?artifacts(project,{verifySpace:!!opts['verify-space']}):null;
  const proof=opts['verify-space']?(verified?JSON.parse(verified['structure-proof.json']).summary:structureStudy(geometry).summary):null;
  const anchors=project.anchors?(verified?JSON.parse(verified['anchor-proof.json']):candidate?.study??anchorStudy(geometry,project.anchors)):null;
  if(oaAudit)console.log('OA · '+project.oa.lib+'/'+project.oa.cell+' · '+project.oa.instances.length+' 个实例 · 逐端口一致 '+oaAudit.rows.filter(r=>r.status==='consistent').length+'/'+oaAudit.rows.length);
  if(planning)for(const r of planning.rails.rows)console.log('供电 · '+r.net+' · 已核实 '+r.assigned+' / '+(r.required??'—')+' · 缺边 '+(r.missingSides||'无'));
  if(geometry){
    const s=geometry.summary;
    if(project.oa?.openings)console.log('逐线键合 · '+project.oa.openings.length+' 条焊窗定义 · '+project.oa.wires.length+' 个线号 · '+new Set(project.oa.wires.map(w=>w.pad)).size+' 个 PAD');
    else if(project.oa?.windows)console.log('焊窗 · '+project.oa.windows.length+' 条主单元记录 · 可定位 '+geometry.wires.filter(w=>Number.isFinite(w.window?.x)).length+'/'+s.total+' 根线的起点');
    else console.log('键合起点 · 以 PAD 外框中心估算，未提供焊窗。');
    console.log(`键合线 · 完整投影 ${s.complete}/${s.total} · 交叉或接触 ${s.crossings} · 最长投影 ${s.longest?.toFixed(2)??'—'} µm`);
    if(geometry.landing){
      if(project.regions){
        const {shapes,keepouts,balls}=project.regions;
        console.log('封装区域 · '+shapes.length+' 条轮廓 · '+keepouts.length+' 个禁入区 · '+balls.length+' 条独立球径');
      }
      const distance=v=>Number.isFinite(v)?Number(v.toPrecision(10))+' µm':'—';
      function summary(title,{total,ok,errors,unknowns,minMargin},label='最小边缘余量'){
        return `${title} · 通过 ${ok}/${total} · 冲突 ${errors} · 待定 ${unknowns} · ${label} ${distance(minMargin)}`;
      }
      for(const [title,side] of [['封装落点',geometry.landing],['裸片落点',geometry.die]]){
        if(!side)continue;
        const {minGap,ruledPairs,pairs}=side.summary;
        console.log(summary(title,side.summary)+` · 最小球间净距 ${distance(minGap)} · 球间规则覆盖 ${ruledPairs}/${pairs} 对`);
      }
      if(geometry.dual)console.log(summary('双端联检',geometry.dual.summary,'最小已知余量'));
      if(geometry.tolerance){
        const {summary:totals,die,landing}=geometry.tolerance;
        const pairs=side=>side.summary.ruledPairs+'/'+side.summary.pairs+' 对';
        console.log(summary('公差联检',totals,'最小已知余量')+' · 新增冲突 '+totals.newErrors+
          ' · 裸片球间规则覆盖 '+pairs(die)+' · 封装球间规则覆盖 '+pairs(landing));
      }
      if(geometry.projection){
        const {total,ok,errors,unknowns,possibleCrossings,checkedPairs,pairs,minLengthMargin,minAngleMargin}=geometry.projection.summary;
        const angle=Number.isFinite(minAngleMargin)?Number(minAngleMargin.toPrecision(10))+'°':'—';
        console.log(`投影联检 · 通过 ${ok}/${total} · 冲突 ${errors} · 待定 ${unknowns} · 新增可能交叉或接触 ${possibleCrossings} 对 · 线对覆盖 ${checkedPairs}/${pairs} 对 · 最小长度余量 ${distance(minLengthMargin)} · 最小偏角余量 ${angle}`);
      }
      for(const [label,check] of [['线距',geometry.spacing],['线扫',geometry.sweep]]){
        if(!check)continue;
        const {total,ok,errors,unknowns,checkedPairs,pairs,failedPairs,newFailures,minGap,minMargin,omittedPairs}=check.summary;
        const risk=label==='线扫'?'风险':'冲突',gap=label==='线扫'?'净距下界':'最小净距';
        console.log(`${label}联检 · 通过 ${ok}/${total} · ${risk} ${errors} · 待定 ${unknowns} · 线对覆盖 ${checkedPairs}/${pairs} 对 · ${risk}线对 ${failedPairs} 对 · 新增${risk} ${newFailures} 对 · ${gap} ${distance(minGap)} · 最小余量 ${distance(minMargin)}`);
        if(omittedPairs)console.log(label+'明细 · 另有 '+omittedPairs+' 对未列出，已计入汇总。');
      }
      if(geometry.loops){
        const {total,ok,errors,unknowns,checkedPairs,pairs,failedPairs,heightErrors,maxHeight,minHeightMargin,minGap,minMargin,omittedPairs}=geometry.loops.summary;
        console.log(`三维线弧 · 通过 ${ok}/${total} · 冲突 ${errors} · 待定 ${unknowns} · 弧高超限 ${heightErrors} · 线对覆盖 ${checkedPairs}/${pairs} 对 · 冲突线对 ${failedPairs} 对 · 最大弧高 ${distance(maxHeight)} · 最小弧高余量 ${distance(minHeightMargin)} · 最小空间净距 ${distance(minGap)} · 最小净距余量 ${distance(minMargin)}`);
        if(omittedPairs)console.log('三维线弧明细 · 另有 '+omittedPairs+' 对未列出，已计入汇总。');
      }
      if(geometry.space){
        const {total,ok,errors,unknowns,structures,checks,checked,failed,unknown,omitted,minGap,minMargin}=geometry.space.summary;
        console.log(`封装结构 · 通过 ${ok}/${total} · 冲突 ${errors} · 待定 ${unknowns} · 结构 ${structures} 项 · 核对覆盖 ${checked}/${checks} 项 · 超限 ${failed} 项 · 资料不全 ${unknown} 项 · 最小净距 ${distance(minGap)} · 最小余量 ${distance(minMargin)}`);
        if(omitted)console.log('封装结构明细 · 另有 '+omitted+' 项未列出，已计入汇总。');
      }
      if(geometry.assembly){
        const {total,ok,errors,unknowns,heights,checkedHeights,failedHeights,checks,checked,failed,pairs,checkedPairs,failedPairs,minHeightMargin,minMargin,minPairMargin,omitted,omittedPairs}=geometry.assembly.summary;
        console.log(`装配公差 · 通过 ${ok}/${total} · 风险 ${errors} · 待定 ${unknowns} · 弧高覆盖 ${checkedHeights}/${heights} 条 · 弧高风险 ${failedHeights} 条 · 结构覆盖 ${checked}/${checks} 项 · 结构风险 ${failed} 项 · 线对覆盖 ${checkedPairs}/${pairs} 对 · 风险线对 ${failedPairs} 对`);
        console.log(`装配余量 · 最小弧高余量 ${distance(minHeightMargin)} · 结构净空下界最小余量 ${distance(minMargin)} · 线间净距下界最小余量 ${distance(minPairMargin)}`);
        if(omitted||omittedPairs)console.log(`装配明细 · 另有 ${omitted} 项结构检查和 ${omittedPairs} 对线间检查未列出，已计入汇总。`);
      }
      if(proof){
        const {total,certified,witness,unresolved,unknown,minMargin}=proof;
        console.log(`结构复核 · 共 ${total} 项 · 已证满足 ${certified} 项 · 超限样本 ${witness} 项 · 未决 ${unresolved} 项 · 资料不足 ${unknown} 项 · 最小样本余量 ${distance(minMargin)}`);
        console.log('结构复核不改变原装配筛查结果和退出码。');
      }
    }
  }
  const base=overview(project,issues);
  if(anchors){
    const {total,pairs,structures,certified,witness,unresolved,unknown,minMargin,heightSummary:h}=anchors.summary;
    const distance=v=>v==null?'待定':Number(v.toFixed(7))+' µm';
    console.log('双端定位联检 · 共 '+total+' 项 · 线对 '+pairs+' 对 · 结构 '+structures+' 项 · 已证满足 '+certified+' 项 · 可达超限 '+witness+' 项 · 区间未决 '+unresolved+' 项 · 资料不足 '+unknown+' 项 · 最小样本余量 '+distance(minMargin));
    console.log('双端弧高 · 共 '+h.total+' 项 · 已证满足 '+h.certified+' 项 · 可达超限 '+h.witness+' 项 · 资料不足 '+h.unknown+' 项 · 最小余量 '+distance(h.minMargin));
    const flagged=[...anchors.rows,...anchors.heights.rows].filter(r=>r.status!=='certified');
    const label={witness:'可达超限',unresolved:'区间未决',unknown:'资料不足'};
    for(const row of flagged.slice(0,12)){
      const target=row.peer?(row.kind==='pair'?'线对 ':'结构 ')+row.wire+' / '+row.peer:'弧高 '+row.wire;
      console.log('[双端定位 · '+label[row.status]+'] '+target+' · 余量 '+distance(row.margin));
    }
    if(flagged.length>12)console.log('另有 '+(flagged.length-12)+' 项，使用 --out 导出 anchor-proof.json 查看全部明细。');
  }
  const {errors:conflicts,unknowns:pending}=anchors?anchorOverview(base,anchors.summary):base;
  const errorLabel=geometry?.assembly?'冲突或风险':'冲突';
  console.log(`PinPlan · ${project.name} · 端口 ${project.ports.length} · 管脚 ${project.pins.length} · ${errorLabel} ${conflicts} · 待定 ${pending}`);
  for (const { level, code, message, ports, pins } of issues) {
    const where = [ports.length && '端口 ' + ports.join('、'), pins.length && '管脚 ' + pins.join('、')].filter(Boolean);
    const label=level!=='error'?'待定':code.startsWith('ASSEMBLY_')?'风险':'冲突';
    console.log([`[${label}] ${code}`, message, ...where].join(' · '));
  }
  if (opts.out) await save(opts.out, verified??artifacts(project));
  return conflicts ? 2 : pending ? 3 : 0;
}

try {
  process.exitCode = await run(process.argv.slice(2));
} catch (error) {
  console.error(`PinPlan · ${error.message}\n用 --help 查看用法`);
  process.exitCode = 1;
}
