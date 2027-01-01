let anKey='',anReverse=false,anMode='',anPage=0,anVisible=[];
let anLast,anResult;
const anId=t=>JSON.stringify([t.kind,t.wire,t.peer]);
function anReset(key='',rev=false){anKey=key;anReverse=rev;anMode='';anPage=0;anVisible=[]}
function anStudy(p=project,g=geometry){
 if(p!==anLast){const next=anchorStudy(g,p.anchors);anResult=next;anLast=p}
 return anResult;
}
function anIssues(p,g){
 const out=[],by=new Map(g.wires.map(w=>[w.wire,w]));
 function add(t,code,message,key){
  const pair=t.kind==='pair',names=pair?[t.wire,t.peer]:[t.wire],lines=names.map(w=>by.get(w)).filter(Boolean);
  out.push({code,level:t.status==='witness'?'error':'unknown',message,wires:names,pads:lines.map(v=>v.pad),
   ports:[...new Set(lines.flatMap(v=>v.ports))],pins:[...new Set(lines.map(v=>v.pin))],anchorKey:key,heightWire:key?null:t.wire});
 }
 let s;
 try{s=anStudy(p,g)}catch(e){return [{code:'ANCHOR_BATCH',level:'unknown',message:e.message,pins:[],ports:[],wires:[]}]}
 for(const t of s.rows)if(t.status!=='certified')add(t,'ANCHOR_GAP',
  '双端定位 · '+t.wire+' / '+t.peer+'　'+(t.status==='witness'?'可达'+(t.kind==='pair'?'净距':'净空')+' '+landNum(t.upper)+' µm，低于要求 '+landNum(t.required)+' µm。':reachNames[t.status]+'。'),anId(t));
 for(const t of s.heights.rows)if(t.status!=='certified')add(t,'ANCHOR_HEIGHT','双端定位 · '+t.wire+' 弧高'+reachNames[t.status]+'。');
 return out;
}
function anOpen(key='',heightWire=''){
 if(!project.anchors)return anEdit();
 clearBondFilters();anReset(key);bondTab='anchors';physical=true;oaMode=powerMode=false;render(true);
 $('#amFocus')?.scrollIntoView({block:'nearest'});
 if(heightWire)anHeights(heightWire);
}
function anRow(){
 const row=anStudy().rows.find(t=>anId(t)===anKey);
 return row?.kind==='pair'&&anReverse?anchorPair(geometry,project.anchors,row.peer,row.wire):row;
}
function anSummary(study){
 const s=study.summary,h=study.heights.summary;
 return `<p>净距与净空共 ${s.total} 项，已证满足 ${s.certified}，可达超限 ${s.witness}，区间未决 ${s.unresolved}，资料不足 ${s.unknown}。最小已知样本余量 ${landSigned(s.minMargin)} µm。</p><p>弧高 ${h.certified} / ${h.total} 通过，超限 ${h.witness}，待核 ${h.unknown}。</p>`;
}
function anEdit(csv=false){
 const r=project.anchors||{},state={busy:false,candidate:null};
 const form=csv?`<div class="group dataset"><button class="mini" data-a="anFile">读取 CSV</button><button class="mini link" data-a="anTemplate">下载示例</button>
 <input id="anFile" type="file" accept=".csv,.txt,.tsv" hidden></div>
 <textarea rows="4" spellcheck="false" id="anText" aria-label="双端高度公差 CSV">${esc(anchorsCSV(r))}</textarea><small id="anReceipt">每个工程一行，预览后应用。</small>`:
 `<div class="fields">${geoInput('anDie','裸片端 Z ±',r.dieZ)}${geoInput('anLand','封装端 Z ±',r.landZ)}</div>
 <label class="spSource">资料来源（选填）<input id="anSource" maxlength="128" value="${esc(r.source)}" autocomplete="off"></label>`;
 show(csv?'导入双端高度公差':'双端定位公差 · µm',`<div class="dualForm"><p>填写两端高度允许的偏差上限。各焊点独立变化。0 表示高度固定，空白保留为待核。</p>${form}
 <div class="note">XY 位移半径沿用“逐线公差表”，可在联检页点“本线 XY”修改。中间点 XY 固定，高度与封装结构的偏差沿用“装配公差”。原固定焊点检查保留。</div></div><div id="dualReview" class="note" hidden></div>`,{
 anFile:()=>$('#anFile').click(),anTemplate:()=>download('anchors.csv',anchorsCSV(anchorExample(ppMultiOA,ppMultiTable).anchors)),
 anOff:()=>confirmChange('关闭双端定位联检','仅移除两端 Z 偏差规则，保留逐线公差和原装配检查。可撤销。',()=>{
  const {anchors,...next}=project;commit(next,'已切回固定焊点检查',{amView:true,amMode:'pairs',sample:false},true);
 },'关闭联检'),
 submit(){
  if(state.busy)throw Error('正在读取文件。');
  clear();
  const anchors=csv?parseAnchorsCSV($('#anText').value):normalizeAnchors({dieZ:$('#anDie').value,landZ:$('#anLand').value,source:$('#anSource').value});
  const p=normalizeProject({...project,anchors}),s=anchorStudy(assessProject(p).geometry,anchors),box=$('#dualReview');
  box.innerHTML=anSummary(s)+'<button class="primary mini" data-a="anApply">应用到本地工程</button>';
  state.candidate=p;box.hidden=false;box.scrollIntoView({block:'nearest'});
 },
 anApply(){if(state.candidate&&!state.busy)commit(state.candidate,'已更新双端定位公差',{anView:true,sample:false},true)}
 },'检查预览',project.anchors?'<button class="mini link danger" data-a="anOff">关闭联检</button>':'','wide');
 function clear(){state.candidate=null;$('#dualReview').hidden=true;$('.msg').hidden=true}
 if(csv)bindDualCSV('an','双端高度公差',state,parseAnchorsCSV,anchorsCSV);
 else for(const el of modal.querySelectorAll('.dualForm input'))el.oninput=clear;
}
function anRender(el){
 let study;
 try{study=anStudy()}catch(e){
  el.innerHTML=`<section class="panel startBond" id="amFocus"><div><h2>双端联检未完成</h2><p>${esc(e.message)}</p><div class="group"><button data-a="anBackup">保存工程 JSON</button><button data-a="anEdit">编辑公差</button><button data-a="amOpen">固定焊点检查</button></div></div></section>`;return;
 }
 const s=study.summary,h=study.heights.summary;
 el.innerHTML=`<div class="dualLayout lpLayout amLayout anLayout"><section class="panel" id="amFocus"></section>
 <section class="panel dualList"><div class="bar"><div class="dualTotals">
 <div class="tolToggle" role="group" aria-label="双端定位检查分类">${[['','全部'],['pair','线对 '+s.pairs],['space','结构 '+s.structures]].map(([k,t])=>`<button class="mini" data-a="anTab" data-key="${k}" aria-pressed="${k===anMode}">${t}</button>`).join('')}</div>
 <span>已证满足 <b>${s.certified}</b></span><span>可达超限 <b class="${s.witness?'error':''}">${s.witness}</b></span>
 <span>待核 <b>${s.unknown+s.unresolved}</b></span>
 <button class="mini link ${h.witness?'error':''}" data-a="anHeights">弧高 ${h.certified} / ${h.total} ${icon('right',13)}</button></div>
 <div class="filters"><label class="search">${icon('search',15)}<input type="search" id="anQuery" placeholder="查找线号、结构或管脚" aria-label="搜索联检结果"></label>
 <select id="anFilter" aria-label="筛选双端联检">${options([['','全部结论'],['introduced','新增超限'],...Object.entries(reachNames)],'')}</select></div></div>
 <div id="amScroll"><table><thead><tr>${['本线','对照','标称','固定焊点','变化量','要求','双端可达','样本余量','复核结论'].map(k=>'<th>'+k+'</th>').join('')}</tr></thead><tbody></tbody></table></div>
 <div class="bar" id="amPages"><span id="amCount"></span><span>单位 µm　变化量为双端可达值减固定焊点可达值</span>
 <div class="group"><button class="mini link" data-a="anCSV">明细 CSV</button><button class="mini link" data-a="anJSON">联检 JSON</button></div></div></section></div>`;
 $('#anFilter').onchange=$('#anQuery').oninput=()=>{anPage=0;anTable()};
 anTable(true);
}
function anTable(focus=false){
 const q=$('#anQuery').value.trim().toLowerCase(),f=$('#anFilter').value;
 const ids=new Set(geometry.wires.filter(r=>[r.wire,r.pad,r.pin,...r.ports].some(v=>v.toLowerCase().includes(q))).map(r=>r.wire));
 const rows=anStudy().rows.filter(t=>(!anMode||(t.kind==='pair'?'pair':'space')===anMode)&&
  (!q||ids.has(t.wire)||(t.kind==='pair'?ids.has(t.peer):[t.peer,csKind[t.kind]].some(x=>x.toLowerCase().includes(q))))&&
  (!f||t.status===f||f==='introduced'&&t.status==='witness'&&t.fixed!=null&&t.fixed>=t.required));
 const rank={witness:0,unresolved:1,unknown:2,certified:3};
 rows.sort((a,b)=>rank[a.status]-rank[b.status]||(a.margin??Infinity)-(b.margin??Infinity));
 const pos=rows.findIndex(t=>anId(t)===anKey),n=48,last=Math.max(0,Math.ceil(rows.length/n)-1);
 anPage=focus&&pos>=0?Math.floor(pos/n):Math.min(last,Math.max(anPage,0));
 anVisible=rows.slice(n*anPage,n*(anPage+1));
 if(anVisible.length&&!anVisible.some(t=>anId(t)===anKey)){anKey=anId(anVisible[0]);anReverse=false}
 $('#amScroll tbody').innerHTML=anVisible.map((r,i)=>{
  const current=anId(r)===anKey,reverse=current&&anReverse&&r.kind==='pair';
  const delta=r.fixed!=null&&r.upper!=null?r.upper-r.fixed:null;
  return `<tr data-a="anRow" data-pos="${i}" tabindex="0" aria-selected="${current}" class="${current?'selected':''}">
   ${planCell(reverse?r.peer:r.wire,'id')}${planCell(reverse?r.wire:r.peer)}${planCell(landNum(r.nominal))}${planCell(landNum(r.fixed))}
   ${planCell(landSigned(delta))}${planCell(landNum(r.required))}${planCell(landNum(r.upper))}
   ${planCell(landSigned(r.margin),r.status==='witness'?'error':'')}<td>${reachBadge(r.status)}</td></tr>`;
 }).join('')||'<tr><td class="empty" colspan="9">没有匹配项。</td></tr>';
 $('#amCount').innerHTML=rows.length+' / '+anStudy().summary.total+' 项　'+ib('anPrev','left','上一页','',!anPage)+(anPage+1)+' / '+(last+1)+ib('anNext','right','下一页','',anPage===last);
 const el=$('#amScroll'),mark=$('#amScroll .selected');
 el.scrollTop=focus&&mark?Math.max(0,mark.offsetTop-$('#amScroll thead').offsetHeight-6):0;
 if(!anVisible.length){$('#amFocus').innerHTML='<div class="dualEmpty">没有匹配的检查项。<button class="mini" data-a="anOpen">清除筛选</button></div>';return}
 anPaint();
}
function anPaint(){
 const p=anRow(),pair=p.kind==='pair',valid=p.status!=='unknown',r=project.anchors,box=$('#amFocus');
 landSelect(geometry.loops.rows.find(t=>t.wire===p.wire));
 const xy=geometry.projection.rows.find(t=>t.wire===p.wire),solid=!pair&&reachSolid(p.kind);
 const frame=t=>(pair?anchorPairFrame:anchorSpaceFrame)(geometry,p,t);
 const start=frame(0),end=valid?frame(1):null;
 const tabs=pair||solid?[['solid','三维'],['plan','俯视'],['near','截面']]:[['side','侧视'],['near','截面']];
 const field=(t,v,sub,tone='')=>`<div class="lpMetric ${tone}"><span>${t}</span><b>${landNum(v)}</b><small>${sub}</small></div>`;
 const title=pair?'净距':'净空',canFit=p.status==='witness'&&!anStudy().summary.unknown&&!anStudy().summary.unresolved;
 const reason=({certified:'证明下界满足要求。',witness:p.fixed>=p.required?'固定焊点时满足要求，计入端点偏移后可超限。':'允许偏移内存在超限位置。',unknown:'缺少相关几何、偏差或限值。当前只显示标称位置。',unresolved:'净距区间跨过要求，请核对输入精度。'})[p.status];
 const inactive=valid?'':'disabled',delta=valid&&p.fixed!=null?p.upper-p.fixed:null;
 let critical=null;
 if(p.status==='witness'&&p.nominal>p.required){
  let a=0,b=1;
  for(let i=0;i<42;i++){const m=(a+b)/2;if(frame(m).detail.gap>=p.required)a=m;else b=m}
  critical=a;
 }
 box.innerHTML=`<div class="bar dualToolbar projToolbar lpToolbar"><div class="dualName">
 <h2>${icon('chip',19)}<span class="ellipsis">${esc(p.wire)} <em> / </em> ${esc(p.peer)}</span></h2>
 <span class="tag">双端定位</span>${pair?'<button class="mini link" data-a="anSwap">切换本线</button>':''}</div>
 <div class="group"><button class="mini link" data-a="anBase">固定焊点</button><button class="mini" data-a="anXY">本线 XY</button>
 <button class="mini" data-a="anData">导入公差</button><button class="mini" data-a="anEdit">双端 Z</button><button class="mini" data-a="lpEdit">编辑线弧</button>
 ${canFit?'<button class="mini primary" data-a="anFit">'+icon('auto',14)+'调整预览</button>':''}</div></div>
 <div class="lpBody reachBody"><div class="lpLeft"><div class="lpTools">
 <div class="tolToggle reachViews">${tabs.map(([k,t])=>`<button class="mini" data-an-view="${k}" ${k==='near'&&start?.detail?.gap==null?'disabled':''}>${t}</button>`).join('')}</div>
 <span class="anLegend">${pair?'本线 · 对照线':'本线 · '+esc(csKind[p.kind])}</span></div>
 <div id="amScene" class="dualArt"></div><div class="reachPlay">
 <button class="mini tint" id="anPlay" ${inactive}>播放</button><button class="mini link" id="anZero" ${inactive}>标称</button>
 <input id="reachRange" type="range" min="0" max="100" step="0.01" aria-label="位移比例" ${inactive}>
 <button class="mini link" id="anEnd" ${inactive}>样本</button><output id="reachPct"></output>
 ${critical!=null?'<button class="mini" id="anCritical">临界位</button>':''}</div></div>
 <div class="spReadings lpReadings"><div class="spChooser">${reachBadge(p.status)}<b>${title}对照</b>
 <button class="mini link" id="anInfo">位移明细 ${icon('right',13)}</button><span>单位 µm</span></div>
 <div class="lpMetrics">${field('标称'+title,p.nominal,'要求 ≥ '+landNum(p.required))}${field('固定焊点',p.fixed,'含装配偏差')}${field('双端可达',p.upper,'余量 '+landSigned(p.margin),p.status==='witness'?'over':p.status==='certified'?'':'pending')}</div>
 <div class="reachVerdict ${reachColor(p.status)}">${reason}${delta!==null?' 变化 '+landSigned(delta)+' µm。':''}</div>
 <div class="reachLive"><div class="reachNow"><strong id="anCurrent"></strong><span>当前余量 <b id="reachMargin"></b></span></div>
 <div><span>本线 · 裸片端 ΔXYZ</span><b id="anD"></b></div><div><span>本线 · 封装端 ΔXYZ</span><b id="anL"></b></div>
 <div><span id="anSeg"></span><b id="anPoint"></b></div><div><span id="anFace"></span><b id="anBoundary"></b></div></div>
 <div class="amLimits"><span>本线水平半径 <b>${landNum(xy?.diePosition)} / ${landNum(xy?.landPosition)}</b></span>
 <span>裸片 Z ± <b>${landNum(r.dieZ)}</b></span><span>封装 Z ± <b>${landNum(r.landZ)}</b></span></div></div></div>`;
 const scene=$('#amScene'),range=$('#reachRange'),play=$('#anPlay');
 let f=valid?1:0,view=tabs[0][0],orbit={},handle=0,drag;
 const reference=solid&&end?{solids:[geometry,end.geometry].map(g=>g.space.rules.find(r=>r.id===p.peer)),
  points:[start.detail.point,end.detail.point],path:geometry.loops.rows.find(r=>r.wire===p.wire).path,shift:p.shift}:null;
 function draw(t){
  if(!scene.isConnected)return;
  f=t;const v=t===0?start:t===1?end:frame(t),d=v?.detail;
  const show3=view==='solid';
  scene.classList.toggle('reachOrbit',show3);scene.tabIndex=show3?0:-1;
  scene.setAttribute('aria-label',show3?'拖动或按方向键旋转，双击或按 Home 复位':'当前偏移下的最近位置');
  scene.innerHTML=!d?'<span class="dualEmpty">请补齐线弧资料</span>':pair?
   loopDrawing(v.geometry,d,view==='near'?{near:true}:view==='plan'?{pitch:Math.PI/2,yaw:0}:orbit,p.wire):
   spaceDrawing(v.geometry,d,view,{...orbit,reach:view==='near'?null:reference});
  for(const b of box.querySelectorAll('[data-an-view]'))b.setAttribute('aria-pressed',String(b.dataset.anView===view));
  range.value=(100*t).toFixed(2);$('#reachPct').textContent=valid?fmt(t*100,2)+'%':'—';
  $('#anCurrent').textContent=(t===0?'标称':t===1?'可达样本':t===critical?'临界位置':'偏移过程')+' · '+title+' '+landNum(d?.gap);
  $('#reachMargin').textContent=t===critical?'0':landSigned(d?.margin);
  $('#reachMargin').className=d?.margin==null?'unknown':d.margin< -1e-7?'error':'good';
  $('#anD').textContent=reachVector(p.dieShift?.map(x=>t*x));$('#anL').textContent=reachVector(p.landShift?.map(x=>t*x));
  const seg=(id,k)=>id+(k?' · 第 '+k+' 段':'');
  $('#anSeg').textContent=seg(p.wire,pair?d?.segmentA:d?.segment);
  $('#anFace').textContent=pair?seg(p.peer,d?.segmentB):p.peer+' · '+reachFace(p.kind,d?.face);
  $('#anPoint').textContent=reachVector(pair?d?.pointA:d?.point);$('#anBoundary').textContent=reachVector(pair?d?.pointB:d?.boundary);
 }
 function stop(){if(handle)cancelAnimationFrame(handle);handle=0;play.textContent='播放'}
 function seek(t){stop();draw(t)}
 range.oninput=()=>seek(+range.value/100);
 range.onkeydown=e=>{if(['ArrowRight','ArrowLeft','ArrowUp','ArrowDown'].includes(e.key)){e.preventDefault();seek(Math.min(1,Math.max(0,f+(['ArrowRight','ArrowUp'].includes(e.key)?1:-1)*.01)))}};
 $('#anZero').onclick=()=>seek(0);$('#anEnd').onclick=()=>seek(1);
 if(critical!=null)$('#anCritical').onclick=()=>seek(critical);
 $('#anInfo').onclick=()=>{stop();anInfo(p)};
 play.onclick=()=>{
  if(handle)return stop();
  const base=f>=1?0:f,now=performance.now();play.textContent='暂停';draw(base);
  function step(ts){if(!scene.isConnected||modal.open)return stop();draw(Math.min(1,base+Math.max(0,ts-now)/3600));if(f>=1)return stop();handle=requestAnimationFrame(step)}
  handle=requestAnimationFrame(step);
 };
 for(const b of box.querySelectorAll('[data-an-view]'))b.onclick=()=>{view=b.dataset.anView;draw(f)};
 const yaw=()=>orbit.yaw??(pair?.32:-.42),pitch=()=>orbit.pitch??(pair?.59:.56);
 function rotate(y,z){const a=Math.max(-Math.PI/2,Math.min(Math.PI/2,z));orbit={yaw:y,pitch:a,tilt:a};draw(f)}
 scene.ondblclick=()=>{orbit={};draw(f)};
 scene.onpointerdown=e=>{if(view!=='solid'||e.button!==0)return;drag=[e.pointerId,e.clientX,e.clientY,yaw(),pitch()];scene.setPointerCapture(e.pointerId)};
 scene.onpointermove=e=>{if(drag?.[0]===e.pointerId&&scene.hasPointerCapture(e.pointerId))rotate(drag[3]+(e.clientX-drag[1])*.009,drag[4]+(e.clientY-drag[2])*.009)};
 scene.onlostpointercapture=scene.onpointercancel=()=>{drag=null};
 scene.onkeydown=e=>{if(view!=='solid')return;if(e.key==='Home'){e.preventDefault();orbit={};draw(f);return}
  const move={ArrowLeft:[-.12,0],ArrowRight:[.12,0],ArrowUp:[0,.09],ArrowDown:[0,-.09]}[e.key];if(move){e.preventDefault();rotate(yaw()+move[0],pitch()+move[1])}};
 draw(f);
}
function anInfo(p){
 const item=(k,v)=>`<div><span>${esc(k)}</span><b>${esc(v??'—')}</b></div>`;
 const vector=(id,d,l,w)=>item(id+' · 裸片端 / 封装端 ΔXYZ',reachVector(d)+'　/　'+reachVector(l))+item(id+' · 中间点 ΔZ',landSigned(w));
 show('双端定位 · '+p.wire+' / '+p.peer,`<div class="reachInfo">
 <div>${reachBadge(p.status)} <strong>可达样本 · µm</strong></div><div class="reachFacts">
 ${item('标称 / 固定焊点',landNum(p.nominal)+' / '+landNum(p.fixed))}${item('要求',p.required)}${item('证明下界',p.lower)}${item('可达样本值',p.upper)}
 ${vector(p.wire,p.dieShift,p.landShift,p.wireShift)}
 ${p.kind==='pair'?vector(p.peer,p.otherDieShift,p.otherLandShift,p.otherWireShift):item(p.peer+' · 结构 ΔXYZ',reachVector(p.shift))}
 ${item('本线最近点 XYZ',reachVector(p.point))}${item('对照最近点 XYZ',reachVector(p.boundary))}</div>
 <div class="note">固定焊点一栏包含中间点与结构偏差。双端联检还允许两端在各自 XY 圆盘及 Z 区间内移动。各项最坏位置分别计算，不能假设同时达到。缺失值以横线表示。</div></div>`,
 {submit:()=>download('anchor-sample.json',JSON.stringify({tool:'PinPlan 2.7.0',units:'µm',project:project.name,anchors:project.anchors,assembly:project.assembly,
 tolerances:project.tolerances.filter(t=>t.wire===p.wire||p.kind==='pair'&&t.wire===p.peer),sample:p},null,2)+'\n')},'导出此项 JSON','','wide');
}
function anHeights(id=''){
 const rows=[...anStudy().heights.rows].sort((a,b)=>a.wire===id?-1:b.wire===id?1:(a.margin??Infinity)-(b.margin??Infinity));
 show('双端定位 · 弧高范围',`<p>以两端中较高的焊点为基准，分别取可达的最高和最低基准面。中间点按装配公差独立变化。单位 µm。</p><div id="anHeights">
 ${powerTable(['线号','标称','最低','最高','要求范围','余量','结论',''],rows.map((t,i)=>`<tr>${planCell(t.wire)}${[t.height,t.low,t.high].map(v=>planCell(landNum(v))).join('')}${planCell(landNum(t.minHeight)+' – '+landNum(t.maxHeight))}${planCell(landSigned(t.margin))}<td>${reachBadge(t.status)}</td><td>${t.status==='witness'?`<button class="mini link" data-a="anFitHeight" data-pos="${i}">调整</button>`:''}</td></tr>`).join(''),'没有弧高项')}</div>`,
 {anFitHeight:b=>anFit(rows[+b.dataset.pos].wire)},'','','large');
}
function anFit(wire=selectedWire){
 const {project:next,study,before,offset,review}=fitAnchor(project,wire);
 const prev=before.rows.find(t=>anId(t)===anKey&&t.status==='witness'&&(t.wire===wire||t.kind==='pair'&&t.peer===wire));
 const h=s=>s.heights.rows.find(t=>t.wire===wire);
 const values=(s,p)=>({row:s.rows.find(q=>prev&&anId(q)===anId(prev)),h:h(s),s,z:p.wireLoops.find(t=>t.wire===wire).points.map(q=>landNum(q[2])).join(' / ')});
 const a=values(before,project),b=values(study,next);
 const scale=[a,b].flatMap(t=>t.row?[t.row.nominal,t.row.fixed,t.row.upper,t.row.required]:[t.h.minHeight,t.h.maxHeight,t.h.low,t.h.high]);
 const chart=(title,t)=>`<div><b>${title} · ${prev?'净距 / 净空':'弧高'}（µm）</b><div class="amMini">${t.row?
  amChart([['标称',t.row.nominal],['固定焊点',t.row.fixed],['双端可达',t.row.upper]],t.row.required,null,scale):
  amChart([['最低弧高',t.h.low],['最高弧高',t.h.high]],t.h.minHeight,t.h.maxHeight,scale)}</div></div>`;
 const checks=[['中间点 Z',t=>t.z],['弧高范围',t=>landNum(t.h.low)+' – '+landNum(t.h.high)],
 ...(prev?[[prev.wire+' / '+prev.peer+' 可达值',t=>landNum(t.row.upper)],['样本余量',t=>landSigned(t.row.margin)]]:[]),
 ['全工程最小样本余量',t=>landSigned(t.s.summary.minMargin)],['已证满足 / 全部净距与净空',t=>t.s.summary.certified+' / '+t.s.summary.total],
 ['双端弧高通过 / 全部',t=>t.s.heights.summary.certified+' / '+t.s.heights.summary.total]];
 const total=anchorOverview(overview(next,review.issues),study.summary);
 show('双端定位调整预览 · '+wire,`<div class="dualCompare">${chart('当前',a)}${chart('候选',b)}</div>
 ${powerTable(['长度单位 µm','当前','候选'],checks.map(([k,fn])=>'<tr>'+[k,fn(a),fn(b)].map(v=>planCell(v)).join('')+'</tr>').join(''),'')}
 <div class="note">仅将 ${esc(wire)} 中间点 Z 调整 ${landSigned(offset)} µm。两端、XY、其他线和全部规则不变。应用后可撤销。全工程剩余 ${total.errors} 项冲突或风险、${total.unknowns} 项待定。</div>`,
 {submit:()=>commit(next,'已调整 '+wire+' 并复核双端定位',{anView:true,anKey:prev?anKey:'',anReverse,sample:false},true)},'应用到本地工程','','large dualPreview');
}
function anHelp(){
 show('双端定位联检',`<p>“本线 XY”编辑两端各自的位置半径。“双端 Z”填写全工程两个高度偏差。0 表示固定，空白表示待核。高度和水平偏差独立。</p>
 <p>从下表选择线对或结构。拖动三维图旋转，双击复位。播放路径从标称位置到一个允许的样本，临界位标出路径上一处净空等于要求的位置。位移百分比不代表失效概率。</p>
 <p>标称值按原始坐标计算。固定焊点一栏还包含中间点与结构偏差。双端可达一栏再叠加焊点偏移。点位移明细查看证明下界和样本值。两者之间仍跨过限值时保留未决。</p>
 <p>“调整预览”只搜索本线中间点统一升降的有限档位。线间有风险时可以切换本线再尝试。未叠加二维线扫、相关位移或实际工艺变形。导出工程 JSON 可保存修改。</p>`,{},'','','wide');
}
const anActions={
 anOpen:()=>anOpen(),anRow:b=>{const t=anVisible[+b.dataset.pos];if(!t)return;anKey=anId(t);anReverse=false;
  const top=$('#amScroll').scrollTop;anTable();$('#amScroll').scrollTop=top},
 anSwap:()=>{anReverse=!anReverse;anTable(true)},anNext:()=>{anPage++;anTable()},anPrev:()=>{anPage--;anTable()},
 anTab:b=>{anMode=b.dataset.key;anPage=0;for(const t of document.querySelectorAll('[data-a=anTab]'))t.setAttribute('aria-pressed',String(t===b));anTable()},
 anEdit:()=>anEdit(),anData:()=>anEdit(true),anHeights:()=>anHeights(),anFit:()=>anFit(),anXY:tolEdit,
 anBase:()=>{const p=anRow();openAssembly(p.wire,p.kind==='pair'?'pairs':'details',p.peer)},
 anBackup:()=>download('project.json',JSON.stringify(project,null,2)+'\n'),
 anCSV:()=>download('anchor-proof.csv',anchorCSV(anStudy())),anJSON:()=>download('anchor-proof.json',anchorJSON(anStudy()))
};
