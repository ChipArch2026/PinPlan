const rulesByGroup=[
 ['裸片与封装尺寸',[['dieWidth','裸片宽'],['dieHeight','裸片高'],['inset','PAD 中心内缩'],['packageWidth','封装宽'],['packageHeight','封装高'],['leadInset','内引线落点内缩']]],
 ['检查限值',[['minPitch','PAD 最小中心距'],['minGap','单元最小净距'],['isolation','数模最小中心距'],['maxLength','最大投影长度'],['maxAngle','最大偏角 (°)']]]
];
function geoInput(id,title,value,disabled=false){
 return `<label>${title}<input id="${id}" value="${esc(value)}" inputmode="decimal" placeholder="未提供" ${disabled?'disabled':''} autocomplete="off"></label>`;
}
function bondSetup(initial='rules'){
 const a=project.asic||normalizeAsic({});
 const tables=Object.keys(bondTables);
 const tabs=[['rules','尺寸与规则'],...Object.entries(bondTables)];
 const instructions={
   cells:'宽度沿 PAD 所在边，深度垂直该边。可粘贴 CSV 或选择文件。LEF 只读取 PAD 宏外框，电气能力需要另行填写。',
   pads:'每行一个 PAD。side 采用 N、E、S、W。按 PAD 名连接到封装表。locked 为 true 时规划器保留该位置。',
   leads:'按封装管脚号提供内引线键合点坐标。请使用封装厂的打线资料，BGA 球位坐标不代表内引线落点。'
 };
 let current=initial,busy=false;
 const markup=`<div class="tabs setupTabs">${tabs.map(([k,t])=>`<button data-a="setupTab" data-key="${k}">${t}</button>`).join('')}</div>
 <div data-pane="rules" class="paramPane">
  <div class="note">统一采用顶视图，裸片与封装中心重合于 (0, 0)，X 向右、Y 向上。长度单位为 µm，偏角从所在边的外法线算起。留空表示资料未提供。</div>
  ${rulesByGroup.map(([title,items])=>`<h3>${title}</h3><div class="fields triplet">${items.map(([id,label])=>geoInput('cfg-'+id,label,a[id])).join('')}</div>`).join('')}
  <small>内缩量仅用于生成候选，从各自外边界量到中心点。间距按中心或矩形边界的最短直线距离计算。</small>
 </div>
 ${tables.map(key=>`<div data-pane="${key}" class="paramPane"><p>${instructions[key]}</p>
  <div class="group dataset"><button class="mini" data-a="chooseData" data-key="${key}">${icon('import',15)}读取 CSV${key==='cells'?' / LEF':''}</button>
   <button class="link mini" data-a="template" data-key="${key}">${icon('export',15)}下载示例</button>
   <input type="file" id="fileData-${key}" accept=".csv,.tsv,.txt${key==='cells'?',.lef':''}" hidden>
  </div>
  <textarea rows="11" spellcheck="false" aria-label="${bondTables[key]}" id="data-${key}">${esc(asicCSV(key,a[key]))}</textarea>
  <div class="note" id="receipt-${key}" hidden></div>
  <small>应用时将整表替换，包含原锁定行。请先核对来源与单位。改动可撤销。</small></div>`).join('')}
 <div id="setupSummary" class="note" hidden></div>`;
 function setTab(key){
  current=key;
  for(const node of modal.querySelectorAll('[data-pane]'))node.hidden=node.dataset.pane!==key;
  for(const node of modal.querySelectorAll('[data-key][data-a="setupTab"]'))node.classList.toggle('active',node.dataset.key===key);
 }
 function readData(){
  if(busy)throw Error('正在读取文件，请稍后。');
  const raw={};
  try{
   for(const [,items] of rulesByGroup)for(const [id] of items)raw[id]=$('#cfg-'+id).value;
   normalizeAsic(raw);
  }catch(e){setTab('rules');throw e}
  for(const k of tables){
   try{raw[k]=parseAsicCSV(k,$('#data-'+k).value)}
   catch(e){setTab(k);throw e}
  }
  return normalizeProject({...project,asic:raw});
 }
 function preview(){
   const data=readData(),check=assessProject(data),s=overview(data,check.issues),panel=$('#setupSummary');
   const b=data.asic;
   panel.innerHTML=`<b>${b.cells.length} 个单元 · ${b.pads.length} 个 PAD · ${b.leads.length} 个落点</b>
   <p>完整投影 ${check.geometry.summary.complete} / ${check.geometry.summary.total}　冲突 ${s.errors}　待定 ${s.unknowns}</p>
   <small>${esc(check.issues.slice(0,2).map(i=>i.message).join('　'))}</small>
   <button data-a="useData" class="mini primary">应用资料</button>`;
   panel.hidden=false;panel.scrollIntoView({block:'nearest'});
 }
 show('ASIC 资料与规则',markup,{
  setupTab:b=>setTab(b.dataset.key),chooseData:b=>$('#fileData-'+b.dataset.key).click(),
  template:b=>{const k=b.dataset.key;download(k+'.csv',asicCSV(k,bondExample().asic[k]))},
  submit:preview,useData:()=>{if(!$('#setupSummary').hidden)commit(readData(),'已更新 ASIC 资料',{physical:true},true)}
 },'检查预览','','wide');
 setTab(current);
 function clearPreview(){$('#setupSummary').hidden=true;$('.msg').hidden=true}
 for(const input of modal.querySelectorAll('input,textarea'))input.addEventListener('input',()=>{
   clearPreview();
   if(input.tagName==='TEXTAREA')$('#receipt-'+input.id.slice(5)).hidden=true;
 });
 for(const key of tables)$('#fileData-'+key).onchange=async e=>{
   const input=e.target,file=input.files[0],target=$('#data-'+key);
   if(!file||busy)return;
   busy=true;target.disabled=true;clearPreview();
   const buttons=modal.querySelectorAll('[data-a="chooseData"],[data-a="submit"]');
   buttons.forEach(el=>el.disabled=true);
   try{
    if(file.size>24*1024*1024)throw Error('文件超过 24 MiB。请用 UTF-8 的精简资料。');
    const text=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer());
    if(!target.isConnected)return;
    const lef=key==='cells'&&/\.lef$/i.test(file.name);
    const result=lef?readPadLEF(text,parseAsicCSV('cells',target.value)):null;
    const rows=lef?result.cells:parseAsicCSV(key,text);
    target.value=asicCSV(key,rows);
    setTab(key);
    const receipt=$('#receipt-'+key);receipt.hidden=false;
    receipt.textContent=file.name+' · '+rows.length+' 行。'+(lef?result.notes.join(' '):'请检查内容后应用。');
   }catch(e){if(target.isConnected){setTab(key);showError(e)}}
   finally{input.value='';target.disabled=busy=false;buttons.forEach(el=>el.disabled=false)}
 };
}
function editBond(id){
 const pin=pinById.get(id);
 if(!pin)return;
 const a=project.asic,pad=bondPads.get(pin.pad),lead=bondLeads.get(id);
 const locked=!!pad?.locked;
 const messages=issues.filter(x=>x.scope==='asic'&&x.pins.includes(id));
 const linkName=pinOwner(id)||'未绑定';
 const refs=a.cells.map(c=>c.cell);
 if(pad?.cell&&!refs.includes(pad.cell))refs.unshift(pad.cell);
 const choose=(key,title,list,value,disabled=false)=>`<label>${title}<select id="${key}" ${disabled?'disabled':''}>${options(list,value)}</select></label>`;
 show('编辑端点 · '+id+' / '+linkName,
 `${messages.length?`<div class="note ${messages[0].level}">${esc(messages.slice(0,3).map(i=>i.message).join('　'))}</div>`:''}
 <h3>裸片 PAD　<small>${sourceName[pad?.source]||'未提供'} · 中心坐标 µm</small></h3>
 <div class="fields">
  <label>PAD 名<input id="padName" maxlength="128" value="${esc(pin.pad)}" ${pin.pad?'disabled':''} placeholder="请填写唯一的 PAD 名"></label>
  ${choose('padCell','IO 单元',['',...refs],pad?.cell)}
  ${geoInput('padX','X',pad?.x,locked)}${geoInput('padY','Y',pad?.y,locked)}
  ${choose('padSide','所在边',['',...Object.entries(sideName).map(([k,v])=>[k,k+' · '+v])],pad?.side,locked)}
  <label class="tick"><input id="padLocked" type="checkbox" ${locked?'checked':''}>锁定 PAD 位置</label>
 </div>
 <h3>封装内引线　<small>${sourceName[lead?.source]||'未提供'} · 落点坐标 µm</small></h3>
 <div class="fields">${geoInput('leadX','X',lead?.x)}${geoInput('leadY','Y',lead?.y)}</div>
 <div class="note">${locked?'位置已锁定。若需修改，先取消锁定并保存。':'X 向右，Y 向上。手工改动的坐标会标记为“手填”。'} 要改管脚与 PAD 的对应关系，请在管脚约束页编辑封装表。</div>`,
 {submit(){
   const padName=$('#padName').value.trim();
   if(!padName)throw Error('请填写 PAD 名。');
   if(!pin.pad&&(bondPads.has(padName)||project.pins.some(p=>p.pad===padName)))throw Error('PAD 名已使用，请在封装表中核对关联。');
   const coords=(prefix,old)=>{
    const x=$('#'+prefix+'X').value.trim(),y=$('#'+prefix+'Y').value.trim();
    const same=(v,n)=>v===''?n==null:Number(v)===n;
    return {x,y,source:old&&same(x,old.x)&&same(y,old.y)?old.source:'manual'};
   };
   const update=(rows,item,key)=>rows.some(r=>r[key]===item[key])?rows.map(r=>r[key]===item[key]?item:r):[...rows,item];
   const p={pad:padName,cell:$('#padCell').value,side:$('#padSide').value,locked:$('#padLocked').checked,...coords('pad',pad)};
   const l={pin:id,...coords('lead',lead)};
   const next={...a,pads:update(a.pads,p,'pad'),leads:lead||l.x||l.y?update(a.leads,l,'pin'):a.leads};
   const pins=project.pins.map(r=>r.pin===id?{...r,pad:padName}:r);
   commit({...project,pins,asic:next},'已更新管脚 '+id+' 的端点',{pin:id,port:assignments(id)[0]?.name||'',landingView:physical&&bondTab==='landing'},true);
 }},'保存端点');
}
function editCell(name){
 const a=project.asic,c=a.cells.find(x=>x.cell===name);
 const used=a.pads.filter(p=>p.cell===name).length;
 const keys=['kind','direction','voltage','standards','maxDrive'];
 const form=keys.map(k=>k==='kind'?`<label>类型<select id="f-kind">${options(['',...Object.entries(labels)],c?.kind||'')}</select></label>`:field(k,c?.[k]||'',false)).join('');
 show(c?'编辑 IO 单元':'添加 IO 单元',`<div class="fields">
  <label>单元名<input id="cellName" maxlength="128" value="${esc(name)}"></label>${form}
  ${geoInput('cellWidth','沿边宽度 (µm)',c?.width)}${geoInput('cellDepth','法向深度 (µm)',c?.depth)}
 </div><div class="note">${c?'该单元被 '+used+' 个 PAD 引用。改名将同步更新这些引用。':'单元名称需唯一。'} 类型、电压、方向和标准请按库资料填写。</div>`,
 {submit(){
  const cell=$('#cellName').value.trim();
  const data={cell,width:$('#cellWidth').value,depth:$('#cellDepth').value,...Object.fromEntries(keys.map(k=>[k,fieldValue(k)]))};
  const cells=c?a.cells.map(x=>x===c?data:x):[...a.cells,data];
  const pads=c?a.pads.map(p=>p.cell===name?{...p,cell}:p):a.pads;
  commit({...project,asic:{...a,cells,pads}},'已保存 IO 单元');
 },remove(){
  if(!c||used)return;
  confirmChange('删除未使用的单元',name,()=>commit({...project,asic:{...a,cells:a.cells.filter(x=>x!==c)}},'已移除单元'),'确认删除');
 }},'保存单元',c&&!used?'<button class="link danger" data-a="remove">删除单元</button>':'');
}
function planDialog(){
 const a=project.asic;
 const baseline=geometry.summary;
 const view=(p,g,i,title)=>`<div class="planView"><b>${title}</b><div>${bondingSVG(p,g,i,{interactive:true})}</div></div>`;
 const cell=(title,before,after,unit='')=>`<tr><td>${title}</td><td>${before}${unit}</td><td class="${Number(after)<Number(before)?'good':Number(after)>Number(before)?'unknown':''}">${after}${unit}</td></tr>`;
 let candidate;
 function preview(){
  const reorder=$('#reorderPads').checked,generateLeads=$('#addLeads').checked;
  candidate=null;$('.msg').hidden=true;$('#planResult').innerHTML='';
  const run=planRing(project,{reorder,generateLeads});
  const data=normalizeProject(run.project),check=assessProject(data),g=check.geometry,s=g.summary;
  const changes=data.asic.pads.filter(p=>{
    const old=bondPads.get(p.pad);
    return !old||p.x!==old.x||p.y!==old.y||p.side!==old.side||p.cell!==old.cell;
  });
  const newLeads=data.asic.leads.filter(l=>{const o=bondLeads.get(l.pin);return !o||l.x!==o.x||l.y!==o.y});
  const stats=overview(data,check.issues),base=overview(project,issues);
  const changed=JSON.stringify(data)!==JSON.stringify(project);
  const details=changes.slice(0,150).map(p=>{const old=bondPads.get(p.pad);
    const desc=row=>row?[row.side||'?', '('+fmt(row.x,3)+', '+fmt(row.y,3)+')',row.cell].join(' '):'未放置';
    return p.pad+'  '+desc(old)+'  →  '+desc(p);
  }).join('\n');
  $('#planResult').innerHTML=`<div class="pairViews">${view(project,geometry,issues,'当前方案')}${view(data,g,check.issues,'规划候选')}</div>
    <div class="compareTable"><table><thead><tr><th>核对项目</th><th>当前</th><th>候选</th></tr></thead><tbody>
    ${cell('未完成投影',baseline.total-baseline.complete,s.total-s.complete)}
    ${cell('交叉或接触',baseline.crossings,s.crossings)}
    ${cell('最长投影',fmt(baseline.longest,2),fmt(s.longest,2),' µm')}
    ${cell('最大偏角',fmt(baseline.maxAngle,2),fmt(s.maxAngle,2),'°')}
    ${cell('冲突 / 待定',base.errors+' / '+base.unknowns,stats.errors+' / '+stats.unknowns)}
    </tbody></table></div>
    <div class="note ${check.issues.length?'unknown':''}">调整 ${changes.length} 个 PAD，补充 ${newLeads.length} 个内引线落点。${esc(run.notes.filter(x=>!x.startsWith('生成或调整 ')).join('　'))}
    ${check.issues.length?'<p>'+esc(check.issues.slice(0,3).map(i=>i.message).join('　'))+'</p>':''}</div>
    ${details?`<details ${changes.length<=4?'open':''}><summary>查看改动${changes.length>150?'（前 150 项）':''}</summary><pre class="preview">${esc(details)}</pre></details>`:''}`;
  const btn=$('#modal [data-a="submit"]');btn.disabled=!changed;
  btn.textContent=changed?(check.issues.length?'保留问题并应用':'应用候选'):'没有变更';
  candidate=changed?data:null;
 }
 show('规划 PAD 环',`<div class="options">
   <label class="tick"><input id="reorderPads" type="checkbox" ${baseline.crossings?'checked':''}>重排未锁定的已有 PAD</label>
   <label class="tick"><input id="addLeads" type="checkbox">按四边等分补内引线落点</label>
  </div><small>未勾选重排时只补空位。重排按引线顺序移动 PAD，保留端口绑定。生成落点仅适用于顶视左上起、逆时针连续编号的四边封装。</small><div id="planResult"></div>`,
 {submit(){if(candidate)commit(candidate,'已应用 PAD 环候选，可撤销',{physical:true},true)}},'应用候选','','wide');
 const update=()=>{try{preview()}catch(e){showError(e);$('#modal [data-a="submit"]').disabled=true}};
 $('#reorderPads').onchange=update;$('#addLeads').onchange=update;update();
}
function bondHelp(){
 show('从芯片端口到键合图',`<h3>试一下交叉修复</h3><p>示例 Bridge_ASIC32 的 2、3 号线互相交叉。点“规划 PAD 环”，勾选重排，核对候选和锁定项再应用。Ctrl+Z 可撤销，Ctrl+Y 可重做。</p>
 <h3>建立自己的工程</h3><p>先从“管脚约束”导入顶层端口与封装表，完成端口 → 管脚 → PAD 名绑定。切到“ASIC 键合”，在“资料与规则”里填写尺寸及限值、导入 IO 单元、电气能力、裸片 PAD 与内引线坐标。所有位置都基于顶视同心坐标系，单位为 µm。</p>
 <h3>识别证据缺口</h3><p>金色矩形表示按单元宽深推算的占位框。启用焊窗时线段从计划焊窗中心出发，缺窗用问号表示。未启用时按 PAD 外框中心估算。偏角为投影与该边外法线的夹角。交叉包含接触与共线重合。缺资料会提示待定。独立的 PAD 锁保护位置，端口锁保护管脚绑定，规划时两种锁均受尊重。</p>
 <h3>交接</h3><p>导出工程 JSON 可继续编辑。SVG 与键合明细表适合交叉复核。资料来源中的“候选”表示自动排布，不能当作实测坐标。合成示例中的尺寸和阈值不适用于真实产品。</p><div class="note">这里只做二维规划，不含实际走线、线弧、工艺签核或电源完整性分析。三维线间距离与封装可制造性请交由封装工程复核。</div>`,{},'','','wide');
}
