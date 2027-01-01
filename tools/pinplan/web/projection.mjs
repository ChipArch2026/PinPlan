let projFilter='',projQuery='',projPage=0;
function resetProjFilters(){projFilter=projQuery='';projPage=0}
function openProjection(id=selectedWire){
 if(!project.projection)return projSettings();
 clearBondFilters();resetProjFilters();physical=true;powerMode=oaMode=false;bondTab='projection';
 const rows=geometry.projection.rows;
 landSelect(rows.find(r=>r.wire===id)||rows.find(r=>r.status==='error')||rows[0]);
 render(true);
}
function projSave(p,id,message){
 if(!p)return;
 const row=p.oa.wires.find(r=>r.wire===id)||p.oa.wires[0];
 commit(p,message,{projView:!!p.projection,dualView:!p.projection,pin:row?.pin||'',wire:row?.wire||'',sample:false},true);
}
function projParts(g,id){
 const find=rows=>rows.find(r=>r.wire===id);
 return {r:find(g.projection.rows),w:find(g.wires),die:find(g.die.rows),tol:find(g.tolerance.rows)};
}
function projArt(p,g,{r,w}){
 const peer=r.firstRisk,side=p.asic.pads.find(a=>a.pad===r.pad)?.side;
 return projectionDrawing(w,r,side,peer&&g.wires.find(z=>z.wire===peer),peer&&g.projection.rows.find(z=>z.wire===peer));
}
function projSettings(){
 if(!project.tolerances)throw Error('请先在双端联检中提供逐线公差表。');
 let next=null;
 const id=selectedWire;
 show(project.projection?'投影检查设置':'启用投影检查',`<p>沿用逐线公差表中的两端球心最大位移。以下限值与 ASIC 键合页共用，修改后会同时复核标称投影和位移范围。</p>
 <div class="fields">${geoInput('proj-length','最大投影长度 (µm)',project.asic.maxLength)}${geoInput('proj-angle','最大偏角 (°)',project.asic.maxAngle)}</div>
 <p>长度和偏角分别取极值。线对检查包含相切与接触，标称已有的交叉单独统计。空值会保留为待定。</p>
 <div id="dualReview" class="note" hidden></div>`,{
  submit(){
   invalidate();
   const p=normalizeProject({...project,projection:true,asic:{...project.asic,maxLength:$('#proj-length').value,maxAngle:$('#proj-angle').value}});
   dualReview(p,id,$('#dualReview'));next=p;
  },
  dualApply:()=>projSave(next,id,'已应用投影限值并复核全工程'),
  projOff:()=>confirmChange('关闭投影公差检查','同时移除已启用的线距、线扫、三维线弧和封装结构规则，保留逐线公差表、标称投影和两端净距检查。可撤销。',()=>{
   const {projection,wireSpacing,wireSweep,wireLoops,packageSpace,assembly,anchors,...p}=project;projSave(p,id,'已关闭投影公差检查');
  },'关闭检查')
 },'检查预览',project.projection?'<button class="mini link danger" data-a="projOff">关闭投影检查</button>':'','wide');
 function invalidate(){next=null;$('#dualReview').hidden=true;$('.msg').hidden=true}
 for(const el of modal.querySelectorAll('input'))el.oninput=invalidate;
}
function projPreview(){
 const id=selectedWire,{project:next,method,review}=fitProjection(project,id);
 const current=projParts(geometry,id),after=projParts(review.geometry,id);
 const fig=(title,p,g,part)=>`<div><b>${title}</b><div class="projMini">${projArt(p,g,part)}</div></div>`;
 const items=[
  ['裸片偏移 X / Y',v=>winPair(v.die.dx,v.die.dy,4)],['封装偏移 X / Y',v=>winPair(v.w.leadDx,v.w.leadDy,4)],
  ['最大投影长度',v=>landNum(v.r.maxLength)],['长度余量',v=>landSigned(v.r.lengthMargin)],
  ['最大偏角',v=>landNum(v.r.maxAngle)+'°'],['角度余量',v=>landSigned(v.r.angleMargin)+'°'],
  ['双端最坏净距余量',v=>landSigned(v.tol.margin)],['标称交叉 / 新增风险',v=>v.r.crossings+' / '+v.r.possibleCrossings]
 ];
 const rows=items.map(([name,fn])=>'<tr>'+[name,fn(current),fn(after)].map(v=>planCell(v)).join('')+'</tr>').join('');
 const total=overview(next,review.issues),s=review.geometry.projection.summary;
 show('投影调整预览 · '+id,`<div class="dualCompare">${fig('当前',project,geometry,current)}${fig('候选',next,review.geometry,after)}</div>
 ${powerTable(['长度单位 µm','当前','候选'],rows,'')}
 <div class="note">${esc(id)} · ${esc(method)}。保留另一端、其余线、球径、公差和检查限值。<br>候选投影通过 ${s.ok} / ${s.total}，已核对 ${s.checkedPairs} / ${s.pairs} 对。全工程 ${total.errors} 项冲突，${total.unknowns} 项待定。可按 Ctrl+Z 撤销。</div>`,
 {submit:()=>projSave(next,id,'已调整 '+id+'，完成投影与双端净距复核')},'应用到本地工程','','large dualPreview');
}
function projRange(title,unit,low,nominal,high,limit,margin,epsilon){
 const complete=Number.isFinite(low)&&Number.isFinite(high);
 const bad=margin!=null&&margin< -epsilon,good=margin!=null&&!bad;
 const status=bad?'error':good?'good':'unknown';
 // Zoom each scale to the computed interval. A green / red split locates
 // an internal threshold. Out-of-range thresholds stay in the text only.
 const span=high-low,at=n=>span>0?Math.max(0,Math.min(100,(n-low)*100/span)):50;
 const marker=complete&&limit!=null&&limit>=low&&limit<=high;
 const bar=complete?`<div class="projTrack"><i style="width:${limit==null?0:span?at(limit):(bad?0:100)}%"></i>
 ${marker?`<em style="left:${at(limit)}%" title="上限 ${landNum(limit)} ${unit}"></em>`:''}
 ${nominal==null?'':`<b style="left:${at(nominal)}%" title="标称 ${landNum(nominal)} ${unit}"></b>`}</div>`:'<div class="projUnset">位移或端点资料待补充</div>';
 return `<section class="projRange ${bad?'over':''}"><div><h3>${title} <small>${unit}</small></h3><span>上限 <b>${landNum(limit)}</b></span>
 <span class="projSlack ${status}">余量 ${landSigned(margin)}</span></div>
 ${bar}<div class="projScale"><span>最小 <b>${landNum(low)}</b></span><span>标称 <b>${landNum(nominal)}</b></span><span>最大 <b class="${bad?'error':''}">${landNum(high)}</b></span></div></section>`;
}
function paintProjection(){
 const part=projParts(geometry,selectedWire),{r,w,tol}=part;
 if(!r)return;
 const a=project.asic;
 const pair=r.firstRisk?`<button class="mini link" data-a="projPeer">查看 ${esc(r.firstRisk)} ${icon('right',13)}</button>`:'';
 $('#projFocus').innerHTML=`<div class="bar dualToolbar projToolbar"><div class="dualName"><h2>${icon('chip',19)}<span class="ellipsis" title="${esc(r.wire)}">${esc(r.wire)}</span></h2>
  ${landBadge(r)}<span class="dualWireMeta ellipsis">${esc(r.pad)} / ${esc(w.windowId)}　→　${esc(r.pin)} 号脚</span></div>
  <div class="group"><button class="mini tint" data-a="spOpen">${project.wireSpacing?'线间净距':'启用线距检查'}</button><button class="mini link" data-a="dual">双端净距 ${icon('right',13)}</button>
   <button class="mini" data-a="projSettings">投影设置</button><button class="mini ${r.status==='unknown'?'primary':''}" data-a="tolEdit">编辑公差</button>
   <button class="mini" data-a="dualEdit">编辑两端</button>
   ${r.status==='error'?'<button class="mini primary" data-a="projFit">'+icon('auto',14)+'调整预览</button>':''}</div></div>
  <div class="projBody"><div class="projLeft"><div class="dualArt">${projArt(project,geometry,part)}</div>
  <div class="dualLegend"><span><i class="swatch projWire"></i>标称投影</span><span><i class="swatch projBand"></i>位移包络</span><span><i class="swatch projNormal"></i>PAD 外法线</span></div></div>
  <div class="projMeasures">${projRange('投影长度','µm',r.minLength,r.length,r.maxLength,a.maxLength,r.lengthMargin,1e-7)}
   ${projRange('偏角','°',r.minAngle,r.angle,r.maxAngle,a.maxAngle,r.angleMargin,1e-9)}
   <div class="projMeta"><span>最小外向距离 <b>${landNum(r.minOutward)} µm</b></span><span>标称交叉 <b class="${r.crossings?'error':''}">${r.crossings}</b></span><span>新增风险 <b class="${r.possibleCrossings?'error':''}">${r.possibleCrossings}</b> ${pair}</span><span>双端净距 ${landBadge(tol)}</span></div>
  </div></div>`;
}
function renderProjection(el){
 const s=geometry.projection.summary;
 el.innerHTML=`<div class="dualLayout projLayout"><section class="panel" id="projFocus"></section>
 <section class="panel dualList"><div class="bar"><div class="dualTotals"><h2>${icon('list',19)}投影联检</h2>
  <span>通过 <b class="good">${s.ok} / ${s.total}</b></span><span>冲突 <b class="${s.errors?'error':''}">${s.errors}</b> 根</span>
  <span>待定 <b class="${s.unknowns?'unknown':''}">${s.unknowns}</b> 根</span><span>新增交叉风险 <b class="${s.possibleCrossings?'error':''}">${s.possibleCrossings}</b> 对</span></div>
 <div class="filters"><label class="search">${icon('search',15)}<input type="search" id="projQuery" aria-label="搜索投影" placeholder="查找线号、PAD、端口或脚号" value="${esc(projQuery)}"></label>
 <select id="projFilter" aria-label="筛选投影">${options([['','全部线号'],['error','有冲突'],['length','长度超限'],['angle','偏角超限'],['risk','新增交叉风险'],['unknown','待定'],['ok','已通过']],projFilter)}</select></div></div>
 <div id="projScroll"><table><thead><tr>${['线号','PAD / 脚号','标称长度','最大长度','长度余量','标称偏角','最大偏角','角度余量','标称交叉','新增风险','投影状态'].map(h=>'<th>'+h+'</th>').join('')}</tr></thead><tbody></tbody></table></div>
 <div id="projPages" class="bar"><span id="projCount"></span><span>已核对 ${s.checkedPairs} / ${s.pairs} 对投影</span>
 <div class="group"><span>长度 µm · 角度 °</span><button class="mini link" data-a="projCSV">${icon('export',15)}投影明细</button></div></div></section></div>`;
 $('#projFilter').onchange=e=>{projFilter=e.target.value;projPage=0;projTable()};
 $('#projQuery').oninput=e=>{projQuery=e.target.value;projPage=0;projTable()};
 projTable(true);
}
function projTable(focus=false){
 const all=geometry.projection.rows,q=projQuery.trim().toLowerCase(),wires=new Map(geometry.wires.map(w=>[w.wire,w]));
 const rows=all.filter(r=>{
  if(projFilter==='length'){if(!r.codes.some(c=>c.endsWith('_LENGTH')))return false}
  else if(projFilter==='angle'){if(!r.codes.some(c=>c.endsWith('_ANGLE')))return false}
  else if(projFilter==='risk'){if(!r.possibleCrossings)return false}
  else if(projFilter&&r.status!==projFilter)return false;
  return !q||[r.wire,r.pad,r.pin,...wires.get(r.wire).ports].some(v=>v.toLowerCase().includes(q));
 });
 const per=64,max=Math.ceil(rows.length/per)||1,pos=rows.findIndex(r=>r.wire===selectedWire);
 if(focus&&pos>=0)projPage=Math.floor(pos/per);
 projPage=Math.max(0,Math.min(projPage,max-1));
 const page=rows.slice(projPage*per,(projPage+1)*per);
 if(page.length)landSelect(page.find(r=>r.wire===selectedWire)||page[0]);
 const field=(n,epsilon)=>planCell(landSigned(n),n< -epsilon?'error':'');
 $('#projScroll tbody').innerHTML=page.map(r=>{
  const on=r.wire===selectedWire;
  return `<tr data-a="projRow" data-id="${esc(r.wire)}" tabindex="0" aria-selected="${on}" class="${on?'selected':''}">
   <td class="id" title="${esc(r.wire)}"><i class="dot ${r.status}"></i>${esc(r.wire)}</td>${planCell(r.pad+' / '+r.pin)}
   ${planCell(landNum(r.length))}${planCell(landNum(r.maxLength))}${field(r.lengthMargin,1e-7)}
   ${planCell(landNum(r.angle))}${planCell(landNum(r.maxAngle))}${field(r.angleMargin,1e-9)}
   ${planCell(r.crossings)}${planCell(r.possibleCrossings,r.possibleCrossings?'error':'')}<td>${landBadge(r)}</td></tr>`;
 }).join('')||'<tr><td class="empty" colspan="11">暂无匹配的键合线。</td></tr>';
 $('#projCount').innerHTML=`${rows.length} / ${all.length} 根线 ${max>1?ib('projPrev','left','上一页','',!projPage)+(projPage+1)+' / '+max+ib('projNext','right','下一页','',projPage>=max-1):''}`;
 const scroll=$('#projScroll'),selected=$('#projScroll .selected');
 scroll.scrollTop=focus&&selected?selected.offsetTop-$('#projScroll thead').offsetTop-scroll.clientHeight/2:0;
 if(page.length)paintProjection();
 else $('#projFocus').innerHTML=`<div class="dualEmpty">${all.length?'没有匹配的线号。':'请先导入逐线表和焊窗。'} <button data-a="projOpen" class="mini">清除筛选</button><button data-a="projSettings" class="mini">投影设置</button></div>`;
}
function projHelp(){
 show('位置公差下的投影范围',`<p>先筛选“有冲突”，查看每根线的投影长度、偏角和相对上限的余量。两个刻度分别放大到各自的计算范围。圆点代表标称值，竖线标出范围内的上限，红段表示可能超限。</p>
 <h3>两个端点能移多远</h3><p>每个球心可在各自圆盘内独立移动。两端位移上限之和为 R，标称长度为 L，最长投影为 L + R，最短不小于零。R 小于 L 时，方向最多偏转 asin(R / L)。相对 PAD 外法线的偏角限于 0° 至 180°。长度与角度的极值可以发生在不同位置。</p>
 <h3>交叉与接触</h3><p>每根线所有可能的二维投影覆盖两个位移圆盘的凸包。两个包络接触或相交就存在风险。标称已相交的线对单独计数。点“查看”跳到首条风险邻线。缺值时请同时看线对覆盖数。</p>
 <h3>试一次单端调整</h3><p>在示例中选择 B08，点“调整预览”。候选只移动一个端点，重新核对全工程投影和两端净距。应用后可按 Ctrl+Z 撤销。通过“导出”保存工程。</p>
 <div class="note">球径和直径正公差只参与净距检查。图中投影连接两端球心，可在“线间净距”中单独核对线径和净距。实际弧长、三维线高及工艺规则需另行验证。</div>`,{},'','','wide');
}
const projActions={
 projOpen:()=>openProjection(),projSettings,projFit:projPreview,
 projPeer:()=>openProjection(projParts(geometry,selectedWire).r.firstRisk),
 projRow:b=>{
  const row=geometry.projection.rows.find(r=>r.wire===b.dataset.id);if(!row)return;
  landSelect(row);
  for(const tr of document.querySelectorAll('#projScroll tr[data-id]')){
   const on=tr===b;tr.classList.toggle('selected',on);tr.setAttribute('aria-selected',on);
  }
  paintProjection();
 },
 projPrev:()=>{projPage--;projTable()},projNext:()=>{projPage++;projTable()},
 projCSV:()=>download('projection-check.csv',projectionCSV(geometry.projection))
};
