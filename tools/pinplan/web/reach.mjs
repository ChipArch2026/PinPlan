// On-demand review of a single structural clearance. The playback is a
// path to one feasible sample, not the assembly process or a time series.
const reachNames={certified:'已证满足',witness:'可达超限',unresolved:'区间未决',unknown:'资料不足'};
const reachColor=k=>({certified:'ok',witness:'error',unresolved:'unknown',unknown:'unknown'})[k];
const reachBadge=k=>`<span class="pill ${reachColor(k)}">${reachNames[k]}</span>`;
const reachCache=new WeakMap();
function reachScreen(t){
 if(t.status==='ok')return '<span class="pill ok">预留通过</span>';
 if(t.status==='unknown')return reachBadge('unknown');
 if(!reachCache.has(t))reachCache.set(t,structureProof(geometry,t.wire,t.id)?.status||'unknown');
 return reachBadge(reachCache.get(t));
}
const reachSolid=k=>['keepout','rotated','prism'].includes(k);
const reachFace=(kind,face)=>!face?'待定':kind==='keepout'?'盒体':csFaceName({kind,face});
const reachNum=v=>Number.isFinite(v)?landNum(Math.abs(v)<1e-11?0:v):'—';
const reachVector=p=>p?p.map(reachNum).join('，'):'—';
function reachDescribe(p){
 if(p.status==='unknown')return '缺少几何、公差或净空要求，无法确定最坏位置。';
 if(p.status==='unresolved')return '证明区间仍跨过要求，请核对原始精度和结构尺寸。';
 if(p.status==='witness')return p.upper< -1e-7?'找到线身侵入结构的允许位置。':'找到净空不足的允许位置。';
 return p.budget+1e-7<p.required?'统一预留量不足，分项复核满足要求。':'在给定偏差范围内满足要求。';
}
function reachInfo(p){
 const missing=p.status==='unknown',precise=x=>Number.isFinite(x)?String(x):'—';
 const row=(t,v)=>`<div><span>${t}</span><b>${esc(v)}</b></div>`;
 show('结构复核 · '+p.wire+' / '+p.id,`<div class="reachInfo">
 <div>${reachBadge(p.status)} <strong>${reachDescribe(p)}</strong></div>
 <div class="reachFacts">${row('标称净空 / 统一预留下界',reachNum(p.nominal)+' / '+reachNum(p.budget))}
 ${row('净空要求','≥ '+precise(p.required))}${row('证明下界',precise(p.lower))}${row('可达样本净空',precise(p.upper))}
 ${row('可达样本余量',precise(p.margin))}${row('结构平移 ΔXYZ',reachVector(p.shift))}${row('中间点 ΔZ',landSigned(p.wireShift))}
 ${row('线段 / 结构边界',(p.segment?'第 '+p.segment+' 段':'—')+' / '+reachFace(p.kind,p.face))}
 ${row('中心线最近点 XYZ',reachVector(p.point))}${row('结构最近点 XYZ',reachVector(p.boundary))}</div>
 <div class="note">长度单位 µm。${missing?'先补齐相关输入，再复核。':'下界覆盖所有允许偏移，可达值是一次具体位置的净空。两者相合时，可确定模型内的最小净空。两端焊点固定，复现该样本时各中间点同向移动。'}每个结构独立取最不利位置，不表示所有极值能同时出现。</div></div>`,
 {submit:()=>download('structure-sample.json',JSON.stringify({tool:'PinPlan 2.7.0',units:'µm',project:project.name,rules:project.assembly,sample:p},null,2)+'\n')},'导出此项 JSON','','wide');
}
function reachStudy(){
 const study=structureStudy(geometry),s=study.summary;
 const order={witness:0,unresolved:1,unknown:2,certified:3};
 const list=[...study.rows].sort((a,b)=>order[a.status]-order[b.status]||(a.margin??Infinity)-(b.margin??Infinity));
 let page=0,display=[];
 const count=(key)=>reachBadge(key)+'<b>'+s[key]+'</b>';
 show('全部结构复核 · '+s.total+' 项',`<div id="reachStudy"><div class="reachTotals">${Object.keys(order).map(count).join('')}</div>
 <div class="reachSearch"><input type="search" id="reachQuery" placeholder="查找线号或结构" aria-label="查找复核结果">
 <select id="reachFilter" aria-label="筛选复核结论">${options([['','全部结论'],['budget','预留不足'],...Object.entries(reachNames)],'')}</select>
 <span>单位 µm</span></div>
 <div id="reachTable"><table><thead><tr>${['线号','结构','预留下界','证明下界','可达值','要求','可达余量','结论',''].map(k=>'<th>'+k+'</th>').join('')}</tr></thead><tbody></tbody></table></div>
 <div id="reachPages"></div>
 <p>所有结构分别复核。预留下界采用统一偏差上限。可达余量等于样本净空减要求。选择“定位”回到该线与结构的位移图。</p></div>`,{
  reachPrev:()=>{page--;paint()},reachNext:()=>{page++;paint()},
  reachGo:b=>{const t=display[+b.dataset.pos];if(!t)return;modal.close();openAssembly(t.wire,'details',t.id);$('#amFocus').scrollIntoView({block:'nearest'})},
  reachCSV:()=>download('structure-proof.csv',structureCSV(study)),
  reachJSON:()=>download('structure-proof.json',structureJSON(study)),
  submit:()=>exportDialog(true)
 },'导出全部文件','<div class="group reachFiles"><button class="mini" data-a="reachCSV">复核 CSV</button><button class="mini" data-a="reachJSON">复核 JSON</button></div>','large reachBatch');
 function paint(){
  const q=$('#reachQuery').value.trim().toLowerCase(),f=$('#reachFilter').value;
  const rows=list.filter(r=>(!q||[r.wire,r.id,csKind[r.kind]].some(x=>x.toLowerCase().includes(q)))&&
   (!f||r.status===f||f==='budget'&&r.budget!=null&&r.required!=null&&r.budget+1e-7<r.required));
  const n=48,max=Math.ceil(rows.length/n)||1;page=Math.max(0,Math.min(page,max-1));display=rows.slice(n*page,n*(page+1));
  $('#reachTable tbody').innerHTML=display.map((r,i)=>`<tr>${planCell(r.wire,'id')}${planCell(r.id)}
   ${[r.budget,r.lower,r.upper,r.required].map(v=>planCell(reachNum(v))).join('')}${planCell(landSigned(r.margin),r.margin< -1e-7?'error':'')}
   <td>${reachBadge(r.status)}</td><td><button class="mini link" data-a="reachGo" data-pos="${i}" aria-label="定位 ${esc(r.wire)} ${esc(r.id)}">定位</button></td></tr>`).join('')||
   '<tr><td class="empty" colspan="9">没有匹配项。</td></tr>';
  $('#reachTable').scrollTop=0;
  $('#reachPages').innerHTML=`<span>${rows.length} / ${s.total} 项</span>${ib('reachPrev','left','上一页','',page===0)} ${page+1} / ${max} ${ib('reachNext','right','下一页','',page===max-1)}`;
 }
 $('#reachQuery').oninput=$('#reachFilter').onchange=()=>{page=0;paint()};paint();
}
function reachCritical(g,p){
 if(p.status!=='witness'||p.nominal<=p.required)return null;
 // The two endpoint signs bracket a threshold. A concave shape need not
 // vary monotonically, so do not claim this is the only crossing.
 let lo=0,hi=1;
 for(let i=0;i<42;i++){
  const t=(lo+hi)/2,d=structureFrame(g,p,t)?.detail;
  if(!Number.isFinite(d?.gap))return null;
  if(d.gap>=p.required)lo=t;else hi=t;
 }
 return lo;
}
function paintReach(g,r,box){
 const p=structureProof(g,r.wire,amPeer);
 if(!p){box.innerHTML='<div class="dualEmpty">请选择已有结构。</div>';return}
 const a=g.assembly,{xy,lidZ,loopZ}=a.rules,valid=p.status!=='unknown';
 const choices=g.space.rules.map(t=>[t.id,csKind[t.kind]+' · '+t.id+(t.id===r.structure?' · 最紧':'')]);
 const canFit=r.status==='error'&&!a.summary.unknown&&!a.summary.unknownPairs&&a.summary.checkedHeights===a.summary.heights;
 const solid=reachSolid(p.kind);
 const start=structureFrame(g,p,0),end=valid?structureFrame(g,p,1):null;
 const critical=reachCritical(g,p);
 const tabs=solid?[['solid','三维'],['plan','俯视'],['near','截面']]:[['side','侧视'],['near','截面']];
 const field=(title,value,sub,tone='')=>`<div class="lpMetric ${tone}"><span>${title}</span><b>${value}</b><small>${sub}</small></div>`;
 const budget=p.budget!=null&&p.required!=null?p.budget-p.required:null;
 const risk=budget< -1e-7?'over':budget==null?'pending':'';
 const tone=p.status==='witness'?'over':p.status==='certified'?'':'pending';
 const inactive=valid?'':'disabled';
 box.innerHTML=`<div class="bar dualToolbar projToolbar lpToolbar"><div class="dualName">
 <h2>${icon('chip',19)}<span class="ellipsis" title="${esc(r.wire)}">${esc(r.wire)}</span></h2>
 <span class="tag">结构复核</span><span class="dualWireMeta ellipsis">${esc(r.pad)}　→　${esc(r.pin)} 号脚</span></div>
 <div class="group"><button class="mini link" data-a="amBase">标称结构</button><button class="mini link" data-a="amLoop">三维线弧</button>
 <button class="mini" data-a="amData">导入公差</button><button class="mini ${!valid?'primary':''}" data-a="amEdit">编辑公差</button>
 <button class="mini" data-a="lpEdit">编辑线弧</button>
 ${canFit?'<button class="mini primary" data-a="amFit">'+icon('auto',14)+'调整预览</button>':''}</div></div>
 <div class="lpBody reachBody"><div class="lpLeft">
 <div class="lpTools"><div class="tolToggle" role="group" aria-label="装配视图">
 <button class="mini" data-a="amScene" data-key="reach" aria-pressed="true">位移复核</button>
 <button class="mini" data-a="amScene" data-key="chart" aria-pressed="false">余量对照</button>
 <button class="mini" data-a="amScene" data-key="shape" aria-pressed="false">标称结构图</button></div>
 <div class="tolToggle reachViews" role="group" aria-label="位移视角">${tabs.map(([k,t])=>`<button class="mini" data-reach-view="${k}" ${k==='near'&&(!start?.detail?.point||!Number.isFinite(start.detail.gap))?'disabled':''}>${t}</button>`).join('')}</div></div>
 <div class="dualArt" id="amScene" role="group" aria-label="位移复核图"></div>
 <div class="reachPlay"><button class="mini tint" id="reachPlay" ${inactive}>播放</button>
 <button class="mini link" id="reachZero" ${inactive}>标称</button><input id="reachRange" type="range" min="0" max="100" step="0.01" value="${valid?100:0}" aria-label="从标称到复核位置的位移比例" ${inactive}>
 <button class="mini link" id="reachEnd" ${inactive}>样本</button><output id="reachPct" for="reachRange"></output>
 ${critical!=null?'<button class="mini" id="reachCritical" title="定位到当前位移路径上净空等于要求的一处位置">临界位</button>':''}</div></div>
 <div class="spReadings lpReadings"><div class="spChooser"><label>结构 <select id="amPeer">${options(choices,amPeer)}</select></label>
 ${reachBadge(p.status)}<button class="mini link" id="reachInfo">复核明细 ${icon('right',13)}</button><span>单位 µm</span></div>
 <div class="lpMetrics">
 ${field('标称净空',reachNum(p.nominal),'要求 ≥ '+reachNum(p.required))}
 ${field('预留下界',reachNum(p.budget),'余量 '+landSigned(budget),risk)}
 ${field('可达净空',reachNum(p.upper),'余量 '+landSigned(p.margin),tone)}</div>
 <div class="reachVerdict ${reachColor(p.status)}">${reachDescribe(p)}</div>
 <div class="reachLive"><div class="reachNow"><strong id="reachStation"></strong><span>当前余量 <b id="reachMargin"></b></span></div>
 <div><span>结构 ΔXYZ</span><b id="reachShift"></b></div>
 <div><span>中间点 ΔZ</span><b id="reachWire"></b></div>
 <div><span id="reachSegment">中心线</span><b id="reachPoint"></b></div>
 <div><span id="reachFace">结构</span><b id="reachBoundary"></b></div></div>
 <div class="amLimits" title="${esc(a.rules.source)}"><span>结构 XY ≤ <b>${landNum(xy)}</b></span><span>盖板 Z ± <b>${landNum(lidZ)}</b></span><span>中间点 Z ± <b>${landNum(loopZ)}</b></span></div>
 </div></div>`;
 $('#amPeer').onchange=e=>openAssembly(selectedWire,'details',e.target.value);
 const scene=$('#amScene'),range=$('#reachRange'),play=$('#reachPlay');
 let f=valid?1:0,view=tabs[0][0],orbit={},handle=0,drag;
 const reference=solid&&end?{
  solids:[g,end.geometry].map(h=>h.space.rules.find(t=>t.id===p.id)),points:[start.detail.point,end.detail.point],
  path:g.loops.rows.find(t=>t.wire===r.wire).path,shift:p.shift
 }:null;
 const display=(selector,s)=>box.querySelector(selector).textContent=s;
 function draw(t){
  if(!scene.isConnected)return;
  f=t;
  const frame=t===0?start:t===1?end:structureFrame(g,p,t);
  const d=frame?.detail;
  scene.classList.toggle('reachOrbit',view==='solid');scene.tabIndex=view==='solid'?0:-1;
  scene.setAttribute('aria-label',view==='solid'?'拖动或按方向键旋转，双击或按 Home 复位':'当前偏移下的结构净空');
  scene.innerHTML=frame?spaceDrawing(frame.geometry,d,view,{...orbit,reach:solid&&view!=='near'?reference:null}):'<span class="dualEmpty">待补齐线弧与结构资料</span>';
  for(const b of box.querySelectorAll('[data-reach-view]'))b.setAttribute('aria-pressed',String(b.dataset.reachView===view));
  range.value=(100*t).toFixed(2);
  display('#reachPct',valid?fmt(t*100,2)+'%':'—');
  const label=!valid?'标称位置':t===0?'标称位置':t===1?'可达样本':critical!=null&&Math.abs(t-critical)<1e-9?'临界位置':'偏移过程';
  display('#reachStation',label+' · 净空 '+reachNum(d?.gap));
  display('#reachMargin',Number.isFinite(d?.margin)&&Math.abs(d.margin)<1e-10?'0':landSigned(d?.margin));box.querySelector('#reachMargin').className=d?.margin==null?'unknown':d.margin< -1e-7?'error':'good';
  display('#reachShift',reachVector(valid?p.shift.map(v=>v*t):null));display('#reachWire',valid?landSigned(p.wireShift*t):'—');
  display('#reachSegment',d?.segment?'中心线 · 第 '+d.segment+' 段':'中心线');
  display('#reachFace','结构 · '+reachFace(p.kind,d?.face));
  display('#reachPoint',reachVector(d?.point));display('#reachBoundary',reachVector(d?.boundary));
 }
 function stop(){if(handle)cancelAnimationFrame(handle);handle=0;play.textContent='播放'}
 function seek(t){stop();draw(t)}
 range.oninput=()=>seek(+range.value/100);
 range.onkeydown=e=>{
  if(['ArrowRight','ArrowLeft','ArrowUp','ArrowDown'].includes(e.key)){
   e.preventDefault();seek(Math.min(1,Math.max(0,f+(['ArrowRight','ArrowUp'].includes(e.key)?1:-1)*.01)));
  }
 };
 $('#reachZero').onclick=()=>seek(0);$('#reachEnd').onclick=()=>seek(1);
 if(critical!=null)$('#reachCritical').onclick=()=>seek(critical);
 $('#reachInfo').onclick=()=>{stop();reachInfo(p)};
 play.onclick=()=>{
  if(handle)return stop();
  const base=f>=1?0:f,now=performance.now();play.textContent='暂停';draw(base);
  function frame(ts){
   if(!scene.isConnected||modal.open)return stop();
   draw(Math.min(1,base+Math.max(0,ts-now)/3600));
   if(f>=1)return stop();
   handle=requestAnimationFrame(frame);
  }
  handle=requestAnimationFrame(frame);
 };
 for(const b of box.querySelectorAll('[data-reach-view]'))b.onclick=()=>{view=b.dataset.reachView;draw(f)};
 const turn=(yaw,tilt)=>{orbit={yaw,tilt:Math.max(-Math.PI/2,Math.min(Math.PI/2,tilt))};draw(f)};
 scene.ondblclick=()=>{orbit={};draw(f)};
 scene.onpointerdown=e=>{
  if(view!=='solid'||e.button!==0)return;
  drag={id:e.pointerId,x:e.clientX,y:e.clientY,yaw:orbit.yaw??-.42,tilt:orbit.tilt??.56};
  scene.setPointerCapture(e.pointerId);
 };
 scene.onpointermove=e=>{if(drag?.id===e.pointerId&&scene.hasPointerCapture(e.pointerId))turn(drag.yaw+(e.clientX-drag.x)*.009,drag.tilt+(e.clientY-drag.y)*.009)};
 scene.onlostpointercapture=scene.onpointercancel=()=>{drag=null};
 scene.onkeydown=e=>{
  if(view!=='solid')return;
  if(e.key==='Home'){e.preventDefault();orbit={};draw(f);return}
  const move={ArrowLeft:[-.12,0],ArrowRight:[.12,0],ArrowUp:[0,.09],ArrowDown:[0,-.09]}[e.key];if(!move)return;
  e.preventDefault();turn((orbit.yaw??-.42)+move[0],(orbit.tilt??.56)+move[1]);
 };
 draw(f);
}
const reachActions={reachAll:reachStudy};
