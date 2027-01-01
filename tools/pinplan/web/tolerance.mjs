let tolWorst=true;
const tolActive=()=>!!project.tolerances&&tolWorst;
function tolView(g,worst=tolWorst){
 const t=g.tolerance;
 return worst&&t?{dual:t,die:t.die,landing:t.landing,wires:g.wires}:g;
}
function tolSwitch(worst){
 tolWorst=worst;
 resetDualFilters();render(true);
}
function tolDownload(){download('tolerance-check.csv',toleranceCheckCSV(geometry.tolerance))}
function paintTolerance(r,w,d,l){
 if(!r)return;
 const t=geometry.tolerance,nom=dualPart(geometry,r.wire),worst=dualPart(tolView(geometry,true),r.wire);
 const metric=(title,x,y,signed=false)=>{
  const cell=v=>`<b class="${v< -1e-7?'error':v==null?'unknown':signed?'good':''}">${signed?landSigned(v):landNum(v)}</b>`;
  return `<span>${title}</span>${cell(x)}${cell(y)}`;
 };
 const bound=(name,sign,value)=>name+(value==null?'待定':' '+sign+' '+landNum(value));
 const side=isDie=>{
  const a=isDie?d:l,b=isDie?nom.d:nom.l,c=isDie?worst.d:worst.l;
  const name=isDie?r.pad+' / '+r.windowId:r.pin+' 号脚';
  const measure=isDie?'窗边净距':a.limiting==='keepout'?'禁区净距':'外边净距';
  const art=isDie?dieDrawing(a):regionDrawing(project,tolView(geometry).landing.rows.filter(o=>o.pin===r.pin),a,false,'tolMain');
  const foot=isDie?'球心范围 '+dualRange(a):a.keepoutId?'最近禁区 '+esc(a.keepoutId):'旋转 '+landNum(a.angle??0)+'°';
  return `<section class="dualEnd" id="${isDie?'dualDie':'dualLand'}">
   <div class="dualHeading"><h3>${isDie?'裸片端':'封装端'}</h3><span class="ellipsis" title="${esc(name)}">${esc(name)}</span>${landBadge(a)}
   <button class="link mini" data-a="${isDie?'dieEdit':'packageDetail'}">${isDie?'编辑焊点':'封装详情'} ${icon('right',13)}</button></div>
   <div class="dualDiagram"><div class="dualArt">${art}</div><div class="tolReadings">
   <div class="tolGrid ${tolWorst?'worst':'nominal'}"><span>单位 µm</span><strong>标称</strong><strong>最坏</strong>
    ${metric(measure,b.edge,c.edge)}${metric('边缘余量',b.margin,c.margin,true)}
    ${metric('最近球距',b.gap,c.gap)}${metric('球间余量',b.worstGapMargin,c.worstGapMargin,true)}</div>
   <div class="tolLimit">${bound('边缘','≥',a.minEdge)}　${a.nearest?bound('最近球距','≥',a.gapRule):'最近球距 —'}</div>
   </div></div>
   <div class="dualCaption">${bound('位移','≤',c.position)}　${bound('直径增量','≤',c.diameterPlus)}　径向预留 ${landNum(c.allowance)}　${foot}</div>
  </section>`;
 };
 const toggle=(id,name,on,s)=>`<button class="mini" aria-pressed="${on}" data-a="${id}">${name} <b>${s.ok} / ${s.total}</b></button>`;
 const source=esc(worst.d.source||'来源未填');
 $('#dualFocus').innerHTML=`<div class="bar dualToolbar"><div class="dualName"><h2>${icon('chip',19)}<span class="ellipsis" title="${esc(r.wire)}">${esc(r.wire)}</span></h2>
  <span class="tag ${r.status}">${r.dieStatus==='error'&&r.landStatus==='error'?'两端冲突':landNames[r.status]}</span><span class="dualWireMeta">标称投影 <b>${fmt(w.length,3)} µm</b>　偏角 <b>${fmt(w.angle,3)}°</b>　交叉 <b>${w.crossings}</b></span></div>
  <div class="group"><button class="mini link" data-a="physical">键合图 ${icon('right',13)}</button><button class="mini" data-a="dieData">裸片规则</button><button class="mini" data-a="dualEdit">编辑两端</button>
  ${worst.r.status==='error'?'<button class="mini primary" data-a="tolFit">'+icon('auto',14)+'调整预览</button>':''}</div></div>
  <div id="tolSummary"><div class="tolToggle" role="group" aria-label="净距显示方式">${toggle('tolNominal','标称',!tolWorst,geometry.dual.summary)}${toggle('tolWorst','计入公差',tolWorst,t.summary)}</div>
  <span class="tolDelta ${t.summary.newErrors?'error':''}">公差新增冲突 <b>${t.summary.newErrors}</b> 根</span>
  <div class="group"><span class="ellipsis tolSource" title="${source}">${source}</span><button class="mini tint" data-a="projOpen">${project.projection?'投影范围':'启用投影检查'}</button><button class="mini" data-a="tolData">公差表</button>
  <button class="mini ${worst.r.status==='unknown'?'primary':''}" data-a="tolEdit">${icon('edit',14)}编辑公差</button></div></div>
  <div class="dualEnds">${side(true)}${side(false)}</div>
  <div class="dualLegend">${tolWorst?'<span><i class="swatch tolRing"></i>最大占用包络</span>':''}<span><i class="swatch dieCenter"></i>球心可用范围</span><span><i class="swatch landEdge"></i>边缘留空带</span><span><i class="swatch regionStripe"></i>禁入区</span><span>两图独立缩放 · µm</span></div>`;
}
function tolHelp(){
 show('位置、直径与最坏净距',`<p>选择线号，切换“标称”和“计入公差”，对照同一位置的两端净距。紫色虚线表示焊点可能占用的最大范围。筛选“公差新增冲突”，可找出标称通过、计入公差后失败的线。</p>
 <h3>每端独立填写 · µm</h3><p>位置上限是球心向任意方向可移动的最大距离。直径正公差是直径增量上限。径向预留等于位置上限加上直径正公差的一半。空白表示待定，确定没有偏差请填 0。</p>
 <h3>如何读余量</h3><p>边缘余量等于净距减要求，负值表示不足。对同侧任意两球，取两者中较严的球距要求，允许球心相向移动，中心距离最低为零。最近球距与最紧球间余量可能来自不同邻线。“—”表示暂无数值。</p>
 <h3>调整与保存</h3><p>调整预览只移动所选线有冲突的端点。应用前会复核标称与最坏净距，重新计算标称投影。可按 Ctrl+Z 撤销，从“导出”保存工程和明细。</p>
 <div class="note">双端状态只汇总净距。${project.projection?'点“投影范围”核对计入位置偏差后的线长、偏角与交叉。':'可点“启用投影检查”核对投影长度、偏角和交叉的公差风险。'}示例为合成数据，量产前还需要核实厂规、线弧与实际工艺。</div>`,{},'','','wide');
}
const tolActions={
 tolNominal:()=>tolSwitch(false),tolWorst:()=>tolSwitch(true),tolFit:()=>tolPreview(),
 tolData:()=>tolData(),tolEdit:()=>tolEdit()
};
