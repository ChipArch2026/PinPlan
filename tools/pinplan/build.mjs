import { readFile,writeFile } from 'node:fs/promises';
import { reviewBoard } from './io-package.mjs';
import { reviewGpioPaths } from './io-gpio-paths.mjs';
import { prepareGpioModel, gpioQueryExample } from './io-gpio-model.mjs';
import { Script } from 'node:vm';
import { example, bondExample, powerExample, oaExample, windowExample, multiExample, landingExample, regionExample, dualExample, toleranceExample, projectionExample, spacingExample, sweepExample, loopExample, spaceExample, prismExample, assemblyExample, reachExample, anchorExample } from './examples.mjs';
import { artifacts } from './outputs.mjs';
import { loadPCBData } from './io-pcb-data.mjs';
import { pcbReference } from './io-pcb-reference.mjs';
import { pcbExample, bindingExample, plannerExample, ringExample, domainExample, isolationExample, electricalExample, selectionExample } from './io-design.mjs';
import { ioArtifacts } from './io-output.mjs';
import { auditAccessEvidence } from './io-rewire.mjs';
import { auditSupplyPaths, auditUpperSupply, auditClampBridges } from './io-supply-paths.mjs';

const file=name=>new URL(name,import.meta.url);
const read=name=>readFile(file(name),'utf8');
const parts=['tolerance-input','spacing-input','sweep-input','loop-input','region-input','space-input','assembly-input','anchor-input','region-geometry','region-drawing','landing-input','landing-check','oa-input','oa-audit','oa-map','asic','lef','policy','inputs','rails','zones','protection','windows','multi','die-check','tolerance-check','projection-check','spacing-check','loop-check','prism-check','space-check','assembly-check','assembly-proof','structure-proof','structure-output','anchor-pair','anchor-space','anchor-height','anchor-output','anchor-plan','bondcheck','ring','checks','oa-plan','wire-plan','landing-plan','dual-plan','tolerance-plan','projection-plan','projection-drawing','projection-output','spacing-plan','spacing-output','spacing-drawing','sweep-plan','sweep-output','sweep-drawing','loop-plan','loop-output','loop-drawing','space-drawing','space-output','assembly-output','landing-output','dual-output','tolerance-output','oa-output','supply','powermap','bonding','outputs','examples','io-library','io-binding','io-kicad','io-pcb','io-pcb-io','io-pcb-reference','io-plan','io-refine','io-probes','io-chip-review','io-supply-paths','io-programmed','io-endpoints','io-rewire','io-exchange','io-package','io-capability','io-domains','io-metal','io-metal-native','io-connectivity','io-perimeter','io-native','io-saved','io-backend','io-gpio-model','io-gpio-paths','io-levels','io-rail-budget','io-esd-loops','io-electrical','io-design','io-output','web/icons','web/map','web/app','web/edit','web/io','web/bonds','web/setup','web/power','web/power-edit','web/windows','web/multi','web/wire-edit','web/oa','web/oa-edit','web/landing','web/landing-edit','web/regions','web/dual','web/dual-edit','web/tolerance','web/tolerance-edit','web/projection','web/spacing','web/sweep','web/loop','web/space','web/assembly','web/reach','web/anchor','web/perimeter','web/domains','web/chip-review','web/supply-paths','web/programmed','web/endpoints','web/rewire','web/probes','web/refine','web/electrical','web/gpio-model','web/gpio-paths','web/binding','web/exchange','web/package','web/native-review','web/real-view','web/pcb-row','web/pcb','web/pcb-copper','web/planner','web/start'];
// Only concatenate our own plain functions. Fail closed if new imports or syntax appear.
const scripts=await Promise.all(parts.map(async name=>{
 const text=await read(name+'.mjs');
 return '\n// '+name+'\n'+text.replace(/^import \{ [^;\n]+ \} from '\.\/(?:io-saved|io-pcb|io-kicad|io-pcb-io|io-exchange|io-binding|io-rewire|io-gpio-model|io-levels|io-rail-budget|io-esd-loops|io-electrical|io-chip-review|io-endpoints|io-programmed|io-refine|io-domains|io-metal|io-metal-native|io-perimeter|io-capability|io-connectivity|io-library|io-plan|io-native|io-backend|io-design|examples|lef|anchor-input|anchor-pair|anchor-space|anchor-output|anchor-plan|anchor-height|structure-proof|structure-output|assembly-input|assembly-check|assembly-proof|assembly-output|prism-check|space-input|space-check|space-drawing|space-output|loop-input|loop-check|loop-plan|loop-output|loop-drawing|sweep-input|sweep-plan|sweep-drawing|sweep-output|spacing-input|spacing-check|spacing-plan|spacing-drawing|spacing-output|projection-check|projection-plan|projection-drawing|projection-output|tolerance-input|tolerance-check|tolerance-plan|tolerance-output|die-check|dual-plan|dual-output|region-input|region-geometry|region-drawing|landing-input|landing-output|landing-check|landing-plan|inputs|checks|asic|ring|bondcheck|bonding|policy|rails|zones|protection|supply|powermap|windows|multi|wire-plan|oa-input|oa-audit|oa-map|oa-output|oa-plan)\.mjs';\r?$/gm,'').replace(/^export (async )?function /gm,'$1function ');
}));
const probes={};
for(const name of ['caravel-chip','caravel-full','demo-short','demo-missing']){
 probes[name]=[await read('gds/examples/'+name+'.request.json'),await read('gds/examples/'+name+'.report.json')];
}
scripts.unshift('const ppProbeSamples='+JSON.stringify(probes).replaceAll('<','\\u003c')+';\n');
const native=await read('examples/bridge-oa.tsv');
const windowNative=await read('examples/bridge-window.tsv'),windowTable=await read('examples/windows.csv');
const multiNative=await read('examples/bridge-multi.tsv'),openings=await read('examples/openings.csv');
scripts.unshift('const ppCaravelGaps='+JSON.stringify(JSON.parse(await read('examples/caravel-gaps.json')))+';\n');
scripts.unshift('const ppSkyCells='+JSON.stringify(JSON.parse(await read('examples/sky130-cells.json')))+',ppSkyEvidence='+JSON.stringify(JSON.parse(await read('examples/sky130-evidence.json')))+';\n');
const boardInput=Object.fromEntries(await Promise.all(Object.entries({"qfn":"caravel-qfn64","carriers":"tt-carriers","demo":"tt-demo","reset":"mpw7-reset-chain","paths":"gpio-paths","routes":"mpw7-routes","sites":"mpw7-sites","programmed":"mpw7-programmed","expanded":"mpw7-expanded"}).map(async ([k,name])=>[k,JSON.parse(await read('examples/'+name+'.json'))])));
const board=await reviewBoard(boardInput);
if(board.summary.matched!==28||board.conflicts.length!==2||board.approved)throw Error('实板映射自检失败。');
await writeFile(file('examples/exchange.json'),JSON.stringify(board.proposal.parameters,null,2)+'\n');
const access=await Promise.all(['routes','sites','programmed','expanded'].map(async name=>JSON.parse(await read('examples/mpw7-'+name+'.json'))));
await auditAccessEvidence(...access);
const supplyInputs=await Promise.all(['domains','instances','core-paths','q-rails'].map(async name=>JSON.parse(await read('examples/caravel-'+name+'.json'))));
await auditSupplyPaths(...supplyInputs);
const upperAudit=await auditUpperSupply(...supplyInputs,JSON.parse(await read('examples/caravel-upper-q.json')));
await auditClampBridges(supplyInputs[0],supplyInputs[3],upperAudit,JSON.parse(await read('examples/caravel-rail-bridges.json')));
const ppNativeCase={first:await read('examples/native-placement.tsv'),saved:await read('examples/native-saved.tsv'),stream:await read('examples/native-stream.json')};
const verifyNative=ioArtifacts(JSON.parse(await read('examples/ring32.json')),...[ppNativeCase.first,undefined,ppNativeCase.saved,ppNativeCase.stream]);
if(!verifyNative.report.saved?.ok||verifyNative.report.saved.stream?.matched!==151)throw Error('原生复开数据与当前候选不一致。');
scripts.unshift('const ppNativeFixture='+JSON.stringify(ppNativeCase).replaceAll('<','\\u003c')+';\n');
scripts.unshift('const ppRealRing='+JSON.stringify(JSON.parse(await read('examples/caravel-ring.json'))).replaceAll('<','\\u003c')+';\n');
const pcbData=await loadPCBData();
for(const [k,n] of Object.entries({tt:'ppTTPCB',orange:'ppOrangeCrab',lands:'ppPCBLands',copper:'ppCopper'}))
 scripts.unshift('const '+n+'='+JSON.stringify(pcbData[k]).replaceAll('<','\\u003c')+';\n');
for(const [k,n] of Object.entries({qfn22:30,wlcspA2:30,qfn32:0,swap:28,oc21:21,oc20:15,ocReplace:13,ocOpen:20}))
 if(pcbReference(k,pcbData).after.summary.passed!==n)throw Error('实板核对结果异常 '+k);
for(const [key,name] of [['ppQfn64','caravel-qfn64'],['ppCarriers','tt-carriers'],['ppTtDemo','tt-demo'],['ppResetChain','mpw7-reset-chain'],['ppGpioPaths','gpio-paths'],['ppGpioCorners','gpio-corners'],['ppClampPaths','caravel-rail-bridges'],['ppUpperQ','caravel-upper-q'],['ppCorePaths','caravel-core-paths'],['ppQRails','caravel-q-rails'],['ppRouteSearch','mpw7-expanded'],['ppRouteData','mpw7-routes'],['ppEndpointData','mpw7-sites'],['ppProgrammed','mpw7-programmed'],['ppChipLayout','caravel-domains'],['ppChipProfiles','caravel-instances'],['ppChipConditions','caravel-conditions']]){
 const value=JSON.stringify(JSON.parse(await read('examples/'+name+'.json'))).replaceAll('<','\\u003c');
 scripts.unshift('const '+key+'='+value+';\n');
}
scripts.unshift('const ppTT02='+JSON.stringify(JSON.parse(await read('examples/tt02-domain.json')))+';\n');
scripts.unshift('const ppCaravel='+JSON.stringify(JSON.parse(await read('examples/caravel.json')))+';\n');
scripts.unshift('const ppMultiOA='+JSON.stringify(multiNative)+',ppMultiTable='+JSON.stringify(openings)+',ppWindowOA='+JSON.stringify(windowNative)+',ppWindowTable='+JSON.stringify(windowTable)+',ppBuiltinOA='+JSON.stringify(native)+',ppSkillText='+JSON.stringify(await read('virtuoso/pinplan.il'))+';');
const js='"use strict";\n(()=>{\n'+scripts.join('\n')+'\n})();';
new Script(js);
if(/<\/script/i.test(js))throw Error('Inline JS contains a closing script tag');
const html=(await read('web/shell.html')).replaceAll('%LOGO%',(await readFile(file('web/logo.svg'))).toString('base64'))
 .replace('%CSS%',await read('web/style.css')+'\n'+await read('web/bonds.css')+'\n'+await read('web/power.css')+'\n'+await read('web/oa.css')+'\n'+await read('web/windows.css')+'\n'+await read('web/multi.css')+'\n'+await read('web/landing.css')+'\n'+await read('web/regions.css')+'\n'+await read('web/dual.css')+'\n'+await read('web/tolerance.css')+'\n'+await read('web/projection.css')+'\n'+await read('web/spacing.css')+'\n'+await read('web/sweep.css')+'\n'+await read('web/loop.css')+'\n'+await read('web/space.css')+'\n'+await read('web/assembly.css')+'\n'+await read('web/reach.css')+'\n'+await read('web/anchor.css')+'\n'+await read('web/planner.css')+'\n'+await read('web/electrical.css')+'\n'+await read('web/exchange.css')+'\n'+await read('web/package.css')+'\n'+await read('web/pcb.css')+'\n'+await read('web/native-review.css')+'\n'+await read('web/real-view.css')).replace('%JS%',()=>js);
await writeFile(file('PinPlan.html'),html);
for(const variant of ['checked','missing','locked','short','revision']){
 const {report,files}=ioArtifacts(pcbExample(variant));
 const key=variant==='checked'?'pcb':'pcb-'+variant;
 if(report.ready!==(variant==='checked'))throw Error(key+' 板级自检失败');
 await writeFile(file('examples/'+key+'.json'),files['planning.json']);
 if(variant==='checked'){
  for(const [k,n] of Object.entries({'pcb.json':'pcb-rules.json','pcb-contacts-2.csv':'pcb-base.csv','pcb-targets.csv':'pcb-targets.csv','pcb-links.csv':'pcb-links.csv'}))
   await writeFile(file('examples/'+n),files[k]);
 }
 if(variant==='revision')await writeFile(file('examples/pcb-rev-c.csv'),files['pcb-contacts-2.csv']);
}
const domainDemo=domainExample(native),domainFiles=ioArtifacts(domainDemo);
if(!domainFiles.report.ready||!domainFiles.files['create-metal-test.il'])throw Error('Built-in split supply test is incomplete');
for(const [name,value] of Object.entries({'domains32.json':domainDemo,'domains.json':domainDemo.domains,'domains-nets.json':domainDemo.connections,'domains-bridged.json':domainExample(native,'bridged'),'domains-missing.json':domainExample(native,'missing')}))await writeFile(file('examples/'+name),JSON.stringify(value,null,2)+'\n');
for(const variant of ['checked','reserve','faults','missing']){
 const workspace=electricalExample(native,variant);
 const {report,files}=ioArtifacts(workspace);
 const e=report.electrical;
 if(!e||e.summary.status!==(variant==='missing'?'unknown':variant==='checked'?'ok':'error')||
   report.nativeReady!==(variant==='checked')||report.ready!==(variant==='checked')||e.levels.summary.checks!==40)
  throw Error('电气示例未通过构建自检 '+variant);
 await writeFile(file('examples/electrical'+(variant==='checked'?'':'-'+variant)+'.json'),files['planning.json']);
 if(variant==='checked')await writeFile(file('examples/electrical-rules.json'),files['electrical.json']);
}
const model=await prepareGpioModel(JSON.parse(await read('examples/gpio-corners.json')));
const pathsProbe=await reviewGpioPaths(...await Promise.all(['gpio-paths','mpw7-programmed','gpio-corners'].map(async k=>JSON.parse(await read('examples/'+k+'.json')))));
if(pathsProbe.summary.paths!==532||pathsProbe.summary.differences!==1)throw Error('控制路径复核出现差异。');
const gpioQuery=gpioQueryExample();
if(Math.abs(model.query(gpioQuery).selected.riseNs-3.965529069799447)>1e-12)throw Error('Liberty 模型自检失败。');
await writeFile(file('examples/gpio-query.json'),JSON.stringify(gpioQuery,null,2)+'\n');
for(const variant of ['checked','shortage','missing']){
 const {report,files}=ioArtifacts(bindingExample(variant));
 const key=variant==='checked'?'binding':'binding-'+variant;
 if(report.ready!==(variant==='checked')||report.binding.summary.status!==({checked:'ok',shortage:'error',missing:'unknown'})[variant])throw Error(key+' 自检失败');
 await writeFile(file('examples/'+key+'.json'),files['planning.json']);
 if(variant==='checked')await writeFile(file('examples/binding-rules.json'),files['binding.json']);
}
const selectedFiles=ioArtifacts(selectionExample());
if(!selectedFiles.report.ready||selectedFiles.report.electrical.selection.summary.reselected!==4||selectedFiles.report.electrical.selection.summary.corrected!==4)throw Error('改选演练未通过构建自检。');
await writeFile(file('examples/electrical-selection.json'),selectedFiles.files['planning.json']);
const recoveryFiles=ioArtifacts(isolationExample(native));
if(!recoveryFiles.report.refinement?.isolationRetry||!recoveryFiles.report.refinement.accepted||recoveryFiles.report.ready||!recoveryFiles.report.nativeReady)
 throw Error('Isolation retry example failed');
await writeFile(file('examples/isolation-retry.json'),recoveryFiles.files['planning.json']);
const compactInput={...domainExample(native,'missing'),refine:{step:.25,radius:100,objective:'fillers'}};
const compactFiles=ioArtifacts(compactInput);
if(!compactFiles.report.refinement?.accepted||!compactFiles.report.nativeReady||compactFiles.report.ready)throw Error('Optimized geometry must require fresh extraction');
await writeFile(file('examples/domains-compact.json'),compactFiles.files['planning.json']);
await writeFile(file('examples/refine.json'),compactFiles.files['refine.json']);
for(const objective of ['fillers','distance','tradeoff']){
 const opts={step:.25,radius:100,objective,preserveReturn:true,...(objective==='tradeoff'?{fillCost:10}:{})};
 const v=ioArtifacts({...compactInput,refine:opts});
 if(!v.report.refinement?.accepted||!v.report.nativeReady||v.report.ready)throw Error('Guarded layout did not pass the intended geometric tests');
 await writeFile(file('examples/guarded-'+objective+'.json'),v.files['planning.json']);
 if(objective==='tradeoff'){
  const both=ioArtifacts({...compactInput,refine:{...opts,preserveBond:true}});
  if(!both.report.refinement?.accepted||!both.report.nativeReady||both.report.ready||
     both.report.refinement.changes.some(q=>q.bondBefore+1e-8<q.bondAfter))throw Error('Per-wire protection check failed');
  await writeFile(file('examples/protected-tradeoff.json'),both.files['planning.json']);
 }
}
const ring=ringExample(native),ringFiles=ioArtifacts(ring);
if(!ringFiles.report.ready||!ringFiles.report.nativeReady)throw Error('Built-in full ring is not ready');
for(const k of ['kit.json','capabilities.json','connections.json'])await writeFile(file('examples/'+k),ringFiles.files[k]);
await writeFile(file('examples/ring32.json'),ringFiles.files['planning.json']);
for(const mode of ['broken','missing'])await writeFile(file('examples/ring-'+mode+'.json'),JSON.stringify(ringExample(native,mode),null,2)+'\n');
const planDemo=plannerExample(native),planFiles=ioArtifacts(planDemo).files;
for(const k of ['planning.json','modules.csv','links.csv','masters.csv','noise.json'])await writeFile(file('examples/'+(k==='masters.csv'?'io-masters.csv':k)),planFiles[k]);
await writeFile(file('examples/planner-base.json'),JSON.stringify(planDemo.project,null,2)+'\n');
planDemo.project.asic.pads=[];
for(const p of planDemo.project.ports)if(!p.locked)p.pin='';
await writeFile(file('examples/planner-empty.json'),JSON.stringify(planDemo,null,2)+'\n');
const demo=artifacts(example());
for(const [path,text] of Object.entries({'sensor-hub.json':demo['project.json'],'qfn32.json':artifacts(example(1))['project.json'],'ports.csv':demo['ports.csv'],'pins.csv':demo['pins.csv']})){
 await writeFile(file('examples/'+path),text);
}
const bond=artifacts(bondExample());
for(const name of ['cells.csv','pads.csv','leads.csv','project.json']){
 await writeFile(file('examples/'+(name==='project.json'?'asic32.json':name)),bond[name]);
}
const power=artifacts(powerExample());
for(const name of ['rails.csv','zones.csv','paths.csv','project.json'])await writeFile(file('examples/'+(name==='project.json'?'power32.json':name)),power[name]);
const oa=artifacts(oaExample(native));
for(const name of ['masters.csv','bindings.csv','project.json'])await writeFile(file('examples/'+(name==='project.json'?'oa32.json':name)),oa[name]);
const windowDemo=artifacts(windowExample(windowNative,windowTable));
await writeFile(file('examples/window32.json'),windowDemo['project.json']);
const many=artifacts(multiExample(multiNative,openings));
await writeFile(file('examples/multi32.json'),many['project.json']);
await writeFile(file('examples/wires.csv'),many['wires.csv']);
await writeFile(file('examples/fanout32.json'),artifacts(multiExample(multiNative,openings,true))['project.json']);
const landing=artifacts(landingExample(multiNative,openings));
await writeFile(file('examples/landing32.json'),landing['project.json']);
await writeFile(file('examples/landing.csv'),landing['landing.csv']);
await writeFile(file('examples/landing-wires.csv'),landing['wires.csv']);
await writeFile(file('examples/missing32.json'),artifacts(landingExample(multiNative,openings,'missing'))['project.json']);
const regions=artifacts(regionExample(multiNative,openings));
for(const [name,src] of Object.entries({'region32.json':'project.json','region-landing.csv':'landing.csv','shapes.csv':'shapes.csv','keepouts.csv':'keepouts.csv','balls.csv':'balls.csv'}))await writeFile(file('examples/'+name),regions[src]);
await writeFile(file('examples/nosize32.json'),artifacts(regionExample(multiNative,openings,'missing'))['project.json']);
const dual=artifacts(dualExample(multiNative,openings));
await writeFile(file('examples/dual32.json'),dual['project.json']);
await writeFile(file('examples/die.csv'),dual['die.csv']);
await writeFile(file('examples/die-missing32.json'),artifacts(dualExample(multiNative,openings,'missing'))['project.json']);
const anchorInput=anchorExample(multiNative,openings);
const {anchors,...anchorBase}=anchorInput,anchorFiles=artifacts(anchorInput);
await writeFile(file('examples/anchor32.json'),anchorFiles['project.json']);
await writeFile(file('examples/anchors.csv'),anchorFiles['anchors.csv']);
await writeFile(file('examples/anchor-base32.json'),artifacts(anchorBase)['project.json']);
await writeFile(file('examples/anchor-missing32.json'),artifacts(anchorExample(multiNative,openings,'missing'))['project.json']);
const reachInput=reachExample(multiNative,openings);
const {assembly:reachRules,...reachBase}=reachInput,reachFiles=artifacts(reachInput);
await writeFile(file('examples/reach32.json'),reachFiles['project.json']);
await writeFile(file('examples/reach.csv'),reachFiles['assembly.csv']);
await writeFile(file('examples/reach-base32.json'),artifacts(reachBase)['project.json']);
await writeFile(file('examples/reach-missing32.json'),artifacts(reachExample(multiNative,openings,'missing'))['project.json']);
const assemblyInput=assemblyExample(multiNative,openings);
const {assembly,...assemblyBase}=assemblyInput,assemblyFiles=artifacts(assemblyInput);
await writeFile(file('examples/assembly32.json'),assemblyFiles['project.json']);
await writeFile(file('examples/assembly.csv'),assemblyFiles['assembly.csv']);
await writeFile(file('examples/assembly-base32.json'),artifacts(assemblyBase)['project.json']);
await writeFile(file('examples/assembly-missing32.json'),artifacts(assemblyExample(multiNative,openings,'missing'))['project.json']);
const prismInput=prismExample(multiNative,openings);
const {packageSpace:prismRules,...prismBase}=prismInput,prismFiles=artifacts(prismInput);
await writeFile(file('examples/prism32.json'),prismFiles['project.json']);
await writeFile(file('examples/prism-space.csv'),prismFiles['package-space.csv']);
await writeFile(file('examples/prism-base32.json'),artifacts(prismBase)['project.json']);
await writeFile(file('examples/prism-missing32.json'),artifacts(prismExample(multiNative,openings,'missing'))['project.json']);
const spaceInput=spaceExample(multiNative,openings);
const {packageSpace,...spaceBase}=spaceInput,spaceFiles=artifacts(spaceInput);
await writeFile(file('examples/space32.json'),spaceFiles['project.json']);
await writeFile(file('examples/package-space.csv'),spaceFiles['package-space.csv']);
await writeFile(file('examples/space-base32.json'),artifacts(spaceBase)['project.json']);
await writeFile(file('examples/space-missing32.json'),artifacts(spaceExample(multiNative,openings,'missing'))['project.json']);
const loopInput=loopExample(multiNative,openings);
const {wireLoops,...loopBase}=loopInput,loopFiles=artifacts(loopInput);
await writeFile(file('examples/loop32.json'),loopFiles['project.json']);
await writeFile(file('examples/wire-loops.csv'),loopFiles['wire-loops.csv']);
await writeFile(file('examples/loop-base32.json'),artifacts(loopBase)['project.json']);
await writeFile(file('examples/loop-missing32.json'),artifacts(loopExample(multiNative,openings,'missing'))['project.json']);
const sweepInput=sweepExample(multiNative,openings);
const {wireSweep,...sweepBase}=sweepInput,sweepFiles=artifacts(sweepInput);
await writeFile(file('examples/sweep32.json'),sweepFiles['project.json']);
await writeFile(file('examples/wire-sweep.csv'),sweepFiles['wire-sweep.csv']);
await writeFile(file('examples/sweep-base32.json'),artifacts(sweepBase)['project.json']);
await writeFile(file('examples/sweep-missing32.json'),artifacts(sweepExample(multiNative,openings,'missing'))['project.json']);
const spacingInput=spacingExample(multiNative,openings);
const {wireSpacing,...spacingBase}=spacingInput,spacingFiles=artifacts(spacingInput);
await writeFile(file('examples/spacing32.json'),spacingFiles['project.json']);
await writeFile(file('examples/wire-spacing.csv'),spacingFiles['wire-spacing.csv']);
await writeFile(file('examples/spacing-base32.json'),artifacts(spacingBase)['project.json']);
await writeFile(file('examples/spacing-missing32.json'),artifacts(spacingExample(multiNative,openings,'missing'))['project.json']);
const projectionInput=projectionExample(multiNative,openings);
const {projection,...projBase}=projectionInput;
await writeFile(file('examples/projection32.json'),artifacts(projectionInput)['project.json']);
await writeFile(file('examples/proj-base32.json'),artifacts(projBase)['project.json']);
await writeFile(file('examples/proj-missing32.json'),artifacts(projectionExample(multiNative,openings,'missing'))['project.json']);
const toleranceInput=toleranceExample(multiNative,openings);
const {tolerances,...base}=toleranceInput;
await writeFile(file('examples/tol-base32.json'),artifacts(base)['project.json']);
const tol=artifacts(toleranceInput);
await writeFile(file('examples/tolerance32.json'),tol['project.json']);
await writeFile(file('examples/tolerances.csv'),tol['tolerances.csv']);
await writeFile(file('examples/tol-missing32.json'),artifacts(toleranceExample(multiNative,openings,'missing'))['project.json']);
console.log('PinPlan.html · '+Buffer.byteLength(html)+' bytes');
