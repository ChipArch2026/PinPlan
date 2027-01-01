const fields={name:'端口名',pin:'管脚号',pad:'芯片 PAD',bank:'Bank / 电压域',direction:'方向',kind:'类型',voltage:'电压 (V)',standard:'IO 标准',standards:'允许标准（用 | 分隔）',drive:'驱动电流 (mA)',maxDrive:'驱动上限 (mA)',slew:'转换速率',pull:'上下拉',pair:'差分组',polarity:'极性'};
const enums={direction:[['','未声明'],['input','输入 · IN'],['output','输出 · OUT'],['inout','双向 · I/O']],kind:Object.entries(labels),slew:['','SLOW','FAST'],pull:['','UP','DOWN','NONE'],polarity:['','P','N']};
function field(key,value,ports=true,disabled=false){
 let list=enums[key];
 if(key==='kind'&&ports)list=list.filter(t=>t[0]!=='reserved');
 const attr=`id="f-${key}" ${disabled?'disabled':''}`;
 return `<label>${fields[key]}${list?`<select ${attr}>${options(list,value)}</select>`:`<input ${attr} value="${esc(value)}" maxlength="${key==='standards'?512:128}" ${key==='pin'&&ports?'list="knownPins"':''} autocomplete="off">`}</label>`;
}
const fieldValue=k=>$('#f-'+k).value.trim();
function updatePort(i,values,text,reset=false){
 const ports=project.ports.slice();ports[i]={...ports[i],...values};
 commit({...project,ports},text,{port:ports[i].name,pin:ports[i].pin},reset);
}
function editRow(ports,index){
 const key=ports?'ports':'pins',arg=ports?'端口':'管脚',source=project[key],r=source[index],add=!r;
 const keys=ports?['name','pin','kind','direction','voltage','standard','drive','slew','pull','pair','polarity']:['pin','pad','kind','direction','bank','voltage','standards','maxDrive','pair','polarity'];
 const linked=!ports&&r&&assignments(r.pin);
 const locked=r&&(r.locked||linked&&linked.some(p=>p.locked)||!ports&&project.asic?.pads.some(p=>p.pad===r.pad&&p.locked));
 const notes=r?issues.filter(i=>ports?i.ports.includes(r.name):i.pins.includes(r.pin)):[];
 show((add?'添加':'编辑')+arg+(r?' · '+(r.name||r.pin):''),
  (notes.length?`<div class="note ${notes[0].level}">${notes.slice(0,4).map(n=>esc(n.message)).join('<br>')}</div>`:'')+
  `<div class="fields">${keys.map(k=>field(k,r?.[k]??(k==='kind'?'io':''),ports,locked&&['pin','name','pad'].includes(k))).join('')}
  ${ports?`<label class="tick"><input id="f-locked" type="checkbox" ${r?.locked?'checked':''}>锁定绑定</label>`:''}</div>`+
  (ports?`<datalist id="knownPins">${project.pins.map(p=>`<option value="${esc(p.pin)}">${esc([p.pad,p.bank&&'Bank '+p.bank,p.voltage&&volt(p.voltage),pinOwner(p.pin)].filter(Boolean).join(' · '))}</option>`).join('')}</datalist>`:'')+
  `<div class="note">${locked?'绑定已锁定。请先解锁并保存，再改名、改绑或删除。':ports?'管脚号可留空。数字端口需声明标准，差分两端填写同一组名并分别选 P / N。':'封装以管脚号关联端口。改号会同步更新已绑定的端口，删除会解除对应绑定。'}</div>`,
  {submit(){
   const row=Object.fromEntries(keys.map(k=>[k,fieldValue(k)]));if(ports)row.locked=$('#f-locked').checked;
   const data=source.slice();data[add?data.length:index]=row;
   const next={...project,[key]:data};
   if(!ports&&r&&row.pin.toUpperCase()!==r.pin)next.ports=project.ports.map(p=>p.pin===r.pin?{...p,pin:row.pin}:p);
   commit(next,'已保存'+arg,{mode:key,pin:row.pin.toUpperCase(),port:row.name||''},true);
  },remove(){
   if(locked||!r)return;
   const next={...project,[key]:source.filter((_,i)=>i!==index)};
   if(!ports)next.ports=project.ports.map(p=>p.pin===r.pin?{...p,pin:''}:p);
   confirmChange('删除'+arg,`将删除 ${r.name||r.pin}${linked?.length?'，同时解除 '+linked.length+' 个绑定':''}。`,()=>commit(next,'已删除'+arg,{pin:'',port:''},true),'确认删除');
  }},'保存',r&&!locked?'<button class="link danger" data-a="remove">删除'+arg+'</button>':'');
}
function confirmChange(title,text,done,action='确认'){
 show(title,'<p>'+esc(text)+'</p>',{submit:done},action);
}
function bindDialog(i){
 const p=project.ports[i];if(p.locked)return;
 const candidates=project.pins.filter(r=>r.kind!=='reserved'&&(!pinTaken(r.pin)||r.pin===p.pin));
 const test=project.ports.map((r,j)=>i===j?{...r,pin:''}:r);
 const good=new Set();
 // Check each candidate against the selected port and its partner. Also
 // retain conflicts already identified over the full physical bank.
 const pair=test.filter(x=>x===test[i]||p.pair&&p.pair===x.pair);
 const paired=project.pins.filter(x=>x.pair);
 const partners=new Map();
 for(const x of paired){if(!partners.has(x.pair))partners.set(x.pair,[]);partners.get(x.pair).push(x)}
 const fixed=pair.filter(x=>x.pin).map(x=>pinById.get(x.pin)).filter(Boolean);
 const base=fixed.flatMap(x=>partners.get(x.pair)||[x]);
 const disputed=disputedBanks({ports:test,pins:project.pins});
 const compatible=padMatcher(project);
 for(const x of candidates){
  if(pinMarks.get(x.pin)==='error'||x.kind!==p.kind||disputed.has(x.bank)||!compatible(p,x))continue;
  const pins=[...new Set([...base,...(partners.get(x.pair)||[x])])];
  if(!analyze({pins,ports:pair.map(r=>r===test[i]?{...r,pin:x.pin}:r)}).length)good.add(x.pin);
 }
 candidates.sort((a,b)=>Number(good.has(b.pin))-Number(good.has(a.pin)));
 const bind=id=>updatePort(i,{pin:id},id?'已将 '+p.name+' 绑定到 '+id:'已解除绑定',true);
 show('分配管脚 · '+p.name,`<div class="note">${esc([labels[p.kind],role(p),p.voltage&&volt(p.voltage),p.standard,p.pair,p.polarity].filter(Boolean).join('  ·  '))}　当前为 ${esc(p.pin||'未分配')}</div>
 <div class="filters"><label class="search">${icon('search')}<input type="search" id="findPin" placeholder="查找空闲管脚、PAD 或 Bank"></label><label class="tick"><input type="checkbox" id="matchOnly">仅匹配</label></div>
 <div class="choices"></div><small>只列出当前管脚及空闲非保留脚。匹配核对逻辑和已关联单元的电气声明。改绑后将重新检查全工程及键合几何。</small>`,
 {pickPin:b=>bind(b.dataset.id),clear:()=>bind('')},'',p.pin?'<button class="link danger" data-a="clear">解除绑定</button>':'<small>选择一项直接绑定</small>');
 function search(){
  const q=$('#findPin').value.trim().toLowerCase();
  const matches=candidates.filter(r=>(!$('#matchOnly').checked||good.has(r.pin))&&[r.pin,r.pad,r.bank&&'Bank '+r.bank,r.standards].join(' ').toLowerCase().includes(q));
  $('.choices').innerHTML=matches.slice(0,200).map(r=>`<button data-a="pickPin" data-id="${esc(r.pin)}"><b class="mono">${esc(r.pin)}</b><span>${esc([r.bank&&'Bank '+r.bank,r.voltage&&volt(r.voltage),labels[r.kind],r.standards].filter(Boolean).join(' · '))}</span><small class="${good.has(r.pin)?'good':'unknown'}">${r.pin===p.pin?'当前':good.has(r.pin)?'匹配':'需核对'}</small></button>`).join('')+(matches.length>200?'<p class="note">显示前 200 项，请缩小搜索范围。</p>':'')||'<p class="note">暂无候选，请核对筛选条件、端口资料与封装表。</p>';
 }
 $('#findPin').oninput=search;$('#matchOnly').onchange=search;search();$('#findPin').focus();
}
function mapBinding(i,pad){
 const p=project.ports[i],ports=project.ports.slice();
 ports[i]={...p,pin:pad.pin};
 const proposed=analyze({...project,ports});
 const affected=proposed.filter(x=>x.ports.includes(p.name)||x.pins.includes(pad.pin));
 const s=overview(project,proposed);
 show('从封装图分配',`<p>将 <b class="mono">${esc(p.name)}</b> 从 ${esc(p.pin||'未分配')} 改到 <b class="mono">${esc(pad.pin)}</b>。</p>
 <div class="note">${esc([pad.pad,labels[pad.kind],pad.bank&&'Bank '+pad.bank,pad.voltage&&volt(pad.voltage),pad.standards].filter(Boolean).join(' · '))}</div>
 ${affected.length?`<div class="note ${affected[0].level}">${esc(affected.map(x=>x.message).join('　'))}</div>`:''}
 <p>变更后全工程有 ${s.errors} 项冲突，${s.unknowns} 项待定。</p>`,
 {submit:()=>updatePort(i,{pin:pad.pin},'已修改绑定',true),
  inspect:()=>{modal.close();focusPin(pad.pin,null,true)}},affected.length?'保留问题并分配':'确认分配','<button class="link" data-a="inspect">只查看管脚</button>');
}
function batchDialog(){
 const ids=filtered().filter(i=>!project.ports[i].locked);
 if(!ids.length)return toast('筛选结果中没有可编辑的端口');
 const keys=['voltage','standard','drive','slew','pull'];
 show('批量设置电气属性',`<p>将更新筛选范围内全部 <b>${ids.length}</b> 个未锁定端口，包含其他页。留空的属性保持原值。</p><div class="preview">${esc(ids.map(i=>project.ports[i].name).join(' · '))}</div><div class="fields">${keys.map(k=>field(k,'')).join('')}</div>`,
 {submit(){
  const values=Object.fromEntries(keys.map(k=>[k,fieldValue(k)]).filter(x=>x[1]));
  if(!Object.keys(values).length)throw Error('请填写至少一个电气属性。');
  const ports=project.ports.slice();for(const i of ids)ports[i]={...ports[i],...values};
  commit({...project,ports},'已更新 '+ids.length+' 个端口');
 }},'应用到 '+ids.length+' 个端口');
}
function suggestDialog(){
 const proposal=suggest(project);
 const added=proposal.ports.filter((p,i)=>p.pin&&!project.ports[i].pin);
 const unbound=project.ports.filter(p=>!p.pin).length;
 const after=project.asic?analyze(proposal):[];
 const result=overview(proposal,after);
 const keys=new Set(added.map(p=>p.name));
 const affected=after.filter(i=>i.ports.some(port=>keys.has(port)));
 show('自动分配预览',`<p>保留已有绑定和锁定项。先配对差分端口，再按封装表顺序匹配数字 IO 和时钟。模拟、电源和地需手动核对。</p>
 <div class="note">${unbound?'可分配 '+added.length+' 个，剩余 '+(unbound-added.length)+' 个未分配。':'所有端口都已填写管脚号。如需重新分配，请先解除对应绑定。'}</div>
 ${project.asic&&added.length?`<div class="note ${affected.length?'unknown':''}">应用后全工程有 ${result.errors} 项冲突、${result.unknowns} 项待定。${esc(affected.slice(0,4).map(i=>i.message).join('　'))}</div>`:''}
 ${added.length?`<div class="preview">${esc(added.map(p=>p.name+'   →   '+p.pin).join('\n'))}</div>`:unbound?'<p>请核对未绑定端口的锁定状态、类型、电压、方向、标准与空闲管脚资料。</p>':''}`,
 {submit:()=>commit(proposal,'已分配 '+added.length+' 个端口',{port:added[0].name,pin:added[0].pin},true)},added.length?(affected.length?'保留问题并分配':'应用分配'):'');
}
function projects(){
 const choice=(a,title,desc)=>`<button class="pick" data-a="${a}">${icon('folder',20)}<div>${title}<small>${desc}</small></div>${icon('right')}</button>`;
 const rename=blank=>show(blank?'新建空白工程':'重命名工程',`<label class="field">工程名<input maxlength="128" id="newName" value="${blank?'':esc(project.name)}"></label>`,{submit(){
  const name=$('#newName').value.trim();
  if(blank)changeProject({name,pins:[],ports:[]},false,true);
  else commit({...project,name},'已重命名',{sample:false});
 }},blank?'创建':'保存');
 show('工程管理',choice('new','新建空白工程','从空表开始，逐项添加或导入')+choice('rename','重命名当前工程',esc(project.name))+choice('demoSelection','PAD 改选 · 32 脚','同电压域按对端负载仅替换四个输出单元')+choice('demoElectrical','电气演练 · 32 脚','比较接口、供电和双向 ESD 检查结果')+choice('demoDomain','示例 · Bridge_Domains32','分段供电、整圈回流与两处隔断')+choice('demoIsolation','隔离重排 · Bridge_Isolation32','守住原有隔离距离，保留其余可行移动')+choice('demoBridge','跨接示例 · VDD18 与 VDD33','同一轨道的分区隔断没有断开')+choice('demoRing','示例 · Bridge_Ring32','从空表规划，填满四边并核对合成的电源环和钳位路径')+choice('demoOpen','断路示例 · VDD18','外框没有缝隙，接点证据仍显示一处断路')+choice('demoUnverified','待核示例 · 无连接证据','仅生成独立放置测试所需资料')+choice('demoPlan','示例 · Bridge_Plan32','从模块位置、IO 单元库和端口约束规划 PAD 环')+choice('demoAnchor','示例 · Bridge_Anchor32','固定端点通过，但双端偏移后线间净距不足')+choice('demoAnchorMissing','示例 · Bridge_AnchorMissing32','B17B 封装端缺少水平公差，盖板仍可验证')+choice('demoReach','示例 · Bridge_Reach32','比较旋转盒的可达超限和凹棱柱的保守预警')+choice('demoReachMissing','示例 · Bridge_ReachMissing32','缺少结构 XY 位移上限，盖板仍可复核')+choice('demoAssembly','示例 · Bridge_Assembly32','标称合格，装配公差预留超过线对余量')+choice('demoAmMissing','示例 · Bridge_AssemblyMissing32','缺少结构 XY 定位公差，盖板与线对仍可核对')+choice('demoPrism','示例 · Bridge_Prism32','同一根线接近旋转盒与凹多边形棱柱')+choice('demoPrMissing','示例 · Bridge_PrismMissing32','棱柱缺少轮廓，仍可检查其余三处结构')+choice('demoSpace','示例 · Bridge_Space32','线间净距合格，盖板与禁入区净空不足')+choice('demoCsMissing','示例 · Bridge_SpaceMissing32','禁入区缺少 Z 下限，保留其余结构结果')+choice('demoLoop','示例 · Bridge_Loop32','二维检查合格，三维线弧超高且局部净距不足')+choice('demoLpMissing','示例 · Bridge_LoopMissing32','仅一根线缺少线弧中间点，原二维结果仍可查')+choice('demoSweep','示例 · Bridge_Sweep32','两根线原线距合格，计入横向线扫后出现风险')+choice('demoSwMissing','示例 · Bridge_SweepMissing32','仅一根线缺少线扫上限，原线距结果仍可查')+choice('demoSpacing','示例 · Bridge_Spacing32','标称净距通过，两根并行线计入位移后间距不足')+choice('demoSpMissing','示例 · Bridge_SpacingMissing32','仅一根线缺少线径，核对线对覆盖情况')+choice('demoProj','示例 · Bridge_Projection32','双端净距合格，位移导致线长和偏角可能超限')+choice('demoProjMissing','示例 · Bridge_ProjMissing32','仅一端缺少位移，查看受影响的投影组合')+choice('demoTol','示例 · Bridge_Tolerance32','标称通过，位置和直径公差使两端净距不足')+choice('demoTolMissing','示例 · Bridge_TolMissing32','仅一根线缺少裸片端位置公差')+choice('demoDual','示例 · Bridge_Dual32','同一根线的裸片窗边与封装禁区同时不足')+choice('demoDieMissing','示例 · Bridge_DieMissing32','裸片直径缺失，封装端仍可独立核对')+choice('demoRegion','示例 · Bridge_Region32','旋转轮廓、禁入区及逐线直径')+choice('demoNoSize','示例 · Bridge_NoSize32','同脚双线中仅一根缺少球径')+choice('demoLanding','示例 · Bridge_Landing32','焊球尺寸、四边净距与落点调整')+choice('demoMissing','示例 · Bridge_Missing32','缺少 4 号脚规则，检查两条待定线')+choice('demoMulti','示例 · Bridge_Multi32','逐线编号、双窗电源地与并联线交叉')+choice('demoFanout','示例 · Bridge_Fanout32','同网指定的备用管脚与一对多键合')+choice('demoWindow','示例 · Bridge_Window32','矩形焊窗、八种朝向与键合起点')+choice('demoOA','示例 · Bridge_OA32','Virtuoso 原理图、版图与封装管脚对照')+choice('demoPower','示例 · Bridge_Power32','供电缺口、备用脚分配、数模分区与 ESD 声明')+choice('demoBond','示例 · Bridge_ASIC32','IO 单元库、键合交叉与 PAD 环重排')+choice('bga','示例 · SensorHub_IO','BGA64　重复占用、未分配与差分时钟')+choice('qfn','示例 · Bridge_QFN32','四边 32 脚　查看完整映射和数字 XDC 草案')+'<p>切换后可撤销。关闭网页前请导出工程 JSON 保存修改。</p>',
 {new:()=>rename(true),rename:()=>rename(false),demoSelection:()=>ioLoad(selectionExample(),true),demoElectrical:()=>ioLoad(electricalExample(ppBuiltinOA),true),demoDomain:()=>ioLoad(domainExample(ppBuiltinOA),true),demoIsolation:()=>ioLoad(isolationExample(ppBuiltinOA),true),demoBridge:()=>ioLoad(domainExample(ppBuiltinOA,'bridged'),true),demoRing:()=>ioLoad(ringExample(ppBuiltinOA),true),demoOpen:()=>ioLoad(ringExample(ppBuiltinOA,'broken'),true),demoUnverified:()=>ioLoad(ringExample(ppBuiltinOA,'missing'),true),demoPlan:()=>ioLoad(plannerExample(ppBuiltinOA),true),demoAnchor:()=>changeProject(anchorExample(ppMultiOA,ppMultiTable),true),demoAnchorMissing:()=>changeProject(anchorExample(ppMultiOA,ppMultiTable,'missing'),true),demoReach:()=>changeProject(reachExample(ppMultiOA,ppMultiTable),true),demoReachMissing:()=>changeProject(reachExample(ppMultiOA,ppMultiTable,'missing'),true),demoAssembly:()=>changeProject(assemblyExample(ppMultiOA,ppMultiTable),true),demoAmMissing:()=>changeProject(assemblyExample(ppMultiOA,ppMultiTable,'missing'),true),demoPrism:()=>changeProject(prismExample(ppMultiOA,ppMultiTable),true),demoPrMissing:()=>changeProject(prismExample(ppMultiOA,ppMultiTable,'missing'),true),demoSpace:()=>changeProject(spaceExample(ppMultiOA,ppMultiTable),true),demoCsMissing:()=>changeProject(spaceExample(ppMultiOA,ppMultiTable,'missing'),true),demoLoop:()=>changeProject(loopExample(ppMultiOA,ppMultiTable),true),demoLpMissing:()=>changeProject(loopExample(ppMultiOA,ppMultiTable,'missing'),true),demoSweep:()=>changeProject(sweepExample(ppMultiOA,ppMultiTable),true),demoSwMissing:()=>changeProject(sweepExample(ppMultiOA,ppMultiTable,'missing'),true),demoSpacing:()=>changeProject(spacingExample(ppMultiOA,ppMultiTable),true),demoSpMissing:()=>changeProject(spacingExample(ppMultiOA,ppMultiTable,'missing'),true),demoProj:()=>changeProject(projectionExample(ppMultiOA,ppMultiTable),true),demoProjMissing:()=>changeProject(projectionExample(ppMultiOA,ppMultiTable,'missing'),true),demoTol:()=>changeProject(toleranceExample(ppMultiOA,ppMultiTable),true),demoTolMissing:()=>changeProject(toleranceExample(ppMultiOA,ppMultiTable,'missing'),true),demoDual:()=>changeProject(dualExample(ppMultiOA,ppMultiTable),true),demoDieMissing:()=>changeProject(dualExample(ppMultiOA,ppMultiTable,'missing'),true),demoRegion:()=>changeProject(regionExample(ppMultiOA,ppMultiTable),true),demoNoSize:()=>changeProject(regionExample(ppMultiOA,ppMultiTable,'missing'),true),demoLanding:()=>changeProject(landingExample(ppMultiOA,ppMultiTable),true),demoMissing:()=>changeProject(landingExample(ppMultiOA,ppMultiTable,'missing'),true),demoMulti:()=>changeProject(multiExample(ppMultiOA,ppMultiTable),true),demoFanout:()=>changeProject(multiExample(ppMultiOA,ppMultiTable,true),true),demoWindow:()=>changeProject(windowExample(ppWindowOA,ppWindowTable),true),demoOA:()=>changeProject(oaExample(ppBuiltinOA),true),demoPower:()=>changeProject(powerExample(),true),demoBond:()=>changeProject(bondExample(),true),bga:()=>changeProject(example(),true),qfn:()=>changeProject(example(1),true)});
}
