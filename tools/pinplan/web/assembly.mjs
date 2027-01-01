let amMode=reachStart?'details':'pairs',amPeer='',amQuery='',amFilter='',amPage=0,amScene=reachStart?'reach':'chart';
const amTabs={pairs:'线对',details:'结构',rows:'弧高'};
function resetAssembly(mode='pairs',peer=''){
 amMode=mode;amPeer=peer||'';amQuery=amFilter='';amPage=0;amScene=mode==='details'?'reach':'chart';
}
function openAssembly(wire=selectedWire,mode,peer){
 if(!project.assembly)return amEdit();
 clearBondFilters();resetAssembly(mode,peer);physical=true;powerMode=oaMode=false;bondTab='assembly';
 const rows=geometry.assembly.rows;
 landSelect(rows.find(r=>r.wire===wire)||rows.find(r=>r.status==='error')||rows[0]);render(true);
}
// One incomplete issue can cover height, structures or line pairs. The
// on-demand fallbacks also cover combinations beyond the detail list cap.
function amLocateMissing(wire){
 const a=geometry.assembly;
 const id=a.details.find(t=>t.wire===wire&&t.margin===null)?.id||
  (a.summary.omitted&&geometry.space.rules.find(r=>assemblyDetail(geometry,wire,r.id)?.margin===null)?.id);
 if(id)return openAssembly(wire,'details',id);
 if(a.rows.find(t=>t.wire===wire)?.heightMargin===null)return openAssembly(wire,'rows');
 const t=a.pairs.find(r=>r.margin===null&&(r.wireA===wire||r.wireB===wire));
 const other=t?(t.wireA===wire?t.wireB:t.wireA):a.summary.omittedPairs&&
  a.rows.find(r=>r.wire!==wire&&assemblyPair(geometry,wire,r.wire)?.margin===null)?.wire;
 return other?openAssembly(wire,'pairs',other):openAssembly(wire,'rows');
}
function amSave(p,msg){
 if(!p)return;
 const missing=p.assembly&&(p.assembly.xy==null||p.assembly.lidZ==null);
 commit(p,msg,{sample:false,amView:!!p.assembly,amMode:missing?'details':amMode,amPeer:missing?'':amPeer,csView:!p.assembly,wire:selectedWire},true);
}
function amSummary(s){
 return `<p>装配公差预检通过 ${s.ok} / ${s.total} 根。弧高风险 ${s.failedHeights} 根，结构风险 ${s.failed} 项，净距风险 ${s.failedPairs} 对。已知最小线间余量 ${landSigned(s.minPairMargin)} µm，结构余量 ${landSigned(s.minMargin)} µm。共 ${s.unknown+s.unknownPairs+s.heights-s.checkedHeights} 项待定。</p>`;
}
function amEdit(csv=false){
 const r=project.assembly||{},state={busy:false,candidate:null};
 const fields={xy:'结构 XY 位移上限',lidZ:'盖板高度 ±',loopZ:'中间点高度 ±'};
 const form=csv?`<div class="group dataset"><button class="mini" data-a="amFile">读取 CSV</button><button class="mini link" data-a="amTemplate">下载示例</button>
 <input id="amFile" type="file" accept=".csv,.txt,.tsv" hidden></div>
 <textarea rows="4" spellcheck="false" id="amText" aria-label="装配公差 CSV">${esc(assemblyCSV(r))}</textarea><small id="amReceipt">工程共用一行数据，检查后可替换。</small>`:
 `<div class="fields triplet">${Object.entries(fields).map(([k,t])=>geoInput('am-'+k,t,r[k])).join('')}</div>
 <label class="spSource">资料来源（选填）<input id="am-source" maxlength="128" value="${esc(r.source)}" autocomplete="off"></label>`;
 show(csv?'导入装配公差表':'装配公差 · µm',`<div class="dualForm">
 <p>全工程共用一组上限，单位为 µm。填写非负数，0 表示不偏移，空白表示待核对。</p>${form}
 <div class="note">腔壁与禁入区可在 XY 平面沿任意方向平移，位移长度受限。盖板可沿 Z 上下移动。键合线各中间点可独立上下偏移，两个焊点固定。此处不叠加二维线扫或端点公差。</div></div>
 <div id="dualReview" class="note" hidden></div>`,{
  amFile:()=>$('#amFile').click(),
  amTemplate:()=>download('assembly.csv',assemblyCSV(assemblyExample(ppMultiOA,ppMultiTable).assembly)),
  amOff:()=>confirmChange('移除装配公差','同时关闭双端定位联检。保留结构、线弧和标称净距检查，可撤销。',()=>{
   const {assembly,anchors,...rest}=project;amSave(rest,'已移除装配公差，保留标称检查');
  },'移除装配公差'),
  submit(){
   if(state.busy)throw Error('正在读取装配公差表。');
   clear();
   const assembly=csv?parseAssemblyCSV($('#amText').value):normalizeAssembly(Object.fromEntries([...Object.keys(fields),'source'].map(k=>[k,$('#am-'+k).value])));
   const p=normalizeProject({...project,assembly});
   const result=assessProject(p),s=result.geometry.assembly.summary,total=overview(p,result.issues),box=$('#dualReview');
   box.innerHTML=amSummary(s)+`<p>已核对 ${s.checkedHeights} / ${s.heights} 根弧高、${s.checked} / ${s.checks} 项结构和 ${s.checkedPairs} / ${s.pairs} 对净距。</p>
    <p>全工程 ${total.errors} 项冲突或风险，${total.unknowns} 项待定。</p>
    <button class="primary mini" data-a="amApply">${total.errors||total.unknowns?'保留问题并应用':'应用到本地工程'}</button>`;
   box.hidden=false;state.candidate=p;box.scrollIntoView({block:'nearest'});
  },
  amApply:()=>{if(!state.busy)amSave(state.candidate,'已更新装配公差并重新检查全工程')}
 },'检查预览',project.assembly?'<button class="mini link danger" data-a="amOff">移除装配公差</button>':'','wide');
 function clear(){state.candidate=null;$('#dualReview').hidden=true;$('.msg').hidden=true}
 if(csv)bindDualCSV('am','装配公差表',state,parseAssemblyCSV,assemblyCSV);
 else for(const el of modal.querySelectorAll('.dualForm input'))el.oninput=clear;
}
function amBadge(status){
 return `<span class="pill ${status}">${status==='error'?'风险':landNames[status]}</span>`;
}
function amChart(values,required,upper=null,extra=[]){
 const valid=Number.isFinite,limits=[required,upper].filter(valid);
 const nums=[...values.map(v=>v[1]),...limits,...extra].filter(valid);
 if(!nums.length)return '<p class="dualEmpty">缺少数据，请检查公差和标称尺寸。</p>';
 const min=Math.min(...nums),max=Math.max(...nums),range=max-min||Math.max(1,Math.abs(max)*.1);
 const x=v=>102+286*(v-min+.16*range)/(max-min+.32*range);
 const left=91,right=399,stop=v=>Math.max(left,Math.min(right,x(v)));
 const boundary=limits.map((v,i)=>`<line x1="${x(v)}" x2="${x(v)}" y1="39" y2="183" stroke="#996328" stroke-dasharray="4 4" stroke-width="1.5"/>`).join('');
 const rows=values.map(([label,value],i)=>{
  const y=64+i*48,bad=valid(value)&&(valid(required)&&value<required-1e-7||valid(upper)&&value>upper+1e-7);
  const c=!valid(value)?'#976213':bad?'#bc4036':i===0?'#37709c':'#087965';
  return `<g transform="translate(0 ${y})"><text x="78" y="5" text-anchor="end" fill="#426063">${label}</text>
   <line x1="${left}" x2="${right}" stroke="#dce8e7" stroke-width="2"/>
   ${valid(value)?`<line x1="${stop(valid(required)?required:min)}" x2="${x(value)}" stroke="${c}" stroke-width="5" stroke-linecap="round"/>
   <circle cx="${x(value)}" r="6.5" fill="${c}" stroke="#fff" stroke-width="2"/>`:''}
   <text x="493" y="5" text-anchor="end" font-weight="650" fill="${c}">${landNum(value)}</text></g>`;
 }).join('');
 const title=upper!=null?'允许范围 '+landNum(required)+' – '+landNum(upper):'要求 ≥ '+landNum(required);
 return `<svg viewBox="0 0 510 212" role="img" aria-label="${esc(title+' µm，'+values.map(([k,v])=>k+' '+landNum(v)).join('，'))}" style="font-size:14px;font-variant-numeric:tabular-nums">
 <rect x="91" y="39" width="308" height="144" rx="6" fill="#f3f8f6"/>
 ${valid(required)?`<rect x="91" y="39" width="${stop(required)-91}" height="144" rx="4" fill="#fcefe9"/>`:''}
 ${valid(upper)?`<rect x="${stop(upper)}" y="39" width="${399-stop(upper)}" height="144" rx="4" fill="#fcefe9"/>`:''}
 <text x="245" y="24" fill="#865622" font-weight="600" text-anchor="middle">${title} µm</text>${boundary}${rows}
 <g fill="#60797a" font-size="12" text-anchor="middle"><text x="${x(min)}" y="201">${landNum(min)}</text>${min===max?'':`<text x="${x(max)}" y="201">${landNum(max)}</text>`}</g></svg>`;
}
function amProofDialog(){
 const r=assemblyProof(geometry,selectedWire,amPeer);
 if(!r)throw Error('请先补齐线弧、线径、净距与中间点偏差。');
 const width=r.upper-r.lower,near=width<1e-7;
 const label=r.status==='certified'?'分段下界满足要求':r.status==='witness'?'找到可达的净距不足样本':'区间跨过要求，仍需核对';
 const rows=r.bounds.map(d=>'<tr>'+[d.segmentA,d.segmentB,landNum(d.lower),landNum(d.upper),landSigned(d.lower-r.required)].map(v=>planCell(v)).join('')+'</tr>').join('');
 const w=r.witness;
 show('线对分段复核 · '+r.wireA+' / '+r.wireB,`<div id="amProof"><h3>${label}</h3>
 <p>要求 ≥ ${landNum(r.required)} µm。${near?'最小可达净距约为 '+landNum(r.upper)+' µm。':'最小净距在 '+landNum(r.lower)+' 至 '+landNum(r.upper)+' µm 之间。'}中间点允许 ±${landNum(r.loopZ)} µm 的独立 Z 偏差。</p>
 ${powerTable(['本线段','对照段','投影下界','可达值','下界余量'],rows,'')}
 <p>最近样本所在段的端点高度（µm）</p><div class="note">${esc(r.wireA)} 第 ${w.segmentA} 段　${w.endsA.map(p=>landNum(p[2])).join(' → ')}<br>${esc(r.wireB)} 第 ${w.segmentB} 段　${w.endsB.map(p=>landNum(p[2])).join(' → ')}</div>
 <p>每个线段的可达范围由两端允许的最高、最低位置围成。投影这个范围，得到覆盖全部允许偏移的距离下界。另用允许的偏移组合寻找可达样本。下界与样本值相合时，可以确定该模型下的最小净距。</p>
 <small>此复核只针对这一对线。全工程仍按统一预留量筛查，保留原风险提示。</small></div>`,
 {submit:()=>download('assembly-proof.json',JSON.stringify(r,null,2)+'\n')},'导出复核数据','','wide');
}
function amPreview(mode=amMode,focus=amPeer){
 const id=selectedWire,{project:next,review,beforeAssembly:a}=fitLoop(project,id);
 const peer=mode==='pairs'&&focus?focus:a.peer,structure=mode==='details'&&focus?focus:a.structure;
 const values=g=>({g,s:g.assembly.summary,line:g.loops.rows.find(t=>t.wire===id),r:g.assembly.rows.find(t=>t.wire===id),
   pair:peer&&assemblyPair(g,id,peer),detail:structure&&assemblyDetail(g,id,structure)});
 const before=values(geometry),after=values(review.geometry);
 if(mode==='details'&&structure){
  for(const v of [before,after])v.proof=structureProof(v.g,id,structure);
 }
 const showPair=mode!=='details'&&!!peer;
 const scale=[before,after].flatMap(t=>{const d=showPair?t.pair:t.detail;return [d?.gap,d?.nominal,d?.required,t.proof?.upper]});
 const fig=(title,v)=>`<div><b>${title} · ${showPair?'线间净距':'结构净空'}（µm）</b><div class="amMini">${amGapChart(showPair?v.pair:v.detail,showPair?assemblyProof(v.g,id,peer):v.proof,scale)}</div></div>`;
 const items=[
  ['中间点 Z',v=>v.line.path.slice(1,-1).map(p=>landNum(p[2])).join(' / ')],
  ['弧高范围',v=>landNum(v.r.low)+' – '+landNum(v.r.high)],
  ...(peer?[[peer+' 净距下界',v=>landNum(v.pair.gap)],[peer+' 预留后余量',v=>landSigned(v.pair.margin)]]:[]),
  ...(structure?[[structure+' 结构净空余量',v=>landSigned(v.detail.margin)]]:[]),
  ...(before.proof?[[structure+' 可达净空',v=>landNum(v.proof.upper)],[structure+' 可达余量',v=>landSigned(v.proof.margin)]]:[]),
  ['全工程最小线间余量',v=>landSigned(v.s.minPairMargin)],
  ['全工程最小结构余量',v=>landSigned(v.s.minMargin)],
  ['弧高 / 结构 / 线对风险',v=>[v.s.failedHeights,v.s.failed,v.s.failedPairs].join(' / ')]
 ];
 const rows=items.map(([t,fn])=>'<tr>'+[t,fn(before),fn(after)].map(v=>planCell(v)).join('')+'</tr>').join('');
 const total=overview(next,review.issues);
 show('装配公差调整预览 · '+id,`<div class="dualCompare">${fig('当前',before)}${fig('候选',after)}</div>
 ${powerTable(['长度单位 µm','当前','候选'],rows,'')}
 <div class="note">仅按比例调整 ${esc(id)} 的中间点 Z。两端、XY、其余线、封装结构和公差上限均保持不变。候选按统一预留量筛选，分段复核独立显示。<br>已核对 ${after.s.checkedHeights} 根弧高、${after.s.checked} 项结构和 ${after.s.checkedPairs} 对线距。全工程 ${total.errors} 项冲突或风险，${total.unknowns} 项待定。可按 Ctrl+Z 撤销。</div>`,
 {submit:()=>amSave(next,'已调整 '+id+'，完成装配公差与原有规则复核')},'应用到本地工程','','large dualPreview');
}
function amGapChart(d,proof,scale){
 if(!d)return '<div class="dualEmpty">暂无检查项</div>';
 return amChart([['标称',d.nominal],['预留下界',d.gap],...(proof?[proof.id?['可达值',proof.upper]:['分段下界',proof.lower]]:[])],d.required,null,scale);
}
function amMatching(t){
 if(amMode==='pairs')return (t.wireA===selectedWire&&t.wireB===amPeer)||(t.wireB===selectedWire&&t.wireA===amPeer);
 return t.wire===selectedWire&&(amMode==='rows'||t.id===amPeer);
}
function amTarget(row){
 if(amMode==='pairs'){
  const reverse=row.wireB===selectedWire||row.wireA!==selectedWire;
  amPeer=reverse?row.wireA:row.wireB;
  landSelect(geometry.assembly.rows.find(r=>r.wire===(reverse?row.wireB:row.wireA)));
 }else{
  amPeer=row.id||'';
  landSelect(geometry.assembly.rows.find(r=>r.wire===row.wire));
 }
}
function amPaint(){
 const g=geometry,a=g.assembly,r=a.rows.find(t=>t.wire===selectedWire),box=$('#amFocus');
 if(!r){box.innerHTML='<div class="dualEmpty">暂无键合线。<button class="mini" data-a="amEdit">装配公差</button></div>';return}
 const pair=amMode==='pairs',height=amMode==='rows';
 if(amMode==='details'&&amScene==='reach')return paintReach(g,r,box);
 const choices=(pair?a.rows.filter(t=>r!==t):g.space.rules).map(t=>pair?[t.wire,t.wire+(t.wire===r.peer?' · 最紧':'')]:[t.id,csKind[t.kind]+' · '+t.id+(t.id===r.structure?' · 最紧':'')]);
 const d=pair?assemblyPair(g,selectedWire,amPeer):height?null:assemblyDetail(g,selectedWire,amPeer);
 const proof=pair&&d?assemblyProof(g,selectedWire,amPeer):null;
 const status=height?r.heightStatus:d?.status||'unknown';
 const met=(label,v,sub,signed=false)=>`<div class="lpMetric ${v==null?'pending':signed&&v< -1e-7?'over':''}"><span>${label}</span>${lpValue(v,signed)}<small>${sub}</small></div>`;
 const m=height?met('弧高下界',r.low,'最小 '+landNum(r.minHeight))+met('弧高上界',r.high,'最大 '+landNum(r.maxHeight))+met('弧高余量',r.heightMargin,'取较小一侧',true):
  met(pair?'标称净距':'标称净空',d?.nominal,'要求 ≥ '+landNum(d?.required))+met('预留下界',d?.gap,'计入装配偏差')+met('预留后余量',d?.margin,'下界 − 要求',true);
 const {xy,lidZ,loopZ,source}=a.rules;
 let note=status==='unknown'?'资料不全，相关数值待核对。':height?(status==='ok'?'弧高区间在允许范围内。':'弧高区间超出允许范围。'):
  status==='error'?(d?.nominal!=null&&d.required!=null&&d.nominal+1e-7<d.required?'标称值已不足，请先核对名义尺寸。':'统一预留量不足。'):'预留后的下界满足要求。';
 if(proof)note+=proof.status==='certified'?'分段复核下界 '+landNum(proof.lower)+' µm，满足要求。':proof.status==='witness'?'可达样本 '+landNum(proof.upper)+' µm，低于要求。':'分段区间仍跨过要求。';
 const model=height?'中间点高度独立偏移，焊点固定':pair?'各线分别预留中间点 Z 偏差':d?.kind==='lid'?'盖板下移，取线弧最高位置':d?.kind==='cavity'?'分别核对四壁和腔底':'按水平与垂直位移的合成量预留';
 const limits=height?`弧高 · ${landNum(r.height)} µm`:pair?'线间净距':'结构净空';
 const alter=r.status==='error'&&!a.summary.unknown&&!a.summary.unknownPairs&&a.summary.checkedHeights===a.summary.heights;
 box.innerHTML=`<div class="bar dualToolbar projToolbar lpToolbar"><div class="dualName">
 <h2>${icon('chip',19)}<span class="ellipsis" title="${esc(r.wire)}">${esc(r.wire)}</span></h2><span class="tag">装配公差</span>
 <span class="dualWireMeta ellipsis">${esc(r.pad)}　→　${esc(r.pin)} 号脚</span></div>
 <div class="group"><button class="mini link" data-a="amBase">标称结构</button><button class="mini link" data-a="amLoop">三维线弧</button>
 <button class="mini" data-a="amData">导入公差</button><button class="mini ${r.status==='unknown'?'primary':''}" data-a="amEdit">编辑公差</button>
 <button class="mini" data-a="lpEdit">编辑线弧</button>
 ${alter?'<button class="mini primary" data-a="amFit">'+icon('auto',14)+'调整预览</button>':''}</div></div>
 <div class="lpBody"><div class="lpLeft">
 <div class="lpTools"><div class="tolToggle" role="group" aria-label="装配视图">${[...(amMode==='details'?[['reach','位移复核']]:[]),['chart','余量对照'],['shape',pair?'标称线对':height?'标称线弧':'标称结构图']].map(([k,t])=>`<button class="mini" data-a="amScene" data-key="${k}" aria-pressed="${amScene===k}">${t}</button>`).join('')}</div>
 <small>${limits}</small></div>
 <div class="dualArt" id="amScene"></div><div class="spCaption">${amScene==='chart'?model:'图中为标称位置，偏移范围见余量对照'}</div></div>
 <div class="spReadings lpReadings"><div class="spChooser">${height?'<b>弧高区间</b>':`<label>${pair?'对照线':'结构'} <select id="amPeer">${options(choices,amPeer)}</select></label>`}
 ${amBadge(status)}
 ${pair&&d?'<button class="mini link" data-a="amSwap">切换本线</button>':''}<span>单位 µm</span></div>
 <div class="lpMetrics">${m}</div>
 <div class="amNote"><div>${note}</div>${proof?'<button data-a="amProof" class="mini tint">分段复核 '+icon('right',13)+'</button>':''}</div>
 <div class="amLimits" title="${esc(source)}"><span>结构 XY ≤ <b>${landNum(xy)}</b></span><span>盖板 Z ± <b>${landNum(lidZ)}</b></span><span>中间点 Z ± <b>${landNum(loopZ)}</b></span></div>
 </div></div>`;
 if(!height)$('#amPeer').onchange=e=>openAssembly(selectedWire,amMode,e.target.value);
 const scene=$('#amScene');
 if(amScene==='chart')scene.innerHTML=height?amChart([['标称',r.height],['弧高下界',r.low],['弧高上界',r.high]],r.minHeight,r.maxHeight):amGapChart(d,proof);
 else if(height||pair)scene.innerHTML=loopDrawing(g,loopPair(g,selectedWire,pair?amPeer:r.peer),{},selectedWire);
 else if(d)scene.innerHTML=spaceDrawing(g,spaceDetail(g,r.wire,amPeer),['rotated','prism'].includes(d.kind)?'solid':'side',{});
}
function renderAssembly(el){
 const a=geometry.assembly,s=a.summary;
 if(!s.pairs&&amMode==='pairs')amMode='rows';
 const r=a.rows.find(t=>t.wire===selectedWire)||a.rows[0];
 if(r&&selectedWire!==r.wire)landSelect(r);
 if(amMode==='pairs'&&!a.rows.some(t=>t.wire===amPeer&&amPeer!==selectedWire))amPeer=r?.peer||a.rows.find(t=>t.wire!==selectedWire)?.wire||'';
 if(amMode==='details'&&!geometry.space.rules.some(t=>t.id===amPeer))amPeer=a.details.find(t=>t.wire===selectedWire&&t.status==='unknown')?.id||r?.structure||geometry.space.rules[0]?.id||'';
 const total=amMode==='pairs'?s.pairs:amMode==='details'?s.checks:s.heights;
 const checked=amMode==='pairs'?s.checkedPairs:amMode==='details'?s.checked:s.checkedHeights;
 const failed=amMode==='pairs'?s.failedPairs:amMode==='details'?s.failed:s.failedHeights;
 const cols=amMode==='rows'?['线号','PAD','标称弧高','弧高下界','弧高上界','允许范围','余量','状态']:['线号',amMode==='pairs'?'对照线':'结构','标称','预留下界','预留量','要求',amMode==='details'?'预留余量':'余量',amMode==='details'?'复核结论':'状态'];
 const omitted=total-a[amMode].length;
 el.innerHTML=`<div class="dualLayout lpLayout amLayout"><section class="panel" id="amFocus"></section>
 <section class="panel dualList"><div class="bar"><div class="dualTotals">
 <div class="tolToggle" role="group" aria-label="装配检查列表">${Object.entries(amTabs).map(([k,v])=>`<button class="mini" data-a="amTab" data-key="${k}" aria-pressed="${amMode===k}" ${k==='pairs'&&!s.pairs?'disabled':''}>${v}</button>`).join('')}</div>
 <span>已核对 <b>${checked} / ${total}</b></span><span>${amMode==='details'?'预留风险':'风险'} <b class="${failed?'error':''}">${failed}</b></span>
 <span>待定 <b class="${checked<total?'unknown':''}">${total-checked}</b></span></div>
 <div class="filters"><label class="search">${icon('search',15)}<input type="search" id="amQuery" aria-label="搜索装配检查" placeholder="查找线号、结构、PAD 或管脚" value="${esc(amQuery)}"></label>
 <select id="amFilter" aria-label="筛选装配检查">${options([['','全部检查'],['error',amMode==='details'?'预留不足':'有风险'],['unknown','待定'],['ok',amMode==='details'?'预留通过':'已通过']],amFilter)}</select></div></div>
 <div id="amScroll"><table><thead><tr>${cols.map(h=>'<th>'+h+'</th>').join('')}</tr></thead><tbody></tbody></table></div>
 <div class="bar" id="amPages"><span id="amCount"></span><button class="mini tint" data-a="anOpen">${project.anchors?'双端定位':'启用双端定位'}</button><span>全工程最小已知余量　线间 ${landSigned(s.minPairMargin)}　结构 ${landSigned(s.minMargin)}　弧高 ${landSigned(s.minHeightMargin)} µm</span>
 ${amMode==='details'?'<button class="mini tint" data-a="reachAll">全部复核</button>':''}<button class="mini link" data-a="amCSV">${icon('export',15)}${amTabs[amMode]}明细</button></div>
 ${omitted?`<div class="note">列表和导出保留原始次序的前 8192 项。另有 ${omitted} 项计入全量检查，切换本线和对照项可回查。</div>`:''}</section></div>`;
 $('#amFilter').onchange=e=>{amFilter=e.target.value;amPage=0;amTable()};
 $('#amQuery').oninput=e=>{amQuery=e.target.value;amPage=0;amTable()};
 amTable(true);
}
function amTable(focus=false){
 const a=geometry.assembly,all=a[amMode],q=amQuery.trim().toLowerCase(),height=amMode==='rows';
 const matches=new Set(geometry.wires.filter(w=>!q||[w.wire,w.pad,w.pin,...w.ports].some(v=>v.toLowerCase().includes(q))).map(r=>r.wire));
 const margin=t=>height?t.heightMargin:t.margin,status=t=>height?t.heightStatus:t.status;
 const rows=all.filter(t=>(!amFilter||status(t)===amFilter)&&
   (matches.has(t.wire||t.wireA)||matches.has(t.wireB)||t.id&&[t.id,csKind[t.kind]].some(v=>v.toLowerCase().includes(q))));
 const order={error:0,unknown:1,ok:2};
 rows.sort((a,b)=>order[status(a)]-order[status(b)]||(margin(a)??Infinity)-(margin(b)??Infinity));
 const n=64,max=Math.ceil(rows.length/n)||1,pos=rows.findIndex(amMatching);
 if(focus&&pos>=0)amPage=Math.floor(pos/n);
 amPage=Math.max(0,Math.min(amPage,max-1));
 const page=rows.slice(n*amPage,n*(amPage+1));
 if(page.length&&!page.some(amMatching)&&(!focus||!a[amMode].length||all.length<8192))amTarget(page[0]);
 const field=v=>planCell(landNum(v));
 $('#amScroll tbody').innerHTML=page.map((t,i)=>{
  const current=amMatching(t),flag=status(t),gap=margin(t);
  const flip=current&&t.wireB===selectedWire;
  const a=flip?t.wireB:t.wireA||t.wire,b=flip?t.wireA:t.wireB||t.id||t.pad;
  const cells=height?field(t.height)+field(t.low)+field(t.high)+planCell(landNum(t.minHeight)+' – '+landNum(t.maxHeight)):
   field(t.nominal)+field(t.gap)+field(t.nominal==null||t.gap==null?null:t.nominal-t.gap)+field(t.required);
  return `<tr data-a="amRow" data-pos="${i}" data-id="${esc(a)}" data-peer="${esc(b)}" tabindex="0" aria-selected="${current}" class="${current?'selected':''}">
   <td class="id" title="${esc(a)}"><i class="dot ${flag}"></i>${esc(a)}</td>${planCell(b)}${cells}${planCell(landSigned(gap),gap< -1e-7?'error':'')}<td>${amMode==='details'?reachScreen(t):amBadge(flag)}</td></tr>`;
 }).join('')||'<tr><td class="empty" colspan="8">没有匹配项。</td></tr>';
 $('#amCount').innerHTML=`${rows.length} / ${all.length} 项 ${max>1?ib('amPrev','left','上一页','',!amPage)+(amPage+1)+' / '+max+ib('amNext','right','下一页','',amPage>=max-1):''}`;
 const scroll=$('#amScroll'),selected=$('#amScroll .selected'),head=$('#amScroll thead');
 scroll.scrollTop=focus&&selected?Math.max(0,selected.offsetTop-head.offsetTop-scroll.clientHeight/2):0;
 amVisible=page;
 if(page.length||!all.length)amPaint();
 else $('#amFocus').innerHTML='<div class="dualEmpty">没有匹配项。<button data-a="amClear" class="mini">清除筛选</button></div>';
}
let amVisible=[];
function amRow(el){
  const t=amVisible[+el.dataset.pos];if(!t)return;
  amTarget(t);
  const scroll=$('#amScroll'),offset=scroll.scrollTop;
  amTable();scroll.scrollTop=offset;
  scroll.querySelector('tr.selected')?.focus({preventScroll:true});
}
function amHelp(){
 show('核对三维装配公差',`<p>点“编辑公差”输入结构水平位移半径、盖板上下偏差和各中间点的独立高度偏差。单位为 µm，填 0 可明确不偏移。点“导入公差”可使用一行 CSV 更新。所有设置均需先预览再应用。</p>
 <h3>查看结构最坏位置</h3><p>在“结构”页选择一项。点“位移复核”，拖动滑杆查看从标称到可达样本的连续位置。线身与结构上的标记、当前净空和余量均逐帧重算。点“全部复核”可按结论筛选，点击行内“定位”回到对应线段。每项独立取最不利位移，不假设同时达到。</p>
 <h3>如何看预留量</h3><p>线间按两根线各自的最大高度偏差之和预留。对实心禁入区，将水平位移和线弧高度偏差按平方和开根合成。中心距下界不低于 0，再扣最大半径。盖板、腔壁和弧高直接核对极限位置。焊点固定，二维端点偏移和线扫单独核对。</p>
 <h3>风险与可达位置</h3><p>红色表示统一预留后余量不足。点“分段复核”可比较线段全部允许位置的投影下界和可达样本。样本不合格可证实存在风险，下界满足要求可证实这一对在本模型下安全。两者都不满足时需进一步核对。</p>
 <h3>如何调整</h3><p>从“线对”选择一对线，点“切换本线”可选择调整哪一根。点“调整预览”核对弧高、线距和结构余量。仅修改所选线的中间点 Z。Ctrl+Z 撤销，Ctrl+Y 重做。用“导出”保存工程和结果。</p>
 <div class="note">本页数据用于几何预检。真实塑封变形、焊线轨迹和产品工艺仍需另行验证。</div>`,{},'','','wide');
}
const amActions={amRow,
 amOpen:()=>openAssembly(),amClear:()=>openAssembly(selectedWire,amMode,amPeer),amTab:b=>openAssembly(selectedWire,b.dataset.key),
 amData:()=>amEdit(true),amEdit:()=>amEdit(),amProof:amProofDialog,amFit:()=>amPreview(),
 amScene:b=>{amScene=b.dataset.key;amPaint()},amSwap:()=>openAssembly(amPeer,'pairs',selectedWire),
 amBase:()=>openSpace(selectedWire,amMode==='details'?amPeer:''),amLoop:()=>openLoops(selectedWire,amMode==='pairs'?amPeer:''),
 amNext:()=>{amPage++;amTable()},amPrev:()=>{amPage--;amTable()},
 amCSV:()=>{const [key,fn]=({rows:['check',assemblyCheckCSV],details:['details',assemblyDetailsCSV],pairs:['pairs',assemblyPairsCSV]})[amMode];
  download('assembly-'+key+'.csv',fn(geometry.assembly))}
};
