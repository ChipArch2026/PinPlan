let bondTab=ioStart?'planner':anchorStart?'anchors':assemblyStart?'assembly':spaceStart?'space':loopStart?'loops':spacingStart?'spacing':projStart?'projection':dualStart?'dual':landingStart?'landing':'wires',bondPage=0,bondSearch='',bondFilter='',bondPads,bondLeads,bondWires;
const sourceName={demo:'示例',manual:'手填',imported:'导入',candidate:'候选'};
const sideName={N:'北',S:'南',W:'西',E:'东'};
const fmt=(v,n=1)=>Number.isFinite(v)?Number(v.toFixed(n)).toString():'—';
const bondTables={cells:'IO 单元库',pads:'裸片 PAD',leads:'内引线落点'};
function clearBondFilters(){bondPage=0;bondFilter='';bondSearch='';bondTab='wires'}
function bondMetric(title,value,unit='',cls=''){
 return `<div><small>${title}</small><div class="${cls}"><b>${value}</b> ${unit}</div></div>`;
}
function bondStats(g){
 const s=g.summary;
 return `<div class="bondMetrics">${bondMetric('完整投影',s.complete+' / '+s.total)}${bondMetric('交叉或接触',s.crossings,'处',s.crossings?'error':'good')}${bondMetric('最长投影',fmt(s.longest),'µm')}${bondMetric('最大偏角',fmt(s.maxAngle),'°')}</div>`;
}
function renderBonds(focus=false){
 const el=$('#bondSpace');
 if(bondTab==='planner')return ioRender(el);
 if(bondTab==='landing'&&!geometry)return renderLanding(el,focus);
 if(!geometry){
  el.innerHTML=`<section class="panel startBond"><div>${icon('chip',36)}<h2>为当前工程添加 ASIC 资料</h2><p>保留 ${project.ports.length} 个端口和 ${project.pins.length} 个封装管脚。填写芯片与封装尺寸，导入 IO 单元库、PAD 和内引线落点，即可生成二维键合图。</p>
    <div class="group"><button data-a="demoBond">打开键合示例</button><button data-a="setup" class="primary">添加资料与规则</button></div></div></section>`;
  return;
 }
 const a=project.asic;
 bondPads=new Map(a.pads.map(p=>[p.pad,p]));
 bondLeads=new Map(a.leads.map(p=>[p.pin,p]));
 bondWires=new Map(geometry.wires.map(w=>[w.pin,w]));
 if(bondTab==='anchors'&&project.anchors)return anRender(el);
 if(bondTab==='assembly'&&geometry.assembly)return renderAssembly(el);
 if(bondTab==='space'&&geometry.space)return renderSpace(el);
 if(bondTab==='loops'&&geometry.loops)return renderLoops(el);
 if(bondTab==='spacing'&&geometry.spacing)return renderSpacing(el);
 if(bondTab==='projection'&&geometry.projection)return renderProjection(el);
 if(bondTab==='dual'&&geometry.dual)return renderDual(el,focus);
 if(bondTab==='landing')return renderLanding(el,focus);
 const isWire=bondTab==='wires';
 if(project.oa?.openings&&isWire)return renderMulti(el,focus);
 el.innerHTML=`<div class="bondLayout">
  <section class="panel bondFront">
   <div class="bar"><h2>${icon('chip',19)}键合图 <span class="tag">${project.oa?.windows?'焊窗中心':'外框中心估算'}</span></h2>
   <div class="group"><small>顶视 · µm</small>${ib('svg','export','下载 SVG 键合图')}${ib('fullBond','expand','放大键合图')}</div></div>
   <div id="canvasBond" class="board"></div>
   <div class="keyBond"><span><i class="swatch padSw"></i>裸片 PAD</span><span><i class="swatch leadSw"></i>引线落点</span><span><i class="swatch badSw"></i>冲突</span><span><i class="swatch unsureSw"></i>待定</span><span><i class="swatch selectSw"></i>选中</span></div>
   <div id="bondDetail"></div>
  </section>
  <section class="panel bondBack">
   <div class="bar"><div class="tabs"><button class="${isWire?'active':''}" data-a="wires">键合线<span class="count">${geometry.wires.length}</span></button><button data-a="cells" class="${isWire?'':'active'}">IO 单元库<span class="count">${a.cells.length}</span></button></div>
    <div class="group"><button data-a="setup" class="mini">资料与规则</button><button data-a="plan" class="mini primary">${icon('auto',15)}规划 PAD 环</button></div>
   </div>
   ${bondStats(geometry)}
   <div class="filters">
    <label class="search">${icon('search')}<input type="search" id="bondQuery" placeholder="${isWire?'搜索端口、PAD、管脚或单元':'搜索单元名称、类型或标准'}" aria-label="搜索键合资料" value="${esc(bondSearch)}"></label>
    ${isWire?`<select aria-label="筛选键合线" id="bondFilter">${options([['','全部键合线'],['cross','交叉或接触'],['error','有冲突'],['unknown','待定'],['locked','锁定位置'],['candidate','含候选坐标']],bondFilter)}</select>`:'<button data-a="cellAdd" class="mini">添加单元</button><button data-a="library" class="mini">导入库</button>'}
   </div>
   <div id="bondScroll"><table><thead></thead><tbody></tbody></table></div>
   <div id="bondPages"></div>
  </section>
 </div>`;
 $('#bondQuery').oninput=e=>{bondSearch=e.target.value;bondPage=0;bondRows();$('#bondScroll').scrollTop=0};
 if(isWire)$('#bondFilter').onchange=e=>{bondFilter=e.target.value;bondPage=0;bondRows();$('#bondScroll').scrollTop=0};
 paintBonds();bondRows(focus);
}
function paintBonds(){
 $('#canvasBond').innerHTML=bondingSVG(project,geometry,issues,{selected:project.oa?.openings?'':selectedPin,wireId:selectedWire,interactive:true});
 const w=bondWires.get(selectedPin),p=pinById.get(selectedPin),pad=bondPads.get(p?.pad);
 const detail=$('#bondDetail');
 if(!p){detail.innerHTML='<small>点击键合线或表格行，查看端点与单元。</small>';return}
 const name=w?.ports.join(' / ')||'未绑定';
 const info=[p.pad||'未指定 PAD',w?.window?(w.window.code?'焊窗待核对':'焊窗 ('+fmt(w.x1,3)+', '+fmt(w.y1,3)+')'):'',pad?.cell||'未指定单元',pad?.side?sideName[pad.side]+'侧':'',w?fmt(w.length)+' µm':'',w?fmt(w.angle)+'°':''].filter(Boolean).join(' · ');
 detail.innerHTML=`<div class="leadID ellipsis" title="${esc(p.pin)}">${esc(p.pin)}</div><div class="bondInfo"><b class="ellipsis">${esc(name)}</b><small class="ellipsis" title="${esc(info)}">${esc(info)}</small></div>
 <button class="link mini" data-a="editSelected">${icon('edit',15)}编辑端点</button>`;
}
function bondRows(focus=false){
 const q=bondSearch.trim().toLowerCase(),isWire=bondTab==='wires';
 const lib=project.asic.cells,records=isWire?geometry.wires:lib;
 const rows=records.filter(r=>{
  if(!isWire)return [r.cell,r.standards,r.kind,labels[r.kind]].join(' ').toLowerCase().includes(q);
  const p=bondPads.get(r.pad);
  if(bondFilter==='cross'&&!r.crossings)return false;
  if((bondFilter==='error'||bondFilter==='unknown')&&pinMarks.get(r.pin)!==bondFilter)return false;
  if(bondFilter==='locked'&&!p?.locked)return false;
  if(bondFilter==='candidate'&&p?.source!=='candidate'&&bondLeads.get(r.pin)?.source!=='candidate')return false;
  return [...r.ports,r.pad,r.pin,p?.cell].join(' ').toLowerCase().includes(q);
 });
 const perPage=60,pages=Math.ceil(rows.length/perPage)||1;
 const index=rows.findIndex(r=>r.pin===selectedPin);
 if(focus&&index>=0)bondPage=Math.floor(index/perPage);
 bondPage=Math.max(0,Math.min(pages-1,bondPage));
 const headers=isWire?['管脚','端口','裸片 PAD','IO 单元','投影 µm','偏角','操作']:['单元名','类型','方向','电压','允许标准','宽 × 深 µm','操作'];
 $('#bondScroll thead').innerHTML='<tr>'+headers.map(t=>'<th>'+t+'</th>').join('')+'</tr>';
 const td=(value,cls='')=>`<td class="${cls}" title="${esc(value)}">${esc(value||'—')}</td>`;
 $('#bondScroll tbody').innerHTML=rows.slice(bondPage*perPage,(bondPage+1)*perPage).map(r=>{
  if(!isWire)return `<tr data-cellid="${esc(r.cell)}">${td(r.cell,'id')}${td(labels[r.kind])}${td(r.direction)}${td(volt(r.voltage))}${td(r.standards,'mono')}${td(fmt(r.width,3)+' × '+fmt(r.depth,3),'mono')}<td><div class="group">${ib('cellEdit','edit','编辑单元')}</div></td></tr>`;
  const p=bondPads.get(r.pad),flag=pinMarks.get(r.pin)||'';
  return `<tr data-bond="${esc(r.pin)}" tabindex="0" aria-selected="${r.pin===selectedPin}" class="${r.pin===selectedPin?'selected':''}">
    <td class="id" title="${esc(r.pin)}"><i class="dot ${flag}"></i>${esc(r.pin)}</td>
    ${td(r.ports.join(' / '),'id')}<td class="mono" title="${esc(r.pad)}">${esc(r.pad||'—')} ${p?.locked?icon('lock',12):''}</td>${td(p?.cell,'mono')}
    ${td(fmt(r.length),'mono')}${td(Number.isFinite(r.angle)?fmt(r.angle)+'°':'—','mono')}
    <td><div class="group">${ib('editWire','edit','编辑键合端点')}</div></td></tr>`;
 }).join('')||'<tr><td class="empty" colspan="7">没有记录。请核对筛选、管脚绑定或导入资料。</td></tr>';
 $('#bondPages').innerHTML=`<span>${rows.length} / ${records.length} ${isWire?'条键合线':'个单元'}</span><div class="group">${pages>1?ib('bondPrev','left','上一页','',!bondPage)+(bondPage+1)+' / '+pages+ib('bondNext','right','下一页','',bondPage+1>=pages):''}<button data-a="${isWire?'bondCSV':'cellCSV'}" class="link">${icon('export',14)}${isWire?'键合表':'单元库'}</button></div>`;
 const scroll=$('#bondScroll'),active=$('#bondScroll tr.selected');
 if(focus&&active)scroll.scrollTop=active.offsetTop-$('#bondScroll thead').offsetTop-scroll.clientHeight/2;
}
function selectBond(pin,focus=false,wireId=''){
 if(project.oa?.openings&&geometry){
  const w=geometry.wires.find(q=>q.wire===wireId)||geometry.wires.find(q=>q.pin===pin);
  if(w){selectedWire=w.wire;selectedPin=w.pin;selectedPort=w.ports[0]||''}
  if(bondTab!=='wires'||bondSearch||bondFilter)clearBondFilters();
  renderBonds(true);return;
 }
 const port=assignments(pin)[0];
 selectedPin=pin;selectedPort=port?.name||'';
 if(!geometry)return;
 if(bondTab!=='wires'||bondSearch||bondFilter){
  if(!Array.from(document.querySelectorAll('#bondScroll tr[data-bond]')).some(r=>r.dataset.bond===pin)){
   clearBondFilters();renderBonds(true);return;
  }
 }
 paintBonds();bondRows(focus);
}
function locateBond(issue){
 oaMode=powerMode=false;physical=true;clearBondFilters();
 const id=issue.pins.find(pin=>pinById.has(pin));
 if(id){selectedPin=id;selectedPort=assignments(id)[0]?.name||''}
 render(true);
 if(!id)return bondSetup(issue.code.startsWith('PAD_')?'pads':issue.code.startsWith('LEAD_')?'leads':'rules');
 if(project.oa?.openings){selectBond(id,true,issue.wires?.[0]);return}
 if(issue.code==='WIRE_CROSS'){$('#bondFilter').value=bondFilter='cross';bondRows(true)}
 $('#bondSpace').scrollIntoView({block:'nearest'});
}
function switchWorkspace(toBond){
 oaMode=powerMode=false;physical=toBond;clearBondFilters();resetFilters();
 if(toBond&&geometry&&!geometry.wires.some(w=>w.pin===selectedPin)){selectedPin=geometry.wires[0]?.pin||'';selectedPort=geometry.wires[0]?.ports[0]||''}
 if(!toBond)mode=selectedPort?'ports':'pins';
 render(true);
}
function fullBond(){
 show('键合图 · '+project.name,`<div class="enlargedBond">${bondingSVG(project,geometry,issues,{selected:project.oa?.openings?'':selectedPin,wireId:selectedWire,interactive:true})}</div><div class="note">中心为坐标原点，X 向右，Y 向上。点击引线或 PAD 返回明细。${project.oa?.openings?'逐线连接指定焊窗与偏移后的目标落点。':project.oa?.windows?'键合线从计划焊窗中心出发，问号表示缺少可靠起点。':'键合线从 PAD 外框中心估算。'}图中仅展示二维投影。</div>`,{},'','','large');
}
const bondActions={
 logical:()=>switchWorkspace(false),physical:()=>switchWorkspace(true),
 demoBond:()=>changeProject(bondExample(),true),
 setup:()=>bondSetup(),library:()=>bondSetup('cells'),plan:()=>planDialog(),fullBond,
 wires:()=>{clearBondFilters();renderBonds(true)},cells:()=>{clearBondFilters();bondTab='cells';renderBonds()},
 bondNext:()=>{bondPage++;bondRows();$('#bondScroll').scrollTop=0},
 bondPrev:()=>{bondPage--;bondRows();$('#bondScroll').scrollTop=0},
 svg:()=>download('bonding.svg',bondingSVG(project,geometry,issues)+'\n'),
 bondCSV:()=>download('bonding.csv',bondArtifacts(project,geometry,issues)['bonding.csv']),
 cellCSV:()=>download('cells.csv',asicCSV('cells',project.asic.cells)),
 editWire:b=>editBond(b.closest('[data-bond]').dataset.bond),editSelected:()=>editBond(selectedPin),
 cellEdit:b=>editCell(b.closest('tr').dataset.cellid),cellAdd:()=>editCell('')
};
