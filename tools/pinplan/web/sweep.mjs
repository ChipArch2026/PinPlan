function swData(){
 if(!project.wireSpacing)throw Error('请先提供逐线线径与净距规则。');
 const id=selectedWire,state={busy:false,candidate:null},map=new Map((project.wireSweep||[]).map(r=>[r.wire,r]));
 const template=()=>project.oa.wires.map(({wire})=>map.get(wire)||{wire});
 show('线扫上限与来源',`<p>每根线一行。maxSweep 是线身相对两端连线的最大横向偏移，单位 µm。填绝对值，0 表示明确无附加偏移，空白表示待定。端点位移和线径在原表中填写。</p>
 <div class="group dataset"><button class="mini" data-a="swFile">${icon('import',14)}读取 CSV</button><button class="mini link" data-a="swTemplate">下载示例</button>
 <button class="mini link" data-a="swBlank">按当前线号建表</button><input id="swFile" type="file" accept=".csv,.txt,.tsv" hidden></div>
 <textarea rows="9" spellcheck="false" id="swText" aria-label="线扫规则 CSV">${esc(sweepCSV(project.wireSweep||template()))}</textarea>
 <small id="swReceipt">检查后整表替换。请用 source 记录工艺规范及版次。</small>
 <div id="dualReview" class="note" hidden></div>`,{
  swTemplate:()=>download('wire-sweep.csv',sweepCSV(sweepExample(ppMultiOA,ppMultiTable).wireSweep)),
  swFile:()=>$('#swFile').click(),
  swBlank(){
   invalidate();area.value=sweepCSV(template());
   $('#swReceipt').textContent='已列出当前线号，保留已有的对应线扫上限。';
  },
  swOff:()=>confirmChange('移除线扫规则','关闭线扫检查。线径、线间净距、投影和两端焊点检查保留。可撤销。',()=>{
   const {wireSweep,...next}=project;spSave(next,id,'已移除线扫规则，保留线间净距检查',false);
  },'移除线扫规则'),
  submit(){
   if(state.busy)throw Error('文件仍在读取。');
   invalidate();
   const p=normalizeProject({...project,wireSweep:parseSweepCSV(area.value)});
   dualReview(p,'',$('#dualReview'));state.candidate=p;
  },
  dualApply:()=>{if(!state.busy)spSave(state.candidate,id,'已更新线扫规则并复核全工程',true)}
 },'检查预览',project.wireSweep?'<button class="mini link danger" data-a="swOff">移除线扫规则</button>':'','wide');
 const {area,invalidate}=bindDualCSV('sw','线扫规则表',state,parseSweepCSV,sweepCSV);
}
function swEdit(){
 const id=selectedWire,prev=project.wireSweep.find(r=>r.wire===id);
 let candidate=null;
 show('编辑线扫上限 · '+id,`<div class="dualForm"><div class="fields">
 ${geoInput('sw-maxSweep','最大横向偏移 (µm)',prev?.maxSweep)}
 <label class="spSource">资料来源（选填）<input id="sw-source" maxlength="128" value="${esc(prev?.source)}" placeholder="如塑封工艺规范及版次" autocomplete="off"></label></div>
 <p>填写线身额外横向偏移的绝对上限。两线按相向偏移估算，端点位移已由公差表计入。明确无额外偏移时填 0，缺资料时留空。</p></div>
 <div class="note" id="dualReview" hidden></div>`,{
  submit(){
   invalidate();
   const row={wire:id,maxSweep:$('#sw-maxSweep').value,source:$('#sw-source').value};
   const wireSweep=prev?project.wireSweep.map(v=>v===prev?row:v):[...project.wireSweep,row];
   const p=normalizeProject({...project,wireSweep});dualReview(p,id,$('#dualReview'));candidate=p;
  },
  dualApply:()=>spSave(candidate,id,'已更新 '+id+' 的线扫上限',true)
 },'检查预览','','wide');
 function invalidate(){candidate=null;$('#dualReview').hidden=true;$('.msg').hidden=true}
 for(const el of modal.querySelectorAll('input'))el.oninput=invalidate;
}
function swBadge(r){
 return r.status==='error'?'<span class="pill error">风险</span>':landBadge(r);
}
function swNote(p){
 if(!p)return '请补充可比较的键合线。';
 if(p.status==='error'&&p.margin==null)return '已知参数已提示风险，请补齐资料。';
 if(p.totalSweep==null)return '线扫上限待补充，保留原净距。';
 if(p.margin==null)return '原线距资料待补充。';
 if(p.newRisk)return p.gap< -1e-7?'计入线扫后，线身投影可能重叠。':'线扫前合格，计入线扫后可能不足。';
 return p.status==='error'?'线扫前已存在间距风险。':'该线对的净距下界满足要求。';
}
function paintSweep(g,r,q,pair,peers,row,slack){
 const header=pair?.newRisk?'<span class="spAdded">线扫新增风险</span>':pair?swBadge(pair):'';
 const legend=v=>`<span class="ellipsis" title="${esc(v.source)}"><i></i>${esc(v.wire)}　${landNum(v.maxSweep)} µm</span>`;
 $('#spFocus').innerHTML=`<div class="bar dualToolbar projToolbar spToolbar swToolbar"><div class="dualName">
  <h2>${icon('chip',19)}<span class="ellipsis" title="${esc(r.wire)}">${esc(r.wire)}</span></h2>
  ${swBadge(r)}<span class="dualWireMeta ellipsis">${esc(r.pad)}　→　${esc(r.pin)} 号脚</span></div>
  <div class="group"><div class="tolToggle" role="group" aria-label="线扫检查"><button class="mini" data-a="swBase" aria-pressed="false">线扫前</button><button class="mini" data-a="swOpen" aria-pressed="true">计入线扫</button></div>
   <button class="mini tint" data-a="lpOpen">${project.wireLoops?'三维线弧':'启用三维线弧'}</button>
   <button class="mini" data-a="swData">线扫表</button>
   <button class="mini ${r.status==='unknown'?'primary':''}" data-a="swEdit">编辑线扫</button>
   <button class="mini" data-a="dualEdit">编辑两端</button>
   ${r.status==='error'?'<button class="mini primary" data-a="swFit">'+icon('auto',14)+'调整预览</button>':''}</div></div>
  <div class="spBody swBody"><div class="spLeft"><div class="dualArt">${sweepDrawing(g,pair)}</div>
  <div class="spCaption">${legend(r)}${q?legend(q):''}<span>虚线为未偏移中心线</span></div></div>
  <div class="spReadings"><div class="spChooser"><label>对照线 <select id="spPeer" ${q?'':'disabled'}>${options(peers,spPeer)}</select></label>
  ${q?`<button class="mini link" data-a="spSwap">切换到 ${esc(q.wire)} ${icon('right',13)}</button>`:''}${header}</div>
  <div class="spGrid"><span>单位 µm</span><strong>线扫前</strong><strong>计入线扫</strong>
  ${row('中心距下界',pair?.baseDistance,pair?.distance)}
  ${row('线身净距下界',pair?.baseGap,pair?.gap)}
  ${row('净距余量',slack,pair?.margin,true)}</div>
  <div class="spRule">${pair?`<span>要求 <b>≥ ${landNum(pair.required)} µm</b></span><span class="ellipsis">相向偏移上限 <b>${landNum(pair.totalSweep)} µm</b></span>`:'暂无可核对线对'}
  ${r.peer&&r.peer!==spPeer?'<button class="mini link" data-a="spWorst">查看最紧</button>':''}</div>
  <div class="spFoot">${swNote(pair)} <span class="ellipsis" title="${esc(r.source)}">${esc(r.source||'来源未填')}</span></div></div></div>`;
 $('#spPeer').onchange=e=>spChoose(e.target.value);
}
function swHelp(){
 show('如何判断线扫风险',`<p>线扫是键合线相对其两端连线的额外横向偏移。点“编辑线扫”修改一根线，或从“线扫表”导入最大偏移量和工艺来源。0 代表明确无附加偏移，空白保留为待核对。</p>
 <h3>如何读图</h3><p>上图只示意两根线向内偏移，虚线为未偏移中心线。下图按同一比例绘制线径与净距。原线间净距已计入两端球心位移和最大线径。两根线的横向偏移上限相加，从线扫前的最坏中心距中扣除，结果最低为 0。再扣除两根线的半径之和得到线身净距下界。</p>
 <p>净距下界低于要求表示存在风险。切换“线扫前”与“计入线扫”查看各自最紧邻线，也可用对照线指定同一对。线对筛选“线扫新增风险”仅列出原线距合格的新增项。工程统计始终包含所有已启用的检查。</p>
 <h3>试一次单线调整</h3><p>选中 B17A，点“调整预览”检查净距和两端焊点余量。应用后可按 Ctrl+Z 撤销。用“导出”保存工程和结果。</p>
 <div class="note">本工具按任意方向的独立上限估算。未预测实际偏移方向、三维线弧或塑封流动。示例规则均为合成数据。</div>`,{},'','','wide');
}
function swExport(){
 if(spPairs)download('sweep-pairs.csv',sweepPairsCSV(geometry.sweep));
 else download('sweep-check.csv',sweepCheckCSV(geometry.sweep));
}
function swSwitch(next){
 if(next&&!project.wireSweep)return swData();
 if(next===swOn)return;
 const pairMode=spPairs,peer=spPeer;
 swOn=next;resetSpacing();spPeer=peer;spPairs=pairMode;render(true);
}
const swActions={swOpen:()=>swSwitch(true),swBase:()=>swSwitch(false),swData,swEdit,swFit:spPreview};
