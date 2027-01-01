// Compare the local (R0) opening and the same geometry after OA placement.
const winPair=(x,y,n=3)=>Number.isFinite(x)&&Number.isFinite(y)?fmt(x,n)+', '+fmt(y,n):'—';
function winDiagram(r){
 const inst=project.oa.instances.find(i=>i.name===r.instance);
 const cw=inst.x2-inst.x1,ch=inst.y2-inst.y1,swap=/^(R90|R270|MXR90|MYR90)$/.test(r.orient);
 const k=Math.min(210/Math.max(cw,ch),180/Math.max(cw,ch));
 const coordinate=n=>+n.toFixed(5);
 const label=(x,y,title,size,color,bold=false)=>`<text x="${x}" y="${y}" fill="${color}" font-size="${size}" font-weight="${bold?650:450}" text-anchor="middle">${esc(title)}</text>`;
 function frame(cx,local){
  const turn=local&&swap,w=(turn?ch:cw)*k,h=(turn?cw:ch)*k,ww=(turn?r.height:r.width)*k,wh=(turn?r.width:r.height)*k;
  const dx=local?r.dx:r.offsetX,dy=local?r.dy:r.offsetY,x=coordinate(dx*k),y=coordinate(-dy*k);
  const orient=local?'R0':r.orient;
  // The white notch tracks the master's top-left corner, including mirrors.
  const [sx,sy]=({R0:[-1,-1],R90:[-1,1],R180:[1,1],R270:[1,-1],MX:[-1,1],MY:[1,-1],MXR90:[1,1],MYR90:[-1,-1]})[orient];
  const corner=Math.min(12,w*.15,h*.15);
  return label(cx,31,local?'主单元 · R0':'版图实例 · '+orient,17,'#305555',true)+
    `<g transform="translate(${cx} 143)">
     <rect x="${-w/2}" y="${-h/2}" width="${w}" height="${h}" rx="3" fill="#204447" stroke="#122e32"/>
     <path d="M${sx*w/2} ${sy*h/2}h${-sx*corner}l${sx*corner} ${-sy*corner}Z" fill="#c0e0db"/>
     <rect x="${x-ww/2}" y="${y-wh/2}" width="${ww}" height="${wh}" fill="#f3c771" stroke="#ffe8b7" stroke-width="1.8"/>
     <path d="M${-w/2} 0H${w/2}M0 ${-h/2}V${h/2}" stroke="#c1dfdb" stroke-dasharray="4 4" opacity=".8"/>
     <path d="M0 0 L${x} 0 V${y}" fill="none" stroke="#994a11" stroke-width="1.7"/>
     <path d="M-5 0H5M0 -5V5" stroke="#14383a" stroke-width="4"/><path d="M-5 0H5M0 -5V5" stroke="#fff" stroke-width="2"/>
     <circle cx="${x}" cy="${y}" r="4.6" fill="#ae4a13" stroke="#fff9ee" stroke-width="1.5"/>
    </g>`+
    label(cx,263,'偏移   ('+winPair(dx,dy)+')',16,'#126d61',true)+
    label(cx,286,'焊窗   '+fmt(ww/k,3)+' × '+fmt(wh/k,3),14,'#5b757b');
 }
 return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 560 302" role="img" aria-label="焊窗由 R0 到 ${r.orient} 的投影" font-family="Segoe UI,Microsoft YaHei,sans-serif">
  <title>${esc(r.pad+' · '+r.cell+' / '+r.orient+' · µm')}</title>
  <rect width="560" height="302" fill="#f7fbfa"/>${frame(137,true)}${frame(423,false)}
  <path d="M259 143H300M293 136L300 143L293 150" fill="none" stroke="#719491" stroke-width="2.1" stroke-linecap="round"/>
 </svg>`;
}
function winRows(){
 const lookup=new Map((project.asic?.pads||[]).map(p=>[p.pad,p]));
 const marked=code=>new Set(issues.filter(i=>(i.originalCode||i.code)===code).flatMap(i=>i.pins));
 const steep=marked('WIRE_ANGLE'),long=marked('WIRE_LENGTH');
 return (geometry?.wires||[]).map((w,i)=>{
  const p=lookup.get(w.pad),r=w.window;
  const base=[p?.x,p?.y,w.x2,w.y2].every(Number.isFinite)?Math.hypot(w.x2-p.x,w.y2-p.y):null;
  return {i,w,p,r,base,steep:steep.has(w.pin),long:long.has(w.pin),ready:Number.isFinite(r?.x),mirror:r?.orient?.startsWith('M')};
 });
}
function winStatus(o,g){
 if(o.openings)return '多窗定义 '+o.openings.length+' 条　线号 '+o.wires.length+' 个　'+(g?'完整投影 '+g.summary.complete+' / '+g.summary.total:'需补充 ASIC 资料');
 if(!o.windows)return '按 PAD 外框中心估算，未启用焊窗';
 if(!g)return '已录入 '+o.windows.length+' 条焊窗定义，需补充 ASIC 资料';
 const count=g.wires.filter(w=>Number.isFinite(w.window?.x)).length;
 return '焊窗可定位 '+count+' / '+g.wires.length+'　完整投影 '+g.summary.complete+' / '+g.summary.total;
}
function renderWindows(el,tabs,src){
 const o=project.oa,list=winRows(),ready=list.filter(e=>e.ready),on=!!o.windows;
 const shifts=ready.map(({r})=>Math.hypot(r.offsetX,r.offsetY));
 const selected=list.find(e=>e.w.pin===selectedPin)||list[0];
 if(selected){selectedPin=selected.w.pin;selectedPort=selected.w.ports[0]}
 const metrics=on?bondMetric('焊窗定位',ready.length+' / '+list.length,'',ready.length===list.length?'good':'unknown')+bondMetric('镜像实例',list.filter(e=>e.mirror).length,'个')+bondMetric('最大偏心',shifts.length?fmt(Math.max(...shifts),2):'—','µm')+bondMetric('完整投影',(geometry?.summary.complete||0)+' / '+list.length):
  '<div class="winEstimate">按 PAD 外框中心估算。启用焊窗后，缺少焊窗的线将暂停计算。</div>';
 el.innerHTML=`<div class="bondLayout oaLayout winLayout">
 <section class="panel bondFront">
  <div class="bar"><h2>${icon('chip',19)}焊窗定位 <span class="tag">顶视 · µm</span></h2>
  <div class="group"><button data-a="winSetup" class="mini">焊窗表</button><button data-a="winWire" class="mini tint" ${selected?'':'disabled'}>查看键合线 ${icon('right',14)}</button></div></div>
  ${src}<div id="winFocus"></div>
 </section>
 <section class="panel bondBack oaBack">
  <div class="bar"><div class="tabs">${tabs}</div><div class="group"><button class="mini" data-a="oaSetup">快照与映射</button><button class="primary mini" data-a="oaPlan">${icon('auto',15)}生成候选</button></div></div>
  <div class="bondMetrics">${metrics}</div>
  <div class="filters"><label class="search">${icon('search')}<input type="search" id="oaQuery" placeholder="搜索端口、PAD、主单元或朝向" aria-label="搜索焊窗" value="${esc(oaQuery)}"></label>
   <select id="oaFilter" aria-label="筛选焊窗">${options([['','全部起点'],['ready','已定位'],['missing','未定位'],['mirror','镜像实例'],['cross','投影交叉'],['angle','偏角超限'],['length','线长超限']],oaFilter)}</select>
  </div>
  <div id="oaGrid"><table><thead><tr>${['端口','脚号','朝向','计划焊窗 µm','线长 µm','偏角'].map(h=>'<th>'+h+'</th>').join('')}</tr></thead><tbody></tbody></table></div>
  <div class="powerBottom" id="oaPages"></div>
 </section></div>`;
 $('#oaQuery').oninput=e=>{oaQuery=e.target.value;oaPage=0;paintWinRows()};
 $('#oaFilter').onchange=e=>{oaFilter=e.target.value;oaPage=0;paintWinRows()};
 paintWinRows(true);paintWinFocus();
}
function paintWinRows(focus=false){
 const list=winRows(),query=oaQuery.trim().toLowerCase();
 const found=list.filter(({r,w,ready,mirror,steep,long})=>{
  if(oaFilter&&!({ready,missing:!ready,mirror,cross:w.crossings>0,angle:steep,length:long})[oaFilter])return false;
  return !query||[...w.ports,w.pin,w.pad,r?.instance,r?.lib,r?.cell,r?.orient,r?.layer,r?.purpose].join(' ').toLowerCase().includes(query);
 });
 const per=64,max=Math.max(1,Math.ceil(found.length/per)),index=found.findIndex(e=>e.w.pin===selectedPin);
 if(focus&&index>=0)oaPage=Math.floor(index/per);
 oaPage=Math.min(max-1,Math.max(0,oaPage));
 $('#oaGrid tbody').innerHTML=found.slice(oaPage*per,(oaPage+1)*per).map(({i,w,r,ready,mirror,steep,long})=>{
  const active=w.pin===selectedPin;
  return `<tr data-a="winRow" data-index="${i}" tabindex="0" aria-selected="${active}" class="${active?'selected':''}">
   ${planCell(w.ports.join(' / '),'id')}${planCell(w.pin,'mono')}${planCell(r?.orient||'—',mirror?'mono winMirror':'mono')}
   ${planCell(ready?winPair(r.x,r.y):project.oa.windows?'待核对':'未启用','mono '+(ready?'':'unknown'))}
   ${planCell(fmt(w.length,2),'mono '+(w.crossings||long?'error':''))}${planCell(w.angle==null?'—':fmt(w.angle,2)+'°',steep?'mono error':'mono')}</tr>`;
 }).join('')||'<tr><td class="empty" colspan="6">没有对应的键合线，请核对筛选条件和 ASIC 资料。</td></tr>';
 $('#oaPages').innerHTML=`<small>${found.length} / ${list.length} 条　${project.oa.windows?'线长按计划焊窗计算':'线长按外框中心估算'}</small><div class="group">${max>1?ib('winPrev','left','上一页','',!oaPage)+(oaPage+1)+' / '+max+ib('winNext','right','下一页','',oaPage+1>=max):''}${project.oa.windows?'<button class="link mini" data-a="oaCSV">下载坐标</button>':''}</div>`;
 const sc=$('#oaGrid'),row=$('#oaGrid tr.selected');
 if(focus||oaQuery)sc.scrollTop=focus&&row?row.offsetTop-sc.clientHeight/2:0;
}
function paintWinFocus(){
 const el=$('#winFocus'),active=winRows().find(e=>e.w.pin===selectedPin);
 if(!active?.ready){
  const text=!project.asic?'需先添加 ASIC 资料与 PAD 绑定。':!project.oa.windows?'当前按外框中心估算。导入主单元焊窗表后，可按实例朝向换算起点。':active?.r?.message||'缺少可计算的 PAD 或焊窗记录。';
  el.innerHTML=`<div class="emptyWin">${icon('chip',32)}<b>${esc(active?.w.pad||'焊窗资料')} · ${project.oa.windows?'待核对':'未启用'}</b><p>${esc(text)}</p><button class="primary mini" data-a="winSetup">核对焊窗表</button></div>`;return;
 }
 const {r,w,p,base}=active;
 const diff=w.length==null||base==null?null:w.length-base;
 const item=(name,value)=>`<div><small>${name}</small><b>${esc(value)}</b></div>`;
 const delta=diff==null?'—':(diff>0?'+':'')+fmt(diff,2);
 el.innerHTML=`<div class="winHead"><b class="ellipsis">${esc(w.ports.join(' / '))} <small> · ${esc(w.pad)}</small></b><small class="ellipsis">${esc(r.cell+'　/　'+r.layer+' · '+r.purpose)}</small></div>
 <div class="winIllustration">${winDiagram(r)}</div>
 <div class="winLegend"><span>＋ 外框中心</span><span>● 焊窗中心</span><span>◩ 主单元左上角</span></div>
 <div class="winValues">
 ${item('计划外框中心',winPair(p.x,p.y))}${item('计划焊窗中心',winPair(r.x,r.y))}${item('OA 焊窗中心',winPair(r.actualX,r.actualY))}
 ${item('外框估算线长',fmt(base,2))}${item('焊窗投影线长',fmt(w.length,2))}${item('线长变化',delta)}
 </div>`;
}
function locateWindow(issue){
 physical=powerMode=false;oaMode=true;resetOAView();oaTab='windows';
 selectedPin=issue.pins[0]||'';selectedPort=issue.ports[0]||'';render(true);
 $('#oaSpace').scrollIntoView({block:'nearest'});
}
const windowActions={
 winSetup:()=>oaSetup('windows'),winWire:()=>{const pin=selectedPin;switchWorkspace(true);selectBond(pin,true)},
 winRow:b=>{
  const w=geometry.wires[+b.dataset.index];selectedPin=w.pin;selectedPort=w.ports[0];
  for(const row of $('#oaGrid tbody').querySelectorAll('tr[data-index]')){
   row.classList.toggle('selected',row===b);row.setAttribute('aria-selected',String(row===b));
  }
  paintWinFocus();
 },
 winPrev:()=>{oaPage--;paintWinRows();$('#oaGrid').scrollTop=0},
 winNext:()=>{oaPage++;paintWinRows();$('#oaGrid').scrollTop=0}
};
