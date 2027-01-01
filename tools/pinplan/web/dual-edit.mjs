function dualSave(next,id,message){
 if(!next)return;
 const w=next.oa.wires.find(q=>q.wire===id)||next.oa.wires[0];
 commit(next,message,{anView:bondTab==='anchors'&&!!next.anchors,anKey,anReverse,dualView:true,lpView:bondTab==='loops'&&next.wireLoops,spView:bondTab==='spacing'&&next.wireSpacing,projView:bondTab==='projection'&&next.projection,sample:false,pin:w?.pin||'',wire:w?.wire||''},true);
}
function dualReview(p,id,box){
 const result=assessProject(p);if(p.anchors)result.issues.push(...anIssues(p,result.geometry));
 const s=result.geometry.dual.summary,total=overview(p,result.issues);
 const list=result.issues.filter(i=>!id||i.wires?.includes(id));
 const worst=result.geometry.tolerance?.summary,proj=result.geometry.projection?.summary,sp=result.geometry.spacing?.summary,sw=result.geometry.sweep?.summary,lp=result.geometry.loops?.summary,cs=result.geometry.space?.summary;
 const shown=id&&dualPart(result.geometry,id),robust=worst&&id&&dualPart(tolView(result.geometry,true),id);
 box.innerHTML=`<b>${worst?'标称':''}双端通过 ${s.ok} / ${s.total}　冲突 ${s.errors} 根　待定 ${s.unknowns} 根</b>
 ${worst?`<p>计入公差后通过 ${worst.ok} / ${worst.total}，冲突 ${worst.errors} 根，待定 ${worst.unknowns} 根。</p>`:''}
 ${proj?`<p>投影范围通过 ${proj.ok} / ${proj.total}，冲突 ${proj.errors} 根，待定 ${proj.unknowns} 根，新增可能交叉或接触 ${proj.possibleCrossings} 对。</p>`:''}
 ${sp?`<p>线间净距通过 ${sp.ok} / ${sp.total} 根，冲突 ${sp.failedPairs} 对，待核对 ${sp.unknownPairs} 对，最小已知余量 ${landSigned(sp.minMargin)} µm。</p>`:''}
 ${sw?`<p>计入线扫后通过 ${sw.ok} / ${sw.total} 根，新增风险 ${sw.newFailures} 对，待核对 ${sw.unknownPairs} 对，最小已知余量 ${landSigned(sw.minMargin)} µm。</p>`:''}
 ${lp?`<p>三维线弧通过 ${lp.ok} / ${lp.total} 根，弧高超限 ${lp.heightErrors} 根，净距冲突 ${lp.failedPairs} 对，待核对 ${lp.unknownPairs} 对。</p>`:''}
 ${cs?`<p>结构净空通过 ${cs.ok} / ${cs.total} 根，冲突 ${cs.failed} 项，待核对 ${cs.unknown} 项。最小已知余量 ${landSigned(cs.minMargin)} µm。</p>`:''}
 ${result.geometry.assembly?amSummary(result.geometry.assembly.summary):''}
 <p>全工程 ${total.errors} 项${p.assembly?'冲突或风险':'冲突'}，${total.unknowns} 项待定。${id&&list.length?'以下仅列出当前线的问题。':''}</p>
 ${shown?`<p>${robust?'标称 · ':''}裸片窗边 ${landNum(shown.d.edge)} µm　封装边缘 ${landNum(shown.l.edge)} µm　投影 ${fmt(shown.w.length,3)} µm　偏角 ${fmt(shown.w.angle,3)}°</p>`:''}
 ${robust?`<p>最坏 · 裸片窗边 ${landNum(robust.d.edge)} µm　封装边缘 ${landNum(robust.l.edge)} µm　最小已知余量 ${landSigned(robust.r.margin)} µm</p>`:''}
 ${list.slice(0,4).map(i=>'<div class="'+i.level+'">'+esc(i.message)+'</div>').join('')}
 <button class="primary mini" data-a="dualApply">${total.errors||total.unknowns?'保留问题并应用':'应用到本地工程'}</button>`;
 box.hidden=false;box.scrollIntoView({block:'nearest'});
}
function dualEdit(dieOnly){
 const id=selectedWire,{d,l,w}=dualPart(geometry,id),line=project.oa.wires.find(q=>q.wire===id);
 const def=project.die.find(q=>q.wire===id);
 const keys={dx:'裸片偏移 X',dy:'裸片偏移 Y',diameter:'裸片焊点直径',minEdge:'最小窗边净距',minGap:'最小球间净距'};
 let candidate=null;
 show((dieOnly?'编辑裸片焊点':'编辑两端偏移')+' · '+id,`<div class="dualForm">
 <div class="note">${esc(w.pad)} / ${esc(w.windowId)}　焊窗中心 (${winPair(d.cx,d.cy,4)})　尺寸 ${landNum(d.width)} × ${landNum(d.height)} µm</div>
 <h3>裸片端 · µm</h3><div class="fields triplet">${Object.entries(keys).map(([k,v])=>geoInput('die-'+k,v,def?.[k])).join('')}</div>
 ${dieOnly?'':`<h3>封装端 · ${esc(l.pin)} 号脚</h3><div class="fields triplet">${geoInput('dualLeadX','封装偏移 X',line.dx)}${geoInput('dualLeadY','封装偏移 Y',line.dy)}<div class="note">焊球直径 ${landNum(l.diameter)} µm<br>在封装详情中修改</div></div>`}
 <p>偏移沿顶视图全局坐标轴，X 向右、Y 向上。裸片端相对计划焊窗中心，封装端相对内引线基准点。零偏移请填 0，空值表示待定。</p>
 </div><div class="note" id="dualReview" hidden></div>`,{
  submit(){
   invalidate();
   const row={wire:id,...Object.fromEntries(Object.keys(keys).map(k=>[k,$('#die-'+k).value]))};
   const die=def?project.die.map(r=>r===def?row:r):[...project.die,row];
   const wires=dieOnly?project.oa.wires:project.oa.wires.map(v=>v===line?{...v,dx:$('#dualLeadX').value,dy:$('#dualLeadY').value}:v);
   const p=normalizeProject({...project,die,oa:{...project.oa,wires}});
   dualReview(p,id,$('#dualReview'));candidate=p;
  },dualApply:()=>dualSave(candidate,id,'已更新 '+id+' 的焊点')
 },'检查预览','','wide');
 function invalidate(){candidate=null;$('#dualReview').hidden=true;$('.msg').hidden=true}
 for(const el of modal.querySelectorAll('input'))el.oninput=invalidate;
}
function dualPreview(){
 const id=selectedWire,{project:next,method,review}=fitDual(project,id),current=dualPart(geometry,id),after=dualPart(review.geometry,id);
 const overall=overview(next,review.issues);
 const fig=(key,title,p,{d,l})=>`<div><b>${title}</b><div class="dualMini">${dieDrawing(d)}${landingDrawing((p===project?geometry:review.geometry).landing.rows.filter(row=>row.pin===l.pin),l,false,p,key)}</div></div>`;
 const items=[
  ['裸片偏移 X / Y',v=>winPair(v.d.dx,v.d.dy,4)],['窗边净距',v=>landNum(v.d.edge)],['裸片最近球距',v=>landNum(v.d.gap)],
  ['封装偏移 X / Y',v=>winPair(v.w.leadDx,v.w.leadDy,4)],['封装边缘净距',v=>landNum(v.l.edge)],['封装最近球距',v=>landNum(v.l.gap)],
  ['最小已知余量',v=>landSigned(v.r.margin)],['投影长度 / 偏角',v=>fmt(v.w.length,3)+' / '+fmt(v.w.angle,3)+'°']
 ];
 const rows=items.map(([name,fn])=>'<tr>'+[name,fn(current),fn(after)].map(v=>planCell(v)).join('')+'</tr>').join('');
 show('双端调整预览 · '+id,`<div class="dualCompare">${fig('dualBefore','当前 · 裸片 / 封装',project,current)}${fig('dualAfter','候选 · 裸片 / 封装',next,after)}</div>
 ${powerTable(['单位 µm','当前','候选'],rows,'')}
 <div class="note">${esc(method)}。仅修改 ${esc(id)} 的偏移，保留焊窗、管脚、其他线和全部规则。<br>候选全工程 ${overall.errors} 项冲突，${overall.unknowns} 项待定，投影交叉或接触 ${review.geometry.summary.crossings} 处。可按 Ctrl+Z 撤销。</div>`,
 {submit:()=>dualSave(next,id,'已调整 '+id+'，并重新核对两端和投影')},'应用到本地工程','','large dualPreview');
}
function dieData(){
 if(!project.landing||!project.oa?.openings)throw Error('请先提供多焊窗、逐线表和封装落点规则。');
 const id=selectedWire,existing=project.die||[],map=new Map(existing.map(q=>[q.wire,q]));
 const template=()=>project.oa.wires.map(r=>map.get(r.wire)||{wire:r.wire});
 const state={busy:false,candidate:null};
 show('裸片规则 · 双端联检',`<p>每根线一行，长度单位为 µm。dx、dy 是相对焊窗中心的全局偏移，零请填 0。diameter 是裸片焊点直径，minEdge 和 minGap 分别为最小窗边净距和球间净距。</p>
 <div class="group dataset"><button class="mini" data-a="dieFile">${icon('import',14)}读取 CSV</button><button class="mini link" data-a="dieTemplate">下载示例</button>
 <button class="mini link" data-a="dieBlank">按当前线号建表</button><input id="dieFile" type="file" accept=".csv,.txt,.tsv" hidden></div>
 <textarea rows="10" spellcheck="false" id="dieText" aria-label="裸片规则 CSV">${esc(dieCSV(project.die||template()))}</textarea>
 <small id="dieReceipt">检查后整表替换。缺少偏移的线不参与投影。焊窗原始数据保持不变。</small>
 <div id="dualReview" class="note" hidden></div>`,{
  dieTemplate:()=>download('die.csv',dieCSV(dualExample(ppMultiOA,ppMultiTable).die)),
  dieFile:()=>$('#dieFile').click(),
  dieBlank(){
   invalidate();area.value=dieCSV(template());
   $('#dieReceipt').textContent='已按当前逐线表列出线号，保留对应的已有规则。';
  },
  dieOff:()=>confirmChange('移除裸片规则','将移除裸片规则及已启用的公差表、投影公差检查和线距、线扫、三维线弧和封装结构规则，关闭双端联检，恢复从计划焊窗中心起算投影。封装落点规则与逐线表保留，可撤销。',()=>{
   const {die,tolerances,projection,wireSpacing,wireSweep,wireLoops,packageSpace,assembly,anchors,...next}=project;
   commit(next,'已移除裸片规则',{landingView:true,sample:false,pin:selectedPin,wire:id},true);
  },'移除裸片规则'),
  submit(){
   if(state.busy)throw Error('文件仍在读取。');
   invalidate();
   const p=normalizeProject({...project,die:parseDieCSV(area.value)});
   dualReview(p,'',$('#dualReview'));state.candidate=p;
  },
  dualApply:()=>{if(!state.busy)dualSave(state.candidate,id,'已应用裸片规则并复核两端')}
 },'检查预览',project.die?'<button class="mini link danger" data-a="dieOff">移除裸片规则</button>':'','wide');
 const {area,invalidate}=bindDualCSV('die','裸片规则表',state,parseDieCSV,dieCSV);
}

function bindDualCSV(key,name,state,parse,serialize){
 const area=$('#'+key+'Text'),input=$('#'+key+'File'),receipt=$('#'+key+'Receipt');
 function invalidate(){state.candidate=null;$('#dualReview').hidden=true;$('.msg').hidden=true;receipt.textContent='检查后整表替换。'}
 area.oninput=invalidate;
 input.onchange=async()=>{
  const file=input.files[0];if(!file||state.busy)return;
  invalidate();state.busy=area.disabled=true;
  const buttons=['File','Blank','Off'].map(s=>modal.querySelector('[data-a="'+key+s+'"]')).filter(Boolean);
  buttons.push(modal.querySelector('[data-a="submit"]'));
  buttons.forEach(b=>b.disabled=true);
  try{
   if(file.size>4194304)throw Error(name+'超过 4 MiB。');
   const data=await file.arrayBuffer();if(!area.isConnected)return;
   const rows=parse(new TextDecoder('utf-8',{fatal:true}).decode(data));
   area.value=serialize(rows);receipt.textContent='已读取 '+file.name+'，共 '+(Array.isArray(rows)?rows.length:1)+' 条。检查预览后可应用。';
  }catch(e){if(area.isConnected){receipt.textContent='未载入该文件，当前文本未改动。';showError(e)}}
  finally{state.busy=area.disabled=false;input.value='';buttons.forEach(b=>b.disabled=false)}
 };
 return {area,invalidate};
}
