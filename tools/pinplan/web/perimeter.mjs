let ioAuxFocus='';
const ioProofFields={kind:'用途',direction:'方向',voltage:'标称电压',standards:'标准',maxDrive:'驱动上限',driveOptions:'驱动档位'};
const ioProofScopes={pad:'PAD 能力','operating-condition':'工作条件','internal-pin':'内部引脚',configuration:'配置说明',note:'参考'};
const ioRingStatus=k=>({ok:'通过',unknown:'待核',error:'冲突'}[k]||'待核');
function ioRingStrip(v){
 const net=v.connectivity?.summary,g=v.perimeter.summary;
 const aux=v.perimeter.rows.find(t=>t.pad===ioAuxFocus);
 return `<div class="ioBand">
 <div class="ioBandHead"><strong>候选外圈</strong><span>${net?.synthetic?'合成连接证据':net?.source?'导入连接证据':'连接证据待核'}</span></div>
 <div class="ioBandBtns">
 <button data-a="ioRingGo" data-key="ring"><small>间隙填满</small><b>${g.residual==null?'—':v.perimeter.gaps.filter(q=>q.residual===0).length+' / '+v.perimeter.gaps.length}</b></button>
 <button data-a="ioRingGo" data-key="nets"><small>${v.input.domains?'供电网核对':'电源地闭环'}</small><b>${net?(net.verifiedRails??net.closed)+' / '+net.rails:'—'}</b></button>
 <button data-a="ioRingGo" data-key="nets"><small>ESD 路径</small><b>${net?net.verified+' / '+net.paths:'—'}</b></button>
 </div>
 ${aux?`<div class="ioAuxInfo"><b>${esc(aux.pad)} · ${esc(aux.orient)}</b>　${esc(aux.lib+'/'+aux.master)}<br>中心 (${aux.x}, ${aux.y})　外框 ${aux.width} × ${aux.height} µm</div>`:''}
 </div>`;
}
function ioRingDetails(v,host,group){
 const controls=`<div class="ioTools ioEdgeTools">
 <button class="mini" data-a="ioOpenTable" data-kind="kit">编辑角与填充库</button>
 <button class="mini" data-a="ioOpenTable" data-kind="connections">导入连接证据</button>
 <button class="mini" data-a="ioBlankNets" ${v.native.script?'':'disabled'}>导出本版空白模板</button></div>`;
 if(iopTab==='ring'&&v.perimeter){
  const ring=v.perimeter,aux=ring.rows.filter(r=>r.role!=='pad');
  host.innerHTML=controls+`<div class="ioMessage">外框与裸片边缘距离 ${esc(v.input.kit.edge)} µm，边带深度 ${esc(v.input.kit.depth)} µm。填充组合按 1 nm 网格计算，优先减小未填长度，再减少实例数。可点击图中的角或填充单元查看坐标。${esc(ring.issues[0]?.message)}</div>`+
   group('沿边间隙 · µm',['芯片边','起点','终点','间隙长度','填充个数','未填长度'],ring.gaps.map(g=>[sideName[g.side],g.start,g.end,g.length,g.count,g.residual]))+
   group('辅助实例 · µm',['实例','类别','位置','主单元','朝向','中心 X','中心 Y','宽','高'],aux.map(r=>[r.pad,r.role==='corner'?'角单元':'填充单元',r.side,r.lib+'/'+r.master,r.orient,r.x,r.y,r.width,r.height]));
  return true;
 }
 if(iopTab==='nets'&&v.perimeter){
  const c=v.connectivity;
  host.innerHTML=controls+`<div class="ioMessage">${c?.summary.synthetic?'合成连接记录，仅用于演示。':c?.summary.source?'证据来源为 '+esc(c.summary.source)+'。':'尚无可核对的连接证据。'}必须分别提供单元内部贯通、相邻接点和提取连通分量。外框贴合不能证明金属导通。${esc(c?.issues[0]?.message||'')}</div>`+
    (c?group(v.topology?'分区与整圈供电':'连续电源环',['网络','核对','环段通过','预期','接入管脚','成员数','分量 ID'],c.rails.map(r=>[r.net,ioRingStatus(r.status),r.segments,r.expected,r.connected,r.members,r.node||'—']))+
    group('钳位与回流',['信号端口','钳位类型','实例','供电','地','连接核对'],c.paths.map(r=>[r.port,r.clamp,r.instance||'—',r.supply,r.ground,ioRingStatus(r.status)])):'<div class="ioMessage">请先消除外圈几何与原生映射问题。</div>');
  return true;
 }
 if(iopTab==='evidence'&&v.capabilities){
  const c=v.capabilities;
  host.innerHTML=`<div class="ioTools ioEdgeTools"><button class="mini" data-a="ioOpenTable" data-kind="capabilities">编辑能力证据</button><button class="mini" data-a="ioSky">查看 SKY130A 实例</button></div>
   <div class="ioMessage">${esc(c.notes.join(' '))}</div>`+
   group('逐单元核对',['单元','状态','标称电压 V','标准','驱动上限 mA','档位 mA','待核'],c.rows.map(t=>[t.cell,ioRingStatus(t.status),t.voltage,t.standards,t.maxDrive,t.driveOptions.join(' / '),t.missing.map(f=>ioProofFields[f]).join('、')||'—']))+
   group('来源明细',['单元','证据范围','属性','值','来源','定位'],c.rows.flatMap(t=>t.evidence.map(r=>[t.cell,ioProofScopes[r.scope],ioProofFields[r.field]||r.field,r.value,r.source,r.ref])));
  return true;
 }
 return false;
}
function ioSky(){
 const result=auditCapabilities(ppSkyCells,ppSkyEvidence);
 const line=r=>`<tr><td>${esc(r.cell)}</td><td>${r.width} × ${r.depth}</td><td>${esc(r.kind||'—')}</td><td>${esc(r.direction||'—')}</td><td>${esc(r.standards||'—')}</td><td>${esc(r.missing.map(k=>ioProofFields[k]).join('、')||'—')}</td></tr>`;
 show('SKY130A · 真实库核对',`<div class="note">本机 LEF 与固定上游版本的 ${result.rows.length} 个同名单元。只有明确的 PAD 级声明参与选型。通过 ${result.rows.filter(t=>t.usable).length} 个。工作条件、内部引脚和配置说明仅作参考。</div>
 <div class="ioScroll"><table><thead><tr><th>物理单元</th><th>宽 × 深 µm</th><th>用途</th><th>方向</th><th>标准</th><th>待核</th></tr></thead><tbody>${result.rows.map(line).join('')}</tbody></table></div>
 <label class="field">按单元查看证据<select id="ioSkyPick">${options(result.rows.map(t=>t.cell),result.rows[0].cell)}</select></label>
 <div id="ioSkyInfo"></div><div class="ioTools"><button class="mini primary" data-a="ioSkyGpio">GPIO 时序查表 · 19 工况</button><button class="mini" data-a="ioSkyCSV">保存单元表</button><button class="mini" data-a="ioSkyJSON">保存证据 JSON</button></div>
 <div class="note">此处只核对公开资料，不修改当前规划。若在新工程中使用，请导入单元表与证据，并补齐对应工况的缺失资料。</div>`,
 {ioSkyGpio:()=>ioGpioModel(ioSky),ioSkyCSV:()=>download('sky130-cells.csv',asicCSV('cells',ppSkyCells)),ioSkyJSON:()=>download('sky130-evidence.json',JSON.stringify(ppSkyEvidence,null,2)+'\n')},'','','large');
 const renderProof=()=>{
  const row=result.rows.find(t=>t.cell===$('#ioSkyPick').value);
  $('#ioSkyInfo').innerHTML=row.evidence.map(r=>`<div class="ioProof"><b>${esc(ioProofScopes[r.scope])} · ${esc(ioProofFields[r.field]||r.field)}</b><span>${esc(r.value)}</span><small>${esc(r.source)}　${esc(r.ref)}</small></div>`).join('');
 };
 $('#ioSkyPick').onchange=renderProof;renderProof();
}
const ioRingActions={
 ioSky,
 ioAux:b=>{const r=iopResult.perimeter.rows[+b.dataset.aux];ioAuxFocus=r.pad;ioRefresh()},
 ioOpenTable:b=>ioInput(b.dataset.kind),
 ioRingGo:b=>{iopTab=b.dataset.key;ioLayerView=false;ioTraceNet='';iopView='after';iopSearch='';ioRefresh();$('.ioList').scrollIntoView({block:'start'})},
 ioBlankNets:()=>{
  const v=iopResult;
  if(!v.native.script)throw Error('外圈未完成，暂不能生成模板。');
  download('connections-template.json',JSON.stringify(ringEvidenceTemplate(v.after.project,v.native.rows,v.input.domains),null,2)+'\n');
 }
};
function ioGapCompare(data){
 const c=compareRingGaps(data);
 const quantity=parts=>{
  const counts=new Map();
  for(const n of parts)counts.set(n,(counts.get(n)||0)+1);
  return [...counts].sort((a,b)=>b[0]-a[0]).map(([n,count])=>n+' × '+count).join(' + ')||'—';
 };
 show('填充宽度对照 · '+c.name,`<div class="ioTools"><button class="mini" data-a="ioCaravel">Caravel · PAD 与球位</button><button class="mini" data-a="ioTT">Tiny Tapeout 2 · 用户区</button><button class="mini tint" data-a="ioGapCase">Caravel · 填充对照</button></div>
 <div class="note">${data===ppCaravelGaps?'固定原版 chip_io.def 的角和功能实例。三处差异均紧邻 disconnect_vdda。固定 FILLER_SB1、SB2、SB3 的原位置后，保留原设计。':''}${esc(c.limits)}</div>
 <div class="ioKpi"><div><span>有填充 / 总段数</span><b>${c.nonempty} / ${c.intervals}</b></div><div><span>填充总宽 µm</span><b>${c.total.toLocaleString('en-US',{maximumFractionDigits:3})}</b></div><div><span>原件数 → 仅按宽度</span><b>${c.original} → ${c.candidate}</b></div><div><span>锁定 ${c.locked} 处后</span><b>${c.retained} 件</b></div></div>
 <div class="ioScroll"><table><thead><tr><th>芯片边</th><th>起止实例</th><th>长度 µm</th><th>原宽度 × 个数</th><th>只按宽度</th><th>保护实例</th><th>保护后减少</th></tr></thead><tbody>
 ${[...c.rows].sort((a,b)=>b.saved-a.saved||b.width-a.width).map(r=>`<tr class="${r.saved?'selected':''}"><td>${sideName[r.side]}</td><td>${esc(r.from)}<br>${esc(r.to)}</td><td>${r.width}</td><td>${quantity(r.original)}</td><td>${quantity(r.proposed)}</td><td>${esc(r.locks.map(t=>t.instance).join(', ')||'—')}</td><td>${r.protectedSaved}</td></tr>`).join('')}</tbody></table></div>
 <div class="ioTools"><button class="mini" data-a="ioGapInput">保存输入 JSON</button><button class="mini" data-a="ioGapResult">保存对照结果</button><button class="mini" data-a="ioGapLoad">导入同格式 JSON</button><input id="ioGapFile" type="file" hidden></div>
 <p>仅按宽度有 ${c.changed} 段可减少件数。锁定指定实例后有 ${c.retainedChanged} 段可减少件数。所有长度单位为 µm，总件数相同保留原方案。</p>`,{
 ioCaravel:()=>ioCompare(ppCaravel),ioTT:()=>ioCompare(ppTT02),ioGapCase:()=>ioGapCompare(ppCaravelGaps),
 ioGapInput:()=>download('fixed-gaps.json',JSON.stringify(data,null,2)+'\n'),ioGapResult:()=>download('gap-comparison.json',JSON.stringify(c,null,2)+'\n'),ioGapLoad:()=>$('#ioGapFile').click()
 },'','','large');
 $('#ioGapFile').onchange=async e=>{
  try{const f=e.target.files[0];if(!f)return;if(f.size>8*1024*1024)throw Error('间隙文件超过 8 MiB。');const raw=JSON.parse(await f.text());if(modal.open&&$('#ioGapFile')===e.target)ioGapCompare(raw)}catch(err){showError(err)}
 };
}
