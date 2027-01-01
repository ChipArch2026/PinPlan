let lpPeer='',lpFilter='',lpQuery='',lpPage=0,lpPairs=false,lpView={};
function resetLoops(){lpPeer=lpFilter=lpQuery='';lpPage=0;lpPairs=false;lpView={}}
function openLoops(id=selectedWire,peer=''){
 if(!project.wireLoops)return lpData();
 clearBondFilters();resetLoops();physical=true;powerMode=oaMode=false;bondTab='loops';
 const rows=geometry.loops.rows;
 landSelect(rows.find(r=>r.wire===id)||rows.find(r=>r.status==='error')||rows[0]);
 lpPeer=peer;render(true);
}
function lpSave(next,id,message){
 if(!next)return;
 const w=next.oa.wires.find(r=>r.wire===id)||next.oa.wires[0];
 commit(next,message,{anView:bondTab==='anchors'&&!!next.anchors,anKey,anReverse,amView:bondTab==='assembly'&&!!next.assembly,amMode,amPeer,csView:bondTab==='space'&&!!next.packageSpace,structure:csPeer,lpView:!!next.wireLoops,spView:!next.wireLoops,sample:false,pin:w?.pin||'',wire:w?.wire||''},true);
}
function lpData(){
 if(!project.wireSpacing)throw Error('请先提供逐线线径与净距规则。');
 const id=selectedWire,state={busy:false,candidate:null},map=new Map((project.wireLoops||[]).map(r=>[r.wire,r]));
 const template=()=>project.oa.wires.map(({wire})=>map.get(wire)||{wire});
 show('三维线弧表',`<p>单位 µm，每根线一行。两端 XY 取现有焊点，dieZ 和 landZ 填绝对高度。points 仅填中间点，沿裸片到封装方向用竖线分隔，例如 1280 -1062.125 220|1450 -1210 150。弧高从较高端点算起。</p>
 <div class="group dataset"><button class="mini" data-a="lpFile">${icon('import',14)}读取 CSV</button><button class="mini link" data-a="lpTemplate">下载示例</button>
 <button class="mini link" data-a="lpBlank">按当前线号建表</button><input id="lpFile" type="file" accept=".csv,.txt,.tsv" hidden></div>
 <textarea rows="8" spellcheck="false" id="lpText" aria-label="三维线弧 CSV">${esc(loopCSV(project.wireLoops||template()))}</textarea>
 <small id="lpReceipt">检查后整表替换。minHeight、maxHeight 为弧高上下限。留空表示待定。</small>
 <div id="dualReview" class="note" hidden></div>`,{
  lpTemplate:()=>download('wire-loops.csv',loopCSV(loopExample(ppMultiOA,ppMultiTable).wireLoops)),
  lpFile:()=>$('#lpFile').click(),
  lpBlank(){
   invalidate();area.value=loopCSV(template());
   $('#lpReceipt').textContent='已列出当前线号，保留已有的对应线弧。';
  },
  lpOff:()=>confirmChange('移除三维线弧','移除三维线弧及关联的封装结构表。保留所有二维检查与线径规则，可撤销。',()=>{
   const {wireLoops,packageSpace,assembly,anchors,...next}=project;lpSave(next,id,'已移除三维线弧，保留原二维检查');
  },'移除三维线弧'),
  submit(){
   if(state.busy)throw Error('文件仍在读取。');
   invalidate();
   const p=normalizeProject({...project,wireLoops:parseLoopCSV(area.value)});
   dualReview(p,'',$('#dualReview'));state.candidate=p;
  },
  dualApply:()=>{if(!state.busy)lpSave(state.candidate,id,'已更新三维线弧并复核全工程')}
 },'检查预览',project.wireLoops?'<button class="mini link danger" data-a="lpOff">移除三维线弧</button>':'','wide');
 const {area,invalidate}=bindDualCSV('lp','三维线弧表',state,parseLoopCSV,loopCSV);
}
function lpEdit(){
 const id=selectedWire,prev=project.wireLoops.find(r=>r.wire===id);
 const w=geometry.wires.find(r=>r.wire===id);
 let candidate=null;
 show('编辑三维线弧 · '+id,`<div class="dualForm lpForm">
 <p>裸片端 XY (${landNum(w.x1)}, ${landNum(w.y1)})　→　封装端 XY (${landNum(w.x2)}, ${landNum(w.y2)})。各点使用相同绝对坐标系，单位 µm。</p>
 <div class="fields">${['dieZ','landZ','minHeight','maxHeight'].map((k,i)=>geoInput('lp-'+k,['裸片端 Z','封装端 Z','最小弧高','最大弧高'][i],prev?.[k])).join('')}</div>
 <label class="spSource">中间点 XYZ，按裸片到封装顺序
 <textarea rows="3" id="lp-points" placeholder="1280 -1062.125 220" spellcheck="false">${esc(loopPathText(prev?.points))}</textarea></label>
 <small>每点填 X Y Z，点与点用竖线或换行分隔。填 1 至 16 个点，缺资料时留空。弧高为最高点 Z 与较高端点 Z 之差。</small>
 <label class="spSource">资料来源（选填）<input id="lp-source" maxlength="128" value="${esc(prev?.source)}" autocomplete="off"></label></div>
 <div class="note" id="dualReview" hidden></div>`,{
  submit(){
   invalidate();
   const raw=$('#lp-points').value.trim();
   const points=raw?raw.split(/\||\r?\n/).map(s=>s.trim().split(/[ \t]+/)):null;
   const row={wire:id,points,source:$('#lp-source').value};
   for(const k of ['dieZ','landZ','minHeight','maxHeight'])row[k]=$('#lp-'+k).value;
   const wireLoops=prev?project.wireLoops.map(v=>v===prev?row:v):[...project.wireLoops,row];
   const p=normalizeProject({...project,wireLoops});dualReview(p,id,$('#dualReview'));candidate=p;
  },
  dualApply:()=>lpSave(candidate,id,'已更新 '+id+' 的三维线弧')
 },'检查预览','','wide');
 function invalidate(){candidate=null;$('#dualReview').hidden=true;$('.msg').hidden=true}
 for(const el of modal.querySelectorAll('input,textarea'))el.oninput=invalidate;
}
function lpPreview(){
 const id=selectedWire,{project:next,method,review,before}=fitLoop(project,id);
 const peer=before.peer||loopNeighbor(geometry,before);
 const data=g=>({g,r:g.loops.rows.find(t=>t.wire===id),q:loopPair(g,id,peer)});
 const a=data(geometry),b=data(review.geometry);
 const fig=(title,v)=>`<div><b>${title}</b><div class="projMini">${loopDrawing(v.g,v.q,{},id)}</div></div>`;
 const items=[
  ['中间点 Z',v=>v.r.path.slice(1,-1).map(p=>landNum(p[2])).join(' / ')],
  ['弧高',v=>landNum(v.r.height)],['弧高余量',v=>landSigned(v.r.heightMargin)],
  ['三维线长',v=>landNum(v.r.length)],['空间净距',v=>landNum(v.q?.gap)],
  ['净距余量',v=>landSigned(v.q?.margin)],['全工程超高或过低 / 净距冲突',v=>v.g.loops.summary.heightErrors+' 根 / '+v.g.loops.summary.failedPairs+' 对']
 ];
 const rows=items.map(([name,fn])=>'<tr>'+[name,fn(a),fn(b)].map(v=>planCell(v)).join('')+'</tr>').join('');
 const total=overview(next,review.issues),s=b.g.loops.summary;
 show('线弧调整预览 · '+id+(peer?' / '+peer:''),`<div class="dualCompare">${fig('当前',a)}${fig('候选',b)}</div>
 ${powerTable(['长度单位 µm','当前','候选'],rows,'')}
 <div class="note">${esc(id)} · ${esc(method)}。保留两端坐标、中间点 XY、线径、限值与其他线。<br>已核对 ${s.checkedPairs} / ${s.pairs} 对。全工程 ${total.errors} 项冲突，${total.unknowns} 项待定。可按 Ctrl+Z 撤销。</div>`,
 {submit:()=>lpSave(next,id,'已调整 '+id+'，完成线弧与原约束复核')},'应用到本地工程','','large dualPreview');
}
function lpValue(v,signed=false){
 const value=signed?landSigned(v):landNum(v);
 const cls=v==null?'unknown':signed?(v< -1e-7?'error':'good'):'';
 return `<b class="${cls}">${value}</b>`;
}
function lpXYZ(p){return p?p.map(x=>landNum(x)).join('，'):'—'}
function lpChoose(peer){
 lpPeer=peer;
 if(!lpPairs)return paintLoops();
 if(!geometry.loops.pairs.some(r=>r.wireA===selectedWire&&r.wireB===peer||r.wireB===selectedWire&&r.wireA===peer))
  return openLoops(selectedWire,peer);
 lpQuery=lpFilter='';render(true);
}
function lpSetView(key){
 lpView=key==='near'?{near:true}:key==='top'?{yaw:0,pitch:Math.PI/2}:key==='side'?{yaw:0,pitch:0}:{};
 lpView.key=key;lpRedraw();
}
function lpRedraw(){
 const box=$('#lpScene');if(!box)return;
 const pair=loopPair(geometry,selectedWire,lpPeer);
 if(!pair?.pointA&&lpView.near)lpView={};
 box.innerHTML=loopDrawing(geometry,pair,lpView,selectedWire);
 box.classList.toggle('magnify',!!lpView.near);
 $('#lpFocus .lpTools small').textContent=lpView.near?'局部等比例 · 双击复位':'拖动旋转 · 双击复位';
 $('#lpLegendHint').textContent=lpView.near?'虚线标示中心线':pair?.pointA?'圆环标示最近点':'最近点待核对';
 for(const b of document.querySelectorAll('#lpFocus [data-a="lpView"]'))b.setAttribute('aria-pressed',String((lpView.key||'iso')===b.dataset.key));
}
function lpOrbit(box){
 let drag;
 const rotate=(yaw,pitch)=>{lpView={yaw,pitch:Math.min(Math.PI/2,Math.max(0,pitch)),key:'orbit'};lpRedraw()};
 box.onpointerdown=e=>{
  if(lpView.near||e.button!==0)return;
  drag={x:e.clientX,y:e.clientY,yaw:lpView.yaw??.32,pitch:lpView.pitch??.59};box.setPointerCapture(e.pointerId);
 };
 box.onpointermove=e=>{if(drag&&box.hasPointerCapture(e.pointerId))rotate(drag.yaw+(e.clientX-drag.x)*.009,drag.pitch+(e.clientY-drag.y)*.009)};
 box.onlostpointercapture=box.onpointercancel=()=>{drag=null};
 box.onkeydown=e=>{
  if(e.key==='Home'){e.preventDefault();return lpSetView('iso')}
  const dir={ArrowUp:[0,.09],ArrowDown:[0,-.09],ArrowLeft:[-.12,0],ArrowRight:[.12,0]}[e.key];
  if(!dir||lpView.near)return;
  e.preventDefault();rotate((lpView.yaw??.32)+dir[0],(lpView.pitch??.59)+dir[1]);
 };
}
function paintLoops(){
 const g=geometry,data=g.loops,r=data.rows.find(v=>v.wire===selectedWire);
 if(!r)return;
 if(!data.rows.some(v=>v.wire===lpPeer&&lpPeer!==r.wire))lpPeer=loopNeighbor(g,r);
 const q=data.rows.find(v=>v.wire===lpPeer),pair=loopPair(g,r.wire,lpPeer);
 const peers=data.rows.filter(v=>v!==r).map(v=>[v.wire,v.wire+(v.wire===r.peer?' · 最紧':v.wire===r.nearest?' · 最近':'')]);
 const witness=(v,p,i)=>`<div><span class="ellipsis" title="${esc(v.wire)}">${esc(v.wire)}</span><span>${i?'第 '+i+' 段':'待定'}</span><b>${lpXYZ(p)}</b></div>`;
 const legend=v=>`<span class="ellipsis" title="${esc(v.source)}"><i></i>${esc(v.wire)}　Ø ${landNum(g.spacing.rows.find(u=>u.wire===v.wire).diameter)} µm</span>`;
 const limits=landNum(r.minHeight)+' – '+landNum(r.maxHeight);
 const metric=(title,val,sub,kind)=>`<div class="lpMetric ${kind}"><span>${title}</span>${lpValue(val)}<small>${sub}</small></div>`;
 const tone=n=>n==null?'pending':n< -1e-7?'over':'';
 $('#lpFocus').innerHTML=`<div class="bar dualToolbar projToolbar lpToolbar"><div class="dualName">
  <h2>${icon('chip',19)}<span class="ellipsis" title="${esc(r.wire)}">${esc(r.wire)}</span></h2>
  ${landBadge(r)}<span class="dualWireMeta ellipsis">${esc(r.pad)}　→　${esc(r.pin)} 号脚</span></div>
  <div class="group">${project.assembly?'<button class="mini tint" data-a="amOpen">装配公差</button>':''}<button class="mini tint" data-a="csOpen">${project.packageSpace?'结构净空':'启用结构净空'}</button><button class="mini link" data-a="lpBase">二维检查 ${icon('right',13)}</button>
   <button class="mini" data-a="lpData">线弧表</button><button class="mini ${r.status==='unknown'?'primary':''}" data-a="lpEdit">编辑线弧</button>
   <button class="mini" data-a="dualEdit">编辑两端</button>
   ${r.status==='error'?'<button class="mini primary" data-a="lpFit">'+icon('auto',14)+'调整预览</button>':''}</div></div>
  <div class="lpBody"><div class="lpLeft">
  <div class="lpTools"><div class="tolToggle" role="group" aria-label="线弧视角">${[['iso','三维'],['top','俯视'],['side','侧视'],['near','最近点放大']].map(([k,t])=>`<button class="mini" data-a="lpView" data-key="${k}" ${k==='near'&&!pair?.pointA?'disabled':''}>${t}</button>`).join('')}</div>
  <small>拖动旋转 · 双击复位</small></div>
  <div class="dualArt" id="lpScene" role="group" aria-label="三维线弧，可拖动或按方向键旋转，Home 复位" tabindex="0"></div>
  <div class="spCaption">${legend(r)}${q?legend(q):''}<span id="lpLegendHint">圆环标示最近点</span></div></div>
  <div class="spReadings lpReadings"><div class="spChooser"><label>对照线 <select id="lpPeer" ${q?'':'disabled'}>${options(peers,lpPeer)}</select></label>
  ${q?`<button class="mini link" data-a="lpSwap">切换到 ${esc(q.wire)} ${icon('right',13)}</button>`:''}
  ${r.peer&&r.peer!==lpPeer?'<button class="mini link" data-a="lpWorst">查看最紧</button>':''}
  <span>单位 µm</span></div>
  <div class="lpMetrics">
  ${metric('当前线弧高',r.height,'范围 '+limits,tone(r.heightMargin))}
  ${metric('三维线长',r.length,r.path?r.path.length-1+' 段折线':'路径待补充','')}
  ${metric('空间净距',pair?.gap,'要求 ≥ '+landNum(pair?.required),tone(pair?.margin))}</div>
  <div class="lpMargin"><span>弧高余量 ${lpValue(r.heightMargin,true)}</span><span>净距余量 ${lpValue(pair?.margin,true)}</span></div>
  <div class="lpPoints"><div class="lpPointBar"><strong>中心线最近点 · XYZ</strong><span>中心距 ${lpValue(pair?.distance)}</span></div>
  ${witness(r,pair?.pointA,pair?.segmentA)}${q?witness(q,pair?.pointB,pair?.segmentB):''}</div>
  <div class="spFoot"><span>${!r.path?'当前线弧坐标待补充。':!q?'暂无可对照线。':!q.path?'对照线资料待补充。':'按输入折线计算，未叠加公差与线扫。'}</span><span class="ellipsis" title="${esc(r.source)}">${esc(r.source||'来源未填')}</span></div></div></div>`;
 $('#lpPeer').onchange=e=>lpChoose(e.target.value);
 const box=$('#lpScene');box.ondblclick=()=>lpSetView('iso');lpOrbit(box);lpRedraw();
}
function renderLoops(el){
 const {summary:s}=geometry.loops;
 const cols=lpPairs?['线号 A','线号 B','线段 A / B','中心距','空间净距','要求','余量','线对状态']:['线号','PAD / 脚号','弧高','弧高余量','三维线长','最紧邻线','空间净距','净距余量','线弧状态'];
 el.innerHTML=`<div class="dualLayout lpLayout"><section class="panel" id="lpFocus"></section>
 <section class="panel dualList"><div class="bar"><div class="dualTotals">
  <div class="tolToggle" role="group" aria-label="线弧列表"><button class="mini" data-a="lpWires" aria-pressed="${!lpPairs}">逐线</button><button class="mini" data-a="lpPairs" aria-pressed="${lpPairs}">线对</button></div>
  <span>通过 <b class="good">${s.ok} / ${s.total}</b> 根</span><span>弧高超限 <b class="${s.heightErrors?'error':''}">${s.heightErrors}</b> 根</span>
  <span>净距冲突 <b class="${s.failedPairs?'error':''}">${s.failedPairs}</b> 对</span>
  <span>待核对 <b class="${s.unknownPairs?'unknown':''}">${s.unknownPairs}</b> 对</span></div>
 <div class="filters"><label class="search">${icon('search',15)}<input type="search" id="lpQuery" aria-label="搜索三维线弧" placeholder="查找线号、PAD、端口或脚号" value="${esc(lpQuery)}"></label>
 <select id="lpFilter" aria-label="筛选线弧">${options([['',lpPairs?'全部线对':'全部线号'],['error','有冲突'],...(!lpPairs?[['height','弧高超限'],['gap','净距冲突']]:[]),['unknown','待定'],['ok','已通过']],lpFilter)}</select></div></div>
 <div id="lpScroll" class="${lpPairs?'asPairs':''}"><table><thead><tr>${cols.map(h=>'<th>'+h+'</th>').join('')}</tr></thead><tbody></tbody></table></div>
 <div id="lpPages" class="bar"><span id="lpCount"></span><span>已核对 ${s.checkedPairs} / ${s.pairs} 对　最小已知净距余量 ${landSigned(s.minMargin)} µm</span>
 <div class="group"><span>长度 µm</span><button class="mini link" data-a="lpCSV">${icon('export',15)}${lpPairs?'线对明细':'逐线明细'}</button></div></div>
 ${s.omittedPairs?`<div class="note">列表和线对明细保留前 8192 对。另有 ${s.omittedPairs} 对计入全量检查与逐线最紧余量，可在逐线视图指定对照线。</div>`:''}</section></div>`;
 $('#lpFilter').onchange=e=>{lpFilter=e.target.value;lpPage=0;lpTable()};
 $('#lpQuery').oninput=e=>{lpQuery=e.target.value;lpPage=0;lpTable()};
 lpTable(true);
}
function lpTable(focus=false){
 const data=geometry.loops,all=lpPairs?data.pairs:data.rows,q=lpQuery.trim().toLowerCase();
 const matches=new Set(geometry.wires.filter(w=>!q||[w.wire,w.pad,w.pin,...w.ports].some(v=>v.toLowerCase().includes(q))).map(r=>r.wire));
 const rows=all.filter(r=>(lpFilter==='height'?r.heightMargin< -1e-7:lpFilter==='gap'?r.violations>0:!lpFilter||r.status===lpFilter)&&
  (lpPairs?matches.has(r.wireA)||matches.has(r.wireB):matches.has(r.wire)));
 const current=r=>lpPairs?(r.wireA===selectedWire&&r.wireB===lpPeer||r.wireA===lpPeer&&r.wireB===selectedWire):r.wire===selectedWire;
 const per=64,max=Math.ceil(rows.length/per)||1,pos=rows.findIndex(current);
 if(focus&&pos>=0)lpPage=Math.floor(pos/per);
 lpPage=Math.max(0,Math.min(lpPage,max-1));
 const page=rows.slice(lpPage*per,(lpPage+1)*per);
 if(page.length&&!page.some(current)){
  if(lpPairs){lpPeer=page[0].wireB;landSelect(data.rows.find(r=>r.wire===page[0].wireA))}
  else{lpPeer='';landSelect(page[0])}
 }
 const field=v=>planCell(landNum(v)),margin=v=>planCell(landSigned(v),v< -1e-7?'error':'');
 $('#lpScroll tbody').innerHTML=page.map(r=>{
  const on=current(r),a=lpPairs?r.wireA:r.wire,b=lpPairs?r.wireB:'';
  const columns=lpPairs?planCell(b)+planCell(r.segmentA?r.segmentA+' / '+r.segmentB:'—')+field(r.distance)+field(r.gap)+field(r.required):
   planCell(r.pad+' / '+r.pin)+field(r.height)+margin(r.heightMargin)+field(r.length)+planCell(r.peer||'—')+field(r.worstGap);
  return `<tr data-a="lpRow" data-id="${esc(a)}" data-peer="${esc(b)}" tabindex="0" aria-selected="${on}" class="${on?'selected':''}">
   <td class="id" title="${esc(a)}"><i class="dot ${r.status}"></i>${esc(a)}</td>${columns}${margin(r.margin)}<td>${landBadge(r)}</td></tr>`;
 }).join('')||'<tr><td class="empty" colspan="9">没有匹配项。</td></tr>';
 $('#lpCount').innerHTML=`${rows.length} / ${all.length} ${lpPairs?'对':'根'} ${max>1?ib('lpPrev','left','上一页','',!lpPage)+(lpPage+1)+' / '+max+ib('lpNext','right','下一页','',lpPage>=max-1):''}`;
 const scroll=$('#lpScroll'),selected=$('#lpScroll .selected');
 const head=$('#lpScroll thead');
 const height=selected?.offsetHeight||36;
 const visible=Math.floor((scroll.clientHeight-head.offsetHeight)/height);
 scroll.scrollTop=focus&&selected?Math.max(0,selected.offsetTop-head.offsetTop-head.offsetHeight-Math.floor(visible/2)*height):0;
 if(page.length)paintLoops();
 else $('#lpFocus').innerHTML='<div class="dualEmpty">没有匹配项。 <button data-a="lpOpen" class="mini">清除筛选</button><button data-a="lpData" class="mini">线弧表</button></div>';
}
function lpMode(pairs){
 if(pairs===lpPairs)return;
 lpFilter=lpQuery='';lpPage=0;lpPairs=pairs;render(true);
}
function lpHelp(){
 show('核对弧高与三维空间净距',`<p>点“线弧表”可下载模板或导入 CSV。点“编辑线弧”可修改两端 Z 和三维中间点。XY 按当前工程的焊点坐标取值。所有点都用同一绝对坐标系，单位 µm。</p>
 <h3>旋转与放大</h3><p>拖动线弧图或按方向键旋转，双击或按 Home 复位。圆环是两根中心线彼此最接近的位置。“最近点放大”把最短连线转到屏幕水平方向，按两根线的最大直径显示局部净距。各段从裸片端开始编号。</p>
 <h3>如何判断</h3><p>弧高等于路径最高点 Z 减去较高端点 Z。三维线长是各段长度之和。逐段求两条空间折线之间的最短中心距，减去两个最大半径，得到外缘净距。要求取两根线中较严的一项。逐线表列出余量最紧的邻线，切换“线对”可查其他组合。</p>
 <p>选中 B17A，点“调整预览”，对照 Z、弧高和最近点变化。只调所选线中间点的 Z，所有已启用检查都要复核。应用后可按 Ctrl+Z 撤销。</p>
 <div class="note">此处核对输入折线，不拟合真实弧线、端点公差、线扫或塑封变形。二维检查独立保留，需分别复核。示例均为合成数据。</div>`,{},'','','wide');
}
const lpActions={
 lpOpen:()=>openLoops(),lpBase:()=>{swOn=!!project.wireSweep;openSpacing(selectedWire,lpPeer)},lpEdit,lpData,lpFit:()=>project.assembly?amPreview('pairs',lpPeer):lpPreview(),lpView:b=>lpSetView(b.dataset.key),
 lpSwap:()=>openLoops(lpPeer,selectedWire),lpWorst:()=>lpChoose(geometry.loops.rows.find(r=>r.wire===selectedWire).peer),
 lpWires:()=>lpMode(false),lpPairs:()=>lpMode(true),lpPrev:()=>{lpPage--;lpTable()},lpNext:()=>{lpPage++;lpTable()},
 lpRow:b=>{
  const row=geometry.loops.rows.find(r=>r.wire===b.dataset.id);if(!row)return;
  landSelect(row);lpPeer=b.dataset.peer;
  for(const tr of document.querySelectorAll('#lpScroll tr[data-id]')){
   const on=tr===b;tr.classList.toggle('selected',on);tr.setAttribute('aria-selected',on);
  }
  paintLoops();
 },
 lpCSV:()=>lpPairs?download('loop-pairs.csv',loopPairsCSV(geometry.loops)):download('loop-check.csv',loopCheckCSV(geometry.loops))
};
