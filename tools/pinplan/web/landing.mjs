// The view keeps the same selected wire as the full-chip bond drawing.
let landQuery='',landFilter='',landPage=0;
function resetLandFilters(){landQuery=landFilter='';landPage=0}
const landNames={ok:'通过',error:'冲突',unknown:'待定'};
const landId=r=>r.wire||r.pin;
const landRows=()=>geometry?.landing?.rows||[];
const landCurrent=()=>landRows().find(r=>r.wire?r.wire===selectedWire:r.pin===selectedPin);
const landNum=v=>Number.isFinite(v)?(Math.abs(v)>0&&Math.abs(v)<.0001?v.toExponential(2):fmt(v,4)):'—';
const landSigned=v=>(v>0?'+':'')+landNum(v);
const landBadge=r=>`<span class="pill ${r.status}">${landNames[r.status]}</span>`;
function landSelect(r){
 if(!r)return;
 selectedPin=r.pin;selectedWire=r.wire;
 selectedPort=geometry.wires.find(q=>q.pin===r.pin&&(!r.wire||q.wire===r.wire))?.ports[0]||'';
}
function openLand(wire='',pin=''){
 clearBondFilters();resetLandFilters();physical=true;oaMode=powerMode=false;bondTab='landing';
 const rows=landRows();
 const r=(wire&&rows.find(q=>q.wire===wire))||rows.find(q=>q.pin===(pin||selectedPin)&&q.wire===selectedWire)||
  rows.find(q=>q.pin===(pin||selectedPin))||rows.find(q=>q.status==='error')||rows[0];
 landSelect(r);render(true);
}
function locateLanding(issue){
 openLand(issue.wires?.[0],issue.pins?.[0]);
 const code=issue.originalCode||issue.code;
 if(code==='LAND_RULE_ORPHAN')return landImport();
 if(code==='LAND_DIAMETER_ORPHAN')return regionData('balls');
 if(code==='LAND_REGION_ORPHAN')return regionData(project.regions.shapes.some(s=>issue.pins.includes(s.pin))?'shapes':'keepouts');
 $('#bondSpace').scrollIntoView({block:'nearest'});
}
function renderLanding(el,focus){
 if(!geometry||!geometry.landing){
  const has=!!geometry;
  el.innerHTML=`<section class="panel startBond"><div>${icon('chip',36)}
   <h2>${has?'添加封装落点规则':'先提供封装和内引线资料'}</h2>
   <p>${has?'已保留当前键合计划。按封装脚填写可用矩形、焊球直径和最小净距，即可逐线核对。尚未启用此项检查。':'为当前工程添加 ASIC 尺寸、PAD 和内引线坐标后，可按封装脚核对焊球占用范围。'}</p>
   <div class="group"><button data-a="demoLanding">查看示例</button>${has?'<button data-a="landRule">填写单脚</button><button class="primary" data-a="landImport">导入规则</button>':'<button class="primary" data-a="setup">添加 ASIC 资料</button>'}</div>
   </div></section>`;
  return;
 }
 const s=geometry.landing.summary;
 el.innerHTML=`<div class="bondLayout landLayout">
 <section class="panel bondFront" id="landFront"></section>
 <section class="panel bondBack">
 <div class="bar"><h2>${icon('list',19)}逐线净距 <span class="count">${s.total}</span></h2>
 <div class="group"><button class="mini" data-a="landImport">规则表</button><button class="mini" data-a="regionData">区域表</button><button class="mini primary" data-a="landRule">${icon('edit',14)}编辑单脚</button></div></div>
 <div class="bondMetrics">${bondMetric('已通过',s.ok+' / '+s.total,'','good')}${bondMetric('冲突线',s.errors,'根',s.errors?'error':'')}${bondMetric('待定线',s.unknowns,'根',s.unknowns?'unknown':'')}${bondMetric('最小边缘余量',landSigned(s.minMargin),'µm',s.minMargin < -1e-7?'error':'')}</div>
 <div class="filters"><label class="search">${icon('search')}<input type="search" id="landQuery" placeholder="${project.regions?'查找线号、PAD、管脚或禁区':'查找线号、PAD 或管脚'}" aria-label="搜索落点" value="${esc(landQuery)}"></label>
 <select id="landFilter" aria-label="筛选落点">${options([['','全部落点'],['error','有冲突'],['unknown','待定'],['edge','外缘不足'],...(project.regions?[['keepout','禁区冲突'],['shape','自定轮廓'],['ball','逐线直径']]:[]),['gap','球间冲突'],['ok','已通过']],landFilter)}</select></div>
 <div id="landScroll"><table><thead><tr>${['线号 / 脚','管脚','直径','边缘净距','边缘余量','最近球距','状态'].map(t=>'<th>'+t+'</th>').join('')}</tr></thead><tbody></tbody></table></div>
 <div id="bondPages"></div></section></div>`;
 $('#landFilter').onchange=e=>{landFilter=e.target.value;landPage=0;landTable()};
 $('#landQuery').oninput=e=>{landQuery=e.target.value;landPage=0;landTable()};
 landTable(focus);
}
function landTable(focus=false){
 const all=landRows(),q=landQuery.trim().toLowerCase(),s=geometry.landing.summary;
 const custom=new Set(project.regions?.shapes.map(s=>s.pin));
 const found=all.filter(r=>{
  if(landFilter==='edge'){if(!r.codes.some(c=>['LAND_CENTER_OUTSIDE','LAND_BALL_OUTSIDE','LAND_EDGE'].includes(c)))return false}
  else if(landFilter==='keepout'){if(!r.codes.some(c=>c.startsWith('LAND_KEEPOUT_')))return false}
  else if(landFilter==='shape'){if(!custom.has(r.pin))return false}
  else if(landFilter==='ball'){if(r.diameterSource!=='wire')return false}
  else if(landFilter==='gap'){if(!r.codes.some(c=>c==='LAND_OVERLAP'||c==='LAND_GAP'))return false}
  else if(landFilter&&r.status!==landFilter)return false;
  return !q||[r.wire,r.pad,r.pin,r.keepoutId].join(' ').toLowerCase().includes(q);
 });
 const per=64,max=Math.ceil(found.length/per)||1,cur=landCurrent(),idx=found.indexOf(cur);
 if(focus&&idx>=0)landPage=Math.floor(idx/per);
 landPage=Math.max(0,Math.min(max-1,landPage));
 const page=found.slice(landPage*per,(landPage+1)*per);
 if(page.length&&!page.includes(cur))landSelect(page[0]);
 const active=landCurrent();
 $('#landScroll tbody').innerHTML=page.map(r=>`<tr data-a="landRow" data-id="${esc(landId(r))}" tabindex="0" aria-selected="${r===active}" class="${r===active?'selected':''}">
 <td class="id" title="${esc(r.pad+' · '+landId(r))}"><i class="dot ${r.status}"></i>${esc(landId(r))}</td>
 ${planCell(r.pin)}${planCell(landNum(r.diameter))}${planCell(landNum(r.edge))}${planCell(landSigned(r.margin),r.margin < -1e-7?'error':'')}${planCell(landNum(r.gap),r.gapMargin < -1e-7||r.gap < -1e-7?'error':'')}
 <td>${landBadge(r)}</td></tr>`).join('')||'<tr><td class="empty" colspan="7">没有匹配的落点，请检查筛选条件或键合线。</td></tr>';
 $('#bondPages').innerHTML=`<span>${found.length} / ${all.length} 根线　µm</span><span class="${s.unknownPairs?'unknown':''}" title="按两脚较严要求核对，缺球心、直径或球间限值的组合待定">球距 ${s.ruledPairs} / ${s.pairs} 对</span><div class="group">${max>1?ib('landPrev','left','上一页','',!landPage)+(landPage+1)+' / '+max+ib('landNext','right','下一页','',landPage+1>=max):''}<button class="mini link" data-a="landCSV">${icon('export',15)}净距明细</button></div>`;
 const scroll=$('#landScroll'),row=$('#landScroll tr.selected');
 scroll.scrollTop=focus&&row?row.offsetTop-$('#landScroll thead').offsetTop-scroll.clientHeight/2:0;
 if(!page.length&&all.length)$('#landFront').innerHTML='<div class="orderEmpty">没有匹配的焊点，请修改搜索或筛选条件。</div>';
 else paintLanding();
}
function paintLanding(){
 const r=landCurrent(),front=$('#landFront');
 if(!r){front.innerHTML='<div class="orderEmpty">没有可用的键合线。请在 ASIC 键合页补充端点。</div>';return}
 const group=landRows().filter(q=>q.pin===r.pin);
 const bad=v=>Number.isFinite(v)&&v < -1e-7;
 const edges=[['左',r.left],['右',r.right],['上',r.top],['下',r.bottom]];
 const peer=r.worstNeighbor&&r.worstNeighbor!==r.nearest?'　最紧约束 '+r.worstNeighbor+' 余量 '+landSigned(r.worstGapMargin):'';
 const label=group.length>1?'同脚 '+group.length+' 根':'单线';
 const measurements=`<div class="landValues">${edges.map(([k,v])=>`<div class="${v!=null&&(v< -1e-7||r.minEdge!=null&&v<r.minEdge-1e-7)?'error':''}"><small>${k}边</small><b>${landNum(v)}</b></div>`).join('')}</div>`;
 const info=`${project.regions?regionValues(r):measurements}
 <div class="landMeasures">
  <div><small>边缘净距 / 要求</small><b class="${bad(r.margin)||bad(r.edge)?'error':''}">${landNum(r.edge)} / ${landNum(r.minEdge)}</b></div>
  <div><small>最近球距 / 要求</small><b class="${bad(r.gapMargin)||bad(r.gap)?'error':''}">${landNum(r.gap)} / ${landNum(r.gapRule)}</b></div>
  <div><small>边缘余量 · µm</small><b class="${bad(r.margin)?'error':r.margin!=null?'good':''}">${landSigned(r.margin)}</b></div>
 </div>`;
 front.innerHTML=`<div class="bar"><h2>${icon('chip',19)}<span class="ellipsis" title="${esc(landId(r))}">${esc(landId(r))}</span>${landBadge(r)}</h2>
 <div class="group"><span class="tag ellipsis" title="${esc(r.pin)} 号脚 · ${label}">${esc(r.pin)} 号脚 · ${label}</span>${ib('landSVG','export','下载全部管脚分图')}</div></div>
 <div class="landBoard">${landingDrawing(group,r,true,project)}</div>
 <div class="keyBond"><span><i class="swatch landSafe"></i>边距内侧</span><span><i class="swatch landEdge"></i>边缘留空带</span>${project.regions?'<span><i class="swatch regionStripe"></i>禁入区</span>':''}<span><i class="swatch landBall"></i>选中焊点</span></div>
 <div class="landDetails">${info}
 <div class="landContext">${r.keepoutId?`最近禁区 ${esc(r.keepoutId)}　`:''}${esc(r.pad)}　球心 (${landNum(r.x)}, ${landNum(r.y)})　${geometry.landing.summary.measuredPairs<geometry.landing.summary.pairs?'最近已知焊点':'最近焊点'} ${esc(r.nearest||'—')}${esc(peer)}</div>
 <div class="landButtons">${project.oa?.openings?`<button class="mini link" data-a="${project.die?'dual':'dieData'}">${project.die?'返回联检':'双端联检'} ${icon('right',13)}</button>`:`<button class="mini link" data-a="physical">查看键合图 ${icon('right',13)}</button>`}<div class="group">
 <button class="mini" data-a="regionEdit">编辑轮廓</button>
 ${r.wire?'<button class="mini" data-a="landEdit">编辑偏移</button>':'<button class="mini" data-a="landEdit">编辑端点</button>'}
 ${r.status==='unknown'?'<button class="mini primary" data-a="landRule">补充规则</button>':r.wire&&r.status==='error'?'<button class="mini primary" data-a="landFit">'+icon('auto',14)+(project.die?'双端预览':'调整预览')+'</button>':''}
 </div></div></div>`;
}
function landPreview(){
 const row=landCurrent(),id=row.wire;
 const {project:next,method,before,after,review}=fitLanding(project,id);
 const old=project.oa.wires.find(w=>w.wire===id),v=next.oa.wires.find(w=>w.wire===id);
 const s=overview(next,review.issues);
 const fig=(name,data,r)=>`<div><b>${name} · 边缘余量 ${landSigned(r.margin)} µm</b>${landingDrawing(data.rows.filter(q=>q.pin===r.pin),r,false,name==='当前'?project:next,name==='当前'?'before':'after')}</div>`;
 const compare=[['落点偏移 X / Y',winPair(old.dx,old.dy,4),winPair(v.dx,v.dy,4)],...(project.regions?[['外轮廓净距',landNum(before.outerEdge),landNum(after.outerEdge)],...(before.keepoutId?[['禁区净距',landNum(before.keepoutEdge),landNum(after.keepoutEdge)]]:[])]:[['边缘净距',landNum(before.edge),landNum(after.edge)]]),['最近球距',landNum(before.gap),landNum(after.gap)],['最小球间余量',landSigned(before.worstGapMargin),landSigned(after.worstGapMargin)]];
 show('调整封装落点 · '+id,`<div class="landCompare">${fig('当前',geometry.landing,before)}${fig('候选',review.geometry.landing,after)}</div>
 ${powerTable(['单位 µm','当前','候选'],compare.map(values=>'<tr>'+values.map(v=>planCell(v)).join('')+'</tr>').join(''),'')}
 <div class="note">采用“${method}”，只改 ${esc(id)} 在 ${esc(v.pin)} 号脚上的偏移。保留焊窗、管脚、区域与全部限值。<br>候选全工程 ${s.errors} 项冲突，${s.unknowns} 项待定。可用 Ctrl+Z 撤销。</div>`,
 {submit:()=>commit(next,'已调整 '+id+' 的封装落点',{landingView:true,sample:false,pin:v.pin,wire:id},true)},'应用到本地工程','','wide');
}
function landHelp(){
 show('核对封装落点',`<p>从右表选择线号，或点击图中同一管脚的焊点。图按脚独立缩放。绿色区域内可放置焊点，黄色带为边缘留空，红色斜线表示禁入区，圆形表示封装端焊点的占用范围。</p>
 <h3>读懂余量</h3><p>从圆外缘量到外轮廓和各禁区，取最小值再减去要求。余量为负表示不足。球间净距从圆外缘量到另一圆的外缘，按两脚中较严的要求复核。邻球只统计有位置和直径的焊点。缺少数据的行须单独核对。</p>
 <h3>编辑轮廓</h3><p>在“编辑单脚”设置原点偏移、默认直径和净距要求。在“编辑轮廓”输入角度、顶点、禁入区和当前线的直径。轮廓与禁区一同绕局部原点逆时针旋转，球心偏移沿全局坐标轴。可在“区域表”批量导入。</p>
 <h3>试一次单线调整</h3><p>打开 Bridge_Region32，选 B04B，点“调整预览”。程序依次尝试同脚对称、区域原点和边界附近的位置，逐个复查全工程。手动修改请点“编辑偏移”。</p>
 <div class="note">示例尺寸为合成数据，实际尺寸和限值请从封装资料填写。二维估算不包含三维线弧、材料或工艺资格验证。</div>`,{},'','','wide');
}
