let dualFilter='',dualQuery='',dualPage=0;
function resetDualFilters(){dualFilter=dualQuery='';dualPage=0}
const dualLimit={dieEdge:'裸片窗边',dieGap:'裸片球间',landEdge:'封装边缘',landGap:'封装球间','':'待核对'};
function dualPart(g,key){
 const byId=list=>list.find(r=>r.wire===key);
 return {r:byId(g.dual.rows),w:byId(g.wires),d:byId(g.die.rows),l:byId(g.landing.rows)};
}
function openDual(id=selectedWire){
 if(!project.die)return dieData();
 clearBondFilters();resetDualFilters();physical=true;oaMode=powerMode=false;bondTab='dual';
 const rows=geometry.dual.rows;
 landSelect(rows.find(r=>r.wire===id)||rows.find(r=>r.status==='error')||rows[0]);
 render(true);
}
function locateDual(issue){
 if((issue.originalCode||issue.code)==='DIE_RULE_ORPHAN')return dieData();
 openDual(issue.wires?.[0]);$('#dualFocus').scrollIntoView({block:'nearest'});
}
function renderDual(el,focus){
 const {dual,die,landing}=tolView(geometry),s=dual.summary;
 const stat=(title,n,unit,cls='')=>`<span>${title}<b class="${cls}">${n}</b>${unit}</span>`;
 el.innerHTML=`<div class="dualLayout${project.tolerances?' withTol':''}">
 <section id="dualFocus" class="panel"></section>
 <section class="panel dualList"><div class="bar">
 <div class="dualTotals"><h2>${icon('list',19)}逐线联检</h2>
 ${stat('通过',s.ok+' / '+s.total,'','good')}${stat('冲突',s.errors,'根',s.errors?'error':'')}${stat('待定',s.unknowns,'根',s.unknowns?'unknown':'')}
 <span class="dualLeast" title="已知的两端窗边、外轮廓、禁区及球间净距余量中的最小值">最小已知余量 <b class="${s.minMargin< -1e-7?'error':''}">${landSigned(s.minMargin)}</b> µm</span></div>
 <div class="filters"><label class="search">${icon('search',15)}<input type="search" id="dualQuery" aria-label="搜索逐线联检" placeholder="查找线号、PAD、焊窗或脚号" value="${esc(dualQuery)}"></label>
 <select id="dualFilter" aria-label="筛选双端状态">${options([['','全部线号'],['error','有冲突'],...(tolActive()?[['added','公差新增冲突']]:[]),['both','两端冲突'],['die','裸片冲突'],['land','封装冲突'],['unknown','待定'],['ok','已通过']],dualFilter)}</select></div>
 </div>
 <div id="dualScroll"><table><thead><tr>${['线号','PAD / 焊窗','封装脚','裸片边缘余量','裸片球间余量','封装边缘余量','封装球间余量','最紧约束','投影长','偏角','双端状态'].map(h=>'<th>'+h+'</th>').join('')}</tr></thead><tbody></tbody></table></div>
 <div id="dualPages" class="bar"><span id="dualCount"></span>
 <span>球距覆盖　裸片 ${die.summary.ruledPairs} / ${die.summary.pairs} 对　封装 ${landing.summary.ruledPairs} / ${landing.summary.pairs} 对</span>
 <div class="group"><span>长度 µm · 角度 °</span><button class="mini link" data-a="dualCSV">${icon('export',15)}${tolActive()?'公差明细':'联检明细'}</button></div></div></section></div>`;
 $('#dualFilter').onchange=e=>{dualFilter=e.target.value;dualPage=0;dualTable()};
 $('#dualQuery').oninput=e=>{dualQuery=e.target.value;dualPage=0;dualTable()};
 dualTable(focus);
}
function dualTable(focus=false){
 const all=tolView(geometry).dual.rows,q=dualQuery.trim().toLowerCase(),idx=new Map(geometry.wires.map(w=>[w.wire,w]));
 const rows=all.filter(r=>{
  if(dualFilter==='added'){if(r.status!=='error'||r.nominalStatus!=='ok')return false}
  else if(dualFilter==='both'){if(r.dieStatus!=='error'||r.landStatus!=='error')return false}
  else if(dualFilter==='die'||dualFilter==='land'){if(r[dualFilter+'Status']!=='error')return false}
  else if(dualFilter&&dualFilter!==r.status)return false;
  return !q||[r.wire,r.pad,r.windowId,r.pin,...idx.get(r.wire).ports].join(' ').toLowerCase().includes(q);
 });
 const per=64,max=Math.ceil(rows.length/per)||1,pos=rows.findIndex(r=>r.wire===selectedWire);
 if(focus&&pos>=0)dualPage=Math.floor(pos/per);
 dualPage=Math.max(0,Math.min(dualPage,max-1));
 const page=rows.slice(dualPage*per,(dualPage+1)*per);
 if(page.length)landSelect(page.find(r=>r.wire===selectedWire)||page[0]);
 const field=n=>planCell(landSigned(n),n< -1e-7?'error':'');
 $('#dualScroll tbody').innerHTML=page.map(r=>{
  const w=idx.get(r.wire),on=r.wire===selectedWire;
  return `<tr data-a="dualRow" data-id="${esc(r.wire)}" tabindex="0" aria-selected="${on}" class="${on?'selected':''}">
   <td class="id" title="${esc(r.wire)}"><i class="dot ${r.status}"></i>${esc(r.wire)}</td>${planCell(r.pad+' / '+r.windowId)}${planCell(r.pin)}
   ${field(r.dieMargin)}${field(r.dieGapMargin)}${field(r.landMargin)}${field(r.landGapMargin)}
   ${planCell(dualLimit[r.limiting])}${planCell(fmt(w.length,2))}${planCell(fmt(w.angle,2))}<td>${landBadge(r)}</td></tr>`;
 }).join('')||'<tr><td class="empty" colspan="11">暂无匹配的键合线。</td></tr>';
 $('#dualCount').innerHTML=`${rows.length} / ${all.length} 根线 ${max>1?ib('dualPrev','left','上一页','',!dualPage)+(dualPage+1)+' / '+max+ib('dualNext','right','下一页','',dualPage>=max-1):''}`;
 const scroll=$('#dualScroll'),selected=$('#dualScroll .selected');
 scroll.scrollTop=focus&&selected?selected.offsetTop-$('#dualScroll thead').offsetTop-scroll.clientHeight/2:0;
 if(page.length)paintDual();
 else $('#dualFocus').innerHTML=`<div class="dualEmpty">${all.length?'没有匹配的线号。':'请先导入逐线表和焊窗。'} <button data-a="${all.length?'dual':'multiData'}" class="mini">${all.length?'清除筛选':'焊窗与线表'}</button><button class="mini" data-a="dieData">裸片规则</button><button class="mini" data-a="tolData">公差表</button></div>`;
}
function dualChoose(b){
 const id=b.dataset.id,row=geometry.dual.rows.find(q=>q.wire===id);
 if(!row)return;
 const table=$('#dualScroll'),nodes=[...table.querySelectorAll('tr[data-id]')];
 if(!nodes.some(el=>el.dataset.id===id))return openDual(id);
 landSelect(row);
 for(const el of nodes){
  const on=el.dataset.id===id;el.classList.toggle('selected',on);el.setAttribute('aria-selected',on);
 }
 paintDual();
}
function dualRange(d){
 return d.fits==null?'待定':d.fits?landNum(d.usableWidth)+' × '+landNum(d.usableHeight):'无可行位置';
}
function paintDual(){
 const {r,w,d,l}=dualPart(tolView(geometry),selectedWire);
 if(project.tolerances)return paintTolerance(r,w,d,l);
 if(!r)return;
 const group=geometry.landing.rows.filter(q=>q.pin===r.pin);
 const pair=(n,m)=>landNum(n)+' / '+landNum(m);
 const metric=(title,val,cls='')=>`<div><small>${title}</small><b class="${cls}">${esc(val)}</b></div>`;
 const color=n=>n==null?'unknown':n< -1e-7?'error':'good';
 const side=(a,isDie)=>{
  const title=isDie?'裸片端':'封装端',name=isDie?r.pad+' / '+r.windowId:r.pin+' 号脚';
  const measure=isDie?'窗边净距 / 要求':l.limiting==='keepout'?'禁区净距 / 要求':'外边净距 / 要求';
  const data=isDie?dieDrawing(a):landingDrawing(group,a,false,project,'dual');
  const footer=isDie?`焊窗 ${landNum(a.width)} × ${landNum(a.height)}　球心可用范围 ${dualRange(a)}　${esc(w.window?.orient)}`:
    `${a.shape==='polygon'?'多边形':'矩形'} · ${landNum(a.angle??0)}°　${a.keepoutId?'最近禁区 '+esc(a.keepoutId):'外轮廓净距 '+landNum(a.edge)}　最近焊点 ${esc(a.nearest||'—')}`;
  return `<section class="dualEnd" id="${isDie?'dualDie':'dualLand'}"><div class="dualHeading"><h3>${title}</h3><span class="ellipsis" title="${esc(name)}">${esc(name)}</span>${landBadge(a)}
    <button class="link mini" data-a="${isDie?'dieEdit':'packageDetail'}">${isDie?'编辑焊点':'封装详情'} ${icon('right',13)}</button></div>
   <div class="dualDiagram"><div class="dualArt">${data}</div><div class="dualReadings">
   ${metric(measure,pair(a.edge,a.minEdge),a.margin< -1e-7||a.edge< -1e-7?'error':'')}
   ${metric('最近球距 / 要求',pair(a.gap,a.gapRule),a.gapMargin< -1e-7||a.gap< -1e-7?'error':'')}
   ${metric('边缘余量 · µm',landSigned(a.margin),color(a.margin))}
   ${metric('最小球间余量 · µm',landSigned(a.worstGapMargin),color(a.worstGapMargin))}
   </div></div><div class="dualCaption">${footer}</div></section>`;
 };
 const issue=r.status==='error',unknown=r.status==='unknown';
 $('#dualFocus').innerHTML=`<div class="bar dualToolbar"><div class="dualName"><h2>${icon('chip',19)}<span class="ellipsis" title="${esc(r.wire)}">${esc(r.wire)}</span></h2>
 <span class="tag">${r.dieStatus==='error'&&r.landStatus==='error'?'两端冲突':landNames[r.status]}</span><span class="dualWireMeta">投影 <b>${fmt(w.length,3)} µm</b>　偏角 <b>${fmt(w.angle,3)}°</b>　交叉 <b>${w.crossings}</b></span></div>
 <div class="group"><button class="mini link" data-a="physical">查看键合图 ${icon('right',13)}</button><button class="mini" data-a="dieData">裸片规则</button><button class="mini" data-a="tolData">公差表</button><button class="mini" data-a="dualEdit">${icon('edit',14)}编辑两端</button>
 ${issue?' <button class="mini primary" data-a="dualFit">'+icon('auto',14)+'调整预览</button>':unknown?'<button class="mini primary" data-a="dualSupply">补充资料</button>':''}</div></div>
 <div class="dualEnds">${side(d,true)}${side(l,false)}</div>
 <div class="dualLegend"><span><i class="swatch dieCenter"></i>球心可用范围</span><span><i class="swatch landEdge"></i>边缘留空带</span><span><i class="swatch regionStripe"></i>禁入区</span><span>两图独立缩放 · µm</span></div>`;
 const tag=$('.dualName .tag');if(r.status!=='ok')tag.classList.add(r.status);
}
function dualHelp(){
 show('双端联检',`<p>选择一根键合线，左图检查裸片侧的焊窗，右图检查封装侧的落点。两图独立缩放，单位为 µm。表格中的正数表示还有余量，负数表示不足。</p>
 <h3>裸片端</h3><p>先按主单元朝向换算焊窗，再沿顶视图的 X、Y 轴加上逐线偏移。虚线框是允许的球心范围。宽和高分别减去焊点直径与两倍最小边距，恰为零时可落在一条线或一点上。空值会保留为待定。</p>
 <h3>封装端</h3><p>点“封装详情”可编辑外轮廓、禁入区和直径。两端分别计算同侧焊球间距，取每对中较严的要求。表中列出两端已知余量中最小的一项，缺数据时请同时看状态与球距覆盖数。</p>
 <h3>试一次双端调整</h3><p>默认工程选择 B04B。点“调整预览”，对照两端的偏移、净距与投影。候选只移动该线中需要调整的端点。应用后可按 Ctrl+Z 撤销。通过“导出 → 保存工程”保留修改。</p>
 <div class="note">双端状态只汇总焊点净距。投影交叉、角度、电气等问题在下方另列。示例使用合成尺寸，实际工艺和三维线弧须另行验证。</div>`,{},'','','wide');
}
const dualActions={
 dual:()=>openDual(),dualRow:dualChoose,packageDetail:()=>openLand(selectedWire,selectedPin),
 dualPrev:()=>{dualPage--;dualTable()},dualNext:()=>{dualPage++;dualTable()},
 dieData:()=>dieData(),dieEdit:()=>dualEdit(true),dualEdit:()=>dualEdit(false),
 dualSupply:()=>dualPart(geometry,selectedWire).d.status==='unknown'?dualEdit(true):openLand(selectedWire,selectedPin),
 dualFit:()=>dualPreview(),dualCSV:()=>tolActive()?tolDownload():download('dual-check.csv',dualArtifacts(project,geometry)['dual-check.csv'])
};
