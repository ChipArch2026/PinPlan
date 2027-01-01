function tolData(){
 if(!project.die)throw Error('请先提供裸片端和封装端规则，启用双端联检。');
 const id=selectedWire,state={busy:false,candidate:null},map=new Map((project.tolerances||[]).map(r=>[r.wire,r]));
 const template=()=>project.oa.wires.map(({wire})=>map.get(wire)||{wire});
 show('逐线公差表',`<p>每根线一行，单位 µm。按裸片端、封装端依次填写球心最大位移和直径正公差。来源可填工艺文件和版次。空值表示待定，确定无偏差请填 0。</p>
 <div class="group dataset"><button class="mini" data-a="tolFile">${icon('import',14)}读取 CSV</button><button class="mini link" data-a="tolTemplate">下载示例</button>
 <button class="mini link" data-a="tolBlank">按当前线号建表</button><input id="tolFile" type="file" accept=".csv,.txt,.tsv" hidden></div>
 <textarea rows="10" spellcheck="false" id="tolText" aria-label="逐线公差 CSV">${esc(toleranceCSV(project.tolerances||template()))}</textarea>
 <small id="tolReceipt">检查后整表替换。线号区分大小写，缺少资料的端点保留为待定。</small>
 <div id="dualReview" class="note" hidden></div>`,{
  tolTemplate:()=>download('tolerances.csv',toleranceCSV(toleranceExample(ppMultiOA,ppMultiTable).tolerances)),
  tolFile:()=>$('#tolFile').click(),
  tolBlank(){
   invalidate();area.value=toleranceCSV(template());
   $('#tolReceipt').textContent='已按当前逐线表列出线号，保留对应的已有公差。';
  },
  tolOff:()=>confirmChange('移除逐线公差','将移除公差表、线距、线扫、三维线弧和封装结构规则并关闭投影公差检查，保留标称双端规则、焊点和偏移。可撤销。',()=>{
   const {tolerances,projection,wireSpacing,wireSweep,wireLoops,packageSpace,assembly,anchors,...next}=project;dualSave(next,id,'已移除逐线公差，保留标称联检');
  },'移除逐线公差'),
  submit(){
   if(state.busy)throw Error('文件仍在读取。');
   invalidate();
   const p=normalizeProject({...project,tolerances:parseToleranceCSV(area.value)});
   dualReview(p,'',$('#dualReview'));state.candidate=p;
  },
  dualApply:()=>{if(!state.busy)dualSave(state.candidate,id,'已应用公差并重新核对两端')}
 },'检查预览',project.tolerances?'<button class="mini link danger" data-a="tolOff">移除公差表</button>':'','wide');
 const {area,invalidate}=bindDualCSV('tol','公差表',state,parseToleranceCSV,toleranceCSV);
}
function tolEdit(){
 const id=selectedWire,prev=project.tolerances.find(r=>r.wire===id);
 let candidate=null;
 const fields=key=>`<div class="fields">${geoInput('tol-'+key+'Position','球心最大位移',prev?.[key+'Position'])}${geoInput('tol-'+key+'DiameterPlus','直径正公差',prev?.[key+'DiameterPlus'])}</div>`;
 show('编辑公差 · '+id,`<div class="dualForm"><h3>裸片端 · µm</h3>${fields('die')}<h3>封装端 · µm</h3>${fields('land')}
  <label>资料来源（选填）<input id="tol-source" value="${esc(prev?.source)}" maxlength="128" placeholder="如供应商规范及版次" autocomplete="off"></label>
  <p>球心可向任意方向移动。径向预留 = 最大位移 + 直径正公差 ÷ 2。请填非负数，空白表示待定。</p>
  </div><div class="note" id="dualReview" hidden></div>`,{
  submit(){
   invalidate();
   const row={wire:id};
   for(const k of ['diePosition','dieDiameterPlus','landPosition','landDiameterPlus','source'])row[k]=$('#tol-'+k).value;
   const tolerances=prev?project.tolerances.map(v=>v===prev?row:v):[...project.tolerances,row];
   const p=normalizeProject({...project,tolerances});
   dualReview(p,id,$('#dualReview'));candidate=p;
  },
  dualApply:()=>dualSave(candidate,id,'已更新 '+id+' 的公差')
 },'检查预览','','wide');
 function invalidate(){candidate=null;$('#dualReview').hidden=true;$('.msg').hidden=true}
 for(const el of modal.querySelectorAll('input'))el.oninput=invalidate;
}
function tolPreview(){
 const id=selectedWire,{project:next,method,review}=fitTolerance(project,id);
 const view=(p,g)=>({p,g,...dualPart(tolView(g,true),id)});
 const current=view(project,geometry),after=view(next,review.geometry),overall=overview(next,review.issues);
 const fig=(key,title,{p,g,d,l})=>`<div><b>${title} · 裸片 / 封装</b><div class="dualMini">${dieDrawing(d)}${regionDrawing(p,g.tolerance.landing.rows.filter(row=>row.pin===l.pin),l,false,key)}</div></div>`;
 const items=[
  ['裸片偏移 X / Y',v=>winPair(v.d.dx,v.d.dy,4)],['最坏窗边净距',v=>landNum(v.d.edge)],['裸片最坏球距',v=>landNum(v.d.gap)],
  ['封装偏移 X / Y',v=>winPair(v.w.leadDx,v.w.leadDy,4)],['最坏封装边缘净距',v=>landNum(v.l.edge)],['封装最坏球距',v=>landNum(v.l.gap)],
  ['标称最小余量',v=>landSigned(v.r.nominalMargin)],['最坏最小余量',v=>landSigned(v.r.margin)],
  ['标称投影 / 偏角',v=>fmt(v.w.length,3)+' / '+fmt(v.w.angle,3)+'°']
 ];
 const rows=items.map(([name,fn])=>'<tr>'+[name,fn(current),fn(after)].map(v=>planCell(v)).join('')+'</tr>').join('');
 show('公差调整预览 · '+id,`<div class="dualCompare">${fig('tolBefore','当前',current)}${fig('tolAfter','候选',after)}</div>
 ${powerTable(['单位 µm','当前','候选'],rows,'')}
 <div class="note">${esc(method)}。仅修改 ${esc(id)} 的偏移，保留直径、公差、其他线和全部规则。<br>候选全工程 ${overall.errors} 项冲突，${overall.unknowns} 项待定，标称投影交叉或接触 ${review.geometry.summary.crossings} 处。可按 Ctrl+Z 撤销。</div>`,
 {submit:()=>dualSave(next,id,'已调整 '+id+'，已复核公差、标称净距与投影')},'应用到本地工程','','large dualPreview');
}
