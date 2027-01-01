let csPeer='',csQuery='',csFilter='',csPage=0,csDetails=false,csMode='auto',csOrbit={};
const csKind={lid:'盖板',cavity:'腔体',keepout:'禁入区',rotated:'旋转盒',prism:'棱柱'};
const csFace={xMin:'左壁',xMax:'右壁',yMin:'前壁',yMax:'后壁',zMin:'腔底',zMax:'下表面',box:'盒体'};
function resetSpace(){csPeer=csQuery=csFilter='';csPage=0;csDetails=false;csMode='auto';csOrbit={}}
function openSpace(wire=selectedWire,id=''){
 if(!project.packageSpace)return csData();
 clearBondFilters();resetSpace();physical=true;powerMode=oaMode=false;bondTab='space';
 const rows=geometry.space.rows;
 landSelect(rows.find(r=>r.wire===wire)||rows.find(r=>r.status==='error')||rows[0]);
 csPeer=id;render(true);
}
function csSave(p,msg,id=''){
 if(!p)return;
 commit(p,msg,{sample:false,csView:!!p.packageSpace,lpView:!p.packageSpace,wire:selectedWire,structure:id},true);
}
function csData(){
 if(!project.wireLoops)throw Error('请先提供三维线弧表。');
 const state={busy:false,candidate:null};
 const blank=()=>spaceCSV([{id:'CAV',kind:'cavity'},{id:'LID',kind:'lid'}]);
 show('封装结构表',`<p>单位 µm，与线弧共用绝对坐标。腔体 cavity 填四壁和底面，盖板 lid 填下表面 Z，keepout 填长方体六个面。rotated 另填角度 angle，prism 用 points 指定 XY 轮廓和 zMin、zMax 指定高度。minGap 为线身最小净空。</p>
 <div class="group dataset"><button class="mini" data-a="csFile">${icon('import',14)}读取 CSV</button><button class="mini link" data-a="csPrismTemplate">旋转盒与棱柱示例</button><button class="mini link" data-a="csTemplate">基础示例</button>
 <button class="mini link" data-a="csBlank">空白模板</button><input id="csFile" type="file" accept=".csv,.txt,.tsv" hidden></div>
 <textarea rows="7" spellcheck="false" id="csText" aria-label="封装结构 CSV">${esc(project.packageSpace?spaceCSV(project.packageSpace):blank())}</textarea>
 <small id="csReceipt">必须包含一个腔体和一个盖板。未知坐标留空，检查后整表替换。</small>
 <div id="dualReview" class="note" hidden></div>`,{
  csPrismTemplate:()=>download('prism-space.csv',spaceCSV(prismExample(ppMultiOA,ppMultiTable).packageSpace)),
  csTemplate:()=>download('package-space.csv',spaceCSV(spaceExample(ppMultiOA,ppMultiTable).packageSpace)),
  csFile:()=>$('#csFile').click(),
  csBlank(){invalidate();area.value=blank();$('#csReceipt').textContent='已列出腔体和盖板。需要时可添加禁入区。'},
  csOff:()=>confirmChange('移除封装结构','移除腔体、盖板、禁入区和关联的装配公差，保留线弧与所有二维检查，可撤销。',()=>{
   const {packageSpace,assembly,anchors,...p}=project;csSave(p,'已移除封装结构，保留三维线弧');
  },'移除封装结构'),
  submit(){
   if(state.busy)throw Error('文件仍在读取。');
   invalidate();
   const p=normalizeProject({...project,packageSpace:parseSpaceCSV(area.value)});
   dualReview(p,'',$('#dualReview'));state.candidate=p;
  },
  dualApply:()=>{if(!state.busy)csSave(state.candidate,'已更新封装结构并复核全工程')}
 },'检查预览',project.packageSpace?'<button class="mini link danger" data-a="csOff">移除封装结构</button>':'','wide');
 const {area,invalidate}=bindDualCSV('cs','封装结构表',state,parseSpaceCSV,spaceCSV);
}
function csEdit(add=false){
 const prev=add?null:project.packageSpace.find(t=>t.id===csPeer);
 let kind=prev?.kind||'keepout',candidate=null,nextId='',keys=[];
 const obstacle=!['cavity','lid'].includes(kind);
 const fields={xMin:'X 下限',xMax:'X 上限',yMin:'Y 下限',yMax:'Y 上限',zMin:kind==='cavity'?'腔底 Z':'Z 下限',zMax:kind==='lid'?'盖板下表面 Z':'Z 上限',angle:'旋转角度（°）',minGap:'最小净空'};
 const help={lid:'平面下方为允许区域，按线弧最高点和线身半径检查。',cavity:'腔体四壁与底面限定可用空间。上方由盖板单独检查。',keepout:'长方体与工程 XYZ 轴平行，按有限线段到盒体的最短距离检查。',rotated:'填写旋转前的边界。绕矩形中心逆时针旋转为正，顺时针为负，允许 −360° 至 360°。',prism:'按轮廓顺序输入 3 至 64 个 XY 顶点，允许凹角。沿 Z 轴拉伸为实心棱柱。'};
 const values={...prev,points:prev?.points?.map(p=>p.join(' ')).join('\n')||''};
 show((add?'新增':'编辑')+(obstacle?'禁入区':csKind[kind]),`<div class="dualForm">
 <div class="fields csKindRow"><label>结构编号<input id="cs-id" value="${esc(prev?.id)}" autocomplete="off"></label>
 ${obstacle?`<label>形状<select id="cs-kind">${options([['keepout','轴对齐长方体'],['rotated','旋转盒'],['prism','多边形棱柱']],kind)}</select></label>`:''}</div>
 <p id="csHelp"></p><div id="csGeometry"></div>
 <label class="spSource">资料来源（选填）<input id="cs-source" maxlength="128" value="${esc(prev?.source)}" autocomplete="off"></label></div>
 <div id="dualReview" class="note" hidden></div>`,{
  submit(){
   invalidate();
   const row=readRow();
   const packageSpace=add?[...project.packageSpace,row]:project.packageSpace.map(t=>t===prev?row:t);
   const p=normalizeProject({...project,packageSpace});
   dualReview(p,'',$('#dualReview'));candidate=p;nextId=row.id;
   modal.scrollTop=modal.scrollHeight;
  },
  dualApply:()=>csSave(candidate,'已更新'+csKind[kind]+'并复核全工程',nextId),
  csDrop:()=>confirmChange('删除禁入区','将移除 '+prev.id+'，其他结构仍保留。可撤销。',()=>{
   csSave({...project,packageSpace:project.packageSpace.filter(t=>t!==prev)},'已删除禁入区 '+prev.id);
  },'删除禁入区')
 },'检查预览',prev&&obstacle?'<button class="mini link danger" data-a="csDrop">删除禁入区</button>':'','wide');
 function invalidate(){candidate=null;$('#dualReview').hidden=true;$('.msg').hidden=true}
 function readRow(){
  const row={id:$('#cs-id').value.trim(),kind,source:$('#cs-source').value};
  for(const k of keys)row[k]=$('#cs-'+k).value;
  if(kind==='prism'){
   const raw=$('#cs-points').value.trim();
   row.points=raw?raw.split(/\||\r?\n/).map(s=>s.trim().split(/[ \t]+/)):null;
  }
  return row;
 }
 function preview(){
  const box=$('#csShape');if(!box)return;
  try{
   const rule=normalizePackageSpace([{id:'CAV',kind:'cavity'},{id:'LID',kind:'lid'},{...readRow(),id:'PREVIEW',source:''}])[2];
   if(prismFootprint(rule))box.innerHTML=spacePlan(rule);
   else box.textContent=kind==='rotated'?'补齐 XY 范围和角度后显示轮廓':'填写 XY 顶点后显示轮廓';
  }catch{box.textContent='暂时无法绘制轮廓，请点“检查预览”核对输入。'}
 }
 function form(){
  const shaped=kind==='rotated'||kind==='prism';
  keys=Object.keys(fields).filter(k=>k==='minGap'||(k==='angle'?kind==='rotated':
   kind==='lid'?k==='zMax':kind==='prism'?k==='zMin'||k==='zMax':kind!=='cavity'||k!=='zMax'));
  $('#csHelp').textContent=help[kind]+' 绝对坐标，单位 µm。未知项请留空。';
  $('#csGeometry').className=shaped?'csFormGeometry':'';
  $('#csGeometry').innerHTML=`<div><div class="fields">${keys.map(k=>geoInput('cs-'+k,fields[k],values[k])).join('')}</div>
  ${kind==='prism'?`<label class="spSource">轮廓顶点 XY<textarea id="cs-points" rows="5" spellcheck="false" placeholder="每行填一对 X Y">${esc(values.points)}</textarea></label><small>各点用换行或竖线分隔。末点自动连接首点。</small>`:''}</div>
  ${shaped?'<div id="csShape" class="dualArt" aria-label="结构轮廓预览"></div>':''}`;
  for(const el of modal.querySelectorAll('input,textarea'))el.oninput=()=>{invalidate();preview()};
  preview();
 }
 if(obstacle)$('#cs-kind').onchange=e=>{
  invalidate();
  for(const k of keys)values[k]=$('#cs-'+k).value;
  if(kind==='prism')values.points=$('#cs-points').value;
  kind=e.target.value;form();
 };
 form();
}
function csPreview(){
 const id=selectedWire,{project:next,review,method}=fitLoop(project,id);
 const peer=csPeer;
 const data=g=>({g,d:spaceDetail(g,id,peer),r:g.loops.rows.find(t=>t.wire===id),s:g.space.summary});
 const a=data(geometry),b=data(review.geometry),summary=overview(next,review.issues);
 const local=['rotated','prism'].includes(a.d.kind);
 const fig=(title,v)=>`<div><b>${title}</b><div class="projMini">${spaceDrawing(v.g,v.d,local?'solid':'side',{otherPoint:v===a?b.d.point:a.d.point})}</div></div>`;
 const items=[
  ['中间点 Z',v=>v.r.path.slice(1,-1).map(p=>landNum(p[2])).join(' / ')],
  ['弧高',v=>landNum(v.r.height)],
  ...geometry.space.rules.filter(t=>['cavity','lid'].includes(t.kind)||t.id===peer||spaceDetail(geometry,id,t.id).status==='error').map(t=>
   [csKind[t.kind]+' '+t.id+' 净空（≥ '+landNum(t.minGap)+'）',v=>landNum(spaceDetail(v.g,id,t.id).gap)]),
  ['最紧线间余量',v=>landSigned(v.r.margin)],
  ['全工程最小结构余量',v=>landSigned(v.s.minMargin)],
  ['结构冲突 / 待核对',v=>v.s.failed+' / '+v.s.unknown]
 ];
 const rows=items.map(([t,fn])=>'<tr>'+[t,fn(a),fn(b)].map(v=>planCell(v)).join('')+'</tr>').join('');
 show('结构净空调整预览 · '+id,`<div class="dualCompare">${fig('当前',a)}${fig('候选',b)}</div>
 ${powerTable(['长度单位 µm','当前','候选'],rows,'')}
 <div class="note">${local?'两图采用相同视角与比例。 ':''}${esc(id)} · ${esc(method)}。保留两端焊点、中间点 XY、结构范围与限值。<br>已核对 ${b.s.checked} / ${b.s.checks} 项结构净空和 ${b.g.loops.summary.checkedPairs} 对线间净距。全工程 ${summary.errors} 项冲突，${summary.unknowns} 项待定。可按 Ctrl+Z 撤销。</div>`,
 {submit:()=>csSave(next,'已调整 '+id+'，完成结构与线间净距复核',peer)},'应用到本地工程','','large dualPreview');
}
function csRedraw(){
 const box=$('#csScene');if(!box)return;
 const d=spaceDetail(geometry,selectedWire,csPeer);
 const shaped=['rotated','prism'].includes(d.kind);
 const view=csMode==='auto'||csMode==='near'&&(!d.point||!Number.isFinite(geometry.space.rows.find(r=>r.wire===selectedWire).diameter))||!shaped&&['solid','plan'].includes(csMode)?(shaped?'solid':'side'):csMode;
 box.innerHTML=spaceDrawing(geometry,d,view,csOrbit);
 box.classList.toggle('csOrbit',view==='solid');box.tabIndex=view==='solid'?0:-1;
 box.setAttribute('aria-label',view==='solid'?'拖动或按方向键旋转，双击或按 Home 复位':'封装净空视图');
 $('#csHint').textContent=({near:'标示截面与边界',top:'按 XY 叠加显示',plan:'顶点按输入顺序编号',solid:'拖动旋转 · 双击复位'})[view]||'圆环标示最近点';
 for(const b of document.querySelectorAll('[data-a="csMode"]'))b.setAttribute('aria-pressed',String(view===b.dataset.key));
}
function csAttachOrbit(box){
 let drag;
 const rotate=(yaw,tilt)=>{csOrbit={yaw,tilt:Math.max(-Math.PI/2,Math.min(Math.PI/2,tilt))};csRedraw()};
 const home=()=>{csOrbit={};csRedraw()};
 box.ondblclick=home;
 box.onpointerdown=e=>{
  if(!box.classList.contains('csOrbit')||e.button!==0)return;
  drag={id:e.pointerId,x:e.clientX,y:e.clientY,yaw:csOrbit.yaw??-.42,tilt:csOrbit.tilt??.56};
  box.setPointerCapture(e.pointerId);
 };
 box.onpointermove=e=>{if(drag?.id===e.pointerId&&box.hasPointerCapture(e.pointerId))rotate(drag.yaw+(e.clientX-drag.x)*.009,drag.tilt+(e.clientY-drag.y)*.009)};
 box.onlostpointercapture=box.onpointercancel=()=>{drag=null};
 box.onkeydown=e=>{
  if(!box.classList.contains('csOrbit'))return;
  if(e.key==='Home'){e.preventDefault();return home()}
  const dir={ArrowUp:[0,.09],ArrowDown:[0,-.09],ArrowLeft:[-.12,0],ArrowRight:[.12,0]}[e.key];if(!dir)return;
  e.preventDefault();rotate((csOrbit.yaw??-.42)+dir[0],(csOrbit.tilt??.56)+dir[1]);
 };
}
function csFaceName(d){
 if(!['rotated','prism'].includes(d.kind))return csFace[d.face]||'待定';
 if(d.face.startsWith('side:'))return '第 '+d.face.slice(5)+' 边';
 return {inside:'实体内',zMin:'底面',zMax:'顶面'}[d.face]||'待定';
}
function csPaint(){
 const g=geometry,data=g.space,r=data.rows.find(v=>v.wire===selectedWire);
 if(!r)return;
 if(!data.rules.some(t=>t.id===csPeer))csPeer=spaceCritical(g,r).id;
 const q=data.rules.find(t=>t.id===csPeer),d=spaceDetail(g,r.wire,q.id),loop=g.loops.rows.find(t=>t.wire===r.wire);
 const shaped=['rotated','prism'].includes(q.kind);
 const views=shaped?[['solid','三维'],['plan','轮廓'],['side','侧视'],['top','总图'],['near','净空']]:[['side','沿线侧视'],['top','俯视总图'],['near','局部净空']];
 const peers=data.rules.map(t=>[t.id,csKind[t.kind]+' · '+t.id+(t.id===r.peer?' · 最紧':'')]);
 const metric=(title,val,sub,kind,signed=false)=>`<div class="lpMetric ${kind}"><span>${title}</span>${lpValue(val,signed)}<small>${sub}</small></div>`;
 const tone=d.status==='error'?'over':d.status==='unknown'?'pending':'';
 const witness=(name,where,p)=>`<div><span>${name}</span><span>${where}</span><b>${lpXYZ(p)}</b></div>`;
 const note=d.gap==null?(d.status==='error'?'资料不全，已知尺寸已能确认冲突。':'资料不全，相关数值待定。'):d.gap< -1e-7?(['keepout','rotated','prism'].includes(d.kind)&&d.distance===0?'中心线接触或进入禁入区。':'线身已越过结构边界。'):d.status==='error'?'未碰撞，预留净空不足。':d.status==='unknown'?'最小净空要求待定。':'当前结构净空满足要求。';
 $('#csFocus').innerHTML=`<div class="bar dualToolbar projToolbar lpToolbar"><div class="dualName">
 <h2>${icon('chip',19)}<span class="ellipsis" title="${esc(r.wire)}">${esc(r.wire)}</span></h2>
 ${landBadge(r)}<span class="dualWireMeta ellipsis">${esc(r.pad)}　→　${esc(r.pin)} 号脚</span></div>
 <div class="group"><button class="mini tint" data-a="amOpen">${project.assembly?'装配公差':'启用装配公差'}</button><button class="mini link" data-a="csBase">三维线弧 ${icon('right',13)}</button>
 <button class="mini" data-a="csData">结构表</button><button class="mini" data-a="csAdd">新增禁入区</button>
 <button class="mini ${d.status==='unknown'?'primary':''}" data-a="csEdit">编辑${csKind[q.kind]}</button>
 <button class="mini" data-a="lpEdit">编辑线弧</button>
 ${r.status==='error'?'<button class="mini primary" data-a="csFit">'+icon('auto',14)+'调整预览</button>':''}</div></div>
 <div class="lpBody"><div class="lpLeft">
 <div class="lpTools"><div class="tolToggle" role="group" aria-label="封装结构视图">${views.map(([k,t])=>`<button class="mini" data-a="csMode" data-key="${k}" ${k==='near'&&(!d.point||!r.diameter)?'disabled':''}>${t}</button>`).join('')}</div>
 <small id="csHint"></small></div><div class="dualArt" id="csScene"></div>
 <div class="spCaption"><span><i></i>线身 Ø ${landNum(r.diameter)} µm</span><span><i></i>腔体与盖板</span><span><i></i>禁入区</span></div></div>
 <div class="spReadings lpReadings"><div class="spChooser"><label>检查结构 <select id="csPeer">${options(peers,csPeer)}</select></label>
 ${landBadge(d)}${r.peer&&r.peer!==csPeer?'<button class="mini link" data-a="csWorst">查看最紧</button>':''}<span>单位 µm</span></div>
 <div class="lpMetrics">
 ${metric('线身净空',d.gap,'要求 ≥ '+landNum(d.required),tone)}
 ${metric('净空余量',d.margin,'净空 − 要求',tone,true)}
 ${metric('当前弧高',loop.height,'线间余量 '+landSigned(loop.margin),loop.heightMargin< -1e-7?'over':loop.height==null?'pending':'')}</div>
 <div class="lpPoints"><div class="lpPointBar"><strong>最近位置 · XYZ</strong><span>中心至结构 ${lpValue(d.distance)}</span></div>
 ${witness('中心线',d.segment?'第 '+d.segment+' 段':'待定',d.point)}${witness(csKind[q.kind],csFaceName(d),d.boundary)}</div>
 <div class="spFoot"><span class="${d.status}">${note}</span><span class="ellipsis" title="${esc(q.source)}">${esc(q.source||'来源未填')}</span></div>
 </div></div>`;
 $('#csPeer').onchange=e=>csChoose(e.target.value);csAttachOrbit($('#csScene'));csRedraw();
}
function csChoose(id){
 csPeer=id;
 if(!csDetails)return csPaint();
 if(!geometry.space.details.some(r=>r.wire===selectedWire&&r.id===id))return openSpace(selectedWire,id);
 csQuery=csFilter='';render(true);
}
function renderSpace(el){
 const {summary:s}=geometry.space;
 const cols=csDetails?['线号','结构','类型','最近段','中心至结构','线身净空','要求','余量','状态']:['线号','PAD / 脚号','线径','最近结构','最小净空','最紧结构','对应净空','余量','状态'];
 el.innerHTML=`<div class="dualLayout lpLayout csLayout"><section class="panel" id="csFocus"></section>
 <section class="panel dualList"><div class="bar"><div class="dualTotals">
  <div class="tolToggle" role="group" aria-label="结构列表"><button class="mini" data-a="csWires" aria-pressed="${!csDetails}">逐线</button><button class="mini" data-a="csDetails" aria-pressed="${csDetails}">逐项</button></div>
  <span>通过 <b class="good">${s.ok} / ${s.total}</b> 根</span><span>结构 <b>${s.structures}</b> 个</span>
  <span>净空冲突 <b class="${s.failed?'error':''}">${s.failed}</b> 项</span>
  <span>待核对 <b class="${s.unknown?'unknown':''}">${s.unknown}</b> 项</span></div>
 <div class="filters"><label class="search">${icon('search',15)}<input type="search" id="csQuery" aria-label="搜索结构检查" placeholder="${csDetails?'查找线号、结构或管脚':'查找线号、PAD、端口或脚号'}" value="${esc(csQuery)}"></label>
 <select id="csFilter" aria-label="筛选净空">${options([['',csDetails?'全部检查':'全部线号'],['error','有冲突'],['unknown','待定'],['ok','已通过'],...(csDetails?Object.entries(csKind):[])],csFilter)}</select></div></div>
 <div id="csScroll" class="${csDetails?'asDetails':''}"><table><thead><tr>${cols.map(h=>'<th>'+h+'</th>').join('')}</tr></thead><tbody></tbody></table></div>
 <div id="csPages" class="bar"><span id="csCount"></span><span>已核对 ${s.checked} / ${s.checks} 项　最小已知净空余量 ${landSigned(s.minMargin)} µm</span>
 <div class="group"><span>长度 µm</span><button class="mini link" data-a="csCSV">${icon('export',15)}${csDetails?'结构明细':'逐线明细'}</button></div></div>
 ${s.omitted?`<div class="note">列表和导出保留前 8192 项。另有 ${s.omitted} 项计入全量检查，逐线视图可指定任一结构查询。</div>`:''}</section></div>`;
 $('#csFilter').onchange=e=>{csFilter=e.target.value;csPage=0;csTable()};
 $('#csQuery').oninput=e=>{csQuery=e.target.value;csPage=0;csTable()};
 csTable(true);
}
function csTable(focus=false){
 const data=geometry.space,all=csDetails?data.details:data.rows,q=csQuery.trim().toLowerCase();
 const matches=new Set(geometry.wires.filter(w=>!q||[w.wire,w.pad,w.pin,...w.ports].some(v=>v.toLowerCase().includes(q))).map(r=>r.wire));
 const rows=all.filter(r=>(!csFilter||r.status===csFilter||r.kind===csFilter)&&
  (matches.has(r.wire)||csDetails&&[r.id,csKind[r.kind]].some(v=>v.toLowerCase().includes(q))));
 const current=r=>r.wire===selectedWire&&(!csDetails||r.id===csPeer);
 const per=64,max=Math.ceil(rows.length/per)||1,pos=rows.findIndex(current);
 if(focus&&pos>=0)csPage=Math.floor(pos/per);
 csPage=Math.max(0,Math.min(csPage,max-1));
 const page=rows.slice(csPage*per,(csPage+1)*per);
 if(page.length&&!page.some(current)){
  csPeer=page[0].id||'';landSelect(data.rows.find(r=>r.wire===page[0].wire));
 }
 const field=v=>planCell(landNum(v)),margin=v=>planCell(landSigned(v),v< -1e-7?'error':'');
 $('#csScroll tbody').innerHTML=page.map(r=>{
  const on=current(r);
  const columns=csDetails?planCell(r.id)+planCell(csKind[r.kind])+field(r.segment)+field(r.distance)+field(r.gap)+field(r.required):
   planCell(r.pad+' / '+r.pin)+field(r.diameter)+planCell(r.nearest||'—')+field(r.gap)+planCell(r.peer||'—')+field(r.worstGap);
  return `<tr data-a="csRow" data-id="${esc(r.wire)}" data-peer="${esc(r.id)}" tabindex="0" aria-selected="${on}" class="${on?'selected':''}">
   <td class="id" title="${esc(r.wire)}"><i class="dot ${r.status}"></i>${esc(r.wire)}</td>${columns}${margin(r.margin)}<td>${landBadge(r)}</td></tr>`;
 }).join('')||'<tr><td class="empty" colspan="9">没有匹配项。</td></tr>';
 $('#csCount').innerHTML=`${rows.length} / ${all.length} ${csDetails?'项':'根'} ${max>1?ib('csPrev','left','上一页','',!csPage)+(csPage+1)+' / '+max+ib('csNext','right','下一页','',csPage>=max-1):''}`;
 const scroll=$('#csScroll'),selected=$('#csScroll .selected'),head=$('#csScroll thead');
 const height=selected?.offsetHeight||36,visible=Math.floor((scroll.clientHeight-head.offsetHeight)/height);
 scroll.scrollTop=focus&&selected?Math.max(0,selected.offsetTop-head.offsetTop-head.offsetHeight-Math.floor(visible/2)*height):0;
 if(page.length)csPaint();
 else $('#csFocus').innerHTML='<div class="dualEmpty">没有匹配项。 <button data-a="csOpen" class="mini">清除筛选</button><button data-a="csData" class="mini">结构表</button></div>';
}
function csList(details){
 if(csDetails===details)return;
 csQuery=csFilter='';csPage=0;csDetails=details;render(true);
}
function csHelp(){
 show('核对封装结构净空',`<p>打开“结构表”可下载示例或导入 CSV。选择腔体、盖板或禁入区，在“编辑”中填写绝对坐标和最小净空。线弧与结构须共用同一零面，长度单位 µm。</p>
 <h3>旋转盒和多边形棱柱</h3><p>点“新增禁入区”选择形状。旋转盒使用旋转前的 XY 范围和绕中心逆时针角度。棱柱按顺序输入绝对 XY 点，可有凹角，沿 Z 挤出。点“轮廓”看局部俯视，顶点从 1 开始，边号取起点编号，最后一边回到起点。在“三维”视图中拖动或按方向键旋转，双击或按 Home 复位。</p>
 <h3>读图和定位</h3><p>沿线侧视把水平轴对准两端焊点的 XY 连线，显示腔底、盖板和所选禁入区。俯视总图展示全部线弧的 XY 投影。投影重叠时请核对三维净空和最近点坐标。“局部净空”沿最近点连线展示半径与边界。点“逐项”可按结构筛选。</p>
 <h3>判定与调整</h3><p>到腔壁、腔底和盖板取朝内的有符号距离。到禁入区取折线与实心体的三维最短距离，进入实体按 0 计。再减最大线径的一半得到净空。余量为净空减去要求。负净空表示线身侵入，负余量表示不达标。</p>
 <p>选择 B17B，点“调整预览”核对结构净空与相邻线余量。应用只改变该线中间点 Z，可撤销。点“三维线弧”检查其他线或旋转线弧。</p>
 <div class="note">仅按标称折线检查。缺少数据时保留待定，不用二维投影推断三维碰撞。点“装配公差”可另查三维公差下界。真实线弧变形和塑封流动需另行验证。</div>`,{},'','','wide');
}
const csActions={
 csOpen:()=>openSpace(),csBase:()=>openLoops(selectedWire),csData,csEdit:()=>csEdit(),csAdd:()=>csEdit(true),csFit:()=>project.assembly?amPreview('details',csPeer):csPreview(),
 csMode:b=>{csMode=b.dataset.key;csOrbit={};csRedraw()},
 csWorst:()=>csChoose(geometry.space.rows.find(r=>r.wire===selectedWire).peer),
 csWires:()=>csList(false),csDetails:()=>csList(true),csPrev:()=>{csPage--;csTable()},csNext:()=>{csPage++;csTable()},
 csRow:b=>{
  const row=geometry.space.rows.find(r=>r.wire===b.dataset.id);if(!row)return;
  landSelect(row);csPeer=b.dataset.peer;
  for(const tr of document.querySelectorAll('#csScroll tr[data-id]')){
   const on=tr===b;tr.classList.toggle('selected',on);tr.setAttribute('aria-selected',on);
  }
  csPaint();
 },
 csCSV:()=>csDetails?download('space-details.csv',spaceDetailsCSV(geometry.space)):download('space-check.csv',spaceCheckCSV(geometry.space))
};
