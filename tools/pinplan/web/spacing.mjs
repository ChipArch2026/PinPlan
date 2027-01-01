let spPeer='',spFilter='',spQuery='',spPage=0,spPairs=false;
function spResults(){return swOn?geometry.sweep:geometry.spacing}
function resetSpacing(){spPeer=spFilter=spQuery='';spPage=0;spPairs=false}
function openSpacing(id=selectedWire,peer=''){
 if(!project.wireSpacing)return spData();
 clearBondFilters();resetSpacing();physical=true;powerMode=oaMode=false;bondTab='spacing';
 const rows=spResults().rows;
 landSelect(rows.find(r=>r.wire===id)||rows.find(r=>r.status==='error')||rows[0]);
 spPeer=peer;render(true);
}
function spSave(next,id,message,swept=swOn){
 if(!next)return;
 const w=next.oa.wires.find(r=>r.wire===id)||next.oa.wires[0];
 commit(next,message,{swOn:swept,spView:!!next.wireSpacing,projView:!next.wireSpacing,sample:false,pin:w?.pin||'',wire:w?.wire||''},true);
}
function spData(){
 if(!project.projection)throw Error('请先提供逐线公差表并启用投影检查。');
 const id=selectedWire,state={busy:false,candidate:null},map=new Map((project.wireSpacing||[]).map(r=>[r.wire,r]));
 const template=()=>project.oa.wires.map(({wire})=>map.get(wire)||{wire});
 show('线径与净距规则',`<p>每根线一行，单位 µm。diameter 填考虑工艺偏差后的最大线径，minGap 填线身外缘之间所需的最小净距。每对线取两条规则中较严的一条。空白保留为待定。</p>
 <div class="group dataset"><button class="mini" data-a="spFile">${icon('import',14)}读取 CSV</button><button class="mini link" data-a="spTemplate">下载示例</button>
 <button class="mini link" data-a="spBlank">按当前线号建表</button><input id="spFile" type="file" accept=".csv,.txt,.tsv" hidden></div>
 <textarea rows="10" spellcheck="false" id="spText" aria-label="线距规则 CSV">${esc(spacingCSV(project.wireSpacing||template()))}</textarea>
 <small id="spReceipt">检查后整表替换。线径与焊球直径分开设置，来源可填线材规范及版次。</small>
 <div id="dualReview" class="note" hidden></div>`,{
  spTemplate:()=>download('wire-spacing.csv',spacingCSV(spacingExample(ppMultiOA,ppMultiTable).wireSpacing)),
  spFile:()=>$('#spFile').click(),
  spBlank(){
   invalidate();area.value=spacingCSV(template());
   $('#spReceipt').textContent='已按当前逐线表列出线号，保留已有的对应线距规则。';
  },
  spOff:()=>confirmChange('移除线距规则','关闭线间净距检查并移除已启用的线扫、三维线弧和封装结构规则。保留逐线公差、投影范围与两端焊点净距检查。可撤销。',()=>{
   const {wireSpacing,wireSweep,wireLoops,packageSpace,assembly,anchors,...next}=project;spSave(next,id,'已移除线距规则，保留投影检查');
  },'移除线距规则'),
  submit(){
   if(state.busy)throw Error('文件仍在读取。');
   invalidate();
   const p=normalizeProject({...project,wireSpacing:parseSpacingCSV(area.value)});
   dualReview(p,'',$('#dualReview'));state.candidate=p;
  },
  dualApply:()=>{if(!state.busy)spSave(state.candidate,id,'已更新线距规则，完成全工程检查')}
 },'检查预览',project.wireSpacing?'<button class="mini link danger" data-a="spOff">移除线距规则</button>':'','wide');
 const {area,invalidate}=bindDualCSV('sp','线距规则表',state,parseSpacingCSV,spacingCSV);
}
function spEdit(){
 const id=selectedWire,prev=project.wireSpacing.find(r=>r.wire===id);
 let candidate=null;
 show('编辑线距规则 · '+id,`<div class="dualForm"><div class="fields">
 ${geoInput('sp-diameter','最大线径 (µm)',prev?.diameter)}${geoInput('sp-minGap','最小线间净距 (µm)',prev?.minGap)}</div>
 <label class="spSource">资料来源（选填）<input id="sp-source" maxlength="128" value="${esc(prev?.source)}" placeholder="如线材规范及版次" autocomplete="off"></label>
 <p>最大线径须为正，包含线材制造偏差。净距可填 0，每对线取较严要求。空白表示待定。</p></div>
 <div class="note" id="dualReview" hidden></div>`,{
  submit(){
   invalidate();
   const row={wire:id,diameter:$('#sp-diameter').value,minGap:$('#sp-minGap').value,source:$('#sp-source').value};
   const wireSpacing=prev?project.wireSpacing.map(v=>v===prev?row:v):[...project.wireSpacing,row];
   const p=normalizeProject({...project,wireSpacing});dualReview(p,id,$('#dualReview'));candidate=p;
  },
  dualApply:()=>spSave(candidate,id,'已更新 '+id+' 的线距规则')
 },'检查预览','','wide');
 function invalidate(){candidate=null;$('#dualReview').hidden=true;$('.msg').hidden=true}
 for(const el of modal.querySelectorAll('input'))el.oninput=invalidate;
}
function spPreview(){
 const fit=swOn?fitSweep:fitSpacing,getPair=swOn?sweepPair:spacingPair,draw=swOn?sweepDrawing:spacingDrawing;
 const id=selectedWire,{project:next,method,review,before}=fit(project,id);
 const point=g=>({...projParts(g,id),pair:getPair(g,id,before.peer),g});
 const a=point(geometry),b=point(review.geometry);
 const fig=(title,v)=>`<div><b>${title}</b><div class="projMini">${draw(v.g,v.pair)}</div></div>`;
 const items=[
  ['裸片偏移 X / Y',v=>winPair(v.die.dx,v.die.dy,4)],['封装偏移 X / Y',v=>winPair(v.w.leadDx,v.w.leadDy,4)],
  [swOn?'线扫前净距':'标称净距',v=>landNum(swOn?v.pair.baseGap:v.pair.nominalGap)],[swOn?'计入线扫的净距下界':'最坏净距',v=>landNum(v.pair.gap)],
  ['线间余量',v=>landSigned(v.pair.margin)],['双端焊点最坏余量',v=>landSigned(v.tol.margin)],
  ['最大投影长度 / 偏角',v=>landNum(v.r.maxLength)+' / '+landNum(v.r.maxAngle)+'°'],
  [swOn?'全工程风险线对':'全工程冲突线对',v=>(swOn?v.g.sweep:v.g.spacing).summary.failedPairs+' 对']
 ];
 const rows=items.map(([name,fn])=>'<tr>'+[name,fn(a),fn(b)].map(v=>planCell(v)).join('')+'</tr>').join('');
 const total=overview(next,review.issues),s=(swOn?b.g.sweep:b.g.spacing).summary;
 show((swOn?'线扫调整预览 · ':'线距调整预览 · ')+id+' / '+before.peer,`<div class="dualCompare">${fig('当前',a)}${fig('候选',b)}</div>
 ${powerTable(['长度单位 µm','当前','候选'],rows,'')}
 <div class="note">${esc(id)} · ${esc(method)}。仅改所选线的偏移，保留其他线、线径、公差与全部限值。${swOn?`两线偏移上限之和仍为 ${landNum(a.pair.totalSweep)} µm。`:''}<br>已核对 ${s.checkedPairs} / ${s.pairs} 对。全工程 ${total.errors} 项冲突，${total.unknowns} 项待定。可按 Ctrl+Z 撤销。</div>`,
 {submit:()=>spSave(next,id,'已调整 '+id+(swOn?'，完成线扫、净距、投影与两端复核':'，完成线间净距、投影与两端复核'))},'应用到本地工程','','large dualPreview');
}
function spPairTag(v){return swOn?v?.newRisk:v?.status==='error'&&v.nominalGap!=null&&v.required!=null&&v.nominalGap+1e-7>=v.required}
function paintSpacing(){
 const g=geometry,data=spResults(),r=data.rows.find(v=>v.wire===selectedWire);
 if(!r)return;
 if(!data.rows.some(v=>v.wire===spPeer&&spPeer!==r.wire))spPeer=spacingNeighbor(g,r);
 const q=data.rows.find(v=>v.wire===spPeer),pair=(swOn?sweepPair:spacingPair)(g,r.wire,spPeer);
 const peers=data.rows.filter(v=>v!==r).map(v=>[v.wire,v.wire+(v.wire===r.peer?' · 最紧':v.wire===r.nearest?' · 最近':'')]);
 const tone=v=>v==null?'unknown':v< -1e-7?'error':'good';
 const req=pair?.required;
 const row=(title,x,y,signed=false)=>{
  const cell=v=>`<b class="${signed?tone(v):''}">${signed?landSigned(v):landNum(v)}</b>`;
  return `<span>${title}</span>${cell(x)}${cell(y)}`;
 };
 const baseGap=swOn?pair?.baseGap:pair?.nominalGap,slack=req!=null&&baseGap!=null?baseGap-req:null;
 if(swOn)return paintSweep(g,r,q,pair,peers,row,slack);
 const header=spPairTag(pair)?'<span class="spAdded">公差新增冲突</span>':pair?landBadge(pair):'';
 $('#spFocus').innerHTML=`<div class="bar dualToolbar projToolbar spToolbar"><div class="dualName">
  <h2>${icon('chip',19)}<span class="ellipsis" title="${esc(r.wire)}">${esc(r.wire)}</span></h2>
  ${landBadge(r)}<span class="dualWireMeta ellipsis">${esc(r.pad)}　→　${esc(r.pin)} 号脚</span></div>
  <div class="group"><button class="mini tint" data-a="lpOpen">${project.wireLoops?'三维线弧':'启用三维线弧'}</button><button class="mini tint" data-a="swOpen">${project.wireSweep?'计入线扫':'启用线扫'}</button><button class="mini link" data-a="projOpen">投影范围 ${icon('right',13)}</button><button class="mini link" data-a="dual">双端净距 ${icon('right',13)}</button>
   <button class="mini" data-a="spData">线距表</button><button class="mini ${r.status==='unknown'?'primary':''}" data-a="spEdit">编辑线径</button>
   <button class="mini" data-a="dualEdit">编辑两端</button>
   ${r.status==='error'?'<button class="mini primary" data-a="spFit">'+icon('auto',14)+'调整预览</button>':''}</div></div>
  <div class="spBody"><div class="spLeft"><div class="dualArt">${spacingDrawing(g,pair)}</div>
  <div class="spCaption"><span class="ellipsis" title="${esc(r.source)}"><i></i>${esc(r.wire)}　Ø ${landNum(r.diameter)} µm</span>
  ${q?`<span class="ellipsis" title="${esc(q.source)}"><i></i>${esc(q.wire)}　Ø ${landNum(q.diameter)} µm</span>`:''}<span>浅色为位移包络</span></div></div>
  <div class="spReadings"><div class="spChooser"><label>对照线 <select id="spPeer" ${q?'':'disabled'}>${options(peers,spPeer)}</select></label>
  ${q?`<button class="mini link" data-a="spSwap">切换到 ${esc(q.wire)} ${icon('right',13)}</button>`:''}${header}</div>
  <div class="spGrid"><span>单位 µm</span><strong>标称</strong><strong>计入位移</strong>
  ${row('中心线最短距离',pair?.nominalDistance,pair?.distance)}
  ${row('线身外缘净距',pair?.nominalGap,pair?.gap)}
  ${row('净距余量',slack,pair?.margin,true)}</div>
  <div class="spRule">${pair?`<span>要求 <b>≥ ${landNum(req)} µm</b></span><span class="ellipsis">两线分别要求 ${landNum(r.minGap)} / ${landNum(q.minGap)} µm</span>`:'暂无可核对线对'}
  ${r.peer&&r.peer!==spPeer?'<button class="mini link" data-a="spWorst">查看最紧</button>':''}</div>
  <div class="spFoot">${pair?.status==='error'&&pair.margin==null?'已知参数已能确认冲突，仍需补齐资料。':pair&&req==null?'净距要求待补充':pair?.gap==null?'线径、位移或端点资料待核对':pair.gap< -1e-7?'线身投影发生重叠':spPairTag(pair)?'标称净距合格，位移后可能不足。':pair.status==='error'?'标称净距已低于要求。':'该线对的最坏净距满足要求。'} <span class="ellipsis" title="${esc(r.source)}">${esc(r.source||'来源未填')}</span></div>
  </div></div>`;
 $('#spPeer').onchange=e=>spChoose(e.target.value);
}
function spChoose(peer){
 spPeer=peer;
 if(!spPairs)return paintSpacing();
 const present=spResults().pairs.some(r=>r.wireA===selectedWire&&r.wireB===peer||r.wireB===selectedWire&&r.wireA===peer);
 if(!present)return openSpacing(selectedWire,peer);
 spQuery=spFilter='';render(true);
}
function renderSpacing(el){
 const {summary:s}=spResults();
 const headings=swOn?(spPairs?['线号 A','线号 B','偏移上限之和','中心距下界','线扫前净距','净距下界','要求','余量','线对状态']:['线号','PAD / 脚号','线扫上限','最近邻线','最紧邻线','线扫前净距','净距下界','要求','余量','线扫状态']):null;
 el.innerHTML=`<div class="dualLayout spLayout"><section class="panel" id="spFocus"></section>
 <section class="panel dualList"><div class="bar"><div class="dualTotals">
  <div class="tolToggle" role="group" aria-label="线距列表"><button class="mini" data-a="spWires" aria-pressed="${!spPairs}">逐线</button><button class="mini" data-a="spPairs" aria-pressed="${spPairs}">线对</button></div>
  <span>通过 <b class="good">${s.ok} / ${s.total}</b> 根</span><span>${swOn?'风险':'冲突'} <b class="${s.failedPairs?'error':''}">${s.failedPairs}</b> 对</span>
  <span>待核对 <b class="${s.unknownPairs?'unknown':''}">${s.unknownPairs}</b> 对</span>
  <span>最小已知余量 <b class="${s.minMargin< -1e-7?'error':''}">${landSigned(s.minMargin)}</b> µm</span></div>
 <div class="filters"><label class="search">${icon('search',15)}<input type="search" id="spQuery" aria-label="搜索线距" placeholder="查找线号、PAD、端口或脚号" value="${esc(spQuery)}"></label>
 <select id="spFilter" aria-label="筛选线距">${options([['',spPairs?'全部线对':'全部线号'],['error',swOn?'有风险':'有冲突'],...(spPairs?[['added',swOn?'线扫新增风险':'公差新增冲突']]:[]),['unknown','待定'],['ok','已通过']],spFilter)}</select></div></div>
 <div id="spScroll"><table><thead><tr>${(headings||(spPairs?['线号 A','线号 B','标称中心距','最坏中心距','标称净距','最坏净距','要求','余量','线对状态']:['线号','PAD / 脚号','线径','最近邻线','最紧邻线','标称净距','最坏净距','要求','余量','线距状态'])).map(h=>'<th>'+h+'</th>').join('')}</tr></thead><tbody></tbody></table></div>
 <div id="spPages" class="bar"><span id="spCount"></span><span>已核对 ${s.checkedPairs} / ${s.pairs} 对　${swOn?'线扫新增':'公差新增'} ${s.newFailures} 对</span>
 <div class="group"><span>长度 µm</span><button class="mini link" data-a="spCSV">${icon('export',15)}${spPairs?'线对明细':'逐线明细'}</button></div></div>
 ${s.omittedPairs?`<div class="note">列表和线对明细保留前 8192 对。另有 ${s.omittedPairs} 对已计入全量检查与逐线最紧余量，可在逐线视图切换对照线。</div>`:''}</section></div>`;
 $('#spFilter').onchange=e=>{spFilter=e.target.value;spPage=0;spTable()};
 $('#spQuery').oninput=e=>{spQuery=e.target.value;spPage=0;spTable()};
 spTable(true);
}
function spTable(focus=false){
 const data=spResults(),all=spPairs?data.pairs:data.rows,q=spQuery.trim().toLowerCase();
 const matches=new Set(geometry.wires.filter(w=>!q||[w.wire,w.pad,w.pin,...w.ports].some(v=>v.toLowerCase().includes(q))).map(r=>r.wire));
 const rows=all.filter(r=>(spFilter==='added'?spPairTag(r):!spFilter||r.status===spFilter)&&
  (spPairs?matches.has(r.wireA)||matches.has(r.wireB):matches.has(r.wire)));
 const current=r=>spPairs?(r.wireA===selectedWire&&r.wireB===spPeer||r.wireA===spPeer&&r.wireB===selectedWire):r.wire===selectedWire;
 const per=64,max=Math.ceil(rows.length/per)||1,pos=rows.findIndex(current);
 if(focus&&pos>=0)spPage=Math.floor(pos/per);
 spPage=Math.max(0,Math.min(spPage,max-1));
 const page=rows.slice(spPage*per,(spPage+1)*per);
 if(page.length&&!page.some(current)){
  if(spPairs){
   spPeer=page[0].wireB;landSelect(spResults().rows.find(r=>r.wire===page[0].wireA));
  }else{spPeer='';landSelect(page[0])}
 }
 const field=v=>planCell(landNum(v)),idCell=(v,s)=>`<td class="id" title="${esc(v)}"><i class="dot ${s}"></i>${esc(v)}</td>`;
 $('#spScroll tbody').innerHTML=page.map(r=>{
  const on=current(r);
  const a=spPairs?r.wireA:r.wire,b=spPairs?r.wireB:'';
  const columns=spPairs?planCell(b)+field(swOn?r.totalSweep:r.nominalDistance)+field(r.distance):
   planCell(r.pad+' / '+r.pin)+field(swOn?r.maxSweep:r.diameter)+planCell(r.nearest||'—')+planCell(r.peer||'—');
  return `<tr data-a="spRow" data-id="${esc(a)}" data-peer="${esc(b)}" tabindex="0" aria-selected="${on}" class="${on?'selected':''}">
   ${idCell(a,r.status)}${columns}${field(swOn?r.baseGap:r.nominalGap)}${field(spPairs?r.gap:r.worstGap)}${field(r.required)}
   ${planCell(landSigned(r.margin),r.margin< -1e-7?'error':'')}<td>${swOn?swBadge(r):landBadge(r)}</td></tr>`;
 }).join('')||'<tr><td class="empty" colspan="10">没有匹配项。</td></tr>';
 $('#spScroll').classList.toggle('asPairs',spPairs);
 $('#spCount').innerHTML=`${rows.length} / ${all.length} ${spPairs?'对':'根'} ${max>1?ib('spPrev','left','上一页','',!spPage)+(spPage+1)+' / '+max+ib('spNext','right','下一页','',spPage>=max-1):''}`;
 const scroll=$('#spScroll'),selected=$('#spScroll .selected');
 scroll.scrollTop=focus&&selected?selected.offsetTop-$('#spScroll thead').offsetTop-scroll.clientHeight/2:0;
 if(page.length)paintSpacing();
 else $('#spFocus').innerHTML='<div class="dualEmpty">没有匹配项。 <button data-a="spOpen" class="mini">清除筛选</button><button data-a="'+(swOn?'swData':'spData')+'" class="mini">'+(swOn?'线扫表':'线距表')+'</button></div>';
}
function spMode(pairs){
 if(pairs===spPairs)return;
 const keep=spPeer;resetSpacing();spPeer=keep;spPairs=pairs;render(true);
}
function spHelp(){
 show('线身外缘之间还剩多少空间',`<p>点“线距表”可下载模板、按当前线号建表或导入 CSV。点“编辑线径”只改所选线。线径应包含线材制造偏差，与两端焊球尺寸分开填写。</p>
 <h3>读懂最坏净距</h3><p>上图将所选线旋转为水平方向，两条线按同一比例绘制。下图按最坏中心距和两条线的最大直径局部放大。两根线的中心投影即使没有相交，外缘间也可能没有足够间隙。</p>
 <p>净距 = 中心线最短距离 − 两根线的半径之和。标称和最坏列使用同一组最大线径。最坏中心距取两条线各自位移包络之间的最短距离，最低为零。负净距表示投影重叠。最小净距要求取双方较大值。</p>
 <h3>最近邻线和最紧邻线</h3><p>最近邻线对应最小净距，最紧邻线对应最小余量。逐线表按最紧邻线列数值。切到“线对”可查看每对的计算结果，或在逐线视图指定对照线。缺值时请同时看待核对对数。</p>
 <h3>试一次单线调整</h3><p>选择 B26A，点“调整预览”，对照最紧线对与两端焊点余量。应用后可按 Ctrl+Z 撤销。通过“导出”保存工程和结果。</p>
 <div class="note">使用顶视直线投影、独立球心位移和等直径线身。此页只核对二维线距。线扫和三维线弧可分别启用。示例规则为合成数据。</div>`,{},'','','wide');
}
const spActions={
 spOpen:()=>openSpacing(),spData,spEdit,spFit:spPreview,
 spSwap:()=>openSpacing(spPeer,selectedWire),spWorst:()=>spChoose(spResults().rows.find(r=>r.wire===selectedWire).peer),
 spWires:()=>spMode(false),spPairs:()=>spMode(true),
 spRow:b=>{
  const row=spResults().rows.find(r=>r.wire===b.dataset.id);if(!row)return;
  landSelect(row);spPeer=b.dataset.peer;
  for(const tr of document.querySelectorAll('#spScroll tr[data-id]')){
   const on=tr===b;tr.classList.toggle('selected',on);tr.setAttribute('aria-selected',on);
  }
  paintSpacing();
 },
 spPrev:()=>{spPage--;spTable()},spNext:()=>{spPage++;spTable()},
 spCSV:()=>swOn?swExport():spPairs?download('spacing-pairs.csv',spacingPairsCSV(geometry.spacing)):download('spacing-check.csv',spacingCheckCSV(geometry.spacing))
};
