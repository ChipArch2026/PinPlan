// Fixed public Caravel layout. No writes, no plan mutations or native signoff.
function ioRealRing(back=()=>ioNativeReview()){
 const {btn,strip,state,table,row}=ppElectricalUi;
 const d=ppRealRing,s=d.summary,masters=new Map(d.masters.map(m=>[m.name,m]));
 const roles={gpio:'通用 IO',clamp:'供电钳位',corner:'角单元',constant:'常量单元',bridge:'跨轨连接',cut:'电源隔断',filler:'填充',reset:'复位',overlay:'额外连接图形'};
 const rows=[...d.rows,...d.extra.map((t,i)=>({...t,role:'overlay',name:'附加引用 '+(i+1),side:'—'}))];
 const changed=t=>t.lefBox&&t.lefBox.some((v,i)=>v!==t.box[i]);
 const um=v=>String(v/1000),xy=v=>v?v.map(um).join(' , '):'—';
 const box=b=>b?'('+xy(b.slice(0,2))+') — ('+xy(b.slice(2))+')':'—';
 const display=t=>t.name.replaceAll('\\','');
 const tone=t=>t.role==='overlay'?'#998ad4':changed(t)?'#f2a765':t.role==='cut'?'#e37470':t.role==='bridge'?'#65c2db':'#55b49f';
 const id=rows.findIndex(t=>t.name==='clock_pad');
 let selected=id<0?0:id,group='all',page=0;
 const size=36,all=rows.map((t,i)=>[t,i]);
 const choices=[['all','全部引用'],['diff','外框差异'],['unnamed','无名称属性'],['label','有 PAD 标记'],...Object.entries(roles)];
 const rect=(b,attrs)=>`<rect x="${b[0]}" y="${-b[3]}" width="${b[2]-b[0]}" height="${b[3]-b[1]}" ${attrs}/>`;
 const refBox=d.die;
 const map=rows.map((t,i)=>rect(t.box,`fill="${tone(t)}" data-a="rvPick" data-i="${i}"`)).join('');
 function trace(){
  const t=rows[selected],master=masters.get(t.master),b=master.box,a=master.lefBox;
  const x=Math.min(0,b[0],a?.[0]??0),y=Math.min(0,b[1],a?.[1]??0),w=Math.max(b[2],a?.[2]??0)-x,h=Math.max(b[3],a?.[3]??0)-y;
  const pad=Math.max(w,h)*.1;
  const fill=`<svg role="img" aria-label="主单元局部外框与零点" viewBox="${x-pad} ${-y-h-pad} ${w+pad*2} ${h+pad*2}">
    ${rect(b,'stroke="#faa968" fill="#624d3c" stroke-width="2.5" vector-effect="non-scaling-stroke"')}
    ${a?rect(a,'stroke="#7de8d1" stroke-dasharray="6 4" fill="none" stroke-width="2" vector-effect="non-scaling-stroke"'):''}
    <circle cx="0" cy="0" r="${pad*.21}" fill="white" stroke="#1b3642" stroke-width="1.5" vector-effect="non-scaling-stroke"/>
   </svg>`;
  const label=t.padLabels?.[0];
  const delta=a?b.map((v,i)=>v-a[i]).join(' , '):'—';
  $('#rvFocus').innerHTML=rect(t.box,'stroke="white" fill="#dc6a32" stroke-width="3" vector-effect="non-scaling-stroke"')+
   `<circle cx="${(t.box[0]+t.box[2])/2}" cy="${-(t.box[1]+t.box[3])/2}" r="134000" fill="none" stroke="#ffffab" stroke-width="2.5" vector-effect="non-scaling-stroke"/>`;
  const info=[['归类 / 位置',roles[t.role]+' · '+t.side],['DEF 朝向 → OA 表示',(t.defOrient||'—')+' → '+t.orient],
   ['DEF 标称框左下',xy(t.defXY)],['GDS 插入原点',xy(t.origin)],['LEF 放置框',box(t.lefBox)],['GDS 实例外框',box(t.box)],
   ['主单元原始外框',box(b)],['局部框差 · nm',delta]];
  if(label)info.push(['端子 / DEF 网络',label[0]+' → '+label[1]],['标记层号 / 坐标',label[2]+'/'+label[3]+'　'+xy(label.slice(4))]);
  $('#rvDetail').innerHTML=`<div class="eeTop"><div><h3>${esc(display(t))}</h3>${state(t.role==='overlay'?'neutral':changed(t)?'unknown':'ok',t.role==='overlay'?'仅 GDS':changed(t)?'外框有差异':'外框相符')}</div></div>
   <div class="rvMaster">${esc(t.master)}</div><div class="rvLocal"><div class="rvGlyph">${fill}<small>局部 · 未旋转</small></div>
   <dl>${info.map(([k,v])=>'<dt>'+esc(k)+'</dt><dd>'+esc(v)+'</dd>').join('')}</dl></div>
   <p>${t.gdsName?'属性 61 与 DEF 同名。':t.role==='overlay'?'无属性 61 且 DEF 无此实例，编号仅用于浏览。':'属性 61 缺失，按主单元、朝向及插入原点唯一定位。'}
   ${master.duplicates.length?'LEF 重复声明 '+esc(master.duplicates.join('、'))+'，需核对。':''}</p>
   <p>橙色实线为 GDS 外框，绿色虚线为 LEF 标称框，白点为局部原点。单位 µm，局部框差按左、下、右、上列出 GDS 减 LEF 的值。</p>`;
 }
 const matches=()=>{
  const q=$('#rvQuery').value.toLowerCase().trim();
  return all.filter(([t])=>(group==='all'||group==='diff'&&changed(t)||group==='unnamed'&&!t.gdsName||group==='label'&&t.padLabels||t.role===group)&&
   (!q||[t.name,display(t),t.master,t.side,t.orient,t.padLabels?.[0]?.[1]].join(' ').toLowerCase().includes(q)));
 };
 function grid(reset=false){
  const found=matches();
  if(reset){page=0;if(found.length)selected=found[0][1]}
  const offset=page*size;
  $('#rvCount').innerText=found.length+' 项';
  $('#rvGrid').innerHTML=table(['DEF 实例 / 引用','类型','边','朝向','GDS 原点 µm','外框'],found.slice(offset,offset+size).map(([t,i])=>row([
   btn('rvPick',display(t),'data-i="'+i+'"'),esc(roles[t.role]),esc(t.side),esc(t.orient),esc(xy(t.origin)),t.role==='overlay'?'仅 GDS':changed(t)?'有差异':'相符'
  ],i===selected)).join(''));
  $('#rvPages').innerHTML=found.length>size?btn('rvPrev','上一页',page?'':'disabled')+(page+1)+' / '+Math.ceil(found.length/size)+btn('rvNext','下一页',offset+size<found.length?'':'disabled'):'';
  trace();
 }
 show('Caravel · 真实 PAD 环核对',`<div class="ppElec" id="rvRoot">
  <div class="eeTop"><div><h3>chip_io　·　SKY130A</h3>${state('neutral','公开资料 · 只读')}</div><div class="eeActions">${btn('rvSave','下载事实 JSON')+btn('rvBack','返回')}</div></div>
  ${strip([['DEF 变换一致',s.matched+' / '+s.defInstances],['GDS 顶层引用',s.gdsInstances],['外框有差异',s.boxDifferences],['仅 GDS 出现',s.extra]])}
  <div class="rvLayout"><div class="rvOverview"><svg role="img" aria-label="芯片 IO 环，点击实例查看详情" viewBox="-180000 -5368000 3948000 5548000">
   ${rect(refBox,'fill="#132e36" stroke="#719295" stroke-width="1" vector-effect="non-scaling-stroke"')}
   ${map}<g id="rvFocus" pointer-events="none"></g></svg><small>3588 × 5188 µm　·　原点在左下</small></div><div id="rvDetail"></div></div>
  <div class="rvAlert">放置变换一致，仍有资料差异。配置表独有 3 条 disconnect_vccd，VSSA 钳位主单元的 VSSIO 在 LEF 中重复声明。外框不重合需结合边界层复核。</div>
  <div class="eeActions"><input type="search" id="rvQuery" placeholder="查实例、主单元、网络" aria-label="查询真实实例"><select id="rvGroup" aria-label="实例分类">${options(choices,group)}</select><span id="rvCount"></span><div class="eeActions" id="rvPages"></div></div>
  <div id="rvGrid"></div>
  <details><summary>来源、层次与证据边界</summary><p>Caravel ${esc(d.sources.caravel.revision)} · open_pdks ${esc(d.sources.pdk.revision)}</p>
  <p>811 条引用按 GDS 属性 61 对齐。7 个常量单元按唯一变换匹配。另有 38 条无名 chip_io_gpio_connects 单独列出。配置独有 ${esc(d.cfgOnly.map(t=>t.name).join('、'))}。</p>
  <p>GDS 总框为 ${esc(box(d.gdsBox))} µm。63 个 PAD 端子文字与 DEF 网名可对应。该对照只覆盖固定设计的版图资料，不能证明原生数据库、工艺、电气、线路连通或封装实装。</p></details>
 </div>`,{
  rvPick:el=>{selected=Number(el.dataset.i);let index=matches().findIndex(([,i])=>i===selected);
   if(index<0){group='all';$('#rvGroup').value=group;$('#rvQuery').value='';index=selected}
   page=Math.floor(index/size);grid();$('#rvDetail').scrollIntoView({block:'nearest'})},
  rvPrev:()=>{page--;grid()},rvNext:()=>{page++;grid()},rvBack:back,
  rvSave:()=>download('caravel-chip-io-ring.json',JSON.stringify(d,null,2)+'\n')
 },'','','large');
 $('#rvQuery').oninput=()=>grid(true);
 $('#rvGroup').onchange=e=>{group=e.target.value;grid(true)};
 grid();
}
