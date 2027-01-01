import { compareSavedRing, savedRingScript, savedRingFiles } from './io-saved.mjs';
import { pcbAuditFiles } from './io-pcb-io.mjs';
import { evaluateIO } from './io-design.mjs';
import { ioBackend } from './io-backend.mjs';
import { plannerCSV } from './io-library.mjs';
import { portsCSV, pinsCSV } from './inputs.mjs';
import { asicCSV } from './asic.mjs';
import { policyCSV } from './policy.mjs';
import { compareNativeRing } from './io-native.mjs';
import { metalNativeScript } from './io-metal-native.mjs';
import { readMetalTSV, inspectSupplyMetal } from './io-metal.mjs';
import { ringEvidenceTemplate } from './io-connectivity.mjs';

export function ioDiagram(report,modules,selected='',interactive=false,perimeter=null,focus=''){
 const a=report.project.asic||{},w=a.dieWidth,h=a.dieHeight;
 const esc=v=>String(v??'').replace(/[<>"'&]/g,c=>({'<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;','&':'&amp;'}[c]));
 const id='ppio',svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 518" role="img" aria-label="PAD 环与模块连线示意" font-family="Segoe UI,Microsoft YaHei,sans-serif">';
 if(!(w>0&&h>0))return svg+'<text x="320" y="260" text-anchor="middle" fill="#62747b">导入裸片尺寸和模块位置后显示布局</text></svg>';
 const s=Math.min(506/w,436/h),X=x=>320+x*s,Y=y=>259-y*s;
 const colors={io:'#087d71',clock:'#cb6c1a',analog:'#7552bb',power:'#bc4949',ground:'#445a76'};
 const byName=new Map(report.project.ports.map(t=>[t.name,t])),mods=new Map(modules.map(m=>[m.name,m])),cells=new Map(a.cells.map(c=>[c.cell,c]));
 let out=svg+`<defs><pattern id="${id}" width="18" height="18" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r="0.85" fill="#c6d9db"/></pattern></defs>
 <rect x="${X(-w/2)}" y="${Y(h/2)}" width="${s*w}" height="${s*h}" rx="7" stroke="#90aaaf" stroke-width="1.6" fill="#f3f8f9"/>
 <rect x="${X(-w/2)}" y="${Y(h/2)}" width="${s*w}" height="${s*h}" fill="url(#${id})"/>`;
 const wires=[],pads=[],boxes=[],foreground=[];
 if(perimeter){
  const ring=[];
  for(const [i,r] of perimeter.rows.entries()){
   if(r.role==='pad')continue;
   const fill=r.role==='corner'?'#345366':i%2?'#b9d1da':'#9dbdc9';
   const label=r.pad+' · '+r.master+' · '+r.width+' × '+r.height+' µm';
   ring.push(`<rect x="${X(r.x-r.width/2)}" y="${Y(r.y+r.height/2)}" width="${s*r.width}" height="${s*r.height}" fill="${fill}" stroke="#f8fcff" stroke-width="${Math.min(.8,.12*s*Math.min(r.width,r.height))}" ${interactive?'data-a="ioAux" data-aux="'+i+'" style="cursor:pointer"':''}><title>${esc(label)}</title></rect>`);
   if(r.pad===focus)foreground.push(`<rect x="${X(r.x-r.width/2)-1}" y="${Y(r.y+r.height/2)-1}" width="${s*r.width+2}" height="${s*r.height+2}" fill="#f3bf53" stroke="#996313" pointer-events="none" stroke-width="2"/>`);
  }
  out+=ring.join('');
 }
 for(const [i,r] of report.rows.entries()){
  if(!Number.isFinite(r.x)||!Number.isFinite(r.y))continue;
  const x=X(r.x),y=Y(r.y),m=mods.get(r.module),color=colors[byName.get(r.port)?.kind]||'#7b8589',active=r.port===selected;
  const vertical=r.side==='W'||r.side==='E',cell=cells.get(r.cell);
  const dw=Math.max(4,(vertical?cell?.depth:cell?.width)*s||8),dh=Math.max(4,(vertical?cell?.width:cell?.depth)*s||8);
  const xx=r.side==='W'?X(-w/2)-14:r.side==='E'?X(w/2)+14:x,yy=r.side==='N'?Y(h/2)-14:r.side==='S'?Y(-h/2)+15:y;
  if(m)(active?foreground:wires).push(`<path d="M ${X(m.x)} ${Y(m.y)} L ${x} ${y}" fill="none" stroke="${color}" opacity="${active?1:(selected?0.25:0.45)}" stroke-width="${active?3:1.55}"/>`);
  const attrs=interactive?` data-a="ioPick" data-iop="${i}" tabindex="0" role="button" aria-label="${esc(r.port)}" style="cursor:pointer"`:'';
  pads.push(`<g${attrs}><title>${esc(r.port)} · ${esc(r.pin)} · ${esc(r.cell)} · ${esc(r.module)}</title>
  ${active?`<rect x="${x-dw/2-5}" y="${y-dh/2-5}" width="${dw+10}" height="${dh+10}" rx="5" fill="#f9d27f" stroke="#a26615" stroke-width="1.7"/>`:''}
  <rect x="${x-dw/2}" y="${y-dh/2}" width="${dw}" height="${dh}" rx="2" fill="${color}"/>
  ${r.locked?`<circle cx="${x}" cy="${y}" r="3" fill="white"/>`:''}
  <text x="${xx}" y="${yy+4}" text-anchor="middle" font-size="13" fill="#243f49" font-weight="${active?800:500}">${esc(r.pin.slice(0,7))}</text></g>`);
 }
 for(const m of modules){
  const active=report.rows.some(t=>t.port===selected&&t.module===m.name),x=X(m.x),y=Y(m.y),width=Math.max(46,Math.min(m.name.length,9)*8+16);
  boxes.push(`<g><title>${esc(m.name)} · (${m.x}, ${m.y}) µm</title><rect x="${x-width/2}" y="${y-13}" width="${width}" height="26" rx="6" fill="${active?'#103f46':'#fff'}" stroke="#77989c" stroke-width="1.3"/><text x="${x}" y="${y+4.5}" text-anchor="middle" font-weight="600" font-size="12.5" fill="${active?'#fff':'#254a51'}">${esc(m.name.length>9?m.name.slice(0,8)+'…':m.name)}</text></g>`);
 }
 return out+[...wires,...foreground,...pads,...boxes].join('')+'</svg>';
}

export function supplyDiagram(project,plan,focus='',interactive=false){
 const esc=v=>String(v??'').replace(/[<>"'&]/g,c=>({'<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;','&':'&amp;'}[c]));
 const w=project.asic.dieWidth*1000,h=project.asic.dieHeight*1000;
 const scale=Math.min(538/w,452/h),X=x=>320+x*scale,Y=y=>259-y*scale;
 const palette=['#087e7b','#cf6428','#4d5fb4','#a73864','#46844d','#6d458b','#835c37'];
 const all=[...new Set(plan.shapes.map(s=>s.net))],color=net=>palette[all.indexOf(net)%palette.length];
 const vec=(x1,y1,x2,y2)=>`x="${X(x1)}" y="${Y(y2)}" width="${(x2-x1)*scale}" height="${(y2-y1)*scale}"`;
 const title=t=>'<title>'+esc(t)+'</title>';
 const out=[`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 518" role="img" aria-label="独立供电轨道，隔断与探针" font-family="Segoe UI,Microsoft YaHei,sans-serif">
 <rect ${vec(-w/2,-h/2,w/2,h/2)} rx="7" stroke="#9ab2bc" fill="#eef5f7"/>
 <text x="320" y="20" text-anchor="middle" fill="#456275" font-size="12">独立金属试验 · 单位 µm</text>`];
 for(const r of project.asic.pads){
  if(![r.x,r.y].every(Number.isFinite))continue;
  const x=X(r.x*1000),y=Y(r.y*1000),v=r.side==='W'||r.side==='E';
  out.push(`<rect x="${x-(v?16:6)}" y="${y-(v?6:16)}" width="${v?32:12}" height="${v?12:32}" rx="2" fill="#d5e3e7">${title(r.pad)}</rect>`);
 }
 const attrs=net=>interactive?` data-a="ioTrace" data-tracknet="${esc(net)}" style="cursor:pointer"`:'';
 for(const r of plan.shapes){
  const c=color(r.net),opacity=focus&&focus!==r.net?0.14:1;
  const html=r.kind==='VIA'?`<circle cx="${X((r.x1+r.x2)/2)}" cy="${Y((r.y1+r.y2)/2)}" r="4.3" stroke="${c}" stroke-width="2.4" fill="white"`:`<rect ${vec(r.x1,r.y1,r.x2,r.y2)} fill="${c}" stroke="${c}" stroke-width="${r.layer==='M6'?3:1.55}"`;
  out.push(html+` opacity="${opacity}"${attrs(r.net)}>${title(r.net+' · '+r.id+' · '+r.layer)}</${r.kind==='VIA'?'circle':'rect'}>`);
 }
 for(const [i,t] of plan.breaks.entries()){
  const [a,b,c,d]=t.box,x=X((a+c)/2),y=Y((b+d)/2);
  out.push(`<g>${title(t.from+' / '+t.to+' · '+t.gap+' µm · '+t.before)}<circle cx="${x}" cy="${y}" r="8" fill="#fff" stroke="#9e3b2e" stroke-width="2"/><text x="${x}" y="${y+4}" text-anchor="middle" font-size="11" font-weight="700" fill="#9e3b2e">${i+1}</text></g>`);
 }
 const labels=focus?[focus]:all.slice(0,6),count=labels.length;
 if(Math.min(w,h)*scale>250){
  out.push(`<text x="320" y="${233-count*13}" text-anchor="middle" font-size="14" fill="#436375">${all.length} 条供电与回流网 · ${plan.breaks.length} 处隔断</text>`);
  for(const [i,net] of labels.entries()){
   const y=261+(i-(count-1)/2)*28;
   const taps=plan.probes.filter(r=>r.role==='tap'&&r.net===net).length;
   out.push(`<g${attrs(net)}>${title(net)}<rect x="227" y="${y-11}" width="20" height="5" rx="2" fill="${color(net)}"/><text x="257" y="${y-4}" font-size="15" font-weight="700" fill="${color(net)}">${esc(net.length>11?net.slice(0,10)+'…':net)}</text><text x="410" y="${y-4}" text-anchor="end" font-size="13" fill="#456275">${taps} 探针</text></g>`);
  }
  out.push(`<text x="320" y="${286+count*13}" text-anchor="middle" font-size="12" fill="#546e78">${count<all.length&&!focus?'另有 '+(all.length-count)+' 条网，见分区表':interactive?'选择网络可单独查看':'仅示意测试轨道，图形线宽已放大'}</text>`);
 }
 return out.join('')+'</svg>';
}

function ppIoCSV(rows,fields){
 const safe=v=>{
  const t=String(v??''),s=typeof v==='string'&&/^\s*[=+\-@]/.test(t)?"'"+t:t;
  return /[",\r\n]/.test(s)?'"'+s.replaceAll('"','""')+'"':s;
 };
 return [fields.join(','),...rows.map(row=>fields.map(k=>safe(row[k])).join(','))].join('\r\n')+'\r\n';
}

export function verifyMetalPair(v,placement,text){
 const ring=compareNativeRing(v.after.project,v.input.masters,placement,v.input.kit);
 const mismatch=(message,code='PAIR')=>({ok:false,issues:[{code:'METAL_'+code,level:'error',message}],placement:!!ring.ok});
 if(!ring.ok)return mismatch('实例回读与本版不一致，不能归入同版金属记录。'+(ring.issues[0]?.message||''));
 if(!v.metal?.ok)return mismatch('请先生成有效的供电分区与金属测试方案。');
 try{
  const {lib,cell,shapes}=readMetalTSV(text);
  if(lib!==ring.lib||cell!==ring.cell)return mismatch('实例与金属回读来自不同的测试库或单元。');
  const result=inspectSupplyMetal(v.metal,shapes);
  return {...result,lib,cell,placement:true,instances:ring.rows.length};
 }catch(e){return mismatch(e.message,'READBACK')}
}
export function electricalFiles(e){
 const files={'electrical-audit.json':JSON.stringify(e,null,2)+'\n'};
 const table=(name,rows,keys)=>{files[name+'.csv']=ppIoCSV(rows.map(r=>Object.fromEntries(Object.entries(r).map(([k,v])=>[k,Array.isArray(v)?v.join('|'):v]))),keys.split(' '))};
 if(e.selection)table('pad-choice',e.selection.rows,'port mode corner beforePin pin beforeCell cell beforeStatus status locked beforeDistance distance beforeLowSlackMv lowSlackMv beforeHighSlackMv highSlackMv beforeSinkSlackUa sinkSlackUa beforeSourceSlackUa sourceSlackUa beforeCapSlackFf capSlackFf beforeCodes codes');
 if(e.levels)table('interface-margins',e.levels.rows,'port pin pad cell mode corner process temperatureC standard nominalMv supplyMv driveUa status lowSlackMv highSlackMv sinkSlackUa sourceSlackUa capSlackFf lowUpperMv highUpperMv capUpperFf lowMv highMv reserveMv noiseLowMv noiseHighMv volMaxMv vohMinMv vilMaxMv vihMinMv iolUa iohUa iilUa iihUa inputFf traceFf loadFf maxLoadFf primary peer codes');
 if(e.rails){
  table('rail-budget',e.rails.rows.map(r=>({...r,...Object.fromEntries([...'WSEN'].flatMap(s=>[[s+'Count',r.sideCounts?.[s]],[s+'Deficit',r.sideDeficits?.[s]]]))})),
   'net kind voltage status assigned usable required missing requiredFloor missingFloor currentPins minPins pins sides requestedSides missingSides WCount SCount ECount NCount WDeficit SDeficit EDeficit NDeficit peakMa peakFloorMa worstModes policyLoadMa budgetMa budgetFloorMa padMa bondMa packageMa policyLimitMa limitMa limitCeilingMa bottlenecks capacityMa headroomMa uncertain source');
  table('rail-modes',e.rails.rows.flatMap(r=>r.modes.map(m=>({net:r.net,...m}))),'net name complete loadMa knownMa');
 }
 if(e.esd)table('esd-loops',e.esd.rows,'port pin pad status positive negative clamp supply ground signalNode supplyNode groundNode positivePath negativePath');
 return files;
}
export function ioArtifacts(workspace,readback,metalText,savedText,streamText){
 const v=evaluateIO(workspace),{input,before,after,library,native}=v;
 const readMetal=metalText===undefined?null:verifyMetalPair(v,readback,metalText);
 const check=readback===undefined?null:compareNativeRing(after.project,input.masters,readback,input.kit);
 if(savedText!==undefined&&readback===undefined||streamText!==undefined&&savedText===undefined)throw Error('复开需同版放置回读，流文件需同时提供独立复开记录。');
 const saved=savedText===undefined?null:compareSavedRing(native.rows,check,savedText,streamText);
 const cleared=check?.ok!==false&&readMetal?.ok!==false&&saved?.ok!==false;
 const ready=v.ready&&cleared,nativeReady=v.nativeReady&&cleared;
 const backend=nativeReady?ioBackend(after.project,input.masters,input.kit):{issues:[],files:{}};
 const json=v=>JSON.stringify(v,null,2)+'\n';
 const compact=({project,...r})=>r;
 const report={tool:'PinPlan 2.7.0',name:input.project.name,units:'µm',ready,nativeReady,
  before:compact(before),after:compact(after),library,native:{rows:native.rows,issues:native.issues},backend:{files:Object.keys(backend.files),issues:backend.issues},readback:check,
  limits:['距离按模块中心至 PAD 中心的曼哈顿距离估算，隔离和回流按直线距离预检。','未验证布线、钳位连通、ESD 电流、噪声、寄生、工艺规则及封装制造。',input.kit?'实例放置不包含任何布线。连接核对仅针对导入的证据，不能证明原生放置结果已连通。':'原生脚本只放置实例，不布线、不补角单元与填充单元。']};
 const files={'planning.json':json(input),'candidate.json':json(after.project),'plan-report.json':json(report),
  'pad-ring.svg':ioDiagram(after,input.modules,'',false,v.perimeter),'original.svg':ioDiagram(before,input.modules),
  'io-bindings.csv':ppIoCSV(after.rows.map((r,i)=>({...r,originalPin:before.rows[i].pin,originalDistance:before.rows[i].distance})),['port','module','originalPin','pin','pad','side','cell','x','y','originalDistance','distance','weight','weightedDistance','locked','changed','status','reason']),
  'io-library.csv':ppIoCSV(library.rows.map(r=>({...r,fromWidth:r.sources.width,fromDepth:r.sources.depth,nativeSides:r.nativeSides.join('|'),codes:r.codes.join('|')})),['cell','kind','direction','voltage','standards','maxDrive','width','depth','fromWidth','fromDepth','lib','master','nativeSides','instances','usable','status','codes']),
  'ports.csv':portsCSV(after.project.ports),'pins.csv':pinsCSV(after.project.pins),'noise.json':json(input.noise)};
 for(const k of ['modules','links','masters'])files[k+'.csv']=plannerCSV(k,input[k]);
 if(after.project.asic){
  const {cells,pads,leads,...dim}=after.project.asic;
  for(const k of ['cells','pads','leads'])files[k+'.csv']=asicCSV(k,after.project.asic[k]);
  files['dimensions.json']=json(dim);
 }
 if(after.project.policy)for(const k of ['rails','paths','zones'])files[k+'.csv']=policyCSV(k,after.project.policy[k]);
 if(input.pcb){
  report.pcb=after.pcb;
  Object.assign(files,pcbAuditFiles(input.pcb,before.pcb,after.pcb));
  report.limits.push('板级路径只根据输入网表、配对和明确的串联元件计算。未验证电路板铜线、装配、开关状态和元件额定值。');
 }
 if(input.binding){
  report.binding=after.binding;
  files['binding.json']=json(input.binding);
  const old=new Map(before.binding.rows.map(r=>[r.port,r]));
  files['binding-audit.csv']=ppIoCSV(after.binding.rows.map(r=>({...r,pins:JSON.stringify(r.pins),originalPin:old.get(r.port)?.pin,originalDistanceUm:old.get(r.port)?.distanceUm,source:input.binding.source})),
   ['port','originalPin','pin','pins','locked','pinOk','originalDistanceUm','distanceUm','maxDistanceUm','marginUm','status','reason','source']);
 }
 if(v.electrical){
  report.electrical=v.electrical;
  files['electrical.json']=json(input.electrical);
  Object.assign(files,electricalFiles(v.electrical));
 }
 if(v.capabilities){
  report.capabilities=v.capabilities;
  files['capabilities.json']=json(input.capabilities);
  files['capability-audit.csv']=ppIoCSV(v.capabilities.rows.map(t=>({...t,confirmed:t.confirmed.join('|'),missing:t.missing.join('|'),driveOptions:t.driveOptions.join('|')})),['cell','confirmed','missing','driveOptions','status','usable']);
 }
 if(input.kit){
  const {ok,summary,gaps}=v.perimeter;
  report.perimeter={ok,summary,gaps};
  report.connectivity=v.connectivity;
  report.placementOnly=nativeReady&&!ready;
  files['kit.json']=json(input.kit);
  files['ring-gaps.csv']=ppIoCSV(gaps,['side','start','end','length','count','residual']);
  if(native.script&&(!input.domains||v.topology?.ok)){
   files['connections-template.json']=json(ringEvidenceTemplate(after.project,native.rows,input.domains));
   files['rail-continuity.csv']=ppIoCSV(v.connectivity.rails,['net','kind',...(input.domains?['track','topology','verified']:[]),'status','closed','segments','expected','members','connected','node']);
   files['esd-paths.csv']=ppIoCSV(v.connectivity.paths,['port','clamp','supply','ground','instance','status']);
  }
  if(input.connections)files['connections.json']=json(input.connections);
 }
 if(v.refinement){
  report.refinement=v.refinement;
  files['refine.json']=json(input.refine);
  files['shifted-pads.csv']=ppIoCSV(v.refinement.changes,['side','port','pin','pad','pair','axis','from','to','shift','before','after','bondBefore','bondAfter']);
 }
 if(input.domains){
  const t=v.topology,plan=v.metal;
  files['domains.json']=json(input.domains);
  report.domains=t?{ok:t.ok,summary:t.summary,regions:t.regions.map(({pads,...r})=>r),cuts:t.cuts,issues:t.issues}:null;
  report.metal={planned:plan?.summary||null,geometry:v.geometry,observed:readMetal};
  report.limits[2]='create-ring.il 仅放置实例。create-metal-test.il 为独立单元生成测试轨道，M6 终点是几何探针。导入连接记录、计划掩膜和回读掩膜分别核对，均不能证明真实 PAD 接入或 ESD 能力。';
  if(t?.ok){
   files['rail-partitions.csv']=ppIoCSV(t.regions,['track','net','kind','loop','start','end','count','next','nextNet']);
   files['rail-breaks.csv']=ppIoCSV(t.cuts,['track','from','to','after','before','gap']);
  }
  if(plan?.ok){
   files['metal-reference.json']=json(plan);
   files['metal-plan.svg']=supplyDiagram(after.project,plan);
   if(nativeReady&&v.geometry?.ok)files['create-metal-test.il']=native.script+metalNativeScript(plan.shapes);
  }
  if(readMetal)files['metal-report.json']=json(readMetal);
 }
 if(readMetal&&!input.domains)throw Error('原生金属回读需要提供本版供电分区。');
 if(saved){
  report.saved=saved;Object.assign(files,savedRingFiles(saved));
  if(!nativeReady)delete files['native-plan.json'];
 }
 files['plan-report.json']=json(report);
 if(nativeReady)Object.assign(files,{'verify-saved.il':savedRingScript(),'pad-placement.csv':native.csv,'create-ring.il':native.script},backend.files);
 if(check)files['readback-report.json']=json(check);
 return {files,report};
}
