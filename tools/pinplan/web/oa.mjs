let oaTab=project.oa?.windows?'windows':'compare',oaQuery='',oaFilter='',oaPage=0;
const oaTitles={compare:'端口对照',windows:'焊窗',catalog:'主单元',top:'原始端口'};
const oaStateTitles={consistent:'一致',error:'冲突',unknown:'待核对'};
function resetOAView(){oaTab='compare';oaQuery=oaFilter='';oaPage=0}
function oaTag(text,color){return `<span><i class="swatch" style="background:${color}"></i>${text}</span>`}
function oaLegend(){return '<div class="keyBond oaKey">'+oaTag('OA 外框','#38ab97')+oaTag('计划中心','#e6af43')+oaTag('位置偏差','#eb6759')+oaTag('选中','#32bbd9')+'</div>'}
function renderOA(){
 const el=$('#oaSpace'),o=project.oa;
 if(!o){
  el.innerHTML=`<section class="panel startBond"><div>${icon('chip',36)}<h2>与 Virtuoso 保存的顶层核对</h2><p>用只读 SKILL 脚本导出原理图和版图快照，再导入当前工程。快照保存在工程 JSON 中，原版图不受影响。</p><div class="group"><button data-a="demoOA">打开示例</button><button data-a="oaHelp">导出脚本</button><button data-a="oaSetup" class="primary">导入快照</button></div></div></section>`;
  return;
 }
 const rows=oaAudit.rows,total=rows.length,match=rows.filter(r=>r.status==='consistent').length;
 const errors=rows.filter(r=>r.status==='error').length,unknown=total-errors-match;
 const distances=rows.map(r=>r.distance).filter(Number.isFinite);
 const digest=distances.length?fmt(Math.max(...distances),3):'—';
 const src=`<div class="oaSource"><b class="ellipsis" title="${esc(o.lib+'/'+o.cell)}">${esc(o.lib+'/'+o.cell)}</b>
 <span class="${o.schematic?'good':'unknown'}">原理图 ${o.schematic?o.terms.filter(t=>t.view==='schematic').length:'缺失'}</span>
 <span class="${o.layout?'good':'unknown'}">版图 ${o.layout?o.terms.filter(t=>t.view==='layout').length:'缺失'}</span><span>实例 ${o.instances.length}</span></div>`;
 const tabs=Object.entries(oaTitles).map(([k,v])=>`<button data-a="oaTab" data-key="${k}" class="${oaTab===k?'active':''}">${o.openings&&k==='windows'?'逐线键合':v}</button>`).join('');
 if(oaTab==='windows'&&o.openings)oaTab='compare';
 if(oaTab==='windows')return renderWindows(el,tabs,src);
 el.innerHTML=`<div class="bondLayout oaLayout">
 <section class="panel bondFront">
  <div class="bar"><h2>${icon('chip',19)}位置对照 <span class="tag">OA 只读</span></h2>
   <div class="group"><small>顶视 · µm</small>${ib('oaSVG','export','下载位置对照图')}${ib('oaZoom','expand','放大对照图')}</div></div>
  ${src}<div class="board" id="oaCanvas"></div>${oaLegend()}<div class="powerFoot" id="oaDetail"></div>
 </section>
 <section class="panel bondBack oaBack">
  <div class="bar"><div class="tabs">${tabs}</div><div class="group"><button class="mini" data-a="oaSetup">快照与映射</button><button class="primary mini" data-a="oaPlan">${icon('auto',15)}生成候选</button></div></div>
  <div class="bondMetrics">${bondMetric('端口一致',match+' / '+total,'','good')}${bondMetric('冲突',errors,'行',errors?'error':'')}${bondMetric('待核对',unknown,'行',unknown?'unknown':'')}${bondMetric('最大偏移',digest,'µm',o.tolerance!=null&&distances.some(d=>d>o.tolerance)?'error':'')}</div>
  <div class="filters"><label class="search">${icon('search')}<input type="search" id="oaQuery" placeholder="${oaTab==='compare'?'搜索端口、脚号、实例或网名':oaTab==='catalog'?'搜索库、主单元或端子':'搜索 OA 原始端口与网名'}" aria-label="搜索 OA 表" value="${esc(oaQuery)}"></label>
   ${oaTab==='compare'?`<select id="oaFilter" aria-label="筛选对照结果">${options([['','全部结果'],['error','有冲突'],['unknown','待核对'],['consistent','一致'],['position','位置偏差']],oaFilter)}</select>`:`<button data-a="oaSetup" class="mini">${oaTab==='catalog'?'编辑映射':'查看快照'}</button>`}
  </div>
  <div id="oaGrid"><table><thead></thead><tbody></tbody></table></div>
  <div class="powerBottom" id="oaPages"></div>
 </section>
 </div>`;
 $('#oaQuery').oninput=e=>{oaQuery=e.target.value;oaPage=0;oaRows()};
 if($('#oaFilter'))$('#oaFilter').onchange=e=>{oaFilter=e.target.value;oaPage=0;oaRows()};
 paintOA();oaRows(true);
}
function oaRows(focus=false){
 const o=project.oa,q=oaQuery.trim().toLowerCase(),compare=oaTab==='compare',catalog=oaTab==='catalog';
 const list=compare?oaAudit.rows:catalog?oaInventory(o):o.terms;
 const filtered=list.map((r,i)=>({r,i})).filter(({r})=>{
  if(compare&&oaFilter&&(oaFilter==='position'?!(r.distance!=null&&o.tolerance!=null&&r.distance>o.tolerance):r.status!==oaFilter))return false;
  return !q||Object.values(r).some(v=>String(v??'').toLowerCase().includes(q));
 });
 const limit=64,last=Math.max(1,Math.ceil(filtered.length/limit));
 const active=compare?filtered.findIndex(({r})=>r.port===selectedPort):-1;
 if(focus&&active>=0)oaPage=Math.floor(active/limit);
 oaPage=Math.min(last-1,Math.max(0,oaPage));
 const heads=compare?['端口','脚号','原理图','版图','实例','偏移 µm','结果']:catalog?['库','主单元','数量','已有连接端','IO 单元','外端']:['视图','原始端口','方向','网名'];
 $('#oaGrid thead').innerHTML='<tr>'+heads.map(h=>'<th>'+h+'</th>').join('')+'</tr>';
 $('#oaGrid tbody').innerHTML=filtered.slice(oaPage*limit,(oaPage+1)*limit).map(({r,i})=>{
  if(catalog)return `<tr data-a="oaMaster" data-index="${i}">${[r.lib,r.cell,r.count,r.terminals.join(' / ')||'—',r.ioCell||'待映射',r.padTerm||'—'].map((v,n)=>planCell(v,n===1?'id':'')).join('')}</tr>`;
  if(!compare)return `<tr data-a="oaTerm" data-index="${i}">${planCell(r.view==='layout'?'版图':'原理图')}${planCell(r.name,'id')}${planCell(r.direction||'—')}${planCell(r.net||'—','mono')}</tr>`;
  const sel=selectedPort===r.port,flag=r.status==='consistent'?'good':r.status;
  return `<tr data-a="oaRow" data-index="${i}" tabindex="0" aria-selected="${sel}" class="${sel?'selected':''}">
   ${planCell(r.port,'id')}${planCell(r.pin||'—','mono')}${planCell(r.schematic||'—')}${planCell(r.layout||'—')}${planCell(r.instance||'—','mono')}
   ${planCell(fmt(r.distance,3),'mono '+(r.distance!=null&&o.tolerance!=null&&r.distance>o.tolerance?'error':''))}<td><span class="pill ${flag}">${oaStateTitles[r.status]}</span></td></tr>`;
 }).join('')||`<tr><td class="empty" colspan="${heads.length}">无可显示的记录。请核对快照与筛选。</td></tr>`;
 $('#oaPages').innerHTML=`<small>${filtered.length} / ${list.length} 条　${compare?'容差 '+fmt(o.tolerance,4)+' µm':catalog?'点击主单元可查看实例':'点击行可查看原始字段'}</small><div class="group">${last>1?ib('oaPrev','left','上一页','',!oaPage)+(oaPage+1)+' / '+last+ib('oaNext','right','下一页','',oaPage+1>=last):''}<button class="link mini" data-a="oaCSV">${icon('export',15)}下载表格</button></div>`;
 const sc=$('#oaGrid'),row=$('#oaGrid tr.selected');
 if(focus||oaQuery)sc.scrollTop=focus&&row?row.offsetTop-sc.clientHeight/2:0;
}
function paintOA(){
 $('#oaCanvas').innerHTML=oaComparisonSVG(project,oaAudit,{pin:selectedPin,interactive:true});
 const r=oaAudit.rows.find(r=>r.port===selectedPort);
 const detail=$('#oaDetail');
 if(!r){detail.innerHTML='<small>点选图中脚号或表格行，查看端口和坐标。</small>';return}
 const note=[r.pad,r.instance,r.net?'外端网 '+r.net:'外端网待核对',r.distance!=null?'偏移 '+fmt(r.distance,3)+' µm':'缺位置'].filter(Boolean).join(' · ');
 detail.innerHTML=`<div class="leadID ellipsis">${esc(r.pin||'—')}</div><div class="bondInfo"><b class="ellipsis">${esc(r.port)}</b><small class="ellipsis" title="${esc(note)}">${esc(note)}</small></div><button data-a="oaDetail" class="link mini">查看详情 ${icon('right',14)}</button>`;
}
function oaChoose(row,focus){
 if(!row)return;
 selectedPin=row.pin;selectedPort=row.port;
 if(oaTab!=='compare'||(focus&&(oaQuery||oaFilter))){resetOAView();renderOA();return}
 paintOA();oaRows(focus);
}
function oaPinPick(b){
 if(modal.open)modal.close();
 oaChoose(oaAudit.rows.find(r=>r.pin===b.dataset.id),true);
}
function locateOA(issue){
 physical=powerMode=false;oaMode=true;resetOAView();
 const row=oaAudit.rows.find(r=>issue.ports.includes(r.port)||r.instance&&r.instance===issue.instance);
 selectedPin=row?.pin||'';selectedPort=row?.port||'';render(true);
 $('#oaSpace').scrollIntoView({block:'nearest'});
 if(!row)oaSetup(issue.instance?'bindings':'snapshot');
}
function oaDetail(){
 const r=oaAudit.rows.find(v=>v.port===selectedPort);if(!r)return;
 const instance=project.oa.instances.find(v=>v.name===r.instance);
 const pad=project.asic?.pads.find(v=>v.pad===r.pad);
 const items=[['封装管脚',r.pin],['PAD',r.pad],['原理图方向',r.schematic],['版图方向',r.layout],['实例名称',r.instance],['库 / 主单元',r.master],['旋转与镜像',instance?.orient],['实例外端网',r.net],['计划中心 µm',pad?fmt(pad.x,4)+'，'+fmt(pad.y,4):''],['OA 中心 µm',fmt(r.actualX,4)+'，'+fmt(r.actualY,4)],['实际减计划 µm',fmt(r.dx,4)+'，'+fmt(r.dy,4)],['中心距离 µm',fmt(r.distance,4)]];
 const win=!project.oa.openings&&geometry?.wires.find(w=>w.pin===r.pin)?.window;
 if(project.oa.openings)for(const w of (geometry?.wires||[]).filter(w=>w.pad===r.pad).slice(0,32))items.push(['线号 / 焊窗',w.wire+' / '+w.windowId],['目标脚 / 落点 µm',w.pin+' / '+winPair(w.x2,w.y2)],['计划焊窗 µm',winPair(w.x1,w.y1)]);
 if(win)items.push(['焊窗图层 / 用途',win.layer?win.layer+' / '+win.purpose:''],['计划焊窗 µm',winPair(win.x,win.y,4)],['OA 焊窗 µm',winPair(win.actualX,win.actualY,4)]);
 const probs=issues.filter(i=>i.ports.includes(r.port)||r.pin&&i.pins.includes(r.pin));
 show('顶层对照 · '+r.port,`<div class="oaValueGrid">${items.map(([k,v])=>`<div><small>${k}</small><b>${esc(v||'—')}</b></div>`).join('')}</div>
 <div class="note">${instance?'原始 OA 外框　'+esc([instance.x1,instance.y1,instance.x2,instance.y2].join('，'))+' µm':'缺少实例位置'}<br>${instance?esc(instance.links.map(l=>l.terminal+' → '+l.net).join('　·　')||'实例未记录端子连接'):''}</div>
 ${probs.slice(0,8).map(i=>`<div class="note ${i.level}">${esc(i.message)}</div>`).join('')}
 <div class="group"><button data-a="map">核对实例映射</button>${r.pin&&project.asic?'<button data-a="wire">查看键合线</button>':''}</div>`,
 {map:()=>oaSetup('bindings'),wire:()=>{modal.close();switchWorkspace(true);selectBond(r.pin,true)}},'','','wide');
}
const oaActions={
 ...windowActions,
 oa:()=>{oaMode=true;physical=powerMode=false;render()},
 demoOA:()=>changeProject(oaExample(ppBuiltinOA),true),
 oaHelp:()=>oaHelp(),oaSetup:()=>oaSetup(oaTab==='catalog'?'masters':'snapshot'),oaPlan:()=>oaPlanDialog(),
 oaTab:b=>{resetOAView();if(project.oa?.openings&&b.dataset.key==='windows')return switchWorkspace(true);oaTab=b.dataset.key;renderOA()},
 oaSVG:()=>download('oa-compare.svg',oaComparisonSVG(project,oaAudit)+'\n'),
 oaCSV:()=>{const name={windows:'window-centers.csv',compare:'oa-compare.csv',top:'oa-ports.csv',catalog:'oa-inventory.csv'}[oaTab];download(name,oaArtifacts(project,oaAudit)[name])},
 oaPrev:()=>{oaPage--;oaRows();$('#oaGrid').scrollTop=0},oaNext:()=>{oaPage++;oaRows();$('#oaGrid').scrollTop=0},
 oaPin:oaPinPick,oaRow:b=>oaChoose(oaAudit.rows[+b.dataset.index],false),oaDetail,
 oaMaster:b=>{
  const r=oaInventory(project.oa)[+b.dataset.index];
  const rows=project.oa.instances.filter(x=>x.cell===r.cell&&x.lib===r.lib);
  show(r.lib+' / '+r.cell,`<p>共 ${r.count} 个顶层实例。IO 单元 ${esc(r.ioCell||'待映射')}，外端 ${esc(r.padTerm||'待指定')}。下面列出前 80 个实例。</p>
  <pre class="preview">${esc(rows.slice(0,80).map(x=>[x.name,x.orient,'('+[x.x1,x.y1,x.x2,x.y2].join(', ')+')',x.links.map(l=>l.terminal+' → '+l.net).join(' · ')].join('  ')).join('\n'))}</pre>`,{submit:()=>oaSetup('masters')},'编辑映射','','wide');
 },
 oaTerm:b=>{const t=project.oa.terms[+b.dataset.index];show('端口 · '+t.name,`<div class="note">${t.view==='layout'?'版图':'原理图'}　${esc(t.direction||'方向待核对')}<br>网名　${esc(t.net||'未声明')}</div>`)},
 oaZoom:()=>show('OA 外框与计划中心 · '+project.name,`<div class="enlargedBond">${oaComparisonSVG(project,oaAudit,{pin:selectedPin,interactive:true})}</div>${oaLegend()}`,{oaPin:oaPinPick},'','','large')
};
