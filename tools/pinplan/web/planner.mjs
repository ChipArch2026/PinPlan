let iopView='after',iopTab='bindings',iopPick='',iopResult,iopSearch='';
function ioCurrent(){return {...(ioSpec||{}),project}}
function ioLoad(raw,demo=false){
 const v=evaluateIO(raw),w=v.input;
 iopView='after';iopTab='bindings';iopPick='';iopSearch='';
 commit(w.project,'已载入资料，当前显示规划预览',{ioSpec:w,ioView:true,layout:'',mode:'ports',port:w.project.ports[0]?.name||'',pin:w.project.ports[0]?.pin||'',wire:'',sample:demo,dirty:!demo,resetPower:true},true);
}
function ioRefresh(){ioRender($('#bondSpace'),true)}
function ioRender(el,reuse=false){
 if(!reuse){iopResult=evaluateIO(ioCurrent());ioAuxFocus='';ioTraceNet='';ioLayerView=iopTab==='domains'}
 const v=iopResult,{input,before,after,library,native}=v,b=before.summary,a=after.summary,view=v[iopView],src=view.project;
 const selected=view.rows.find(t=>t.port===iopPick)||view.rows.find(t=>t.changed)||view.rows[0];
 iopPick=selected?.port||'';
 const original=before.rows.find(t=>t.port===iopPick),planned=after.rows.find(t=>t.port===iopPick),change=b.distance>0&&a.measured===b.measured&&a.measured===a.total?(b.distance-a.distance)/b.distance*100:null;
 const len=n=>n==null?'—':Number(n.toFixed(2)).toLocaleString('en-US');
 const metric=(title,val,sub,cls='')=>`<div><span>${title}</span><b class="${cls}">${val}</b><small>${sub}</small></div>`;
 const title=iopView==='after'?'候选':'原方案';
 const data=src.asic||{},valid=library.rows.filter(t=>t.usable).length;
 const pill=(ok,yes,no)=>`<span class="ioState ${ok?'good':'unknown'}">${ok?yes:no}</span>`;
 const diff=change==null?'覆盖范围不同，暂不比较':(change>=0?'缩短 ':'增加 ')+Math.abs(change).toFixed(1)+'%';
 const ring=iopView==='after'?v.perimeter:null,hasTracks=!!v.metal?.ok,metalView=ring&&hasTracks&&ioLayerView;
 const menu=[['bindings','端口分配',a.total],['cells','IO 单元库',library.rows.length],['safety','供电与隔离',view.rails.length],...(v.perimeter?[['ring','角与填充',v.perimeter.summary.fillers],['nets','环与 ESD',v.connectivity?.summary.rails??'—']]:[]),...(input.domains?[['domains','供电分区',v.topology?.summary.nets??'—']]:[]),...(v.capabilities?[['evidence','能力证据',v.capabilities.rows.length]]:[]),['issues','待处理',view.summary.errors+view.summary.unknown+(v.perimeter?0:v.native.issues.length)]];
 el.innerHTML=`<div class="iop">
 <section class="panel ioHead"><div class="bar"><h2>${icon('chip',19)}IO 智能规划</h2><div class="group">
 <button class="mini" data-a="ioInput">规划输入</button>${input.kit?'<button class="mini" data-a="ioTune">优化位置</button>':''}<button class="mini tint" data-a="ioBinding">封装脚约束</button><button class="mini tint" data-a="ioPCB">PCB 联合规划</button><button class="mini" data-a="ioPackage">实板对照</button><button class="mini tint" data-a="ioElectrical">电气预检</button><button class="mini" data-a="ioSky">真实库核对</button><button class="mini" data-a="ioChip">真实芯片</button><button class="mini" data-a="ioProbeReview">GDS 复核</button><button class="mini" data-a="ioCompare">工程对照</button><button class="mini tint" data-a="ioNative">原生交接</button><button class="mini" data-a="ioRead">核对回读</button>
 <button class="mini primary" data-a="ioApply" ${v.ready&&a.changed&&!ppNativeGate.blocked()?'':'disabled'}>应用候选${a.changed?' · '+a.changed:''}</button></div></div>
 <div class="ioKpi">${metric('候选绑定',a.bound+' / '+a.total,'已选 PAD 单元 '+a.selected+' 个')}
 ${metric('内部总距离 · µm',len(a.distance),b.distance==null?'原方案没有可比较的 PAD 坐标':'原值 '+len(b.distance)+' · '+diff,change>0?'good':'')}
 ${v.perimeter?metric('角单元 / 填充单元',v.perimeter.summary.corners+' / '+v.perimeter.summary.fillers,v.perimeter.gaps.length+' 段间隙 · 剩余 '+len(v.perimeter.summary.residual)+' µm'):metric('调整端口',a.changed+' 个',input.modules.length+' 个模块 · '+valid+' 种可选单元')}
 ${metric('候选预检',a.errors+' 冲突 · '+a.unknown+' 待核',ppNativeGate.blocked()?'回读冲突 · 实施已暂停':v.nativeReady?(v.ready?'可导出原生放置脚本':'仅供独立单元试验'):v.ready?'原生映射待核':'查看下方待处理项',a.errors?'error':a.unknown?'unknown':'good')}</div></section>
 <div class="ioGrid"><section class="panel ioMap"><div class="bar"><h2>${metalView?'供电轨道':'PAD 环预览'}</h2><div class="ioToggle">${[['before','原方案'],['after','候选'],...(hasTracks?[['metal','供电轨道']]:[])].map(([k,t])=>`<button class="mini" data-a="ioSwitch" data-view="${k}" aria-pressed="${metalView?k==='metal':iopView===k}">${t}</button>`).join('')}</div></div>
 <div class="ioImage">${metalView?supplyDiagram(src,v.metal,ioTraceNet,true):ioDiagram(view,input.modules,iopPick,true,ring,ioAuxFocus)}</div>
 ${metalView?`<div class="ioLegend ioNetLegend"><span>空心圆为探针过孔</span><span>编号为计划隔断</span><span>线宽已放大</span></div><div class="ioCaption">${ioTraceNet?esc(ioTraceNet)+' · 再次点击取消高亮':'M5 轨道 · M6 探针 · VIA5 切口'}，仅用于独立几何测试</div>`:`<div class="ioLegend">${[['数字','#087d71'],['时钟','#cb6c1a'],['模拟','#7552bb'],['电源','#bc4949'],['地','#445a76'],...(ring?[['角单元','#345366'],['填充','#9dbdc9']]:[])].map(([t,c])=>`<span><i style="background:${c}"></i>${t}</span>`).join('')}<span>白点为锁定</span></div>
 <div class="ioCaption">${fmt(data.dieWidth)} × ${fmt(data.dieHeight)} µm　中心为原点 · 直线表示关联，距离按曼哈顿计</div>`}</section>
 <section class="panel ioInspector"><div class="bar"><h2>${title} · 绑定详情</h2>${pill(v.ready,'候选预检通过','候选需核对')}</div>
 ${!selected?'<div class="ioInfo">导入端口、封装与模块位置后可在图中选择 PAD。</div>':`<div class="ioInfo">
 <div class="ioHero"><div><small>${esc(selected.module||'模块待定')}　/　${esc(selected.cell||'单元待定')}</small><strong>${esc(iopPick)}</strong></div><button class="mini tint" data-a="ioEdit">调整约束</button></div>
 <div class="ioTrip">${[original,planned].map((r,i)=>`<div><small>${i?'候选管脚':'原管脚'}</small><b>${esc(r.pin||'—')} <em>${esc(sideName[r.side]||'')}${r.side?'侧':''}</em></b><small>${r.distance==null?'未定位':len(r.distance)+' µm'}</small></div>`).join('<span>→</span>')}</div>
 <div class="ioReason">${esc(planned.reason)}。${planned.locked?'当前绑定受保护。':''}${planned.distance==null?'':'权重 '+planned.weight+'，加权距离 '+len(planned.weightedDistance)+' µm。'}</div></div>`}
 ${ring?ioRingStrip(v):''}${ring&&v.refinement?`<div class="ioShiftNotice">${v.refinement.isolationRetry?esc('首次试排的最小隔离为 '+len(v.refinement.isolationRetry.observed)+' µm，要求 '+len(v.refinement.isolationRetry.minimum)+' µm。已限制接近方向，从初排重算一次。'):''}${v.refinement.accepted?esc((v.refinement.options.objective==='fillers'?'填充优先':v.refinement.options.objective==='tradeoff'?'折中':'距离优先')+' · '+v.refinement.changes.length+' 个 PAD 移动，减少 '+len(v.refinement.before.distance-v.refinement.after.distance)+' µm。'):esc(v.refinement.reason)}</div>`:''}
 <div class="ioInfo ioChecks"><h3>${title}检查</h3>
 ${[['单元库核对',valid+' / '+library.rows.length+' 可用'],['供电与地',view.rails.map(t=>esc(t.net)+' '+t.assigned+'/'+(t.required??'?')).join('　')||'待核'],['键合投影',view.bonding?view.bonding.complete+' 条完整 · '+view.bonding.crossings+' 处交叉':'缺少几何资料'],['原生放置',v.nativeReady?native.rows.length+' 个实例可导出':'候选暂不可导出']].map(([k,t])=>`<div><span>${k}</span><b>${t}</b></div>`).join('')}
 <p>${esc(view.issues[0]?.message||(hasTracks?'分区轨道只接测试探针。ESD、主单元端子和工艺规则需独立验证。':ring?'仅核对导入的连接记录。生成的布局只含实例，金属布线及 ESD 能力需另行验证。':'隔离与回流仅按距离预检，ESD 连接和噪声仍需提取与仿真。'))}</p></div></section></div>
 <section class="panel ioList"><div class="bar"><div class="ioTabs">${menu.map(([k,t,n])=>`<button class="plain" data-a="ioTab" data-key="${k}" aria-pressed="${k===iopTab}">${t} ${n}</button>`).join('')}</div>
 <input id="ioSearch" type="search" placeholder="搜索端口、模块或单元" aria-label="筛选规划明细" value="${esc(iopSearch)}"></div><div id="ioDetails"></div></section></div>`;
 $('#ioSearch').oninput=e=>{iopSearch=e.target.value;ioDetails()};ioDetails();
}
function ioDetails(){
 const v=iopResult,view=v[iopView],query=iopSearch.toLowerCase(),host=$('#ioDetails');
 const table=(headers,rows)=>`<div class="ioScroll"><table><thead><tr>${headers.map(h=>'<th>'+esc(h)+'</th>').join('')}</tr></thead><tbody>${rows.filter(r=>r.values.join(' ').toLowerCase().includes(query)).map(({values,index})=>`<tr ${index==null?'':`data-a="ioPick" data-iop="${index}" tabindex="0" class="${view.rows[index].port===iopPick?'selected':''}"`}>${values.map(x=>'<td>'+esc(x??'—')+'</td>').join('')}</tr>`).join('')||`<tr><td colspan="${headers.length}">无对应记录</td></tr>`}</tbody></table></div>`;
 const group=(title,cols,rows)=>'<h3>'+title+'</h3>'+table(cols,rows.map(values=>({values})));
 if(iopTab==='domains'&&v.input.domains)return ioDomainDetails(v,host,group);
 if(['ring','nets','evidence'].includes(iopTab)&&ioRingDetails(v,host,group))return;
 if(iopTab==='cells')host.innerHTML=`<div class="ioMessage">${esc(v.library.notes.join(' '))}</div>`+table(['单元','用途','方向','电压 V','标准','驱动 mA','宽 × 深 µm','外框证据','原生映射','选型'],v.library.rows.map(r=>({values:[r.cell,r.kind,r.direction,r.voltage,r.standards,r.maxDrive,fmt(r.width,3)+' × '+fmt(r.depth,3),[...new Set(r.evidence.map(e=>e.source))].join(' / '),r.lib?r.lib+'/'+r.master+' '+r.nativeSides.join(''):'—',r.usable?'可用':'待核']})));
 else if(iopTab==='safety')host.innerHTML=group('电源地分布',['网络','已配','需求','已有边','要求边','缺少边','管脚'],view.rails.map(r=>[r.net,r.assigned,r.required,r.sides,r.requestedSides,r.missingSides||'—',r.pins.join(' · ')]))+group('敏感模拟与高速隔离',['高速或时钟','最近模拟端口','中心距离 µm','下限 µm'],view.isolation.map(r=>[r.fast,r.analog,fmt(r.distance,3),v.input.noise.isolation]))+group('同网回流预检',['信号','回流网','最近地端口','中心距离 µm','上限 µm'],view.returns.map(r=>[r.port,r.net,r.ground,fmt(r.distance,3),v.input.noise.returnLimit]));
 else if(iopTab==='issues')host.innerHTML=`<div class="ioMessage">${esc(view.notes.join(' ')||'原方案按现有约束检查。')}</div>`+table(['状态','规则','检查说明'],[...view.issues,...(v.perimeter?[]:v.native.issues).map(r=>({...r,level:'native'}))].map(r=>({values:[r.level==='error'?'冲突':r.level==='native'?'候选原生交接':'待核',r.code,r.message]})));
 else host.innerHTML=table(['端口','模块','原管脚','候选','PAD','单元','边','距离 µm','权重','依据'],view.rows.map((r,index)=>({index,values:[r.port,r.module,v.before.rows[index].pin||'—',v.after.rows[index].pin||'—',r.pad,r.cell,r.side,fmt(r.distance,3),r.weight,r.reason]})));
}

function ioEdit(){
 const w=iopResult.input,l=w.links.find(r=>r.port===iopPick)||{},p=project.ports.find(t=>t.name===iopPick),r=iopResult.before.rows.find(t=>t.port===iopPick);
 const lockPAD=port=>{const pin=project.pins.find(t=>t.pin===port?.pin);return !!project.asic?.pads.find(t=>t.pad===pin?.pad)?.locked};
 const drop=(k,label,items,val)=>`<label>${label}<select id="io-${k}">${options(items,val||'')}</select></label>`;
 show('调整约束 · '+p.name,`<div class="fields">
 ${drop('module','关联模块',[[ '', '待指定'],...w.modules.map(t=>t.name)],l.module)}
 <label>距离权重<input type="number" step="any" min="0" id="io-weight" value="${l.weight||1}"></label>
 ${drop('side','限定芯片边',[['','自动'],['W','西'],['S','南'],['E','东'],['N','北']],l.side)}
 ${drop('cell','指定 IO 单元',[['','自动'],...iopResult.library.rows.map(t=>t.cell)],l.cell)}
 ${drop('pin','原方案管脚',[['','未绑定'],...project.pins.map(t=>t.pin)],p.pin)}
 <label class="tick"><input id="io-lock" type="checkbox" ${p.locked?'checked':''}>锁定此管脚</label></div>
 <div class="note">改绑到已占用管脚时会交换两个端口。锁定的绑定需要先单独解锁。指定管脚后请勾选锁定，以便重新规划时保留。${r.locked?'当前端口或 PAD 已锁定。':''}</div>`,{submit:()=>{
  const vals=Object.fromEntries(['module','weight','side','cell','pin'].map(k=>[k,$('#io-'+k).value])),{pin,...link}=vals,locked=$('#io-lock').checked;
  const next=structuredClone(project),target=next.ports.find(t=>t.name===iopPick),peer=pin&&next.ports.find(t=>t.pin===pin);
  if(pin!==p.pin){
   if(r.locked||peer?.locked||lockPAD({pin}))throw Error('目标或当前管脚已锁定。请先解锁。');
   if(peer)peer.pin=p.pin;target.pin=pin;
  }
  if(locked&&!pin)throw Error('锁定前请先指定管脚。');
  target.locked=locked;
  const spec=normalizeWorkspace({...w,project:next,links:[...w.links.filter(t=>t.port!==p.name),{port:p.name,...link}]});
  evaluateIO(spec);iopView='after';commit(next,'已更新约束并重新规划',{ioView:true,ioSpec:spec,port:p.name,pin});
 }},'重新规划');
}
function ioInput(initial='input'){
 const labels={input:'完整工程 · JSON',rtl:'顶层端口 · Verilog',ports:'端口声明 · CSV',pins:'封装管脚 · CSV',dimensions:'芯片和封装尺寸 · JSON',cells:'单元电气表 · CSV',lef:'IO 外框 · LEF',oa:'OA 快照 · TSV',modules:'模块中心 · CSV',links:'端口关联 · CSV',masters:'原生主单元与朝向 · CSV',pads:'已有 PAD · CSV',leads:'内引线落点 · CSV',rails:'电源地 · CSV',paths:'钳位与回流 · CSV',zones:'数模分区 · CSV',noise:'隔离与回流限值 · JSON',kit:'角单元与填充库 · JSON',domains:'供电分区与轨道 · JSON',refine:'沿边位置优化 · JSON',connections:'电源环与 ESD 证据 · JSON',capabilities:'IO 电气能力证据 · JSON',pcb:'PCB 联合规划 · JSON',binding:'封装脚约束 · JSON',electrical:'电平、回流与 ESD · JSON'};
 const w=iopResult.input;
 const example=k=>{
  if(k==='input')return JSON.stringify(w,null,2);
  if(['ports','pins'].includes(k))return k==='ports'?portsCSV(project.ports):pinsCSV(project.pins);
  if(['cells','pads','leads'].includes(k))return asicCSV(k,project.asic?.[k]||[]);
  if(['modules','links','masters'].includes(k))return plannerCSV(k,w[k]);
  if(['rails','zones','paths'].includes(k))return policyCSV(k,project.policy?.[k]||[]);
  if(k==='dimensions'){
   const {cells,pads,leads,...dim}=project.asic||{};
   return JSON.stringify(dim,null,2);
  }
  if(['kit','domains','refine','connections','electrical','binding','pcb','capabilities','noise'].includes(k))return w[k]?JSON.stringify(w[k],null,2):'';
  return w[k]||'';
 };
 const changes={},content=k=>changes[k]??($('#ioBase').value==='current'&&k!=='input'?example(k):'');
 const failed=new Set();
 const invalidate=()=>{
  const info=$('#ioInfo');
  info.textContent=failed.size?'以下表格的文件未载入，请重新选择、编辑或撤销对应表格。'+[...failed].map(k=>labels[k]).join('、'):
   key==='pcb'?'提供 pinplan-pcb/1 文档，或在「PCB 联合规划」读取实际板图。填写 null 可移除整份规则。':
   key==='binding'?'每端口指定允许脚号列表，距离按 µm。全表模式缺项将阻止应用。明确填写 null 可移除整份规则。':
   key==='electrical'?'按工况提供电平、电源地和双向 ESD 证据。明确填写 null 会移除整项电气预检，恢复普通规划。':'试算以当前填写的全部表格为准。修改输入后请重新试算。';
 };
 let key=typeof initial==='string'&&Object.hasOwn(labels,initial)?initial:'input',loading=false;
 const update=()=>{
  invalidate();
  $('#ioText').value=content(key);
  $('#ioChips').innerHTML=Object.keys(changes).map(k=>`<button class="mini tint" data-a="ioJump" data-key="${k}">${labels[k].split(' · ')[0]}</button>`).join('')||'尚未更改表格';
  $('#ioText').placeholder=key==='input'?'选择 planning.json 或原 PinPlan 工程文件。也可切换上方表格，逐项填写。':'粘贴 '+labels[key]+'，或从本机读取文件';
 };
 const syncAuto=()=>{
  delete $('#ioAuto').dataset.edited;
  try{$('#ioAuto').checked=Object.hasOwn(changes,'input')?JSON.parse(changes.input).generateLeads===true:$('#ioBase').value==='current'&&w.generateLeads}catch{}
 };
 const edit=()=>{
  failed.delete(key);
  changes[key]=$('#ioText').value;
  if(key==='input')syncAuto();
  const old=$('#ioText').selectionStart;update();$('#ioText').setSelectionRange(old,old);
 };
 const assemble=()=>{
  if(loading)throw Error('文件仍在读取。');
  if(failed.size)throw Error('有文件读取失败。请在对应表格重选文件、编辑或撤销更改。');
  const current=$('#ioBase').value==='current';
  const parts={...changes,top:$('#ioTop').value.trim()};
  if(!current&&!Object.keys(changes).length)throw Error('空白工程需要至少一份输入。');
  if(current&&!Object.keys(changes).length&&!$('#ioAuto').dataset.edited)throw Error('请先选择文件、填写表格或更改补算选项。');
  if(!Object.hasOwn(changes,'input')||$('#ioAuto').dataset.edited)parts.generateLeads=$('#ioAuto').checked;
  const raw=readWorkspace(parts,current?w:undefined);
  return evaluateIO(raw).input;
 };
 show('规划输入',`<div class="note">导入完整工程会替换现有资料。分表按本次修改覆盖，可一次编辑多张表。全新芯片请选择「空白工程」。坐标单位 µm，原点在裸片中心，X 向右、Y 向上。</div>
 <div class="ioForm"><label>数据来源<select id="ioBase">${options([['current','当前工程'],['new','空白工程']],'current')}</select></label>
 <label>输入内容<select id="ioField">${options(Object.entries(labels),key)}</select></label>
 <label>顶层模块名<input id="ioTop" placeholder="单模块可留空"></label></div>
 <div class="ioTools"><button class="mini" data-a="ioFile">选择本地文件</button><input id="ioFile" type="file" hidden><button class="mini" data-a="ioFill">载入当前表</button><button class="mini" data-a="ioDrop">撤销本表更改</button><button class="mini" data-a="ioTemplate">下载当前表</button><button class="mini" data-a="ioEraseProof">移除连接证据</button></div>
 <textarea id="ioText" aria-label="规划输入文本" spellcheck="false"></textarea>
 <div class="ioTools" id="ioChips"></div>
 <label class="tick"><input id="ioAuto" type="checkbox">按连续编号四边封装补算缺少的内引线落点，后续须按图纸核对</label>
 <div class="note" id="ioInfo">原生映射和 LEF 仅能核对外框与朝向。电压、驱动、用途、方向和标准来自单元电气表。为空时保留待核。</div>`,{
  ioJump:b=>{$('#ioField').value=key=b.dataset.key;update()},
  ioEraseProof:()=>{failed.delete('connections');changes.connections='null';$('#ioField').value=key='connections';update();$('#ioInfo').textContent='载入后移除旧证据。可导出空白模板重新核对，不会补造连通结果。'},
  ioDrop:()=>{failed.delete(key);delete changes[key];if(key==='input')syncAuto();update()},
  ioFill:()=>{failed.delete(key);changes[key]=example(key);if(key==='input')syncAuto();update()},
  ioTemplate:()=>{const v=example(key);if(!v)throw Error('当前工程没有这类原始文件。');download(key+(['input','dimensions','noise','kit','domains','refine','connections','electrical','binding','pcb','capabilities'].includes(key)?'.json':key==='oa'?'.tsv':key==='lef'?'.lef':'.csv'),v)},
  ioFile:()=>$('#ioFile').click(),
  ioTrial:()=>{invalidate();const r=evaluateIO(assemble()).after.summary;$('#ioInfo').textContent='试算结果　绑定 '+r.bound+'/'+r.total+'，已选型 '+r.selected+'，冲突 '+r.errors+'，待核 '+r.unknown+'。'},
  submit:()=>ioLoad(assemble())
 },'载入并预览','<button data-a="ioTrial">试算</button>','large');
 $('#ioText').oninput=edit;
 $('#ioTop').oninput=invalidate;
 $('#ioField').onchange=e=>{key=e.target.value;update()};
 $('#ioBase').onchange=()=>{failed.clear();for(const k of Object.keys(changes))delete changes[k];$('#ioTop').value='';syncAuto();update()};
 $('#ioAuto').checked=w.generateLeads;$('#ioAuto').onchange=()=>{$('#ioAuto').dataset.edited='1';invalidate()};
 $('#ioFile').onchange=async e=>{
  const file=e.target.files[0],k=key,host=$('#ioText');e.target.value='';if(!file||loading)return;
  loading=true;invalidate();
  const controls=[...modal.querySelectorAll('input,select,textarea,button:not([data-a="close"])')].filter(t=>!t.disabled);
  for(const el of controls)el.disabled=true;
  try{
   if(file.size>64*1024*1024)throw Error('单文件限 64 MiB。');
   const data=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer());
   if(!modal.open||host!==$('#ioText')||k!==key)return;
   failed.delete(k);changes[k]=data;
   if(k==='input')syncAuto()
   update();
  }catch(err){
   if(modal.open&&host===$('#ioText')){
    failed.add(k);invalidate();showError(Error('文件读取失败。'+err.message));
   }
  }finally{loading=false;for(const el of controls)el.disabled=false}
 };
 update();
}

function ioRead(){
 if(iopResult.input.domains)return ioPairDialog();
 show('核对 Virtuoso 原生回读',`<p>选择由 create-ring.il 保存、复开并导出的 PINPLAN_RING TSV。将逐个核对候选的实例名、主单元、视图、朝向、中心与宽高。</p>
 <input id="ioTSV" type="file"><textarea id="ioReadText" placeholder="或粘贴 TSV 内容" aria-label="原生回读文件"></textarea><div id="ioReadResult" class="note">仅读取本地文本，不启动 EDA。</div>`,{submit:()=>{
  const v=iopResult,c=compareNativeRing(v.after.project,v.input.masters,$('#ioReadText').value,v.input.kit);
  ppNativeGate.record({first:$('#ioReadText').value});
  $('#ioReadResult').textContent=c.ok?c.lib+'/'+c.cell+' · '+c.rows.length+' 个实例逐项一致。'+(ppNativeGate.blocked()?'其他回读仍有差异，实施已暂停。':''):c.issues.slice(0,12).map(t=>t.message).join(' ');
  $('#ioReadResult').className='note '+(c.ok&&!ppNativeGate.blocked()?'good':'error');
  $('#ioReadSave').disabled=false;dialogActions.ioReadSave=()=>download('readback-report.json',JSON.stringify(c,null,2)+'\n');
 }},'逐项核对','<button id="ioReadSave" disabled data-a="ioReadSave">保存核对结果</button>','wide');
 const field=$('#ioReadText');
 field.oninput=()=>{$('#ioReadSave').disabled=true;$('#ioReadResult').textContent='输入已更新，请重新核对。'};
 $('#ioTSV').onchange=async e=>{try{const f=e.target.files[0];if(!f)return;if(f.size>8*1024*1024)throw Error('回读文件超过 8 MiB。');field.value=await f.text();if(field===$('#ioReadText'))field.oninput()}catch(err){showError(err)}};
}

function ioExport(){
 const {files,report}=ppNativeGate.output();
 const groups=[['工程与核对',['planning.json','candidate.json','plan-report.json','io-bindings.csv','io-library.csv','pad-ring.svg','original.svg']],['后端与原生放置',['pad-placement.csv','create-ring.il','verify-saved.il','pad-ring.def','io-constraints.tcl']]];
 if(report.perimeter||report.capabilities)groups.splice(1,0,['角单元、填充与连接证据',['kit.json','ring-gaps.csv','capabilities.json','capability-audit.csv','connections.json','connections-template.json','rail-continuity.csv','esd-paths.csv']]);
 if(report.pcb)groups.splice(1,0,['PCB 联合规划',Object.keys(files).filter(k=>k.startsWith('pcb'))]);
 if(report.binding)groups.splice(1,0,['封装脚约束',['binding.json','binding-audit.csv']]);
 if(report.electrical)groups.splice(1,0,['电气预检',['electrical.json','electrical-audit.json','pad-choice.csv','interface-margins.csv','rail-budget.csv','rail-modes.csv','esd-loops.csv']]);
 if(report.refinement)groups.splice(1,0,['沿边位置优化',['refine.json','shifted-pads.csv']]);
 if(report.domains)groups.splice(1,0,['供电分区与独立几何',['domains.json','rail-partitions.csv','rail-breaks.csv','metal-plan.svg','metal-reference.json','create-metal-test.il']]);
 if(report.saved)groups.splice(1,0,['原生回读与差异',['readback-report.json','saved-audit.json','saved-instances.csv','native-plan.json']]);
 const selected=groups.flatMap(t=>t[1]);groups.push(['可编辑输入与候选表格',Object.keys(files).filter(f=>!selected.includes(f))]);
 const reasons=[...(report.metal?.observed?.issues||[]),...(report.saved?.issues||[]),...(report.readback?.issues||[]),...(report.pcb?.issues||[]),...(report.binding?.issues||[]),...(report.electrical?.issues||[]),...(report.connectivity?.issues||[]),...report.native.issues,...report.backend.issues].map(i=>i.message);
 show('导出 IO 规划',`<div class="note">planning.json 保存原工程、模块、库证据和约束，可重新演算。candidate.json 仅含候选，可用常规工作台继续编辑。${report.placementOnly?'连接待核，仅供独立单元试验。':report.ready?'':'存在冲突或待核，候选仅用于检查。'}</div>
 ${groups.map(([group,names])=>`<h3>${group}</h3><div class="ioDownloads">${names.filter(k=>files[k]).map(k=>`<button data-a="ioSave" data-file="${k}">${icon('export',15)}${k}</button>`).join('')||'候选未满足原生放置条件。'}</div>`).join('')}
 <div class="note">${esc(reasons.slice(0,3).join(' '))} DEF 以裸片左下角为原点，Tcl 与 SKILL 使用裸片中心。SKILL 仅在独立测试库新建布局，执行前请复核主单元。${report.domains?'create-metal-test.il 单独执行，在新单元中同时生成实例与测试轨道，不能接在已放置的单元上。':'未布线。'}未完成 DRC、LVS 或电气签核。</div>`,{ioSave:b=>download(b.dataset.file,files[b.dataset.file])},'','','wide');
}
function ioHelp(){
 show('从端口到 PAD 环',`<h3>1　整理输入</h3><p>在「规划输入」导入 planning.json，或用空白工程逐项载入顶层端口、封装管脚、芯片尺寸、单元电气表、内引线和模块坐标。用「端口关联」指定每个端口的模块、权重及可选边与单元。原生主单元表给出四边朝向。</p>
 <h3>2　比较与调整</h3><p>选择图中的 PAD 或下方端口，切换原方案与候选。点击「调整约束」改绑、锁定、指定单元或权重。差分成对分配。填满边带后可用「优化位置」比较保留现有绑定的三种沿边移动方案。修改布局后需重新提取连接。已带 OA 绑定或逐线几何的工程保持原状。使用独立规划工程试排。</p>
 <h3>3　补齐 PAD 环并核对证据</h3><p>用「规划输入」导入角单元与填充库、能力证据及电源环与 ESD 证据。几何闭合与金属连接分别检查。点击图中的角或填充单元可查实例位置。改绑或改变排布后，移除旧连接证据并从导出窗口下载新的空白模板。合成示例仅用于演练。</p>
 <h3>4　供电分区与回读</h3><p>在供电分区表按西、南、东、北的顺序指定各网起始实例。新分区入口留出隔断。点击「供电轨道」查看示意，独立生成测试单元后，在「核对回读」导入同一单元的实例和金属 TSV。测试探针不代表主单元电源脚。</p>
 <h3>5　复核与交接</h3><p>在「供电与隔离」检查电源地数量和分布、敏感端与高速端距离和到同网地的距离。补齐待核项再应用，可撤销。先导出 planning.json 保留基线与原始库证据。浏览器不自动保存。</p>
 <div class="note">规划目标为缩短内部加权曼哈顿总距离。图中模块只表示中心位置。未检查宏尺寸和内部布线拥塞，预检不能替代 ESD、工艺、键合与噪声验证。</div>`,{},'','','wide');
}
const iopActions={
 ioNative:()=>ioNativeReview(),ioPCB:()=>ioPCB(),ioBinding:()=>ioBindingReview(),ioPackage:()=>ioPackageReview(),
 ioPlan:()=>{physical=true;oaMode=powerMode=false;bondTab='planner';iopView='after';iopPick='';iopSearch='';iopTab='bindings';render(true)},
 ...ioRingActions,...ioDomainActions,ioElectrical,ioTune,ioProbeReview,ioChip:()=>ioChipReview(),ioInput,ioEdit,ioRead,ioExport,ioCompare:()=>ioCompare(ppCaravel),
 ioPick:b=>{ioAuxFocus='';iopPick=iopResult[iopView].rows[+b.dataset.iop].port;const old=$('.ioScroll')?.scrollTop||0;ioRefresh();if($('.ioScroll'))$('.ioScroll').scrollTop=old},
 ioSwitch:b=>{const on=b.dataset.view==='metal';ioLayerView=on;ioTraceNet='';iopView=on?'after':b.dataset.view;if(on)iopTab='domains';else if(iopTab==='domains')iopTab='bindings';iopSearch='';ioRefresh()},
 ioTab:b=>{iopTab=b.dataset.key;ioLayerView=iopTab==='domains';ioTraceNet='';if(['ring','nets','domains'].includes(iopTab))iopView='after';iopSearch='';ioRefresh()},
 ioApply:()=>{
  const v=iopResult;
  if(ppNativeGate.blocked())throw Error('请先处理与当前候选不符的原生读回。');
  if(!v.ready||!v.after.summary.changed)return;
  show('应用候选方案',`<p>更新 ${v.after.summary.changed} 个端口相关的绑定、单元或 PAD 位置。原方案可用撤销恢复。不会写入外部工程。</p><div class="note">建议先导出 planning.json 保存原方案与规划条件。</div>`,{submit:()=>{
   const p=v.after.project;
   commit(p,'已应用 PAD 环候选，可撤销',{ioView:true,ioSpec:{...v.input,project:p},port:iopPick,pin:p.ports.find(t=>t.name===iopPick)?.pin||''});
  }},'确认应用');
 }
};
function ioCompare(data){
 const c=compareIOSites(data),fmt=n=>n.toLocaleString('en-US',{minimumFractionDigits:3,maximumFractionDigits:3});
 show('工程对照 · '+c.name,`<div class="ioTools"><button class="mini ${data===ppCaravel?'tint':''}" data-a="ioCaravel">Caravel · PAD 与球位</button><button class="mini ${data===ppTT02?'tint':''}" data-a="ioTT">Tiny Tapeout 2 · 用户区</button><button class="mini" data-a="ioGapCase">Caravel · 填充对照</button><button class="mini" data-a="ioChip">Caravel · 金属与配置</button></div><div class="note">${data===ppCaravel?'公开案例 · efabless Caravel 27cbe49 · 固定 PAD 与球位，目标为用户区接口。用户区为空模板。锁定与分组为对照假设。通用配置模板与复位意图存在差异，建议保留实际绑定。':data===ppTT02?'公开案例 · Tiny Tapeout 2 用户区。仅比较 75 个有目标端点的接口，另有 562 个信号无内部目标。按默认参考平台的用户供电分区保守限定为 36 个排列。优化选择总线峰值不降低全体峰值，交换位序须联改 RTL 和外部接口，建议保留原方案。':'自定义数据 · 按所给锁定与分组假设测算。'}${esc(c.limits)}</div>
 <div class="ioKpi"><div><span>端口 / 目标点</span><b>${c.total} / ${c.targets}</b></div><div><span>原方案 µm</span><b>${fmt(c.original)}</b></div><div><span>受限重排 µm</span><b>${fmt(c.candidate)}</b></div><div><span>改绑 / 锁定</span><b>${c.changed} / ${c.locked}</b></div></div>
 <p>可交换组最长估算距离　${fmt(c.movablePeakBefore)} → ${fmt(c.movablePeakAfter)} µm</p>
 <div class="ioScroll"><table><thead><tr><th>端口</th><th>分组</th><th>原位置</th><th>候选</th><th>目标数</th><th>原距离 µm</th><th>新距离 µm</th></tr></thead><tbody>
 ${[...c.rows].sort((a,b)=>Number(b.changed)-Number(a.changed)).map(r=>`<tr class="${r.changed?'selected':''}"><td>${esc(r.name)}</td><td>${esc(r.group)}${r.locked?' · 锁定':''}</td><td>${esc(r.original)}</td><td>${esc(r.candidate)}</td><td>${r.targets}</td><td>${fmt(r.originalDistance)}</td><td>${fmt(r.distance)}</td></tr>`).join('')}</tbody></table></div>
 <div class="ioTools"><button class="mini" data-a="ioExtract">保存输入 JSON</button><button class="mini" data-a="ioBench">保存对照结果</button><button class="mini" data-a="ioBenchLoad">导入同格式 JSON</button><input id="ioBenchFile" type="file" hidden></div>
 <p>结果独立于当前工程，未改动工作台中的管脚或封装。坐标均按同一原点计算，单位 µm。</p>`,{ioChip:()=>ioChipReview(),ioGapCase:()=>ioGapCompare(ppCaravelGaps),ioCaravel:()=>ioCompare(ppCaravel),ioTT:()=>ioCompare(ppTT02),ioExtract:()=>download('fixed-sites.json',JSON.stringify(data,null,2)+'\n'),ioBench:()=>download('site-comparison.json',JSON.stringify(c,null,2)+'\n'),ioBenchLoad:()=>$('#ioBenchFile').click()},'','','large');
 $('#ioBenchFile').onchange=async e=>{
  try{const f=e.target.files[0];if(!f)return;if(f.size>16*1024*1024)throw Error('对照文件超过 16 MiB。');const raw=JSON.parse(await f.text());if(modal.open&&$('#ioBenchFile')===e.target)ioCompare(raw)}catch(err){showError(err)}
 };
}
