function oaHelp(){
 show('从 Virtuoso 导出顶层快照',`<p>下载只读脚本到 Virtuoso 主机。在 CIW 中加载脚本，用实际库名、单元名和一个尚不存在的绝对文件路径替换下例。</p>
 <pre class="preview">load("/path/pinplan.il")
ppOAExport("LIB" "TOP" "/path/top.tsv")
ppOAMultiWindows("LIB" "TOP" "LAYER" "PURPOSE" "/path/openings.csv")</pre>
 <p>多窗模式按主单元局部 X、再按 Y 排序编号。重叠、相接、混合形状或变体不明确时跳过整组。请核对编号后补充逐线表，明确每根线的焊窗和落点。</p>
 <p>请用工艺库确认的焊窗层及用途。单窗模式请将最后一行的函数换成 ppOAWindows，文件名换成 windows.csv。单窗模式只取主单元直接绘制的唯一矩形。缺少、多窗、非矩形、缩放或变体不明确时跳过，请核对 CIW 跳过清单。示例层仅用于自建测试。</p>
 <button data-a="skill" class="mini tint">${icon('export',15)}下载 pinplan.il</button>
 <p>脚本只读已保存的 schematic 和 layout。若视图未保存，请先选择合适的已保存版本。快照含顶层端口、实例外框及数据库已记录的端子连接，不展开层次。</p>
 <p>回到当前工程，导入 TSV，填写裸片中心在 OA 中的 X、Y 和允许的中心偏差。核对两张映射表，在“焊窗”页导入 CSV，再生成候选。应用只更新 PinPlan 工程，可撤销。</p>
 <div class="note">外框中心用于位置核对，焊窗中心用于键合投影。焊窗层定义、金属连通、DRC 与 LVS 需另行验证。工程 JSON 含快照，请按项目权限保存。</div>`,
 {skill:()=>download('pinplan.il',ppSkillText),submit:()=>oaSetup()},'导入快照','','wide');
}
function oaSetup(initial='snapshot'){
 const orig=project.oa;
 const tabs={snapshot:'OA 快照',masters:'主单元映射',bindings:'实例映射',windows:'单窗',openings:'多窗',wires:'逐线表'};
 const hints={
  snapshot:'使用只读脚本导出的 TSV。不同库或顶层会清空旧映射、原点和容差。需要保留的内容请重新导入。',
  masters:'按库名和主单元名精确匹配。ioCell 对应工程 IO 单元，padTerm 填连接外部焊点的实例端名。未指定的主单元按普通实例处理。',
  openings:'使用 ppOAMultiWindows 导出的定义。每个库名和主单元内，焊窗编号唯一。R0 下的偏移相对外框中心，尺寸与偏移均为 µm。请核对所属工艺与版本。',
  wires:'每行明确线号、PAD、焊窗、目标封装脚和 dx、dy。偏移相对该脚标称内引线落点，沿封装顶视坐标轴，单位 µm。仅确定的单窗可补一条草稿。',
  windows:'使用 ppOAWindows 导出的 CSV。dx、dy 是 R0 下从主单元外框中心到矩形焊窗中心的偏移。宽高和偏移以 µm 为单位。每个库名和主单元组合仅一行。请确认当前快照与焊窗表版本一致。',
  bindings:'instance 对应版图实例，pad 对应封装表的 PAD 名。side 是 W、S、E、N。locked 表示采用后锁定位置，留空按 true 处理。'
 };
 const originalText=k=>k==='snapshot'?(orig?oaSnapshotTSV(orig):''):oaMapCSV(k,orig?.[k]||[]);
 const fileInput=(k,v)=>`<div id="oaPane-${k}" class="oaPane" ${k===initial?'':'hidden'}>
 <p>${hints[k]}</p>
 ${k==='windows'?`<label class="winToggle"><input type="checkbox" id="winEnabled" ${orig?.windows?'checked':''}>以焊窗中心计算键合线，资料不全时暂停该线计算</label><small>关闭后将移除工程中的焊窗表，恢复外框中心估算。</small>`:''}
 ${k==='openings'?`<label class="winToggle"><input type="checkbox" id="multiEnabled" ${orig?.openings?'checked':''}>启用多窗与逐线表，替代单窗模式</label><small>关闭后应用会移除两张表；缺少线号时不会按外框中心补线。</small>`:''}
 ${k==='snapshot'?`<div class="fields triplet">${geoInput('oaX','裸片中心 X · µm',orig?.originX)}${geoInput('oaY','裸片中心 Y · µm',orig?.originY)}${geoInput('oaTol','位置容差 · µm',orig?.tolerance)}</div>`:''}
 <div class="bar"><button class="link mini" data-a="oaTemplate" data-key="${k}">${icon('export',15)}${k==='snapshot'?'只读 SKILL 脚本':'示例 CSV'}</button>
 ${k==='wires'?'<button class="link mini" data-a="seedWires">补单窗线</button>':''}
 ${k==='bindings'?'<button class="link mini" data-a="oaSuggest">按唯一连接补映射</button>':''}
 <button class="mini" data-a="oaBrowse" data-key="${k}">${icon('import',15)}选择文件</button></div>
 <input type="file" id="oaFile-${k}" accept="${k==='snapshot'?'.tsv,.txt':'.csv,.tsv,.txt'}" hidden>
 <textarea id="oaText-${k}" aria-label="${v}" rows="${k==='snapshot'?8:12}" spellcheck="false">${esc(originalText(k))}</textarea></div>`;
 let checked=null,pending=false,lastTop=orig?orig.lib+'\t'+orig.cell:'';
 const dialog=`<div class="tabs setupTabs">${Object.entries(tabs).map(([k,v])=>`<button data-a="oaPane" data-key="${k}" class="${k===initial?'active':''}">${v}</button>`).join('')}</div>
 ${Object.entries(tabs).map(([k,v])=>fileInput(k,v)).join('')}<div class="note" id="oaReceipt" hidden></div><div class="note" id="oaPreview" hidden></div>`;
 function invalidate(){checked=null;$('#oaPreview').hidden=true;$('.msg').hidden=true}
 function receipt(msg){$('#oaReceipt').textContent=msg;$('#oaReceipt').hidden=false}
 function source(){
  const o=parseOASnapshot($('#oaText-snapshot').value);
  const identity=o.lib+'\t'+o.cell;
  if(lastTop&&identity!==lastTop){
   for(const k of ['masters','bindings','windows','openings','wires'])$('#oaText-'+k).value=oaMapCSV(k,[]);
   for(const k of ['oaX','oaY','oaTol'])$('#'+k).value='';
   receipt('已切换顶层，旧映射、焊窗、逐线表和几何设置已清空。请核对后重新填写。');
  }
  lastTop=identity;return o;
 }
 function read(){
  if(pending)throw Error('资料仍在读取。');
  const o=source();
  const enabled=$('#winEnabled').checked,multi=$('#multiEnabled').checked;
  const tables=multi?{openings:parseOAMap('openings',$('#oaText-openings').value),wires:parseOAMap('wires',$('#oaText-wires').value)}:{};
  const next=attachOA(project,o,{...tables,...(enabled?{windows:parseOAMap('windows',$('#oaText-windows').value)}:{}),masters:parseOAMap('masters',$('#oaText-masters').value),bindings:parseOAMap('bindings',$('#oaText-bindings').value),
   originX:$('#oaX').value.trim(),originY:$('#oaY').value.trim(),tolerance:$('#oaTol').value.trim()});
  if(!enabled)delete next.oa.windows;
  if(!multi&&project.die)throw Error('切换焊窗模式前，请到“双端联检 → 裸片规则”移除逐线裸片规则。');
  if(!multi){delete next.oa.openings;delete next.oa.wires}
  return next;
 }
 function check(){
  invalidate();const next=read(),o=next.oa,box=$('#oaPreview');
  const result=inspectOA(next),n=result.rows.filter(x=>x.status==='consistent').length;
  const bonds=next.asic?inspectBonds(next):null;
  const messages=[...(bonds?.issues||[]).filter(i=>/^(WINDOW_|WIRE_)/.test(i.code)),...result.issues];
  checked=next;
  box.innerHTML=`<b>${esc(o.lib)} / ${esc(o.cell)}</b>　${o.instances.length} 个实例　${o.bindings.length} 个 PAD 映射<br>原理图${o.schematic?'已读':'缺失'}　版图${o.layout?'已读':'缺失'}　端口一致 ${n} / ${result.rows.length}<br>${winStatus(o,bonds)}<br>${powerReview(next)}<br>${esc(messages.slice(0,2).map(i=>i.message).join('　'))}
  <button class="primary mini" data-a="useOA">应用快照与映射</button>`;
  box.hidden=false;box.scrollIntoView({block:'nearest'});
 }
 show('Virtuoso · 快照与映射',dialog,{
  oaPane:b=>{
   if(pending)throw Error('资料仍在读取。');
   if(b.dataset.key!=='snapshot'&&!$('#oaPane-snapshot').hidden&&$('#oaText-snapshot').value.trim())source();
   for(const k of Object.keys(tabs))$('#oaPane-'+k).hidden=k!==b.dataset.key;
   for(const t of modal.querySelectorAll('[data-a="oaPane"]'))t.classList.toggle('active',t===b);
  },
  oaTemplate:b=>{const key=b.dataset.key;if(key==='snapshot')download('pinplan.il',ppSkillText);else download(key+'.csv',key==='windows'?ppWindowTable:key==='openings'?ppMultiTable:key==='wires'?oaMapCSV(key,multiExample(ppMultiOA,ppMultiTable).oa.wires):oaMapCSV(key,oaExample(ppBuiltinOA).oa[key]))},
  oaBrowse:b=>$('#oaFile-'+b.dataset.key).click(),
  seedWires(){
   invalidate();modeFor('wires');const p=read(),more=seedWires(p);
   $('#oaText-wires').value=oaMapCSV('wires',[...p.oa.wires,...more]);
   receipt('补入 '+more.length+' 条单窗主脚草稿。多窗 PAD 请逐根指定焊窗和落点。');
  },
  oaSuggest(){
   invalidate();const next=read(),more=suggestOABindings(next);
   $('#oaText-bindings').value=oaMapCSV('bindings',[...next.oa.bindings,...more]);
   receipt('补入 '+more.length+' 条映射草稿。只匹配唯一的版图顶层网、指定外端、同一 IO 单元和有明确侧别的 PAD。请检查预览。');
  },
  submit:check,useOA(){
   if(!checked||pending)return;
   const r=inspectOA(checked).rows,first=r.find(x=>x.status==='error')||r[0];
   const direct=!!(checked.oa.openings&&checked.asic);
   commit(checked,'已加载只读快照，原版图保持不变',{physical:direct,oaMode:!direct,wire:checked.oa.wires?.[0]?.wire||'',oaTab:checked.oa.windows?'windows':'compare',port:first?.port||'',pin:first?.pin||'',sample:false},true);
  },
  removeOA:()=>confirmChange('移除工程中的 OA 快照','移除本地快照、映射、焊窗表、逐线表和对照规则，恢复外框中心估算。保留现有 PAD 位置与锁定状态，可撤销。',()=>{const {oa,...rest}=project;commit(rest,'已移除快照',{oaMode:true})},'确认移除')
 },'检查预览',orig?'<button data-a="removeOA" class="link danger mini">移除快照</button>':'','wide');
 function modeFor(k){
  if(k==='windows'){$('#winEnabled').checked=true;$('#multiEnabled').checked=false}
  if(k==='openings'||k==='wires'){$('#multiEnabled').checked=true;$('#winEnabled').checked=false}
 }
 $('#winEnabled').onchange=e=>{if(e.target.checked)modeFor('windows');invalidate()};
 $('#multiEnabled').onchange=e=>{if(e.target.checked)modeFor('openings');invalidate()};
 for(const k of ['oaX','oaY','oaTol'])$('#'+k).oninput=invalidate;
 for(const k of Object.keys(tabs)){
  const input=$('#oaFile-'+k),box=$('#oaText-'+k);
  box.oninput=()=>{modeFor(k);invalidate();$('#oaReceipt').hidden=true};
  input.onchange=async()=>{
   const f=input.files[0];if(!f||pending)return;
   pending=true;invalidate();box.disabled=input.disabled=true;
   try{
    if(f.size>(k==='snapshot'?32:8)*1024*1024)throw Error('文件超过该表的大小上限。');
    const data=new TextDecoder('utf-8',{fatal:true}).decode(await f.arrayBuffer());
    if(!box.isConnected||!modal.open)return;
    const parsed=k==='snapshot'?parseOASnapshot(data):parseOAMap(k,data);
    modeFor(k);
    box.value=data;receipt('已读取 '+f.name+' · '+(k==='snapshot'?parsed.lib+'/'+parsed.cell+' · '+parsed.instances.length+' 个实例':parsed.length+' 条记录'));
    if(k==='snapshot')source();
   }catch(e){if(box.isConnected&&modal.open)showError(e)}
   finally{box.disabled=input.disabled=pending=false;input.value=''}
  };
 }
}
function oaPlanDialog(){
 const proposal=planOAPads(project),{project:next,changes,blocked,notes}=proposal;
 const after=assessProject(next),moved=changes.filter(c=>c.moved),locks=changes.filter(c=>!c.moved);
 const metric=(p,a)=>[a.rows.filter(r=>r.status==='consistent').length+' / '+a.rows.length,
  a.rows.filter(r=>r.distance!=null&&p.oa.tolerance!=null&&r.distance>p.oa.tolerance).length];
 const prev=metric(project,oaAudit),post=metric(next,after.oaAudit);
 const view=(p,g,i,label)=>`<div class="planView"><b>${label}</b><div>${g?bondingSVG(p,g,i):oaComparisonSVG(p,inspectOA(p))}</div></div>`;
 const changeRows=moved.slice(0,80).map(r=>`<tr>${[r.port,r.pin,r.pad,r.before?r.before.map(x=>fmt(x,4)).join(', '):'新增',r.after.map(x=>fmt(x,4)).join(', ')].map(v=>planCell(v)).join('')}</tr>`).join('');
 show('PAD 环候选 · 采用 OA 外框中心',`<div class="pairViews">${view(project,geometry,issues,'当前键合投影')}${view(next,after.geometry,after.issues,'候选键合投影')}</div>
 <div class="note">端口一致　${prev[0]} → ${post[0]}　　位置超差　${prev[1]} → ${post[1]}　　投影交叉或接触　${geometry?.summary.crossings??'—'} → ${after.geometry?.summary.crossings??'—'}<br>${winStatus(next.oa,after.geometry)}<br>${powerReview(next)}</div>
 ${moved.length?powerTable(['端口','脚号','PAD','原中心 µm','候选中心 µm'],changeRows,''):''}
 <p>更新 ${moved.length} 个位置${moved.length>80?'（显示前 80 行）':''}，另有 ${locks.length} 个位置仅更新锁定状态。保留原有位置锁和绑定，应用只修改当前 PinPlan 工程。请核对实际焊窗。</p>
 ${locks.length?`<details><summary>仅更新位置锁的 PAD</summary><pre class="preview">${esc(locks.map(x=>x.pad).join('、'))}</pre></details>`:''}
 ${notes.length?`<div class="note unknown">${notes.map(esc).join('<br>')}<br>${blocked.slice(0,4).map(r=>esc(r.port+' · '+r.reason)).join('<br>')}</div>`:''}
 ${after.issues.length?`<details><summary>候选仍有 ${after.issues.length} 条检查记录</summary><pre class="preview">${esc(after.issues.map(i=>i.message).join('\n'))}</pre></details>`:''}`,
 {submit:()=>{if(!changes.length)return;commit(next,'已应用本地 PAD 候选，可撤销',{oaMode:true,oaTab:next.oa.windows?'windows':'compare'},true)}},
 changes.length?(after.issues.length?'保留问题并应用':'应用到本地工程'):'','','wide powerPreview oaPreview');
}
