function ioTrackGrid(search,back){
 const {summary:s,grid,cells,tracks}=search;
 const labels={eligible:'保留',overlap:'与既有图形重叠',rejectedMetal:'金属间距不足',rejectedVia:'切孔间距退步',rejectedCross:'邻层切孔间距不足'};
 const colors={eligible:'#137c6a',overlap:'#d8e2e8',rejectedMetal:'#cd823c',rejectedVia:'#8c68b8',rejectedCross:'#b94253'};
 const fix=n=>(n/1000).toFixed(3);
 const select=(title,idx)=>`<label class="field">${title}<select id="ioTrackY${idx}">${grid.map((t,i)=>`<option value="${i}" ${tracks[idx]===t?'selected':''}>${fix(t)} µm</option>`).join('')}</select></label>`;
 const detail=(i,j)=>{
  const t=cells[23*i+j],c=t.clearance;
  $('#ioTrackY0').value=i;$('#ioTrackY1').value=j;
  const marker=$('#ioTrackMarker');marker.setAttribute('x',48+i*14);marker.setAttribute('y',8+(22-j)*14);
  $('#ioGridOutcome').innerHTML=`<b>${labels[t.status]}</b><p>22 号轨道 ${fix(grid[i])} µm<br>24 号轨道 ${fix(grid[j])} µm</p>
  <p>M1 间距　${c.M1} nm<br>M2 间距　${c.M2} nm<br>VIA1 间距　${c.V1} nm<br>邻层切孔　${t.adjacent} nm</p>`;
 };
 show('MPW7 · 轨道筛选明细',`<div class="ioTools ioChipTabs"><button class="mini" data-a="ioBackWires">返回局部对照</button><button class="mini tint" data-a="ioBestGrid">定位加严优选</button></div>
 <div class="ioGridPanel"><div><svg viewBox="0 0 386 376" role="img" aria-label="横向为 22 号轨道，纵向为 24 号轨道">
 ${cells.map((t,k)=>{
  const i=Math.floor(k/23),j=k%23;
  return `<rect x="${49+i*14}" y="${9+(22-j)*14}" width="12" height="12" rx="1.5" fill="${colors[t.status]}" data-a="ioGridAt" data-k="${k}"><title>${fix(grid[i])} / ${fix(grid[j])} · ${labels[t.status]}</title></rect>`;
 }).join('')}
 <rect id="ioTrackMarker" width="14" height="14" fill="none" stroke="#132936" stroke-width="2.3" pointer-events="none"/>
 <g font-size="10" font-family="Segoe UI,Microsoft YaHei,sans-serif" fill="#334e60">${[0,5,11,17,22].map(i=>`<text x="${55+i*14}" y="345" text-anchor="middle">${fix(grid[i])}</text><text x="42" y="${19+(22-i)*14}" text-anchor="end">${fix(grid[i])}</text>`).join('')}
 <text x="208" y="366" text-anchor="middle" font-size="12">22 号轨道 X 轴 · 24 号轨道 Y 轴 · µm</text></g></svg></div>
 <div><h3>${s.eligible} / ${s.total} 组保留</h3>
 <p>${s.strict150} 组满足加严的基本门槛。其中 ${s.strict150-s.eligible} 组未能保持原有间距。可点击方格或选择两条轨道核对。</p>
 <div class="ioTraceBar">${select('GPIO22',0)+select('GPIO24',1)}</div><div class="ioFocusBit" id="ioGridOutcome" aria-live="polite"></div>
 <div class="ioGridLegend">${Object.keys(labels).filter(t=>s[t]).map(t=>`<span><i style="background:${colors[t]}"></i>${labels[t]} · ${s[t]}</span>`).join('')}</div>
 </div></div>
 <div class="note">只枚举本窗口内的 340 nm 轨道。检查区域向外扩展 3.2 µm。保留条件为 M1 至少 150 nm、M2 至少 260 nm、VIA1 至少 2,610 nm、相邻层切孔至少 150 nm。显示的距离只覆盖所列局部图形。未改动的相邻线仍有小于 150 nm 的间距。扩展搜索仅对优选方案执行布线副本复开验证。</div>`,{
  ioGridAt:b=>{const k=+b.dataset.k;detail(Math.floor(k/23),k%23)},
  ioBackWires:back,ioBestGrid:()=>detail(grid.indexOf(tracks[0]),grid.indexOf(tracks[1]))
 },'','','large');
 $('#ioTrackY0').onchange=$('#ioTrackY1').onchange=()=>detail(+$('#ioTrackY0').value,+$('#ioTrackY1').value);
 detail(grid.indexOf(tracks[0]),grid.indexOf(tracks[1]));
}

let ppAccessCache;
function ioAccessStudy(back,id='swap-1',focus=2,strict=false,mask='all'){
 const data=ppRouteData,a=ppAccessCache??=reviewAccessRoutes(data,ppEndpointData,ppProgrammed,ppRouteSearch);
 const index=a.results.findIndex(t=>t.id===id),v=a.results[index];
 const t0=a.results[0],x0=[17250,135010,189750,273470][focus],y0=192000;
 const f=n=>Number((n/1000).toFixed(3)).toLocaleString('en-US',{maximumFractionDigits:3});
 const signed=n=>(n>0?'+':'')+f(n);
 const status=t=>strict?t.strict150:t.passes;
 const title=i=>i===5?'加严优选':i?'换位 '+i:'原布线';
 const sections=['24 号干线','输入位 1','22 号干线','输入位 3'];
 const plot=(item,label)=>{
  const raw=[...data.variants,...ppRouteSearch.variants].find(t=>t.id===item.id),colors=['#007765','#6456b8'];
  const X=x=>232+(x-x0)/25,Y=y=>164-(y-y0)/25;
  const rect=(q,color)=>{
   const [x,y,u,w]=q.box;
   if(x>x0+5800||u<x0-5800||y>y0+4000||w<y0-4000||mask!=='all'&&q.layer!==mask&&q.layer!=='V1')return '';
   const via=q.layer==='V1';
   return `<rect x="${X(x)}" y="${Y(w)}" width="${(u-x)/25}" height="${(w-y)/25}" fill="${via&&color?'#fff':color||'#94a7b3'}" fill-opacity="${via?1:q.layer==='M2'?.67:.93}" ${via?'stroke="'+(color||'#5e7481')+'" stroke-width="1"':''}><title>${q.layer} · ${u-x} × ${w-y} nm</title></rect>`;
  };
  return `<section class="ioTrackCard"><h3>${label}<span>${f(item.length)} µm</span></h3>
   <svg viewBox="0 0 464 328" role="img" aria-label="${label}，局部 M1、M2 与切孔">
   <rect width="464" height="328" fill="#f3f7fa"/>
   ${Array.from({length:11},(_,i)=>`<path d="M${X(x0+(i-5)*1000)} 4v320" stroke="#dfe8ee"/>`).join('')}
   ${Array.from({length:9},(_,i)=>`<path d="M0 ${Y(y0+(i-4)*1000)}h464" stroke="#dfe8ee"/>`).join('')}
   ${data.obstacles.map(t=>rect(t)).join('')}
   ${['M1','M2','V1'].map(k=>raw.nets.map(q=>q.local.filter(t=>t.layer===k).map(t=>rect(t,colors[q.gpio===22?0:1])).join('')).join('')).join('')}
   <rect x="6" y="290" width="102" height="30" fill="#fff" rx="4" opacity=".95"/>
   <path d="M16 301v8m0-4h40m0-4v8" fill="none" stroke="#183848" stroke-width="2"/>
   <text font-family="Segoe UI,Microsoft YaHei,sans-serif" font-size="14" x="65" y="310" fill="#183848">1 µm</text></svg>
   <p>M1 水平轨道 Y　${item.tracks.map(f).join(' / ')} µm</p></section>`;
 };
 const bar=(act,options,value)=>options.map(([k,label])=>`<button class="mini ${k===value?'tint':''}" data-a="${act}" data-key="${k}" aria-pressed="${k===value}">${label}</button>`).join('');
 show('MPW7 · 22 与 24 号接入布线',`<div class="ioTools ioChipTabs"><button class="mini" data-a="ioReturnSite">返回端点对照</button>
 <button class="mini tint" data-a="ioOpenLengths">逐项线长变化</button><button class="mini tint" data-a="ioOpenGrid">529 组筛选明细</button><button class="mini" data-a="ioRoutesRaw">保存局部几何</button><button class="mini" data-a="ioSearchRaw">保存扩展输入</button><button class="mini" data-a="ioRoutesAudit">保存复算报告</button></div>
 <div class="ioTools ioChipTabs">${bar('ioTrackChoice',a.results.slice(1).map((t,i)=>[t.id,title(i+1)+(t.id===a.selected?' · 改动最小':'')]),id)}
 ${bar('ioTrackRule',[[140,'140 nm'],[150,'150 nm']],strict?150:140)}</div>
 <div class="ioSiteStat"><div>两网实布变化 µm<b>${signed(v.change)}</b></div><div>30 网中心线 µm<b>${f(v.allLength)}</b></div><div>移动过孔 / 总数<b>${v.movedVias} / ${v.viaCount}</b></div><div>M1 / M2 间距 nm<b>${v.clearance.M1} / ${v.clearance.M2}</b></div></div>
 <div id="ioTrackLimit" class="${status(v)?'note':'ioShiftNotice'}">${status(v)?strict?'两条目标线通过加严条件。未改动的相邻线仍有小于 150 nm 的间距。':'原布线和本案满足局部研究门槛。':'原布线与原轨道上的四种换位均未通过，请查看加严优选。'} M1 最小间距 ${v.clearance.M1} nm，金属门槛 ${strict?150:140} nm。切孔间距 ${v.clearance.V1} nm，门槛 170 nm。仅检查两条目标线，未做工艺签核。</div>
 <div class="ioTools ioTrackTabs">${bar('ioTrackFocus',sections.map((s,i)=>[i,s]),focus)}${bar('ioTrackLayer',[['all','叠层'],['M1','M1'],['M2','M2']],mask)}</div>
 <div class="ioTrackPair">${plot(t0,'原布线')+plot(v,title(index))}</div>
 <div class="ioLegend"><span><i style="background:#007765"></i>GPIO22</span><span><i style="background:#6456b8"></i>GPIO24</span><span><i style="background:#94a7b3"></i>邻近金属与切孔</span><span>窗口中心 X = ${f(x0)} µm</span></div>
 <div class="ioScroll ioTrackTable"><table><thead><tr><th>固定边界</th><th>原接口</th><th>新接口</th><th>原实布 µm</th><th>新实布 µm</th><th>长度变化 µm</th></tr></thead><tbody>
 ${v.nets.map((q,j)=>`<tr><td>GPIO${q.gpio}</td><td>${esc(t0.nets[j].userPort)}</td><td>${esc(q.userPort)}</td><td>${f(t0.nets[j].length)}</td><td>${f(q.length)}</td><td class="${q.change>0?'ioBondCost':''}">${signed(q.change)}</td></tr>`).join('')}</tbody></table></div>
 <p>相对原布线，新增 ${v.addedMetalArea/1e6} µm²、移除 ${v.removedMetalArea/1e6} µm² 金属。沿用相同的窗口坐标和比例，方格间距为 1 µm。白色方块标出切孔。</p>
 <div class="note">固定归档的独立试验，未套用临时保留列表。只更换控制器侧的两处接入，外部位序改变。独立布线副本复开后，30 网分别连通。仅含用户区走线和端口金属。未写回原工程，未做全芯片 LVS、工艺 DRC 或时序验证。</div>`,{
  ioReturnSite:back,ioTrackChoice:b=>ioAccessStudy(back,b.dataset.key,focus,b.dataset.key==='strict-1'||strict,mask),
  ioOpenLengths:()=>ioLengthReview(id,'gpio','changed',next=>ioAccessStudy(back,next==='original'?id:next,focus,next==='strict-1'||strict,mask)),
  ioOpenGrid:()=>ioTrackGrid(a.search,()=>ioAccessStudy(back,id,focus,strict,mask)),
  ioSearchRaw:()=>download('mpw7-expanded.json',JSON.stringify(ppRouteSearch,null,2)+'\n'),
  ioTrackRule:b=>ioAccessStudy(back,id,focus,b.dataset.key==='150',mask),
  ioTrackFocus:b=>ioAccessStudy(back,id,Number(b.dataset.key),strict,mask),
  ioTrackLayer:b=>ioAccessStudy(back,id,focus,strict,b.dataset.key),
  ioRoutesRaw:()=>download('mpw7-routes.json',JSON.stringify(data,null,2)+'\n'),
  ioRoutesAudit:()=>download('access-audit.json',JSON.stringify(a,null,2)+'\n')
 },'','','large');
}

function ioLengthReview(id='strict-1',key='gpio',view='changed',back=null){
 const audit=ppAccessCache??=reviewAccessRoutes(ppRouteData,ppEndpointData,ppProgrammed,ppRouteSearch);
 const data=audit.lengths,initial=data.alternatives[0],entry=data.alternatives.find(t=>t.id===id);
 const byPin=key==='gpio',rows=accessLengthRows(data,id,key),s=entry[key],v=audit.results.find(t=>t.id===id);
 const changed=t=>t.gpio!==t.toGPIO||t.port!==t.toPort;
 const visible=rows.filter(t=>view==='all'||(view==='locked'?t.locked:changed(t)));
 const num=n=>(n/1000).toLocaleString('en-US',{minimumFractionDigits:3,maximumFractionDigits:3});
 const signed=n=>(n>0?'+':'')+num(n);
 const color=n=>n>0?'#ab422b':n<0?'#00695d':'#486775';
 const title=(i)=>i===0?'保留原分配':i===5?'加严优选':'换位 '+i;
 const jump=()=>ioAccessStudy(()=>ioEndpointReview(),id==='original'?'strict-1':id,2,id==='strict-1'||id==='original');
 const selection=(list,action,current)=>list.map(([k,label])=>`<button class="mini${current===k?' tint':''}" data-a="${action}" data-key="${k}" aria-pressed="${current===k}">${label}</button>`).join('');
 const cols=['原 GPIO','原信号','新 GPIO','新信号','原线长','新线长','线长变化','中心估算变化','原过孔','新过孔'];
 const values=t=>[t.gpio,t.port,t.toGPIO,t.toPort,num(t.before),num(t.after),signed(t.delta),signed(t.estimatedDelta),t.viasBefore,t.viasAfter];
 const renderRow=t=>`<tr>${values(t).map((text,j)=>`<td${j===6||j===7?' style="font-weight:700;color:'+color(j===6?t.delta:t.estimatedDelta)+'"':''}>${esc(text)}</td>`).join('')}</tr>`;
 const detail=rows.filter(changed).map(t=>{
  const label=byPin?'GPIO'+t.gpio:t.port;
  const from=byPin?t.port:'GPIO'+t.gpio,to=byPin?t.toPort:'GPIO'+t.toGPIO;
  return `<article class="ioLengthPair"><strong>${esc(label)}</strong><span>${esc(from)} → ${esc(to)}</span>
  <b style="color:${color(t.delta)}">${signed(t.delta)} µm</b><small>中心估算 ${signed(t.estimatedDelta)} µm</small></article>`;
 }).join('');
 const status=id==='original'?'外部位序保持不变。若要求每个信号的中心估算都不增长，保留原分配。':
  '换位会改变输入位的外部含义。'+(byPin?'按固定管脚看，GPIO22 的线变长。':'按同一信号看，inputs[3] 换到 GPIO22 后变长。')+'需另核封装、固件、时序与电气条件。';
 show('MPW7 · 换位前后线长',`<div class="ioTools ioChipTabs"><button class="mini" data-a="ioLengthBack">返回局部对照</button>
 ${selection(data.alternatives.map((t,i)=>[t.id,title(i)]),'ioLengthSelect',id)}
 <button class="mini" data-a="ioLengthCSV">导出全部 30 项</button></div>
 <div class="ioSiteStat"><div><span>30 网中心线变化</span><b>${signed(entry.change)} µm</b></div>
 <div><span>端点中心估算变化</span><b>${signed(entry.estimatedChange)} µm</b></div>
 <div><span>变长 / 缩短 / 不变</span><b>${s.longer} / ${s.shorter} / ${s.equal}</b></div></div>
 <p>中心线总长 ${num(initial.length)} → ${num(entry.length)} µm，移动 ${v.movedVias} 个过孔。目标线最小间距 M1 为 ${v.clearance.M1} nm，M2 为 ${v.clearance.M2} nm。</p>
 <div class="ioTools ioChipTabs">${selection([['gpio','按同一管脚'],['port','按同一信号']],'ioLengthKey',key)}</div>
 ${detail?'<div class="ioLengthCards">'+detail+'</div>':''}
 <div class="note">${status} 固定归档试验，未套用临时保留列表。原布线按 DEF 核对，候选取自独立改线副本，仅计用户区中心线，不含过孔高度。</div>
 <div class="ioTools ioChipTabs">${selection([['changed','仅换位'],['all','全部 30 项'],['locked','锁定 4 项']],'ioLengthView',view)}<span>距离单位 µm</span></div>
 <div class="ioScroll"><table id="lengthList"><thead><tr>${cols.map(c=>'<th>'+c+'</th>').join('')}</tr></thead><tbody>${visible.map(renderRow).join('')||'<tr><td colspan="10">原方案没有换位项。</td></tr>'}</tbody></table></div>
 <p>管脚索引固定 GPIO 编号，信号索引固定逻辑位名。两种统计的总变化相同。GPIO10、11、37 为独立功能，GPIO29 复位位值有差异，四者均锁定。未写回原工程。</p>`,{
  ioLengthBack:()=>back?back(id):jump(),
  ioLengthSelect:b=>ioLengthReview(b.dataset.key,key,view,back),
  ioLengthKey:b=>ioLengthReview(id,b.dataset.key,view,back),
  ioLengthView:b=>ioLengthReview(id,key,b.dataset.key,back),
  ioLengthCSV:()=>{
   const fields=Object.keys(rows[0]);
   const list=[['revision','variant','index','units',...fields]];
   for(const r of rows)list.push([audit.revision,id,key,'nm',...fields.map(k=>r[k])]);
   const quote=x=>'"'+String(x).replaceAll('"','""')+'"';
   download('mpw7-'+id+'-'+key+'.csv',list.map(r=>r.map(quote).join(',')).join('\r\n')+'\r\n');
  }
 },'','','large');
}
