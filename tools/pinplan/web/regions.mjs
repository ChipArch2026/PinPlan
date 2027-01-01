// Optional region overrides share the landing history and review step.
function regionValues(r){
 const source={wire:'逐线',pin:'默认',unknown:'待定'}[r.diameterSource];
 const edge=(label,v)=>`<div class="${v!=null&&(v< -1e-7||r.minEdge!=null&&v<r.minEdge-1e-7)?'error':''}"><small>${label}</small><b>${landNum(v)}</b></div>`;
 return `<div class="landValues regionValues">${edge('外轮廓',r.outerEdge)}${edge('禁区',r.keepoutEdge)}<div><small>球径 · ${source}</small><b>${landNum(r.diameter)}</b></div></div>`;
}
function regionEdit(){
 const r=landCurrent(),{pin,wire}=r,rule=project.landing.find(q=>q.pin===pin);
 if(!rule)return landRule();
 const src=project.regions||normalizeRegions({}),shape=src.shapes.find(q=>q.pin===pin);
 const ball=wire&&src.balls.find(q=>q.wire===wire),holes=src.keepouts.filter(q=>q.pin===pin);
 const points=v=>v.map(p=>p.join(' ')).join(' | ');
 const entry=k=>`<div class="regionHole"><label class="field">禁区编号<input class="regionId" maxlength="128" value="${esc(k.id)}"></label><label class="field">局部顶点<textarea class="regionVertices" rows="2" spellcheck="false">${esc(points(k.points))}</textarea></label><button class="mini link danger" data-a="regionDel">移除</button></div>`;
 let candidate=null,timer;
 show('编辑轮廓 · '+pin+' 号脚',`<div class="regionGrid"><div>
 <div id="regionFigure"></div><div id="regionStats" aria-live="polite"></div>
 <p>局部原点为内引线基准点加规则偏移。轮廓和禁区一同旋转，焊球坐标保持不变。</p>
 </div><div id="regionForm">
 <div class="fields"><label>外轮廓<select id="regionKind">${options([['rect','矩形'],['polygon','多边形']],shape?.points.length?'polygon':'rect')}</select></label>
 ${geoInput('regionAngle','逆时针角度 · °',shape?.angle??0)}</div>
 <div class="fields" id="regionRect">${geoInput('regionWidth','宽 · µm',rule.width)}${geoInput('regionHeight','高 · µm',rule.height)}</div>
 <label class="field" id="regionPolygon">外轮廓顶点 · µm<textarea rows="3" spellcheck="false" id="regionPoints">${esc(points(shape?.points||[]))}</textarea></label>
 <small>按顺序输入至少 3 个顶点，每点填 X 和 Y，用竖线或换行分隔。示例为 0 0 | 30 0 | 0 30。</small>
 <div class="bar"><h3>禁入区</h3><button data-a="regionAdd" class="mini link">＋ 添加禁区</button></div>
 <div id="regionHoles">${holes.map(entry).join('')}</div>
 ${wire?`<div class="fields">${geoInput('regionDiameter',esc(wire)+' 直径 · µm',ball?.diameter)}<small>留空采用管脚默认值<br>${rule.diameter==null?'此脚暂缺默认值':landNum(rule.diameter)+' µm'}</small></div>`:'<small>使用管脚默认直径。逐线设置需要独立线号。</small>'}
 </div></div><div class="note" id="landReview" hidden></div>`,{
  regionAdd(){
   const list=$('#regionHoles'),used=new Set([...list.querySelectorAll('input')].map(e=>e.value.trim()));
   let n=1;while(used.has('K'+n))n++;
   list.insertAdjacentHTML('beforeend',entry({id:'K'+n,points:[]}));list.lastElementChild.querySelector('textarea').focus();invalidate();
  },
  regionDel(b){b.closest('.regionHole').remove();invalidate()},
  submit(){
   clearTimeout(timer);candidate=null;$('#landReview').hidden=true;
   const next=read();paint(next);landReview(next,$('#landReview'),pin);candidate=next;
  },
  landApply:()=>landSave(candidate,pin)
 },'检查预览','','large regionModal');
 const form=$('#regionForm'),kind=$('#regionKind');
 function read(){
  const polygon=kind.value==='polygon',angle=$('#regionAngle').value.trim();
  const split=v=>v.trim().split(/\s*(?:\||\r?\n)\s*/).map(s=>s.trim().split(/\s+/));
  const outline=polygon?split($('#regionPoints').value):[];
  const rect={...rule,width:$('#regionWidth').value,height:$('#regionHeight').value};
  const landing=polygon?project.landing:project.landing.map(v=>v===rule?rect:v);
  const local=[...form.querySelectorAll('.regionHole')].map(node=>({pin,id:node.querySelector('input').value,points:split(node.querySelector('textarea').value)}));
  const d=wire?$('#regionDiameter').value.trim():'';
  const replace=(all,match,entries)=>{
   const next=[];let i=0;
   for(const v of all){if(!match(v))next.push(v);else if(i<entries.length)next.push(entries[i++])}
   return next.concat(entries.slice(i));
  };
  const regions={
   shapes:replace(src.shapes,q=>q.pin===pin,shape||polygon||angle!=='0'?[{pin,angle,points:outline}]:[]),
   keepouts:replace(src.keepouts,q=>q.pin===pin,local),
   balls:replace(src.balls,q=>q.wire===wire,d?[{wire,diameter:d}]:[])
  };
  return normalizeProject({...project,landing,regions});
 }
 function paint(next){
  const group=inspectBonds(next).landing.rows.filter(q=>q.pin===pin),row=group.find(q=>q.wire===wire);
  $('#regionFigure').innerHTML=regionDrawing(next,group,row,false,'edit');
  $('#regionStats').innerHTML=`<div class="bar"><b>${esc(landId(row))} · 边缘余量 ${landSigned(row.margin)} µm</b>${landBadge(row)}</div>${regionValues(row)}`;
 }
 function toggle(){$('#regionRect').hidden=kind.value!=='rect';$('#regionPolygon').hidden=kind.value==='rect'}
 function invalidate(){
  candidate=null;$('#landReview').hidden=true;$('.msg').hidden=true;clearTimeout(timer);toggle();
  $('#regionStats').textContent='正在核对输入…';$('#regionFigure').replaceChildren();
  timer=setTimeout(()=>{
   if(!form.isConnected)return;
   try{paint(read())}catch(e){$('#regionStats').textContent=e.message}
  },160);
 }
 form.oninput=invalidate;kind.onchange=invalidate;toggle();paint(read());
}
function regionData(initial='shapes'){
 const tabs={shapes:'外轮廓',keepouts:'禁入区',balls:'逐线直径'},keys=Object.keys(tabs);
 const data=project.regions||normalizeRegions({});
 let busy=false,candidate=null,active=initial;
 const hints={
  shapes:'每脚一行。angle 为逆时针角度，points 留空时采用规则表中的矩形。示例为 4,30,-40 -60|40 -60|40 60|-40 60。',
  keepouts:'同脚禁区编号须唯一，顶点与外轮廓共用局部原点及旋转角。示例为 4,K1,-20 36|20 36|20 42|-20 42。',
  balls:'每根线一行，按线号覆盖管脚默认直径。示例为 B04B,28。删除覆盖行后恢复管脚默认值。'
 };
 show('区域表 · µm',`<div class="bar"><div class="tabs">${keys.map(k=>`<button data-a="regionTab" data-key="${k}">${tabs[k]}</button>`).join('')}</div><div class="group">
 <button class="mini" data-a="regionFile">${icon('import',15)}读取 CSV</button><button class="mini link" data-a="regionTemplate">下载示例</button></div></div>
 <p id="regionHint"></p>${keys.map(k=>`<div id="regionPane-${k}"><input type="file" id="regionFile-${k}" accept=".csv,.txt,.tsv" hidden><textarea rows="11" spellcheck="false" id="regionText-${k}" aria-label="${tabs[k]} CSV">${esc(regionCSV(k,data[k]))}</textarea></div>`).join('')}
 <small id="regionReceipt">三张表均已填入当前值，可单独替换。只留表头可清空该表。检查预览后一起应用。</small>
 <div class="note" id="landReview" hidden></div>`,{
  regionTab:b=>switchTo(b.dataset.key),regionFile:()=>$('#regionFile-'+active).click(),
  regionTemplate:()=>download(active+'.csv',regionCSV(active,regionExample(ppMultiOA,ppMultiTable).regions[active])),
  regionOff:()=>confirmChange('移除区域表','将移除全部外轮廓、禁入区和逐线直径。重新使用原始矩形及管脚默认直径，缺失项目会标为待定。可撤销。',()=>{
   const {regions,...next}=project;landSave(next,selectedPin);
  },'移除区域表'),
  submit(){
   if(busy)throw Error('请等待读取完成。');
   invalidate();const regions={};
   for(const k of keys){
    try{regions[k]=parseRegionCSV(k,$('#regionText-'+k).value)}catch(e){switchTo(k);throw e}
   }
   const next=normalizeProject({...project,regions});landReview(next,$('#landReview'));candidate=next;
   $('#regionReceipt').textContent=keys.map(k=>tabs[k]+' '+regions[k].length+' 行').join('　');
  },
  landApply:()=>{if(!busy)landSave(candidate,selectedPin)}
 },'检查预览',project.regions?'<button class="mini danger link" data-a="regionOff">移除区域表</button>':'','wide regionTables');
 function switchTo(k){
  active=k;$('#regionHint').textContent=hints[k];
  for(const key of keys)$('#regionPane-'+key).hidden=key!==k;
  for(const el of modal.querySelectorAll('[data-a="regionTab"]'))el.classList.toggle('active',el.dataset.key===k);
 }
 function invalidate(){candidate=null;$('#landReview').hidden=true;$('.msg').hidden=true;$('#regionReceipt').textContent='检查三张表后一起应用。'}
 for(const k of keys){
  const input=$('#regionFile-'+k),area=$('#regionText-'+k);area.oninput=invalidate;
  input.onchange=async()=>{
   const file=input.files[0];if(!file||busy)return;
   invalidate();busy=area.disabled=true;
   const buttons=modal.querySelectorAll('[data-a="submit"],[data-a="regionTab"],[data-a="regionFile"],[data-a="regionOff"]');
   buttons.forEach(b=>b.disabled=true);
   try{
    if(file.size>4*1024*1024)throw Error('文件超过 4 MiB。');
    const buf=await file.arrayBuffer();if(!area.isConnected)return;
    const rows=parseRegionCSV(k,new TextDecoder('utf-8',{fatal:true}).decode(buf));
    area.value=regionCSV(k,rows);$('#regionReceipt').textContent='已读取 '+file.name+'，共 '+rows.length+' 行。检查预览后一起应用。';
   }catch(e){if(area.isConnected){$('#regionReceipt').textContent='未载入该文件，当前文本未改动。';showError(e)}}
   finally{busy=area.disabled=false;buttons.forEach(b=>b.disabled=false);input.value=''}
  };
 }
 switchTo(initial);
}
const regionActions={regionEdit,regionData:()=>regionData()};
