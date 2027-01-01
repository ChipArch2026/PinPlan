import { pcbRevisionImpact, resolvePCBSignals, pcbResolutionFiles, pcbFanout, pcbFanoutFiles, parsePCBSource, parsePCBTable, pcbImportFiles, pcbAuditFiles, reviewPCBPorts, comparePCBInputs, updatePCBInputs } from './io-pcb-io.mjs';
import { loadPCBData } from './io-pcb-data.mjs';
import { pcbReference, pcbReferenceFiles, pcbCopperFiles } from './io-pcb-reference.mjs';
import { normalizePCB, parsePlanningJSON } from './io-pcb.mjs';
import { reviewGpioPaths, gpioPathFiles } from './io-gpio-paths.mjs';
import { prepareGpioModel, gpioModelFiles } from './io-gpio-model.mjs';
import { parseArgs } from 'node:util';
import { readFile,mkdir,writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { readWorkspace, evaluateIO } from './io-design.mjs';
import { compareRingGaps } from './io-perimeter.mjs';
import { auditProbeFiles } from './io-probes.mjs';
import { auditAccessEvidence } from './io-rewire.mjs';
import { auditSupplyPaths, auditUpperSupply, auditClampBridges } from './io-supply-paths.mjs';
import { compareProgrammedSites } from './io-endpoints.mjs';
import { reviewProgrammed } from './io-programmed.mjs';
import { reviewChipDomains } from './io-chip-review.mjs';
import { compareIOSites } from './io-plan.mjs';
import { ioArtifacts } from './io-output.mjs';

import { reviewBoard, boardFiles } from './io-package.mjs';
import { exchangeFiles } from './io-exchange.mjs';
const fileKeys=['input','rtl','ports','pins','cells','pads','leads','modules','links','masters','lef','oa','dimensions','rails','paths','zones','noise','kit','capabilities','domains','refine','connections','electrical','binding','pcb','readback','metal','saved','stream'];
const boardOptions=['pcb-netlist','pcb-targets','pcb-links','pcb-id','pcb-rev','pcb-source','pcb-refs'];
const boardFlags=[...boardOptions,'pcb-chip','pcb-resolve','pcb-case','pcb-check','pcb-extract'];
const boardText=async path=>new TextDecoder('utf-8',{fatal:true}).decode(await readFile(path));
async function boardEdit(values){
 const edits={};
 for(const k of ['netlist','targets','links'])if(Object.hasOwn(values,'pcb-'+k))edits[k]=await boardText(values['pcb-'+k]);
 for(const [k,v] of [['id','id'],['rev','revision'],['source','source']])if(Object.hasOwn(values,'pcb-'+k))edits[v]=values['pcb-'+k];
 if(Object.hasOwn(values,'pcb-refs'))edits.refs=values['pcb-refs'].split(',').map(r=>r.trim());
 return edits;
}
const usage=`PinPlan 2.7.0 · IO 智能规划
node io-cli.mjs --input examples/planning.json --out run-a
node io-cli.mjs --input examples/binding.json --out bound
node io-cli.mjs --input examples/pcb.json --out pcb-plan
node io-cli.mjs --pcb-case oc21 --out orange-board
node io-cli.mjs --pcb-extract board.kicad_pcb --pcb-chip U1 --pcb-refs U1,J1 --out extracted
node io-cli.mjs --pcb rules.json --pcb-check assignments.csv --out signal-check
node io-cli.mjs --input examples/pcb.json --pcb-netlist examples/pcb-base.csv --pcb-id BASE --pcb-rev C --pcb-source pcb-base.csv --out new-rev
node io-cli.mjs --board examples/exchange.json --out comparison
node io-cli.mjs --input examples/electrical.json --out checked
node io-cli.mjs --gpio-library examples/gpio-corners.json --query examples/gpio-query.json --out gpio
node io-cli.mjs --input examples/planner-base.json --modules examples/modules.csv --links examples/links.csv --masters examples/io-masters.csv --oa examples/bridge-oa.tsv --noise examples/noise.json --out run-b
node io-cli.mjs --benchmark examples/caravel.json --out run-c
node io-cli.mjs --gaps examples/caravel-gaps.json --out run-gaps
node io-cli.mjs --gpio-paths examples/gpio-paths.json --programmed examples/mpw7-programmed.json --gpio-library examples/gpio-corners.json --out conditions
node io-cli.mjs --programmed examples/mpw7-programmed.json --out run-mpw7
node io-cli.mjs --programmed examples/mpw7-programmed.json --sites examples/mpw7-sites.json --routes examples/mpw7-routes.json --search examples/mpw7-expanded.json --out run-wires
node io-cli.mjs --programmed examples/mpw7-programmed.json --sites examples/mpw7-sites.json [--hold 15,22] --out run-sites
node io-cli.mjs --extraction examples/caravel-domains.json --profiles examples/caravel-instances.json --out run-chip
node io-cli.mjs --extraction examples/caravel-domains.json --profiles examples/caravel-instances.json --core-paths examples/caravel-core-paths.json --q-rails examples/caravel-q-rails.json --out run-supply
node io-cli.mjs --extraction examples/caravel-domains.json --profiles examples/caravel-instances.json --core-paths examples/caravel-core-paths.json --q-rails examples/caravel-q-rails.json --upper-q examples/caravel-upper-q.json --out run-upper
node io-cli.mjs --extraction examples/caravel-domains.json --profiles examples/caravel-instances.json --core-paths examples/caravel-core-paths.json --q-rails examples/caravel-q-rails.json --upper-q examples/caravel-upper-q.json --rail-bridges examples/caravel-rail-bridges.json --out run-clamps
node io-cli.mjs --probe-request gds/examples/caravel-full.request.json --probe-report gds/examples/caravel-full.report.json --out run-audit
--input 规划工程或普通 PinPlan 工程 JSON。可用以下独立文件覆盖
--rtl 顶层 Verilog [--top 模块名]，--ports 端口 CSV，--pins 封装管脚 CSV
--dimensions 几何 JSON，--cells 单元 CSV，--lef 外框 LEF，--oa 原生快照 TSV
--modules 模块 CSV，--links 端口关联 CSV，--masters 四边朝向 CSV
--pads PAD 位置 CSV，--leads 内引线 CSV，--generate-leads 允许补算规则封装落点
--rails 电源 CSV，--paths 钳位 CSV，--zones 分区 CSV，--noise 隔离和回流 JSON
--kit 角单元与填充库 JSON，--capabilities 单元证据 JSON，--connections 电源环与 ESD 证据 JSON
--refine 沿边位置优化 JSON，固定供电、手动坐标、差分间距和管脚绑定
--domains 分区轨道 JSON，--metal 金属回读 TSV（必须与同一测试单元的 --readback 同时提供）
--pcb 板级接口和网表 JSON（独立于 --board 的固定参考案例）
--pcb-netlist 替换一张板的 KiCad PCB、网表或触点 CSV，搭配 --pcb-id、--pcb-rev、--pcb-source
--pcb-refs 可选的逗号分隔位号，--pcb-targets 接口目标 CSV，--pcb-links 跨板配对 CSV
--pcb-case 只读案例 qfn22、wlcspA2、swap、qfn32、oc21、oc20、ocReplace、ocOpen 或 copper\n--pcb-check 仅核对 port,pin 信号表，--pcb-extract 仅提取触点，--pcb-chip 按位号查同板同网端子\n--pcb-resolve 以信号目标文档反查芯片脚号，成功时导出候选信号表供复核
--binding 封装脚约束 JSON（工程、来源、范围、允许脚号与逐端口距离上限）
--electrical 电气证据 JSON（电平负载、多工况电源地和双向 ESD）\n--saved 独立进程只读复开 TSV，--stream KLayout 的 GDS/OASIS 读回 JSON（需 --readback 和 --saved）\n--readback 新单元 TSV，--name 工程名，--out 全新输出目录
退出码 0 规划预检通过，1 输入或写入失败，2 冲突或回读不符，3 缺项待核。
原生及后端输出条件和缺项见 plan-report.json。`;
try{
 const {values,tokens}=parseArgs({options:{...Object.fromEntries([...fileKeys,...boardFlags,'name','top','out','board','benchmark','gaps','profiles','extraction','core-paths','q-rails','upper-q','rail-bridges','programmed','sites','hold','routes','search','probe-request','probe-report','gpio-library','gpio-paths','query'].map(k=>[k,{type:'string'}])),help:{type:'boolean'},'generate-leads':{type:'boolean'}},tokens:true});
 const usesBoard=Object.keys(values).some(k=>boardFlags.includes(k)||k==='pcb');
 if(usesBoard&&new Set(tokens.map(t=>t.name)).size!==tokens.length)throw Error('不允许重复指定板级参数。');
 if(values.help)console.log(usage);
 else if(values['pcb-case']!==undefined){
  if(tokens.length!==2||!values.out)throw Error('板卡案例仅接受 --pcb-case 与 --out。');
  const data=await loadPCBData(),key=values['pcb-case'];
  const r=key==='copper'?null:pcbReference(key,data);
  const files=r?pcbReferenceFiles(r):{...pcbCopperFiles(data.copper),'pcb-lands.json':JSON.stringify(data.lands,null,2)+'\n'};
  await mkdir(values.out);
  for(const [f,v] of Object.entries(files))await writeFile(join(values.out,f),v,{flag:'wx'});
  if(r){
   const s=r.after.summary;
   console.log(r.title+' · 满足 '+s.passed+'/'+s.listed+' · 冲突 '+s.errors+' · 待核 '+s.unknown+'\n'+r.scope);
   process.exitCode=s.errors?2:s.unknown?3:0;
  }else console.log('四块固定板 · 152 条主路径 · 只读几何证据，非实测。');
 }
 else if(values['pcb-extract']!==undefined){
  if(!values.out||Object.keys(values).some(k=>!['pcb-extract','pcb-refs','pcb-chip','out'].includes(k)))throw Error('提取触点仅接受 --pcb-extract、可选的 --pcb-refs、--pcb-chip 和 --out。');
  const data=parsePCBSource(await boardText(values['pcb-extract']),values['pcb-refs']?.split(',').map(s=>s.trim()));
  const files=pcbImportFiles(data);
  if(values['pcb-chip']!==undefined)Object.assign(files,pcbFanoutFiles(pcbFanout(data.contacts,values['pcb-chip'])));
  await mkdir(values.out);
  for(const [f,v] of Object.entries(files))await writeFile(join(values.out,f),v,{flag:'wx'});
  console.log(data.format+' · '+data.stats.components+' 个器件 · '+data.contacts.length+' 个触点 · 无网 '+data.stats.unconnected+' · 仅提取网表');
 }
 else if(values['pcb-resolve']!==undefined){
  if(!values.out||Object.keys(values).some(k=>!['pcb-resolve','out',...boardOptions].includes(k)))throw Error('反查只接收 --pcb-resolve 信号目标文档、可选的板图替换参数和 --out。');
  const base=normalizePCB(parsePlanningJSON(await boardText(values['pcb-resolve'])));
  const input=updatePCBInputs(base,await boardEdit(values));
  const result=resolvePCBSignals(input),a=result.audit;
  const files={...pcbAuditFiles(input,a,a,comparePCBInputs(base,input)),...pcbResolutionFiles(result)};
  delete files['pcb-assignments.csv'];
  await mkdir(values.out);
  for(const [f,v] of Object.entries(files))await writeFile(join(values.out,f),v,{flag:'wx'});
  console.log('反查信号脚 · 唯一且通过 '+a.summary.passed+'/'+a.summary.listed+' · '+(result.complete?'已生成供核对的信号表':'证据不足，不输出候选表')+' · 非电气核准');
  process.exitCode=a.summary.errors?2:a.summary.unknown?3:0;
 }
 else if(values['pcb-check']!==undefined){
  if(!values.out||!values.pcb||Object.keys(values).some(k=>!['pcb-check','pcb','out',...boardOptions].includes(k)))throw Error('独立信号对照请提供 --pcb、--pcb-check 和 --out。');
  const base=normalizePCB(parsePlanningJSON(await boardText(values.pcb))),assignments=parsePCBTable(await boardText(values['pcb-check']),'assignments');
  const input=updatePCBInputs(base,await boardEdit(values));
  const before=reviewPCBPorts(base,assignments),after=reviewPCBPorts(input,assignments);
  const files={...pcbAuditFiles(input,before,after,comparePCBInputs(base,input)),...pcbResolutionFiles(resolvePCBSignals(input,assignments))};
  await mkdir(values.out);
  for(const [f,v] of Object.entries(files))await writeFile(join(values.out,f),v,{flag:'wx'});
  console.log('信号表核对 · '+after.summary.passed+'/'+after.summary.listed+' · 冲突 '+after.summary.errors+' · 待核 '+after.summary.unknown+' · 不生成实施脚本');
  process.exitCode=after.summary.errors?2:after.summary.unknown?3:0;
 }
 else if(usesBoard&&Object.keys(values).some(k=>![...fileKeys,...boardOptions,'top','name','out','generate-leads'].includes(k)))throw Error('板级规划不能与其他专项核对参数混用。');
 else if(values.board!==undefined){
  if(tokens.length!==2||!values.out||!values.board)throw Error('实板对照仅接受 --board 试算参数文件与 --out 新目录。');
  const readJSON=async f=>JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await readFile(f)));
  const params=await readJSON(values.board);
  if(params?.schema!=='pinplan-exchange-parameters/1')throw Error('请提供 mpw7-exchange-parameters.json 或 examples/exchange.json。');
  const names={"qfn":"caravel-qfn64","carriers":"tt-carriers","demo":"tt-demo","reset":"mpw7-reset-chain","paths":"gpio-paths","routes":"mpw7-routes","sites":"mpw7-sites","programmed":"mpw7-programmed","expanded":"mpw7-expanded"};
  const data=Object.fromEntries(await Promise.all(Object.entries(names).map(async ([k,v])=>[k,await readJSON(new URL('./examples/'+v+'.json',import.meta.url))])));
  const a=await reviewBoard(data,params);
  await mkdir(values.out);
  for(const [f,v] of Object.entries({...boardFiles(a),...exchangeFiles(a.proposal)}))await writeFile(join(values.out,f),v,{flag:'wx'});
  console.log('TT123 2.2.6 · 原板功能 '+a.summary.matched+'/30 相符 · 换位冲突 '+a.conflicts.length+' · 复位位差异 '+a.mismatch.length+' · 保留原板功能时不换位 · 仅参考，实装和运行态待核');
  process.exitCode=a.conflicts.length||a.mismatch.length?2:3;
 }
 else if(values['gpio-paths']!==undefined){
  if(tokens.length!==4||!values.out||!values['gpio-library']||!values['gpio-paths']||!values.programmed)
   throw Error('控制路径核对仅接受 --gpio-paths、--programmed、--gpio-library 和 --out。');
  const args=await Promise.all(['gpio-paths','programmed','gpio-library'].map(async k=>JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await readFile(values[k])))));
  const result=await reviewGpioPaths(...args),s=result.summary;
  await mkdir(values.out);
  for(const [f,v] of Object.entries(gpioPathFiles(result)))await writeFile(join(values.out,f),v,{flag:'wx'});
  console.log('MPW7 · '+s.gpios+' 脚 · 复位位线 '+s.bits+' · PAD 路径 '+s.paths+' · 码值差异 '+s.differences+' 位 · 参考模型跨版本，实际激活待核');
  process.exitCode=s.differences?2:3;
 }
 else if(values['gpio-library']!==undefined||values.query!==undefined){
  if(tokens.length!==3||!values.out||!values['gpio-library']||!values.query)throw Error('GPIO 查表仅接受 --gpio-library、--query 和 --out。');
  const readJSON=async f=>JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await readFile(f)));
  const model=await prepareGpioModel(await readJSON(values['gpio-library']));
  const report=model.query(await readJSON(values.query)),r=report.selected,s=report.summary;
  await mkdir(values.out);
  for(const [f,v] of Object.entries(gpioModelFiles(report)))await writeFile(join(values.out,f),v,{flag:'wx'});
  console.log(r.id+' · '+r.arc+' · 上升 '+(r.riseNs??'—')+' ns · 下降 '+(r.fallNs??'—')+' ns · '+r.status+' · 模型范围内 '+s.model+'/'+s.corners+' · 引脚受限 '+s.limited+' · 表外 '+s.outside+' · dont_use，仅供模型核对');
  process.exitCode=r.status==='model'?0:3;
 }
 else if(values['probe-request']!==undefined||values['probe-report']!==undefined){
  if(tokens.length!==3||!values.out||!values['probe-request']||!values['probe-report'])throw Error('GDS 复算仅接受 --probe-request、--probe-report 和 --out。');
  const result=await auditProbeFiles(await readFile(values['probe-request']),await readFile(values['probe-report'])),s=result.summary;
  await mkdir(values.out);
  await writeFile(join(values.out,'probe-audit.json'),JSON.stringify(result,null,2)+'\n',{flag:'wx'});
  console.log(result.top+' · 命中 '+(s.points-s.missing)+'/'+s.points+' · 网内同分量 '+s.connected+'/'+s.nets+' · 分离 '+s.open+' · 隔离对短接 '+s.short+' · 待核 '+(s.unknown+s.unchecked));
  process.exitCode=result.status==='ok'?0:result.status==='unknown'?3:2;
 }
 else if(values.routes!==undefined||values.search!==undefined){
  if(tokens.length!==(values.search===undefined?4:5)||!values.out||!values.programmed||!values.sites||!values.routes)throw Error('接入布线复核仅接受 --programmed、--sites、--routes、可选的 --search 和 --out。');
  const load=async path=>JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await readFile(path)));
  const a=await auditAccessEvidence(await load(values.routes),await load(values.sites),await load(values.programmed),values.search===undefined?undefined:await load(values.search));
  await mkdir(values.out);
  await writeFile(join(values.out,'access-audit.json'),JSON.stringify(a,null,2)+'\n',{flag:'wx'});
  const selected=a.results.find(t=>t.id===a.selected);
  console.log(a.name+' · 两网原长 '+a.results[0].length/1000+' µm · '+(selected?a.selected+' 候选 '+selected.length/1000+' µm':'未找到可接受候选')+' · 仅局部复核');
  if(a.search)console.log('扩展搜索 '+a.search.summary.total+' 组 · 保护原间距后 '+a.search.summary.eligible+' 组 · 复开候选 '+a.search.selected);
  process.exitCode=a.status==='conflict'||!selected?2:3;
 }
 else if(values.sites!==undefined||values.hold!==undefined){
  if(tokens.length!==(values.hold===undefined?3:4)||!values.out||!values.programmed||!values.sites)throw Error('模块端点对照仅接受 --programmed、--sites、可选的 --hold 和 --out。');
  if(values.hold!==undefined&&!/^(?:0|[1-9]\d*)(?:,(?:0|[1-9]\d*))*$/.test(values.hold))throw Error('--hold 使用逗号分隔的 GPIO 编号。');
  const load=async path=>JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await readFile(path)));
  const holds=values.hold===undefined?[]:values.hold.split(',').map(Number);
  const a=compareProgrammedSites(await load(values.sites),await load(values.programmed),holds);
  await mkdir(values.out);
  await writeFile(join(values.out,'endpoint-comparison.json'),JSON.stringify(a,null,2)+'\n',{flag:'wx'});
  const q=a.plans.minimal;
  console.log(a.name+' · 用户端 '+q.total+' · DEF 中心线 '+a.summary.routeLength+' µm · 最少改绑下端点估算 '+q.original+' → '+q.candidate+' µm · '+q.changed+' 个改绑 · 保留原工程');
  process.exitCode=a.status==='conflict'?2:3;
 }
 else if(values.programmed!==undefined){
  if(tokens.length!==2||!values.out||!values.programmed)throw Error('复位码核对仅接受 --programmed 和 --out。');
  const data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await readFile(values.programmed)));
  const result=reviewProgrammed(data),s=result.summary;
  await mkdir(values.out);
  await writeFile(join(values.out,'programmed-audit.json'),JSON.stringify(result,null,2)+'\n',{flag:'wx'});
  console.log(result.name+' · 门级 '+s.gateMatches+'/'+s.gpios+' · 版图 '+s.layoutMatches+'/'+s.gpios+' · 逐位 '+s.bitMatches+'/'+s.bits+' · 资料矛盾 '+result.warnings.length);
  process.exitCode=result.status==='conflict'?2:3;
 }
 else if(values['core-paths']!==undefined||values['q-rails']!==undefined||values['upper-q']!==undefined||values['rail-bridges']!==undefined){
  const required=['extraction','profiles','core-paths','q-rails'];
  const add=values['upper-q']!==undefined;
  if(add)required.push('upper-q');
  const bridges=values['rail-bridges']!==undefined;
  if(bridges&&!add)throw Error('钳位路径需要同时提供 --upper-q。');
  if(bridges)required.push('rail-bridges');
  if(tokens.length!==required.length+1||!values.out||!required.every(k=>values[k]))throw Error('供电路径复核需同时提供 --extraction、--profiles、--core-paths、--q-rails 和 --out。');
  const data=[];
  for(const name of required)data.push(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await readFile(values[name]))));
  const result=await auditSupplyPaths(...data),s=result.summary;
  const assembled=add?await auditUpperSupply(...data):null;
  const local=bridges?await auditClampBridges(data[0],data[3],assembled,data[5]):null;
  await mkdir(values.out);
  await writeFile(join(values.out,'supply-audit.json'),JSON.stringify(result,null,2)+'\n',{flag:'wx'});
  if(assembled)await writeFile(join(values.out,'upper-supply-audit.json'),JSON.stringify(assembled,null,2)+'\n',{flag:'wx'});
  if(local){
   await writeFile(join(values.out,'rail-bridge-audit.json'),JSON.stringify(local,null,2)+'\n',{flag:'wx'});
   console.log('钳位单元 '+local.summary.instances+' · 双侧实测路径 '+local.summary.paths+' · VIA3 '+local.summary.cuts);
  }
  console.log('核心上层 '+s.upperMatched+'/'+s.core+' · 含低层路径 '+s.combined+'/'+s.core+' · Q 轨端子 '+s.extra+' · 接缝 '+s.seams+(assembled?' · 76 个 Q 轨端子分别接到 4 处外部标注，电气待核':' · 外部接入待核'));
  process.exitCode=3;
 }
 else if(values.profiles!==undefined||values.extraction!==undefined){
  if(tokens.length!==3||!values.out||!values.profiles||!values.extraction)throw Error('芯片复核只接受 --extraction、--profiles 和 --out。');
  const load=async path=>JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await readFile(path)));
  const result=reviewChipDomains(await load(values.extraction),await load(values.profiles)),s=result.summary;
  await mkdir(values.out);
  await writeFile(join(values.out,'chip-review.json'),JSON.stringify(result,null,2)+'\n',{flag:'wx'});
  console.log(result.name+' · 子模块单分量 '+s.localConnected+'/'+s.rails+' · 整片单分量 '+s.topConnected+'/'+s.rails+' · GPIO 供电端子 '+s.confirmed+'/'+s.checked+' · 配置差异 '+s.changedBits+'/'+s.bits+' 位 · 不自动选用');
  process.exitCode=!result.consistent?2:result.findings.length?3:0;
 }
 else if(values.gaps){
  if(tokens.length!==2||!values.out)throw Error('宽度对照仅接受 --gaps 与 --out。');
  const data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await readFile(values.gaps)));
  const result=compareRingGaps(data);
  await mkdir(values.out);
  await writeFile(join(values.out,'gap-comparison.json'),JSON.stringify(result,null,2)+'\n',{flag:'wx'});
  console.log(result.name+' · '+result.intervals+' 段 · 填充 '+result.original+' → '+result.candidate+' · 保护 '+result.locked+' 个实例后 '+result.retained+' 件');
 }
 else if(values.benchmark){
  if(tokens.length!==2||!values.out)throw Error('受限对照仅接受 --benchmark 与 --out。');
  const data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await readFile(values.benchmark)));
  const result=compareIOSites(data);
  await mkdir(values.out);
  await writeFile(join(values.out,'site-comparison.json'),JSON.stringify(result,null,2)+'\n',{flag:'wx'});
  console.log(result.name+' · '+result.total+' 个端口 · '+result.targets+' 个目标 · '+result.original+' → '+result.candidate+' µm · '+result.changed+' 个改绑');
 }
 else{
  const args=tokens.map(t=>t.name);
  if(new Set(args).size!==args.length)throw Error('不允许重复指定参数。');
  if(!values.out||!fileKeys.some(k=>k!=='readback'&&values[k]))throw Error(usage);
  const parts={};
  for(const key of fileKeys)if(Object.hasOwn(values,key))parts[key]=new TextDecoder('utf-8',{fatal:true}).decode(await readFile(values[key]));
  for(const key of ['name','top'])if(Object.hasOwn(values,key))parts[key]=values[key];
  if(values['generate-leads'])parts.generateLeads=true;
  if(parts.metal!==undefined&&parts.readback===undefined)throw Error('金属回读须同时提供同版实例回读 --readback。');
  const workspace=readWorkspace(parts),oldBoard=workspace.pcb;
  const replace=boardOptions.some(k=>Object.hasOwn(values,k));
  const prior=replace&&oldBoard?evaluateIO(workspace):null;
  if(replace)workspace.pcb=updatePCBInputs(oldBoard,await boardEdit(values));
  const {files,report}=ioArtifacts(workspace,parts.readback,parts.metal,parts.saved,parts.stream);
  if(replace){
   const diff=pcbRevisionImpact(oldBoard,workspace.pcb,workspace.project,workspace.binding,
    prior.ready?prior.after.rows:prior.before.rows,prior.ready?'candidate':'original');
   const extra=pcbAuditFiles(workspace.pcb,report.before.pcb,report.after.pcb,diff);
   for(const name of ['pcb-revision.json','pcb-changes.csv','pcb-impacts.csv'])files[name]=extra[name];
   console.log('固定旧'+(prior.ready?'候选':'原始绑定')+'复核 · '+diff.fixed.before.passed+' → '+diff.fixed.after.passed+' · 失配 '+diff.fixed.counts.lost+' · 触点变化 '+diff.changes.length);
  }
  await mkdir(values.out);
  for(const [name,text] of Object.entries(files))await writeFile(join(values.out,name),text,{flag:'wx'});
  const s=report.after.summary;
  console.log(`${report.name} · 绑定 ${s.bound}/${s.total} · 选型 ${s.selected} · 变更 ${s.changed} · 内部距离 ${report.before.summary.distance??'—'} → ${s.distance??'—'} µm · 冲突 ${s.errors} · 待核 ${s.unknown} · 原生脚本 ${report.nativeReady?'已生成':'未生成'} · ${Object.keys(files).length} 个文件`);
  if(report.pcb){
   const p=report.pcb.summary;
   console.log('板级声明 · '+p.boards+' 块板 · '+p.contacts+' 个触点 · 满足 '+p.passed+'/'+p.listed+' · 冲突 '+p.errors+' · 待核 '+p.unknown+' · 非铜线签核');
   if(report.pcb.issues.length)console.log(report.pcb.issues[0].message);
  }
  if(report.binding){
   const b=report.binding.summary;
   console.log('封装脚约束 · 已列 '+b.listed+'/'+b.total+' · 满足 '+b.passed+' · 冲突 '+b.errors+' · 待核 '+b.unknown);
   if(report.binding.issues.length)console.log(report.binding.issues[0].message);
  }
  if(report.electrical){
   const {levels:l,rails:p,esd:d,summary:e}=report.electrical;
   console.log((e.synthetic?'合成演练 · ':'')+'电气 '+e.status+' · 数字接口 '+(l?.summary.checks??'—')+' 项 · 供电地缺脚 '+(p?.summary.missing??'待核')+' · ESD 双向 '+(d?d.summary.verified+'/'+d.summary.ports:'待核')+' · 冲突 '+e.errors+' · 待核 '+e.unknown);
  }
  if(report.refinement){
   const r=report.refinement;
   console.log(r.accepted?'沿边优化 · 移动 '+r.changes.length+' 个 PAD · 填充 '+r.before.fillers+' → '+r.after.fillers+' · 内部距离 '+r.before.distance+' → '+r.after.distance+' µm':r.reason);
  }
  if(report.perimeter){
   const t=report.perimeter.summary,c=report.connectivity?.summary;
   console.log('外圈 · PAD '+t.pads+' · 角 '+t.corners+' · 填充 '+t.fillers+' · 剩余 '+(t.residual??'待核')+' µm');
   if(c)console.log((c.synthetic?'合成证据':'连接预检')+(c.arcs!==undefined?' · 供电网 '+c.verifiedRails+'/'+c.rails+' · 隔断 '+c.isolated+'/'+c.cuts:' · 闭环 '+c.closed+'/'+c.rails)+' · 钳位路径 '+c.verified+'/'+c.paths);
   if(report.metal?.planned)console.log('独立金属测试 · 计划 '+report.metal.planned.shapes+' 个图形 · '+report.metal.planned.vias+' 个切口 · '+(report.metal.observed?(report.metal.observed.ok?'同版回读一致':report.metal.observed.issues[0]?.message):'尚未回读'));
   if(report.placementOnly)console.log('当前仅供独立单元试验。连接证据待核，请勿作为已布线设计交接。');
  }
  if(report.readback)console.log('原生回读 '+(report.readback.ok?'一致':'不符')+' · '+report.readback.rows.length+' 行');
  if(report.saved){
   const a=report.saved;
   console.log('独立复开 '+a.summary.matched+'/'+a.summary.expected+(a.stream?' · 流文件 '+a.stream.matched+'/'+a.stream.count+'，仅几何对应 '+a.stream.byGeometry:'')+(a.ok?'':' · '+a.issues[0]?.message));
  }
  process.exitCode=s.errors||report.saved?.ok===false||report.readback?.ok===false||report.metal?.observed?.ok===false?2:report.ready?0:3;
 }
}catch(e){console.error('PinPlan · '+e.message);process.exitCode=1}
