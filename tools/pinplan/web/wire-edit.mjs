function multiHelp(){
 show('多焊窗与逐线键合',`<p>选中线号后，左图展示封装顶视投影。下方把焊窗和落点沿所在边排序，括号表示落点相对标称内引线的 (dx, dy)，单位 µm。顺序示意不按比例，交叉判定以顶视坐标为准。</p>
 <h3>试一次同脚双线</h3><p>打开 Bridge_Multi32，选中 B04A，点“交换落点”。交换前后均使用 4 号脚，焊窗和线号不变。预览后可应用，Ctrl+Z 撤销。要分接其他管脚，参考 Bridge_Fanout32。附加脚须属于同一电源或地网声明的空闲备用脚。</p>
 <h3>使用自己的数据</h3><p>在 Virtuoso 中执行 ppOAExport 和 ppOAMultiWindows，核对工艺规定的焊窗层、用途与编号。在“焊窗与线表”导入快照、映射、多窗定义和逐线表。每根线必须明确指定一个焊窗与封装落点。</p>
 <div class="note">并联不增加主脚数或额定电流。切到“封装落点”可按资料复核封装端圆形焊点净距。弧高、三维净空及载流能力需要另行验证。</div>`,
 {submit:()=>oaHelp()},'查看只读脚本','','wide');
}
function lineApply(p,wire,msg){
 const w=p.oa.wires.find(r=>r.wire===wire);
 commit(p,msg,{wire:wire||'',pin:w?.pin||'',physical:true,sample:false,landingView:physical&&bondTab==='landing'},true);
}
function editLine(id,padHint=''){
 const old=project.oa.wires.find(r=>r.wire===id),all=resolveOpenings(project);
 const used=new Set(project.oa.wires.map(r=>r.pad+'\t'+r.window));
 const first=all.find(r=>(!padHint||r.pad===padHint)&&!r.code&&!used.has(r.pad+'\t'+r.windowId));
 const start=old?.pad||padHint||first?.pad||multiIndex.byId.get(selectedWire)?.pad||'';
 const names=new Set(project.oa.wires.map(r=>r.wire));
 let seq=1;while(names.has('L'+String(seq).padStart(3,'0')))seq++;
 const choose=values=>[...new Set(values.filter(Boolean))];
 const padIds=choose([start,...project.asic.pads.map(r=>r.pad)]);
 const pinIds=choose([old?.pin,...project.pins.map(r=>r.pin)]);
 const field=(k,title,s)=>`<label>${title}<select id="${k}">${s}</select></label>`;
 const dialog=`<div class="fields triplet"><label>线号<input id="lineID" autocomplete="off" maxlength="128" value="${esc(old?.wire||'L'+String(seq).padStart(3,'0'))}"></label>
 ${field('linePad','裸片 PAD',options(padIds,start))}${field('lineWindow','焊窗编号','')}</div>
 <div class="fields triplet">${field('linePin','目标封装脚',options(pinIds,old?.pin))}${geoInput('lineDx','落点偏移 X · µm',old?.dx??0)}${geoInput('lineDy','落点偏移 Y · µm',old?.dy??0)}</div>
 <div id="linePosition" class="note"></div>
 <p>偏移沿封装顶视坐标轴，X 向右、Y 向上。每个焊窗只能使用一次。跨脚分接须先在供电规则里指定同网备用脚。</p>
 <div id="lineCheck" class="note" hidden></div>`;
 let candidate=null;
 function update(){
  candidate=null;$('#lineCheck').hidden=true;$('.msg').hidden=true;
  const r=all.find(r=>r.pad===$('#linePad').value&&r.windowId===$('#lineWindow').value);
  const target=project.asic.leads.find(l=>l.pin===$('#linePin').value);
  const at=(v,k)=>Number.isFinite(v)&&$(k).value.trim()?v+Number($(k).value):null;
  $('#linePosition').textContent='计划焊窗中心  ('+winPair(r?.x,r?.y,4)+')　→　封装落点  ('+winPair(at(target?.x,'#lineDx'),at(target?.y,'#lineDy'),4)+') µm';
 }
 function refresh(init=false){
  const pad=$('#linePad').value,rows=all.filter(r=>r.pad===pad);
  const current=init&&old?old.window:rows.find(r=>!used.has(pad+'\t'+r.windowId))?.windowId;
  const opts=choose([current,...rows.map(r=>r.windowId)]).map(k=>{
   const owner=project.oa.wires.find(r=>r.pad===pad&&r.window===k&&r!==old);
   return [k,k+(owner?' · '+owner.wire+' 已用':'')];
  });
  $('#lineWindow').innerHTML=options(opts,current);
  if(!old||!init)$('#linePin').value=project.pins.find(r=>r.pad===pad)?.pin||'';
  update();
 }
 show(old?'编辑键合线 · '+old.wire:'添加键合线',dialog,{
  submit(){
   update();
   const next={wire:$('#lineID').value.trim(),pad:$('#linePad').value,window:$('#lineWindow').value,pin:$('#linePin').value,dx:$('#lineDx').value.trim(),dy:$('#lineDy').value.trim()};
   if(!next.window)throw Error('该 PAD 缺少可用的焊窗定义，请先核对多窗表。');
   const wires=old?project.oa.wires.map(r=>r===old?next:r):[...project.oa.wires,next];
   const change=old&&project.regions&&old.wire!==next.wire?
    {regions:{...project.regions,balls:project.regions.balls.map(b=>b.wire===old.wire?{...b,wire:next.wire}:b)}}:{};
   if(old&&project.wireLoops&&old.wire!==next.wire)change.wireLoops=project.wireLoops.map(r=>r.wire===old.wire?{...r,wire:next.wire}:r);
   if(old&&project.wireSweep&&old.wire!==next.wire)change.wireSweep=project.wireSweep.map(r=>r.wire===old.wire?{...r,wire:next.wire}:r);
   if(old&&project.wireSpacing&&old.wire!==next.wire)change.wireSpacing=project.wireSpacing.map(r=>r.wire===old.wire?{...r,wire:next.wire}:r);
   if(old&&project.tolerances&&old.wire!==next.wire)change.tolerances=project.tolerances.map(r=>r.wire===old.wire?{...r,wire:next.wire}:r);
   if(old&&project.die&&old.wire!==next.wire)change.die=project.die.map(r=>r.wire===old.wire?{...r,wire:next.wire}:r);
   const p=normalizeProject({...project,...change,oa:{...project.oa,wires}});
   const {issues:review,geometry:g}=assessProject(p);
   const item=g.wires.find(w=>w.wire===next.wire);
   const affected=review.filter(i=>i.wires?.includes(next.wire)||i.pads?.includes(next.pad)||i.pads?.includes(old?.pad));
   const box=$('#lineCheck'),s=overview(p,review);
   candidate={p,wire:next.wire};
   box.innerHTML=`<b>${esc(next.wire)} · 投影 ${fmt(item?.length,3)} µm　偏角 ${fmt(item?.angle,3)}°</b>
   <p>全工程 ${s.errors} 项冲突，${s.unknowns} 项待定。完整投影 ${g.summary.complete} / ${g.summary.total}。</p>
   ${affected.slice(0,3).map(i=>'<div class="'+i.level+'">'+esc(i.message)+'</div>').join('')}
   <button class="primary mini" data-a="applyLine">${affected.length?'保留问题并应用':'应用到本地工程'}</button>`;
   box.hidden=false;box.scrollIntoView({block:'nearest'});
  },
  applyLine:()=>{if(candidate)lineApply(candidate.p,candidate.wire,'已保存键合线 '+candidate.wire)},
  dropLine:()=>{
   if(!old)return;
   const wires=project.oa.wires.filter(r=>r!==old),linked=project.regions?.balls.some(b=>b.wire===old.wire);
   const change=linked?{regions:{...project.regions,balls:project.regions.balls.filter(b=>b.wire!==old.wire)}}:{};
   const lpLinked=project.wireLoops?.some(r=>r.wire===old.wire);
   if(lpLinked)change.wireLoops=project.wireLoops.filter(r=>r.wire!==old.wire);
   const swLinked=project.wireSweep?.some(r=>r.wire===old.wire);
   if(swLinked)change.wireSweep=project.wireSweep.filter(r=>r.wire!==old.wire);
   const spLinked=project.wireSpacing?.some(r=>r.wire===old.wire);
   if(spLinked)change.wireSpacing=project.wireSpacing.filter(r=>r.wire!==old.wire);
   const tolLinked=project.tolerances?.some(r=>r.wire===old.wire);
   if(tolLinked)change.tolerances=project.tolerances.filter(r=>r.wire!==old.wire);
   const dieLinked=project.die?.some(r=>r.wire===old.wire);
   if(dieLinked)change.die=project.die.filter(r=>r.wire!==old.wire);
   const next=normalizeProject({...project,...change,oa:{...project.oa,wires}});
   const result=inspectBonds(next);
   confirmChange('删除键合线 '+old.wire,(linked?'同时移除该线的逐线直径。':'')+(dieLinked?'同时移除该线的裸片规则。':'')+(tolLinked?'同时移除该线的公差。':'')+(spLinked?'同时移除该线的线距规则。':'')+(swLinked?'同时移除该线的线扫规则。':'')+(lpLinked?'同时移除该线的三维线弧。':'')+'保留焊窗和标称内引线。删除后有 '+result.summary.total+' 根线，'+result.summary.complete+' 根投影完整，'+result.issues.length+' 项键合检查记录。可撤销。',
    ()=>lineApply(next,(wires.find(w=>w.pad===old.pad)||wires[0])?.wire,'已删除键合线 '+old.wire),'删除此线');
  }
 },'检查预览',old?'<button class="mini link danger" data-a="dropLine">删除此线</button>':'','wide');
 for(const el of modal.querySelectorAll('input,select'))el.oninput=update;
 $('#linePad').onchange=()=>refresh();refresh(true);
}
function swapDialog(){
 const w=multiIndex.byId.get(selectedWire),group=multiIndex.pads.get(w.pad);
 const choices=group.filter(r=>r!==w&&r.pin===w.pin&&r.windowId!==w.windowId&&r.length>0);
 if(!choices.length)throw Error('没有同 PAD 同脚的可交换线。');
 let proposal;
 function preview(){
  const target=$('#lineMate').value;proposal=null;
  const next=swapLandings(project,w.wire,target);
  const {geometry:g,issues:review}=assessProject(next);
  const changed=g.wires.filter(r=>r.wire===w.wire||r.wire===target);
  const groupAfter=g.wires.filter(r=>r.pad===w.pad);
  const col=(s,lines,sel)=>`<div><b>${s}</b>${multiOrder(lines,sel,bondPads.get(w.pad),target)}</div>`;
  const after=changed.find(r=>r.wire===w.wire),s=overview(next,review);
  const rows=changed.map(r=>{
   const a=multiIndex.byId.get(r.wire);
   return '<tr>'+[r.wire,r.windowId,winPair(a.x2,a.y2),winPair(r.x2,r.y2),fmt(r.length,2),fmt(r.angle,2)+'°'].map(v=>planCell(v)).join('')+'</tr>';
  }).join('');
  $('#lineComparison').innerHTML=`<div class="wireCompare">${col('当前顺序',group,w)}${col('候选顺序',groupAfter,after)}</div>
  <div class="note">交叉或接触　${geometry.summary.crossings} → ${g.summary.crossings}　　完整投影 ${g.summary.complete} / ${g.summary.total}
  <br>全工程 ${s.errors} 项冲突，${s.unknowns} 项待定。仅交换两根线的封装落点偏移，保留线号、焊窗和管脚。</div>
  ${powerTable(['线号','焊窗','原落点 µm','新落点 µm','线长 µm','偏角'],rows,'')}
  ${review.slice(0,4).map(i=>'<div class="note '+i.level+'">'+esc(i.message)+'</div>').join('')}`;
  proposal=next;
 }
 show('交换并联线落点 · '+w.pad,`<div class="group"><b>${esc(w.wire)}　↔</b><label>同脚线号 <select id="lineMate">${options(choices.map(r=>r.wire),choices[0].wire)}</select></label></div><div id="lineComparison"></div>`,
  {submit:()=>{if(proposal)lineApply(proposal,w.wire,'落点偏移已交换，可撤销')}},'应用到本地工程','','wide');
 $('#lineMate').onchange=preview;preview();
}
