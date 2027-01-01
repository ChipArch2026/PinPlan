function ioEndpointReview(mode='minimal',gpio=22,holds=[]){
 const data=ppEndpointData,a=compareProgrammedSites(data,ppProgrammed,holds),p=a.plans[mode],s=a.summary;
 const number=x=>x.toLocaleString('en-US',{maximumFractionDigits:3});
 const signed=x=>(x>0?'+':'')+number(Math.round(x*1000)/1000);
 const ref=a.entries.findIndex(q=>q.gpio===gpio),active=a.entries[ref],row=p.rows[ref];
 const chosen=Number(row.candidate.slice(4)),at=data.rows.find(q=>q.gpio===gpio);
 const modes={guarded:'逐口不变长',minimal:'总距离优先 · 少改绑',sum:'总距离优先 · 降峰值',peak:'峰值优先'};
 const manual=holds.includes(gpio),canHold=q=>q.reasons.every(x=>['手动保留','无同组可交换端'].includes(x));
 const retain=()=>ioEndpointReview(mode,gpio,manual?holds.filter(i=>i!==gpio):[...holds,gpio]);
 function svg(){
  const {wrapper:b,controller:c}=data.blocks,k=286/b.width,X=x=>48+(x-b.x)*k,Y=y=>34+(b.y+b.height-y)*k;
  const point=q=>X(q.x)+','+Y(q.y);
  const target=data.rows.find(q=>q.gpio===chosen).wrapper;
  const line=(q,f)=>`<path d="${q.segments.map(([,x,y,u,v])=>'M'+X(x)+' '+Y(y)+'L'+X(u)+' '+Y(v)).join('')}" stroke="${f?'#007969':'#c6d9df'}" stroke-width="${f?2.4:0.95}" stroke-linecap="round" fill="none"/>`;
  return `<svg viewBox="0 0 382 420" role="img" aria-label="用户模块原布线和备选端点">
   <rect x="48" y="34" width="286" height="${k*b.height}" fill="#f3f8fa" stroke="#90a6b0" stroke-width="1.5"/>
   ${data.rows.map(r=>line(r,false)).join('')}
   <rect x="${X(c.x)}" y="${Y(c.y+c.height)}" width="${k*c.width}" height="${k*c.height}" rx="1" fill="#144c5a"/>
   ${line(at,true)}
   ${row.changed?`<polyline points="${point(at.controller)} ${X(target.x)},${Y(at.controller.y)} ${point(target)}" fill="none" stroke="#ad4427" stroke-width="2.1" stroke-dasharray="6 4"/>`:''}
   <circle cx="${X(at.controller.x)}" cy="${Y(at.controller.y)}" r="3.5" fill="#fff" stroke="#007969" stroke-width="2"/>
   <g font-family="Segoe UI,Microsoft YaHei,sans-serif" font-size="12" font-weight="600" text-anchor="middle">
   ${data.rows.map(q=>{
    const f=q.gpio===gpio,to=q.gpio===chosen,color=f?'#007969':to?'#ad4427':q.match?'#4c6877':'#9a570d';
    const x=X(q.wrapper.x),y=Y(q.wrapper.y),top=y<40;
    return `<g data-a="ioTraceGPIO" data-gpio="${q.gpio}" style="cursor:pointer"><title>GPIO${q.gpio} · ${esc(q.userPort)}</title><circle cx="${x}" cy="${y}" r="${f||to?5:3.2}" fill="${color}" stroke="#fff" stroke-width="1.1"/><circle cx="${x}" cy="${y}" r="10" fill="transparent"/><text x="${x+(top?0:x<100?-18:18)}" y="${y+(top?-12:4)}" fill="${color}">${q.gpio}</text></g>`;
   }).join('')}
   <text x="191" y="402" fill="#365263">用户区 ${number(b.width/1000)} × ${number(b.height/1000)} µm</text></g></svg>`;
 }
 const list=()=>p.rows.map((v,i)=>{
  const t=a.entries[i],delta=v.distance-v.originalDistance;
  return `<tr class="${t.gpio===gpio?'ioTraceSelected':''}"><td><button class="mini" data-a="ioTraceGPIO" data-gpio="${t.gpio}">${v.original}</button></td><td>${esc(t.port)}</td><td>${number(t.routed)}</td><td>${number(v.originalDistance)}</td><td>${v.candidate}</td><td>${number(v.distance)}</td><td class="${delta>0?'ioBondCost':''}">${signed(delta)}</td><td>${esc(t.reasons.join('、')||'同组可比')}</td></tr>`;
 }).join('');
 const mapping=p.rows.filter(q=>q.changed).map(t=>t.original.slice(4)+' → '+t.candidate.slice(4));
 show('MPW7 · 用户模块端点对照',`<div class="ioTools ioChipTabs"><button class="mini" data-a="ioProgramBack">复位码</button><button class="mini tint" data-a="ioAccessStudy">22 与 24 号实际改线</button>
 <button class="mini" data-a="ioTraceRaw">保存端点和走线</button><button class="mini" data-a="ioTraceSave">保存四案对照</button><button class="mini" data-a="ioTraceClear" ${!holds.length?'disabled':''}>清除手动保留 (${holds.length})</button></div>
 <div class="ioTools ioChipTabs">${Object.entries(modes).map(([m,t])=>`<button class="mini ${m===mode?'tint':''}" data-a="ioTraceMode" data-mode="${m}" aria-pressed="${m===mode}">${t}</button>`).join('')}</div>
 <div class="ioChipWrap ioTraceWrap"><div class="ioChipMap">${svg()}
 <div class="ioLegend"><span><i style="background:#007969"></i>原 DEF 中心线</span><span><i style="background:#ad4427"></i>候选距离示意</span></div></div>
 <div class="ioChipInfo"><div class="ioSiteStat"><div>端点估算总长 µm <b>${number(p.candidate)}</b></div><div>最长端点距离 µm <b>${number(p.peakAfter)}</b></div><div>改绑 / 变长 <b>${p.changed} / ${p.larger}</b></div><div>原 DEF 总长 µm <b>${number(s.routeLength)}</b></div></div>
 <p id="ioTraceSummary">相对初排 ${number(p.original)} µm，变化 ${signed(p.candidate-p.original)} µm。单口最大增量为  ${number(p.maxIncrease)} µm。${mapping.length?'涉及 GPIO '+mapping.join('、')+'。':'当前条件保留原分配。'}</p>
 <div class="ioTraceBar"><label class="field">按管脚查看<select id="ioTraceSelect">${a.entries.map(q=>`<option value="${q.gpio}" ${q.gpio===gpio?'selected':''}>GPIO${q.gpio} · ${esc(q.port)}</option>`).join('')}</select></label>
 <button class="mini" data-a="ioTraceHold" ${canHold(active)?'':'disabled'}>${manual?'解除保留':'保留此脚'}</button></div>
 <div class="ioFocusBit" id="ioTraceDetail"><b>${row.original} → ${row.candidate} · ${esc(active.port)}</b>
 <p>原 DEF ${number(active.routed)} µm，${active.segments} 段、${active.vias} 个过孔。<br>端点估算 ${number(row.originalDistance)} → ${number(row.distance)} µm，变化 ${signed(row.distance-row.originalDistance)} µm。</p>
 <p>${esc(active.group)}<br>${esc(active.reasons.join('、')||'仅在同一组内对照')}。</p></div>
 <p>${s.rows} 条用户数据网。用户区、用户边界到控制单元、控制单元到 PAD 分别核对 ${s.connected}、${s.userConnected}、${s.padConnected} 条。版图覆盖 ${s.coveredSegments}/${s.segments} 段及 ${s.coveredVias}/${s.viaCount} 个过孔。未计入控制单元内部路径。</p>
 </div></div>
 <div class="note">只读对照。原 DEF 线长按实际接入位置计算。橙色虚线表示中心点估算，不能当作实布长度或下界。GPIO29 复位差异保持锁定。位序变更影响外部接口，须复核封装和固件。工具保留原工程。</div>
 <div class="ioScroll ioTraceRows"><table><thead><tr><th>原管脚</th><th>控制器端</th><th>原实布 µm</th><th>原估算 µm</th><th>候选</th><th>新估算 µm</th><th>变化 µm</th><th>约束</th></tr></thead><tbody>${list()}</tbody></table></div>`,{
  ioTraceMode:b=>ioEndpointReview(b.dataset.mode,gpio,holds),ioTraceGPIO:b=>ioEndpointReview(mode,Number(b.dataset.gpio),holds),
  ioTraceHold:()=>{if(canHold(active))retain()},ioTraceClear:()=>ioEndpointReview(mode,gpio,[]),
  ioAccessStudy:()=>ioAccessStudy(()=>ioEndpointReview(mode,gpio,holds)),ioProgramBack:()=>ioProgrammed(gpio),ioTraceRaw:()=>download('mpw7-sites.json',JSON.stringify(data,null,2)+'\n'),
  ioTraceSave:()=>download('endpoint-comparison.json',JSON.stringify(a,null,2)+'\n')
 },'','','large');
 $('#ioTraceSelect').onchange=e=>ioEndpointReview(mode,Number(e.target.value),holds);
}
