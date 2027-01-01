// Same package pin may have several independent wires. Always navigate
// the line table by its stable wire ID, never by pin number alone.
let multiIndex;
function multiGroup(g){
 const pads=new Map(),byId=new Map(),flags=new Map();
 for(const w of g.wires){
  if(!pads.has(w.pad))pads.set(w.pad,[]);
  pads.get(w.pad).push(w);byId.set(w.wire,w);
 }
 for(const issue of g.issues)for(const id of issue.wires||[]){
  if(flags.get(id)!=='error')flags.set(id,issue.level);
 }
 return {pads,byId,flags};
}
function mateOf(group,w){
 return group?.find(v=>v.wire!==w.wire&&v.pin===w.pin&&Number.isFinite(v.length)&&v.length>0&&v.windowId!==w.windowId);
}
function multiSelect(w){
 if(!w)return;
 selectedWire=w.wire;selectedPin=w.pin;selectedPort=w.ports[0]||'';
}
function multiOrder(group,w,p,mate=''){
 const vertical=['W','E'].includes(p?.side),small=s=>s.length>11?s.slice(0,10)+'…':s;
 const valid=group.filter(r=>Number.isFinite(r.length));
 const fallback=`<div class="orderEmpty">${esc(w.message||'这根线缺少完整的起点或落点，请按线号检查资料。')}</div>`;
 if(!valid.includes(w))return fallback;
 // This is an ordering diagram. Full map / CSV provide metric geometry.
 const shown=valid.length<=4?valid:[w,...valid.filter(r=>r!==w).sort((a,b)=>Number(b.wire===mate)-Number(a.wire===mate)).slice(0,3)];
 const sorted=k=>[...shown].sort((a,b)=>vertical?b[k]-a[k]:a[k]-b[k]);
 const starts=sorted(vertical?'y1':'x1'),ends=sorted(vertical?'y2':'x2');
 const y=(list,r)=>list.length===1?52:26+52*list.indexOf(r)/(list.length-1);
 const txt=(x,y,t,align,ink,size)=>`<text x="${x}" y="${y}" text-anchor="${align}" dominant-baseline="central" fill="${ink}" font-size="${size}" font-weight="600">${esc(t)}</text>`;
 let paths='',marks='';
 for(const r of shown){
  const a=y(starts,r),b=y(ends,r),ink=r.crossings?'#cc4940':r===w?'#117e70':'#608e8a',active=r===w;
  const offset='('+winPair(r.leadDx,r.leadDy,2)+')';
  paths+=`<path d="M142 ${a}L351 ${b}" stroke="${ink}" stroke-width="${active?3.7:2.2}" fill="none" />`;
  marks+=`<circle cx="142" cy="${a}" r="5" fill="#e7ac49" stroke="#925717" stroke-width="1"/><circle cx="351" cy="${b}" r="5" fill="#fff" stroke="${ink}" stroke-width="2.5"/>`;
  marks+=txt(127,a,small(r.wire)+' · '+small(r.windowId),'end',ink,14)+txt(364,b,small(r.pin)+' 脚  '+offset,'start',ink,13);
 }
 return `<svg class="orderSketch" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 510 104" role="img" aria-label="焊窗到封装落点的排序示意">
 <rect x="134" y="12" width="16" height="80" rx="4" fill="#fbecd0"/><rect x="343" y="12" width="16" height="80" rx="4" fill="#deeeea"/>${paths}${marks}</svg>`;
}
function renderMulti(el,focus){
 multiIndex=multiGroup(geometry);
 const s=geometry.summary,groupCount=[...multiIndex.pads.values()].filter(g=>g.length>1).length;
 const chosen=multiIndex.byId.get(selectedWire)||geometry.wires.find(w=>w.pin===selectedPin)||geometry.wires[0];
 multiSelect(chosen);
 el.innerHTML=`<div class="bondLayout multiLayout">
  <section class="panel bondFront">
   <div class="bar"><h2>${icon('chip',19)}键合图 <span class="tag">逐线 · µm</span></h2>
   <div class="group"><button data-a="multiData" class="mini">焊窗与线表</button>${ib('svg','export','下载 SVG 键合图')}${ib('fullBond','expand','放大键合图')}</div></div>
   <div id="canvasBond" class="board"></div>
   <div id="multiDetail"></div>
  </section>
  <section class="panel bondBack">
   <div class="bar"><div class="tabs"><button class="active" data-a="wires">逐线键合<span class="count">${s.total}</span></button><button data-a="cells">IO 单元库</button></div>
    <div class="group"><button class="mini" data-a="setup">资料与规则</button><button class="mini" data-a="plan">规划 PAD 环</button><button class="mini primary" data-a="addLine">${icon('plus',15)}添加线</button></div>
   </div>
   <div class="bondMetrics">${bondMetric('完整投影',s.complete+' / '+s.total,'',s.complete<s.total?'unknown':'good')}${bondMetric('多线 PAD',groupCount,'个')}${bondMetric('交叉或接触',s.crossings,'处',s.crossings?'error':'good')}${bondMetric('最大偏角',fmt(s.maxAngle,2),'°')}</div>
   <div class="filters"><label class="search">${icon('search')}<input type="search" id="bondQuery" placeholder="搜索线号、端口、PAD、焊窗或脚号" aria-label="搜索逐线表" value="${esc(bondSearch)}"></label>
   <select aria-label="筛选线号" id="bondFilter">${options([['','全部键合线'],['parallel','多线 PAD'],['extra','备用脚分接'],['cross','交叉或接触'],['error','有冲突'],['unknown','待核对']],bondFilter)}</select></div>
   <div id="bondScroll"><table><thead><tr>${['线号','端口','PAD','焊窗','脚号','投影 µm','偏角',''].map(s=>'<th>'+s+'</th>').join('')}</tr></thead><tbody></tbody></table></div>
   <div id="bondPages"></div>
  </section>
 </div>`;
 $('#bondQuery').oninput=e=>{bondSearch=e.target.value;bondPage=0;multiRows()};
 $('#bondFilter').onchange=e=>{bondFilter=e.target.value;bondPage=0;multiRows()};
 paintMulti();multiRows(focus);
}
function multiRows(focus=false){
 const q=bondSearch.trim().toLowerCase();
 const found=geometry.wires.filter(w=>{
  const flag=multiIndex.flags.get(w.wire);
  if(bondFilter&&!({parallel:multiIndex.pads.get(w.pad).length>1,extra:w.primaryPin&&w.pin!==w.primaryPin,cross:w.crossings>0,error:flag==='error',unknown:flag==='unknown'})[bondFilter])return false;
  return !q||[w.wire,...w.ports,w.pad,w.windowId,w.pin,w.window?.cell,w.window?.instance].join(' ').toLowerCase().includes(q);
 });
 const per=64,max=Math.max(1,Math.ceil(found.length/per)),index=found.findIndex(w=>w.wire===selectedWire);
 if(focus&&index>=0)bondPage=Math.floor(index/per);
 bondPage=Math.max(0,Math.min(bondPage,max-1));
 const display=found.slice(bondPage*per,(bondPage+1)*per);
 if(display.length&&!display.some(w=>w.wire===selectedWire)){multiSelect(display[0]);paintMulti()}
 $('#bondScroll tbody').innerHTML=display.map(w=>{
  const active=w.wire===selectedWire,flag=multiIndex.flags.get(w.wire)||'',extra=w.primaryPin&&w.pin!==w.primaryPin;
  return `<tr data-a="multiRow" data-wire="${esc(w.wire)}" tabindex="0" aria-selected="${active}" class="${active?'selected':''}">
   <td class="id" title="${esc(w.wire)}"><i class="dot ${flag}"></i>${esc(w.wire)}</td>
   ${planCell(w.ports.join(' / ')||'—','id')}${planCell(w.pad,'mono')}${planCell(w.windowId,'mono')}${planCell(w.pin,extra?'mono extraPin':'mono')}
   ${planCell(fmt(w.length,2),'mono '+flag)}${planCell(w.angle==null?'—':fmt(w.angle,2)+'°','mono')}
   <td>${ib('editLine','edit','编辑 '+esc(w.wire))}</td></tr>`;
 }).join('')||'<tr><td class="empty" colspan="8">没有匹配的键合线。可添加线或修改筛选条件。</td></tr>';
 $('#bondPages').innerHTML=`<span>${found.length} / ${geometry.wires.length} 根线　${multiIndex.pads.size} 个 PAD</span><div class="group">${max>1?ib('linePrev','left','上一页','',!bondPage)+(bondPage+1)+' / '+max+ib('lineNext','right','下一页','',bondPage+1>=max):''}<button data-a="bondCSV" class="link">${icon('export',15)}键合明细</button></div>`;
 const scroll=$('#bondScroll'),active=$('#bondScroll tr.selected');
 scroll.scrollTop=focus&&active?active.offsetTop-$('#bondScroll thead').offsetTop-scroll.clientHeight/2:0;
}
function paintMulti(){
 $('#canvasBond').innerHTML=bondingSVG(project,geometry,issues,{wireId:selectedWire,interactive:true});
 const w=multiIndex.byId.get(selectedWire),el=$('#multiDetail');
 if(!w){el.innerHTML='<div class="orderEmpty">逐线表为空。请为焊窗指定线号和落点。</div>';return}
 const group=multiIndex.pads.get(w.pad),mate=mateOf(group,w);
 const title=w.ports.join(' / ')+' · '+w.pad;
 el.innerHTML=`<div class="multiHead"><b class="ellipsis" title="${esc(title)}">${esc(title)}</b>
 <span>${group.length} 根线</span><div class="group">${mate&&w.length>0?'<button data-a="swapLines" class="mini tint">交换落点</button>':''}<button data-a="editLine" class="mini">编辑线</button></div></div>
 <div class="multiOrder">${multiOrder(group,w,bondPads.get(w.pad))}</div>
 <div class="multiCoords"><span class="ellipsis">${esc(w.wire)}　${winPair(w.x1,w.y1)} → ${winPair(w.x2,w.y2)}</span><small>${group.length>4?'最多示意 4 根':'落点偏移示意'} · µm</small></div>`;
}
function locateMulti(issue){
 physical=true;powerMode=oaMode=false;clearBondFilters();
 const w=geometry.wires.find(w=>issue.wires?.includes(w.wire))||geometry.wires.find(w=>issue.pads?.includes(w.pad));
 if(w)multiSelect(w);
 render(true);$('#bondSpace').scrollIntoView({block:'nearest'});
 if(!w&&issue.code==='WIRE_PRIMARY_MISSING')editLine(null,issue.pads?.[0]);
}
const multiActions={
 multiData:()=>oaSetup('wires'),addLine:()=>editLine(null),
 multiRow:b=>{
  multiSelect(multiIndex.byId.get(b.dataset.wire));paintMulti();
  for(const row of $('#bondScroll tbody').querySelectorAll('tr[data-wire]')){
   row.classList.toggle('selected',row===b);row.setAttribute('aria-selected',String(row===b));
  }
 },
 editLine:b=>editLine(b.closest('[data-wire]')?.dataset.wire||selectedWire),
 swapLines:()=>swapDialog(),linePrev:()=>{bondPage--;multiRows()},lineNext:()=>{bondPage++;multiRows()}
};
