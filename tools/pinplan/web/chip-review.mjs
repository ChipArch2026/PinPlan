// Read-only engineering comparison. The view and downloads are kept
// separate from the open project and from editable library declarations.
function ioChipReview(tab='power',gpio=0){
 const data=ppChipLayout,profiles=ppChipProfiles,e=ppChipConditions;
 const a=reviewChipDomains(data,profiles),s=a.summary;
 const number=x=>x.toLocaleString('en-US',{maximumFractionDigits:3});
 const cm=k=>({connected:'同一分量',split:'分成多段',unknown:'待核',short:'跨网短接'}[k]||'待核');
 const table=(cols,rows)=>`<div class="ioScroll"><table><thead><tr>${cols.map(t=>'<th>'+esc(t)+'</th>').join('')}</tr></thead><tbody>${rows.map(r=>'<tr>'+r.map(t=>'<td>'+esc(t)+'</td>').join('')+'</tr>').join('')}</tbody></table></div>`;
 const tabs=[['power','分层供电'],['cuts','隔断截面'],['gpio','GPIO 配置'],['conditions','电气条件']];
 function svg(){
  const [x0,y0,x1,y1]=data.die,S=Math.min(283/(x1-x0),390/(y1-y0)),X=x=>180+(x-(x1+x0)/2)*S,Y=y=>215-(y-(y1+y0)/2)*S;
  const r=data.instances.filter(q=>q.role!=='constant').map(q=>`<rect x="${X(q.x)}" y="${Y(q.y+q.height)}" width="${q.width*S}" height="${q.height*S}" fill="${q.role==='filler'?'#d4e4e6':q.role==='disconnect'?'#bb5436':'#95b3ba'}" stroke="#f8fbfc" stroke-width=".28"><title>${esc(q.name)}</title></rect>`);
  for(const [i,t] of data.isolation.entries()){
   const q=data.instances[t.index],x=X(q.x+q.width/2),y=Y(q.y+q.height/2);
   r.push(`<g data-a="ioChipPane" data-pane="cuts" style="cursor:pointer"><title>${esc(t.name)}</title><circle cx="${x}" cy="${y}" r="8" fill="#ad4427"/><text x="${x}" y="${y+4}" text-anchor="middle" fill="#fff" font-weight="700" font-size="12">${i+1}</text></g>`);
  }
  for(const t of profiles.rows){
   const x=X(t.padX*1000),y=Y(t.padY*1000),selected=tab==='gpio'&&gpio===t.gpio;
   const dx=t.side==='W'?-14:t.side==='E'?14:0,dy=t.side==='N'?-10:3.5;
   r.push(`<g data-a="ioChipPad" data-gpio="${t.gpio}" role="button" tabindex="0" aria-label="GPIO ${t.gpio}" style="cursor:pointer"><title>GPIO ${t.gpio} · ${esc(t.ball)} · ${esc(t.domain)}</title>
   <circle cx="${x}" cy="${y}" r="${selected?7:4.7}" stroke="${selected?'#243844':'#fff'}" stroke-width="${selected?2:1}" fill="${selected?'#ffcd5c':t.domain==='area1'?'#007969':'#5f5eae'}"/>
   <text x="${x+dx}" y="${y+dy}" text-anchor="middle" fill="#324c56" font-size="10" font-weight="600">${t.gpio}</text></g>`);
  }
  const lines=tab==='gpio'?['GPIO '+gpio,profiles.rows.find(q=>q.gpio===gpio).ball,'已选实际焊盘']:['Caravel','3.588 × 5.188 mm','点击 GPIO 查看配置'];
  return `<svg viewBox="0 0 360 430" role="group" aria-label="Caravel 实际实例和焊盘位置"><rect x="${X(x0)}" y="${Y(y1)}" width="${S*(x1-x0)}" height="${S*(y1-y0)}" fill="#f3f8f8" stroke="#afc7cb"/>${r.join('')}
   ${lines.map((q,i)=>`<text x="180" y="${194+24*i}" text-anchor="middle" font-weight="${i?500:700}" font-size="${i?13:19}" fill="#284c55">${esc(q)}</text>`).join('')}</svg>`;
 }
 function body(){
  if(tab==='cuts')return `<h3>三处电源隔断的金属截面</h3><p>${s.separated} / ${s.cuts} 对端子在 PAD 子模块提取结果中分属不同分量。逐层投影间隙由两侧金属范围重算。</p>`+
   table(['标号','边','网络变化','M4 µm','M5 µm'],a.cuts.map(q=>[data.isolation.findIndex(b=>b.index===q.index)+1,q.side,q.from+' → '+q.to,...[71,72].map(layer=>number(q.gaps.find(g=>g.layer===layer).gap/1000))]))+
   '<p>北侧 M5 两处间隙均小于 M4 的 5 µm。表中是指定截面的实测投影距离，不能外推最小工艺间距或放电性能。</p>';
  if(tab==='gpio'){
   const q=a.devices.find(t=>t.gpio===gpio),t=profiles.rows.find(o=>o.gpio===gpio);
   return `<label class="field">按管脚与球位查看<select id="chipGPIO">${options(a.devices.map(d=>[String(d.gpio),'GPIO '+d.gpio+'　·　'+d.ball+'　·　'+d.domain]),String(gpio))}</select></label>
   <h3>${esc(q.instance)}</h3><p>${esc(t.cell)} · ${esc(t.side)} 侧 · 焊盘中心 (${number(t.padX)}, ${number(t.padY)}) µm</p>
   <div class="ioSiteStat"><div><span>RTL 复位</span><b>${esc(q.profile)}</b></div><div><span>门级模板</span><b>${esc(q.gate)}</b></div><div><span>GDS 模板</span><b>${esc(q.gds)}</b></div></div>
   <div class="note">差异位 ${q.changedBits.join('、')||'无'}（从 0 开始）。${esc(t.conditions[1])}</div>
   <p>供电端子 ${q.confirmed} / ${q.contacts.length} 对齐。另有 ${esc(q.unprobed.join('、'))} 未纳入主网提取，可在「供电通路复核」查看独立环内的 Q 轨。</p>`+
   table(['端子','声明','版图分量归属','核对'],q.contacts.map(r=>[r.terminal,r.declared,r.extracted,r.match?'相符':'待核']))+
   `<p>全片 ${s.placed} 个用户 GPIO 的放置相符，复位意图与通用模板有 ${s.changedBits} / ${s.bits} 位不同。实际编程版本待核。</p>`;
  }
  if(tab==='conditions')return `<h3>同版 IO 单元与工况</h3><p>${esc(e.cell)}<br>对应 ${esc(e.baseCell)}</p>
   <div class="ioSiteStat"><div><span>Liberty 文件</span><b>${e.liberty.files}</b></div><div><span>独立工况</span><b>${e.liberty.uniqueCorners}</b></div><div><span>自动选用</span><b>0</b></div></div>
   <p>${e.liberty.insideBothPublishedRailRanges.length} 份文件同时位于两路资料所列电压范围。${esc(e.liberty.note)}</p>`+
   table(['电源','下限 V','典型 V','上限 V'],['VCCD','VDDIO'].map(n=>{const t=e.supplyDocument[n];return [n,t.min,t.typ,t.max]}))+
   `<p>按典型 3.3 V 计算，CMOS 接收门限为 ${e.receiver.typicalLow_V} V 和 ${e.receiver.typicalHigh_V} V。该模式与门限不能当作完整接口标准。</p>`+
   table(['方向','条件值 mA','限制'],e.directionalDrive.map(t=>[t.direction==='source'?'拉电流':'灌电流',t.mA,t.condition]))+
   '<p>方向和工况的限制仍需结合负载核对。没有把条件电流写入可选驱动档位。</p>';
  return `<h3>从 PAD 子模块到整片</h3>
   <div class="ioSiteStat"><div><span>子模块单一分量</span><b>${s.localConnected} / ${s.rails}</b></div><div><span>整片单一分量</span><b>${s.topConnected} / ${s.rails}</b></div><div><span>内核探点相符</span><b>${s.coreMatched} / ${s.core}</b></div></div>
   <p>子模块按 LI1 至 M5 核对 ${number(s.covered)} 个端子。整片限定 M3 至 M5，复核 ${number(s.topTested)} 个边环端子。各层级的分量编号彼此独立。</p>`+
   table(['网络','子模块端子','子模块','整片','内核探点'],[...a.networks].sort((a,b)=>b.localNodes.length-a.localNodes.length).map(q=>[q.net,q.observed,cm(q.local),cm(q.top),q.core?q.coreMatched+' / '+q.core:'—']))+
   `<p>${s.unmatchedPorts} 个旧 DEF 端口中心没有命中子模块金属。整片改用实际标签取点。内核仍有 ${s.core-s.coreMatched} 个探点未由本次层范围确认。点「供电通路复核」查看补充的 M1 路径。</p>`;
 }
 const pane=b=>ioChipReview(b.dataset.pane,gpio);
 show('Caravel · 真实芯片核对',`<div class="ioTools ioChipTabs">${tabs.map(([k,t])=>`<button class="mini ${tab===k?'tint':''}" data-a="ioChipPane" data-pane="${k}" aria-pressed="${tab===k}">${t}</button>`).join('')}<button class="mini tint" data-a="ioSupplyOpen">供电通路复核</button><button class="mini" data-a="ioProgrammed">已编程实例 · MPW7</button></div>
 <div class="ioChipWrap"><div class="ioChipMap">${svg()}<div class="ioLegend"><span><i style="background:#007969"></i>区域 1</span><span><i style="background:#5f5eae"></i>区域 2</span><span><i style="background:#ad4427"></i>隔断</span></div></div>
 <div class="ioChipInfo">${body()}</div></div>
 <div class="note">${esc(a.revision.slice(0,12))} · 固定提交的只读复算。配置宏采用未编程模板，不推断出厂状态。未核验完整器件连接、噪声或 ESD 签核。</div>
 <div class="ioTools"><button class="mini" data-a="ioChipReport">保存复核结果</button><button class="mini" data-a="ioChipLayout">保存提取数据</button><button class="mini" data-a="ioChipProfiles">保存 GPIO 资料</button><button class="mini" data-a="ioChipConditions">保存电气工况</button><button class="mini" data-a="ioCaravel">管脚分配对照</button></div>`,{
  ioSupplyOpen:()=>ioSupplyReview(),ioProgrammed:()=>ioProgrammed(),ioChipPane:pane,ioChipPad:b=>ioChipReview('gpio',Number(b.dataset.gpio)),ioCaravel:()=>ioCompare(ppCaravel),
  ioChipReport:()=>download('chip-review.json',JSON.stringify(a,null,2)+'\n'),
  ioChipLayout:()=>download('caravel-domains.json',JSON.stringify(data,null,2)+'\n'),
  ioChipProfiles:()=>download('caravel-instances.json',JSON.stringify(profiles,null,2)+'\n'),
  ioChipConditions:()=>download('caravel-conditions.json',JSON.stringify(e,null,2)+'\n')
 },'','','large');
 if(tab==='gpio')$('#chipGPIO').onchange=e=>ioChipReview('gpio',+e.target.value);
}
