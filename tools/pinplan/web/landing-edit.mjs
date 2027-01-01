function landReview(next,box,pin){
 const {geometry:g,issues:list}=assessProject(next),s=g.landing.summary,overall=overview(next,list);
 const findings=list.filter(i=>(i.originalCode||i.code).startsWith('LAND_')&&(!pin||i.pins.includes(pin)));
 box.innerHTML=`<b>${next.landing.length} 条规则　${s.ok} / ${s.total} 根线通过</b>
 <p>落点冲突 ${s.errors} 根，待定 ${s.unknowns} 根。全工程 ${overall.errors} 项冲突，${overall.unknowns} 项待定。</p>
 ${findings.slice(0,3).map(i=>'<div class="'+i.level+'">'+esc(i.message)+'</div>').join('')}
 <button class="primary mini" data-a="landApply">应用规则</button>`;
 box.hidden=false;box.scrollIntoView({block:'nearest'});
}
function landSave(next,pin){
 if(!next)return;
 const rows=inspectBonds(next).landing.rows;
 const r=(pin&&rows.find(r=>r.pin===pin&&r.wire===selectedWire))||(pin&&rows.find(r=>r.pin===pin))||
  rows.find(r=>r.status==='error')||rows.find(r=>r.status==='unknown')||rows.find(r=>r.wire===selectedWire)||rows[0];
 commit(next,'已更新封装落点规则',{landingView:true,sample:false,pin:r?.pin||pin||'',wire:r?.wire||''},true);
}
function landImport(){
 let candidate=null,busy=false;
 const rules=project.landing||[];
 const text=landingCSV(rules);
 show('封装落点规则 · µm',`<p>每个管脚一行。dx、dy 是区域原点相对内引线基准点的全局偏移。宽和高定义旋转前的矩形，多边形脚使用独立顶点。留空表示未提供，零偏移请填 0。</p>
 <div class="group dataset"><button class="mini" data-a="landFile">${icon('import',15)}读取 CSV</button><button class="mini link" data-a="landTemplate">下载示例</button><button class="mini link" data-a="landBlank">按当前脚号建表</button>
 <input id="landFile" type="file" accept=".csv,.tsv,.txt" hidden></div>
 <textarea rows="11" spellcheck="false" id="landText" aria-label="落点规则 CSV">${esc(text)}</textarea>
 <small id="landReceipt">应用时替换整张规则表，其他键合资料保持原值。仅表头会启用空表检查。</small>
 <div class="note" id="landReview" hidden></div>`,{
  landTemplate:()=>download('landing.csv',landingCSV(landingExample(ppMultiOA,ppMultiTable).landing)),
  landBlank:()=>{
   const ids=new Set(geometry.wires.map(w=>w.pin).filter(Boolean));
   if(!ids.size)for(const p of project.pins)if(p.kind!=='reserved')ids.add(p.pin);
   const known=new Map(rules.map(r=>[r.pin,r]));
   area.value=landingCSV([...ids].map(pin=>known.get(pin)||{pin}));invalidate();
   $('#landReceipt').textContent='已列出 '+ids.size+' 个脚号，保留工程中已有的对应规则。请逐脚核对。';
  },
  landFile:()=>$('#landFile').click(),
  landOff:()=>confirmChange('移除封装落点规则','将移除落点规则、轮廓、禁入区、逐线直径及已启用的裸片规则、公差表、投影公差检查和线距、线扫、三维线弧和封装结构规则，关闭净距检查。保留所有内引线和打线偏移，可撤销。',()=>{
   const {landing,regions,die,tolerances,projection,wireSpacing,wireSweep,wireLoops,packageSpace,assembly,anchors,...next}=project;commit(next,'已移除落点规则',{physical:true,sample:false},true);
  },'移除规则'),
  submit(){
   if(busy)throw Error('文件仍在读取。');
   invalidate();
   candidate=normalizeProject({...project,landing:parseLandingCSV(area.value)});
   landReview(candidate,$('#landReview'));
  },
  landApply:()=>{if(!busy&&candidate)landSave(candidate)}
 },'检查预览',project.landing?'<button class="mini link danger" data-a="landOff">移除规则</button>':'','wide');
 const area=$('#landText'),input=$('#landFile');
 function invalidate(){candidate=null;$('#landReview').hidden=true;$('.msg').hidden=true}
 area.oninput=invalidate;
 input.onchange=async()=>{
  const file=input.files[0];if(!file||busy)return;
  invalidate();busy=area.disabled=true;
  const buttons=modal.querySelectorAll('[data-a="landFile"],[data-a="landBlank"],[data-a="submit"]');
  buttons.forEach(b=>b.disabled=true);
  try{
   if(file.size>4*1024*1024)throw Error('规则表超过 4 MiB。');
   const data=await file.arrayBuffer();if(!area.isConnected)return;
   const rows=parseLandingCSV(new TextDecoder('utf-8',{fatal:true}).decode(data));
   area.value=landingCSV(rows);$('#landReceipt').textContent='已读取 '+file.name+'，共 '+rows.length+' 条。检查预览后可应用。';
  }catch(e){if(area.isConnected){$('#landReceipt').textContent='未载入该文件，当前文本未改动。';showError(e)}}
  finally{busy=area.disabled=false;input.value='';buttons.forEach(b=>b.disabled=false)}
 };
}
function landRule(){
 const pins=project.pins.map(p=>p.pin);
 if(!pins.length)throw Error('请先在管脚约束页提供封装脚号。');
 const names={width:'区域宽度',height:'区域高度',diameter:'默认焊球直径',dx:'区域中心偏移 X',dy:'区域中心偏移 Y',minEdge:'最小边缘净距',minGap:'最小球间净距'};
 const ids=Object.keys(names),rules=project.landing||[];
 let candidate=null;
 show('编辑单脚规则 · µm',`<div class="fields"><label>目标封装脚<select id="landPin">${options(pins,selectedPin)}</select></label><div class="note" id="landBase"></div></div>
 <h3>基础区域与焊点</h3><div class="fields triplet">${ids.slice(0,3).map(k=>geoInput('land-'+k,names[k],'')).join('')}</div>
 <div class="fields">${ids.slice(3).map(k=>geoInput('land-'+k,names[k],'')).join('')}</div>
 <p>各线优先使用逐线直径。多边形按顶点计算，可留空宽高。区域原点相对内引线基准点，X 向右、Y 向上。留空会标为待定，零值请显式填写。</p>
 <div id="landReview" class="note" hidden></div>`,{
  submit(){
   invalidate();
   const pin=$('#landPin').value,row={pin,...Object.fromEntries(ids.map(k=>[k,$('#land-'+k).value]))};
   const landing=rules.some(q=>q.pin===pin)?rules.map(q=>q.pin===pin?row:q):[...rules,row];
   candidate=normalizeProject({...project,landing});landReview(candidate,$('#landReview'),pin);
  },
  landApply:()=>landSave(candidate,$('#landPin').value)
 },'检查预览','','wide');
 function invalidate(){candidate=null;$('#landReview').hidden=true;$('.msg').hidden=true}
 function refresh(){
  invalidate();const pin=$('#landPin').value,rule=rules.find(r=>r.pin===pin),ref=project.asic.leads.find(q=>q.pin===pin);
  $('#landBase').textContent='内引线基准点 ('+landNum(ref?.x)+', '+landNum(ref?.y)+')';
  for(const k of ids)$('#land-'+k).value=rule?.[k]??'';
 }
 for(const i of modal.querySelectorAll('input'))i.oninput=invalidate;
 $('#landPin').onchange=refresh;refresh();
}
function chooseLanding(b){
 const r=landRows().find(q=>landId(q)===b.dataset.id);if(!r)return;
 landSelect(r);
 const table=$('#landScroll');
 if(b.dataset.a==='landDot'&&![...table.querySelectorAll('tr[data-id]')].some(n=>n.dataset.id===landId(r))){
  resetLandFilters();renderBonds(true);return;
 }
 for(const row of table.querySelectorAll('tr[data-id]')){
  const on=row.dataset.id===landId(r);row.classList.toggle('selected',on);row.setAttribute('aria-selected',String(on));
 }
 paintLanding();
}
const landActions={
 landing:()=>project.anchors?anOpen():project.assembly?openAssembly():project.packageSpace?openSpace():project.wireLoops?openLoops():project.wireSpacing?openSpacing():project.projection?openProjection():project.die?openDual():openLand(),demoLanding:()=>changeProject(landingExample(ppMultiOA,ppMultiTable),true),
 landRule,landImport,landRow:chooseLanding,landDot:chooseLanding,
 landFit:()=>project.tolerances?tolPreview():project.die?dualPreview():landPreview(),landEdit:()=>selectedWire?editLine(selectedWire):editBond(selectedPin),
 landPrev:()=>{landPage--;landTable()},landNext:()=>{landPage++;landTable()},
 landCSV:()=>download('landing-check.csv',landingArtifacts(project,geometry.landing)['landing-check.csv']),
 landSVG:()=>download('landing.svg',landingArtifacts(project,geometry.landing)['landing.svg'])
};
