function powerReview(p){
 const a=assessProject(p),s=overview(p,a.issues),g=a.geometry?.summary;
 return `<b>${s.assigned} / ${s.ports} 已分配</b>　${s.errors} 项冲突　${s.unknowns} 项待定${g?'　投影交叉或接触 '+g.crossings+' 处':''}`;
}
function applyRules(key,rows){
 const next=normalizeProject({...project,policy:{...currentPolicy(),[key]:rows}});
 powerTab=key;
 commit(next,'已保存'+planningNames[key]+'，可撤销',{powerMode:true});
}
function editRule(key,index=-1,port=''){
 const list=currentPolicy()[key],row=list[index],add=!row;
 const defs={
  rails:[['net','网络名'],['kind','类型',[['power','电源'],['ground','地']]],['voltage','电压 V'],['minPins','最少管脚数'],['load','总电流预算 mA'],['limit','每脚降额限值 mA'],['ports','归属端口 · 用 | 分隔'],['slots','指定备用管脚 · 用 | 分隔'],['sides','必须覆盖的边 · 如 WS']],
  zones:[['side','所在边',Object.entries(sideName)],['kind','允许的信号',Object.entries(zoneKinds)],['from','起点 µm'],['to','终点 µm']],
  paths:[['port','信号端口'],['clamp','保护单元实例'],['supply','电源网名'],['ground','地网名']]
 };
 const help={
  rails:'每脚降额限值由工程方提供，请勿填入数字输出驱动电流。需求下限取预算折算、最少管脚数和要求覆盖的边数三者中的最大值。备用脚只能列入一个网络。',
  zones:'按裸片中心坐标填写。南北侧取 X，东西侧取 Y。起止均含端点，留空表示该方向不限。同一侧区间不能重叠。电源与地不受限。',
  paths:'每行记录一个信号与保护单元、电源网、地网的声明关系。多个端口可共享同域保护单元。未提供的字段会保留为待核对。'
 };
 const fields=defs[key].map(([k,label,choices])=>{
  const val=row?.[k]??(k==='port'?port:'');
  const v=Array.isArray(val)?val.join('|'):val;
  return `<label>${label}${choices?`<select id="rule-${k}">${options(choices,v)}</select>`:`<input id="rule-${k}" value="${esc(v)}" autocomplete="off" ${k==='ports'||k==='slots'?'':'maxlength="128"'}>`}</label>`;
 }).join('');
 const notes=issues.filter(i=>i.section===key&&(key==='rails'?row&&row.net===i.net:key==='zones'?index===i.zoneIndex:i.pathIndex===index||i.pathIndices?.includes(index)));
 const body=`<div class="fields">${fields}</div><div class="note">${help[key]}</div>`+
 (row&&notes.length?`<div class="note unknown">${notes.slice(0,4).map(n=>esc(n.message)).join('<br>')}</div>`:'');
 show((add?'添加':'编辑')+planningNames[key],body,{
  submit(){
   const value={};
   for(const [k] of defs[key]){
    const s=$('#rule-'+k).value.trim();
    value[k]=['ports','slots'].includes(k)?s?s.split('|'):[]:s;
   }
   const next=list.slice(),idx=add?list.length:index;
   next[idx]=value;
   const cleaned=normalizePolicy({...currentPolicy(),[key]:next});
   if(key==='rails')railIndex=idx;
   if(key==='zones')zoneIndex=idx;
   if(key==='paths')pathIndex=idx;
   applyRules(key,cleaned[key]);
  },
  remove:()=>confirmChange('删除规则','删除本行将改变当前检查范围。移除最后一条 ESD 声明会关闭对应的检查。工程端口和管脚绑定保持原样。',()=>applyRules(key,list.filter((_,i)=>i!==index)),'确认删除')
 },'保存规则',add?'':'<button data-a="remove" class="link danger">删除本行</button>','wide');
}
function ruleCSVDialog(){
 const key=powerTab,rows=currentPolicy()[key];
 let waiting=false,confirmed=null;
 const template=()=>policyCSV(key,powerExample().policy[key]);
 const preview=()=>{
  if(waiting)throw Error('资料仍在读取。');
  const parsed=parsePolicyCSV(key,$('#rulesText').value);
  const next=normalizeProject({...project,policy:{...currentPolicy(),[key]:parsed}});
  const box=$('#ruleReceipt');confirmed=parsed;
  box.innerHTML=`<b>${planningNames[key]}　${rows.length} → ${parsed.length} 条</b><br>${powerReview(next)}<br>${!parsed.length?'将清空本表并缩小检查范围。':''}应用后整表替换，其他表和绑定保留。<button data-a="usePolicy" class="primary mini">应用规则表</button>`;
  box.hidden=false;box.scrollIntoView({block:'nearest'});
 };
 show('规则表 · '+planningNames[key],`<p>使用 UTF-8 的 CSV 或制表符文本。点击「检查预览」后再应用。${key==='rails'?'电流单位为 mA。端口与备用脚的列表使用 | 分隔。':key==='zones'?'坐标单位为 µm，留空表示该方向不限。':'每行对应一条 ESD 连接声明。'}</p>
 <div class="bar"><button class="link mini" data-a="template">${icon('export',15)}下载示例</button><button class="mini" data-a="browse">${icon('import',15)}选择文件</button></div>
 <input id="ruleFile" type="file" accept=".csv,.tsv,.txt" hidden>
 <textarea rows="11" aria-label="规则表内容" id="rulesText" spellcheck="false">${esc(policyCSV(key,rows))}</textarea><div id="ruleReceipt" class="note" hidden></div>`,
 {template:()=>download(key+'.csv',template()),browse:()=>$('#ruleFile').click(),submit:preview,usePolicy(){if(confirmed&&!waiting)applyRules(key,confirmed)}},'检查预览','','wide');
 const input=$('#ruleFile'),box=$('#rulesText');
 const invalidate=()=>{confirmed=null;$('#ruleReceipt').hidden=true};
 box.oninput=invalidate;
 input.onchange=async()=>{
  const f=input.files[0];if(!f||waiting)return;
  invalidate();waiting=true;box.disabled=true;input.disabled=true;
  try{
   if(f.size>16*1024*1024)throw Error('文件过大。');
   const data=new TextDecoder('utf-8',{fatal:true}).decode(await f.arrayBuffer());
   if(!box.isConnected||!modal.open)return;
   parsePolicyCSV(key,data);box.value=data;
  }catch(e){if(box.isConnected&&modal.open)showError(e)}
  finally{waiting=false;box.disabled=false;input.disabled=false;input.value=''}
 };
}
function proposalView(p,label){
 return `<div class="planView"><b>${label}</b><div>${powerSVG(p)}</div></div>`;
}
function powerProposal(){
 const plan=planSupplies(project);
 const {project:next,changes,notes}=plan;
 const after=assessProject(next);
 const summary=after.planning?.rails.rows||[];
 const rows=changes.map(c=>`<tr>${[c.net,c.port,c.pin,c.pad,c.cell,sideName[c.side]+'侧'].map(v=>planCell(v)).join('')}</tr>`).join('');
 const review=`<div class="pairViews">${proposalView(project,'当前绑定')}${proposalView(next,'候选绑定')}</div>
  ${powerTable(['网络','空闲端口','管脚','PAD','单元','所在边'],rows,'没有符合条件的新增绑定。')}
  <div class="note">${powerReview(next)}<br>${summary.map(r=>esc(r.net)+'　'+r.assigned+' / '+(r.required??'—')).join('　·　')}</div>
  ${notes.length?'<div class="note unknown">'+notes.slice(0,8).map(esc).join('<br>')+'</div>':''}
  <p>仅补入指定备用脚。保留现有端口绑定、PAD 坐标和单元。三维线弧、实际供电能力与 ESD 需另行验证。</p>`;
 show('供电候选 · 新增 '+changes.length+' 个绑定',review,{submit:()=>{
  if(!changes.length)return;
  const first=changes[0];railIndex=currentPolicy().rails.findIndex(r=>r.net===first.net);
  commit(next,'已补入 '+changes.length+' 个绑定，可撤销',{port:first.port,pin:first.pin,powerMode:true});
 }},changes.length?'应用候选':'','','wide powerPreview');
}
function suggestedZones(){
 const {suggested,rows}=inspectZones(project);
 const offered=new Set(suggested.map(z=>z.side));
 const retained=currentPolicy().zones.filter(z=>!offered.has(z.side));
 const zones=suggested.concat(retained);
 const errors=issues.filter(i=>i.code==='ZONE_KIND').length;
 const next=normalizeProject({...project,policy:{...currentPolicy(),zones}});
 const body=`<p>根据已放置的信号 PAD 建议分区。将替换 ${sideLabels([...offered])} 侧的现有规则，保留其余 ${retained.length} 段。相邻异类中心之间预留 10% 的空白，仅用于区分闭区间。</p>
  <div class="pairViews">${proposalView(project,'当前分区')}${proposalView(next,'建议分区')}</div>
  ${zoneTable(zones,false)}
  <div class="note">${rows.map(r=>sideName[r.side]+'侧　'+esc(r.note)).join('<br>')}</div>
  ${errors?`<div class="note error">现有专用区内有 ${errors} 处信号类型冲突。采用建议会修改约束，无法证明原规则已满足。</div>`:''}
  <p>本操作只更新分区规则，不会移动 PAD。请以实际隔离要求为准。</p>`;
 show('预览数模分区 · '+suggested.length+' 段建议',body,{submit:()=>{if(suggested.length)applyRules('zones',zones)}},suggested.length?'采用分区':'','','wide powerPreview');
}
function powerHelp(){
 show('电源与分区',`<h3>试用默认示例</h3><p>在供电预算中点「补齐供电」，核对三处绑定，再点「应用候选」。可撤销和重做。导出工程 JSON 保存所有修改。</p>
 <h3>计算下限</h3><p>按每个网络分别计算总电流预算除以每脚降额电流，向上取整。与最少管脚数、指定边数量取最大值。同电压不代表同一网络，必须明确填写端口和允许的备用管脚。缺资料会保留待定。</p>
 <h3>核对分区与 ESD</h3><p>色条表示明确声明的沿边区段。自动分区依据当前信号中心，更新规则前请核对隔离需求。ESD 表只检查显式声明的端口、保护单元标识和供电网关联，无法证明真实连通、钳位能力或耐压。</p>
 <div class="note">全部示例为合成数据，工程只在当前页面中保留。关闭前请导出。</div>`);
}
function powerLine(b){return Number(b.closest('tr').dataset.i)}
const powerActions={
 power:()=>{oaMode=physical=false;powerMode=true;render()},
 powerDemo:()=>changeProject(powerExample(),true),
 planTab:b=>{powerTab=b.dataset.key;renderPower()},
 railSelect:b=>{railIndex=powerLine(b);selectedPin=planning.rails.rows[railIndex].pins[0]||'';selectedPort=assignments(selectedPin)[0]?.name||'';renderPower()},
 zoneFocus:b=>{zoneIndex=powerLine(b);const z=currentPolicy().zones[zoneIndex];
  const a=project.asic?.pads.find(p=>{const t='NS'.includes(z.side)?p.x:p.y;return p.side===z.side&&Number.isFinite(t)&&t>=(z.from??-Infinity)&&t<=(z.to??Infinity)});
  selectedPin=project.pins.find(q=>q.pad===a?.pad)?.pin||'';selectedPort=assignments(selectedPin)[0]?.name||'';renderPower()},
 pathFocus:b=>{pathIndex=powerLine(b);const row=planning.paths.rows[pathIndex];selectedPin=row.pin;selectedPort=row.port;renderPower()},
 powerPin:b=>selectPowerPin(b.dataset.id),
 powerPort:b=>{const i=project.ports.findIndex(p=>p.name===b.dataset.name);if(i<0)throw Error('工程中缺少该端口。');editRow(true,i)},
 seePin:()=>{mode='pins';powerMode=physical=false;resetFilters();render(true)},
 editRail:b=>editRule('rails',powerLine(b)),editCurrent:()=>editRule('rails',railIndex),addRail:()=>editRule('rails'),
 editZone:b=>editRule('zones',powerLine(b)),addZone:()=>editRule('zones'),
 editPath:b=>editRule('paths',powerLine(b)),addPath:b=>editRule('paths',-1,b.dataset.port),
 ruleCSV:ruleCSVDialog,planPower:powerProposal,inferZones:suggestedZones,
 powerSVG:()=>download('power.svg',powerSVG(project)+'\n'),
 tableExport:()=>{if(planning&&powerTab==='rails')download('budget.csv',artifacts(project)['budget.csv']);else download(powerTab+'.csv',policyCSV(powerTab,currentPolicy()[powerTab]))},
 expandPower:()=>show('供电与分区图 · '+project.name,`<div class="enlargedBond">${powerMap(powerTab==='rails'?currentPolicy().rails[railIndex]?.net:'')}</div>${powerLegend()}`,
 {powerPin:b=>{modal.close();selectPowerPin(b.dataset.id)}},'','','large')
};
