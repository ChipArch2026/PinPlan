// Read-only review. All data here are fixed public examples with independent
// lot, carrier and board revisions. No commit() or planner state is used.
async function ioPackageReview(pin=60,back=null,page='map',params){
 const {btn,strip,table,row,state,facts}=ppElectricalUi;
 const title='Caravel · 封装与板级对照';
 show(title,'<p class="note" id="boardWait">正在核对封装、载板、MPW7 与控制器记录…</p>',{},'','','large');
 const start=$('#boardWait');
 let a;
 try{
  a=await reviewBoard({qfn:ppQfn64,carriers:ppCarriers,demo:ppTtDemo,reset:ppResetChain,paths:ppGpioPaths,routes:ppRouteData,
   sites:ppEndpointData,programmed:ppProgrammed,expanded:ppRouteSearch},params);
 }catch(e){if(modal.open&&start===$('#boardWait')){start.textContent='核对未通过。';showError(e)}return}
 if(!modal.open||start!==$('#boardWait'))return;
 const snap=a.proposal.parameters,restore=()=>ioPackageReview(pin,back,page,snap);
 const headings=[['map','查封装脚'],['board','换位与原板'],['reset','GPIO29 复位'],['contacts','全表与来源']];
 const byPin=new Map(a.gpio.map(t=>[t.qfn,t])),qfnPins=Object.fromEntries(a.gpio.map(t=>[t.gpio,t.qfn]));
 const action=(k,t,p,active=false)=>btn(k,t,'data-value="'+p+'" aria-pressed="'+active+'"','mini'+(active?' tint':''));
 const jump=r=>btn('bpPin','GPIO'+r.gpio,'data-value="'+r.qfn+'"');
 const save=(file,label)=>btn('bpDownload',label,'data-value="'+file+'"');
 const xy=t=>t.join(', '),nm=n=>n==null?'—':(n/1000).toFixed(3);
 const full=()=>`<div class="eeActions">${save('board-mapping.csv','下载 38 脚对照')+save('qfn64.csv','全部封装脚')+save('board-review.json','完整报告')}</div>
  <p>QFN 2.2 和 WLCSP A2 的 38 个 GPIO 对应相同的载板触点。QFN 3.2 的 ${a.summary.carrierRenumbered} 个触点编号发生变化，不能沿用旧板对照。</p>
  ${table(['GPIO','归档信号','QFN','WLCSP','2.2 / A2','3.2','2.2.6 J7','板网','M.2 J1','旧板','测试座'],a.gpio.map(r=>row([jump(r),esc(r.port||'—'),r.qfn,r.wlcsp,r.qfn22,r.qfn32,r.j7,esc(r.boardNet),r.m2J1,r.archive,r.fixture])).join(''))}
  <h3>资料版本与摘要</h3><div class="bpSources">${Object.entries(a.sources).map(([k,t])=>`<p><a href="${esc(t.url)}" target="_blank" rel="noopener noreferrer">${esc(k)} · ${esc(t.revision||'2812cfd3')}</a>　${esc(t.sha256)}</p>`).join('')}</div>`;
 function map(){
  const item=a.qfn[pin-1],r=byPin.get(pin);
  const keys=a.qfn.map(t=>{
   const n=t.pin,j=(n-1)%16+2,side=Math.floor((n-1)/16),[col,line]=[[1,j],[j,18],[18,19-j],[19-j,1]][side];
   const group=byPin.has(n)?'signal':/^v(ss|dd|cc)/.test(t.signal)?'rail':'other';
   return `<button type="button" class="bpLead ${group}" style="grid-area:${line}/${col}" aria-pressed="${pin===n}" aria-label="QFN ${n} · ${esc(t.signal)}" title="${esc(t.signal)}" data-a="bpPin" data-value="${n}">${n}</button>`;
  }).join('');
  return `<div class="bpPair"><div class="bpOutline">
   <div class="bpSquare">${keys}<div class="bpDie"><i></i><small>CARAVEL　 /　 TOP</small><strong>QFN 64</strong><span>9 × 9 mm　·　0.5 mm</span><b>${pin}　${esc(item.signal)}</b></div></div>
   <div class="bpLegend"><span>用户 GPIO</span><span>电源 / 地</span><span>管理 / 其他</span></div></div>
   <div class="bpSummary"><div class="eeActions">
   <label>封装脚<select id="bpNumber">${options(a.qfn.map(t=>[String(t.pin),t.pin+' · '+t.signal]),String(pin))}</select></label>
   <label>GPIO<select id="bpGpio">${options([['','—'],...a.gpio.map(t=>[String(t.qfn),'GPIO'+t.gpio])],r?String(pin):'')}</select></label></div>
   <h3>${r?'GPIO'+r.gpio+'　'+esc(r.port||'管理及复用信号'):esc(item.signal)}</h3>
   ${r?facts([['QFN64 参考脚',r.qfn],['WLCSP 球位',r.wlcsp],['QFN 2.2 / WLCSP A2',r.qfn22],['QFN 3.2',r.qfn32],['TT123 2.2.6 · J7',r.j7+' · '+r.boardNet],['M.2 卡 · J1',r.m2J1],['旧款载板',r.archive],['测试座',r.fixture]]):`<p>${pin===19?'19 脚在键合图中标为 N/C。':pin===28?'28 脚为管理 GPIO，与 mprj_io[0] 分开编号。':'此脚没有用户 GPIO 编号。请按键合图核实功能。'}</p>`}
   ${r?`<div class="eeActions">${btn('bpPaths','查看 GPIO'+r.gpio+' 路径')}${r.gpio===29?action('bpTab','复位位 3 有差异','reset'):''}</div>`:''}
   <p>俯视，左上角为 1 脚，逆时针编号。图中只示意脚位。PCB 的 65 号散热焊盘接 VSS，单独计数。</p></div></div>`;
 }
 function board(){
  const s=a.summary,t=a.proposal,r=t.wireTotalNm,preserved=a.preserved;
  const order=[...a.rows].sort((a,b)=>Number(a.compatible)-Number(b.compatible));
  return `<div class="eeActions">${action('bpPlan','归档原方案','keep',!t.moved)}${action('bpPlan','22 / 24 换位','swap',t.route==='strict-1')}
   ${btn('bpImport','载入试算参数')}<input type="file" id="bpFile" accept=".json" hidden>${save('board-compatibility.csv','下载 30 项')+save('board-review.json','下载报告')}</div>
   ${strip([['原板信号匹配',s.matched+' / '+s.compared],['功能错位',s.conflicts],['中心线缩短',nm(r==null?null:t.wireOriginalNm-r),'µm'],['最大增量',nm(t.wireRiseNm),'µm']])}
   <p>${s.conflicts?state('error','原板不兼容')+'　需保持板级功能时，保留原分配。':state('ok','参考板网名一致')+'　仍须核对实装和电气等级。'} ${t.evidence==='estimate'?'按几何估算选取':'按实线副本选取'}，按${t.basis==='gpio'?'固定管脚':'同一信号'}比较。${r==null?'此换位没有对应的布线副本。':''}</p>
   <div class="bpFlow">${a.conflicts.slice(0,4).map(c=>`<article><b>${esc(c.port)}</b> GPIO${c.from} → GPIO${c.to}<span>QFN ${c.fromPin} → ${c.toPin}　·　J7 ${c.fromJ7} → ${c.toJ7}</span><strong>${esc(c.requiredNet)} → ${esc(c.actualNet)}</strong></article>`).join('')}</div>
   <p>按 CON1.n ↔ J7.An、CON2.n ↔ J7.Bn 逻辑配对。保留现有板网时的用户区总长为 ${nm(preserved.wireTotalNm)} µm。表中 J7 仅适用于 QFN 2.2 / WLCSP A2 接 TT123 2.2.6。</p>
   ${table(['逻辑信号','原脚','候选 GPIO','QFN 前 → 后','J7 前 → 后','原网','候选网','原板功能'],order.map(d=>row([esc(d.port),jump(a.gpio[d.from]),d.to,d.fromPin+' → '+d.toPin,d.fromJ7+' → '+d.toJ7,esc(d.requiredNet),esc(d.actualNet),state(d.compatible?'ok':'error',d.compatible?'相符':'错位')])).join(''))}`;
 }
 function reset(){
  const d=a.mismatch[0];
  return `<div class="eeTop"><h3>GPIO29 · outputs[0]　${state('error','复位位 3 不符')}</h3><div class="eeActions">${jump(a.gpio[29])+btn('bpTrace','控制路径与时序条件')+save('reset-chain.csv','下载 418 条路径')}</div></div>
   ${strip([['门级复位字','0x1808'],['版图复位接点','0x1800'],['直达控制路径',a.chain.length],['差异',a.mismatch.length,'位']])}
   <div class="bpChain">${[['复位输入','gpio_defaults[380]','M2 · '+xy(d.entry)],['异步置位与清零',d.resetOr+' / '+d.setNand,'OR2 / NAND2B'],['寄存器与缓冲',d.storage+' → '+d.buffer,'M3 · '+xy(d.exit)],['PAD 入口',d.padPin,xy(d.pad)]].map(([label,net,sub])=>`<article><small>${label}</small><b>${net}</b><span>${sub}</span></article>`).join('')}</div>
   <p>以上为顶层坐标，单位 nm。控制器出口至 PAD 入口有 ${d.shapes} 个路径图形及 ${d.cuts} 个孔。在供电有效、复位稳定拉低并采用参考单元逻辑的条件下，门级推算 INP_DIS 为 1，版图接点推算为 0。该位不选择 OE_N。复位释放、串行重写和真实运行态待核，GPIO29 继续锁定。</p>
   ${table(['位号','总线','门级','接点','清零门','置位门','触发器','PAD 引脚'],a.chain.filter(r=>r.gpio===29).map(r=>row([r.bit,r.bus,r.gate,r.contact,r.resetOr,r.setNand,r.storage,r.padPin],r.bit===3)).join(''))}
   <p>38 个实例 × 11 个直达输出。位 0 和位 1 涉及输出使能选择，单独核对。这里未验证瞬态偏斜、硅片时序或整芯片 LVS。</p>`;
 }
 function draw(){
  show(title,`<div class="ppElec" id="bpRoot"><div class="eeTop"><div class="eeActions">${headings.map(([k,t])=>action('bpTab',t,k,page===k)).join('')}</div>
  <div class="eeActions">${btn('bpExchange','线长试算')+(back?btn('bpBack','返回'):'')}</div></div>
  <p class="bpScope">${esc(a.scope)} 示例不会改动当前工程。</p>${({map,board,reset,contacts:full})[page]()}</div>`,{
   bpTab:b=>{page=b.dataset.value;draw()},bpPin:b=>select(+b.dataset.value),bpBack:back,
   bpPaths:()=>ioGpioPaths(byPin.get(pin).gpio,restore),bpTrace:()=>ioGpioPaths(29,restore),
   bpExchange:()=>ioExchangeReview(qfnPins,restore),
   bpDownload:b=>download(b.dataset.value,boardFiles(a)[b.dataset.value]),
   bpPlan:b=>ioPackageReview(pin,back,'board',{basis:'signal',evidence:'routed',limitNm:b.dataset.value==='keep'?0:245830,holds:[]}),
   bpImport:()=>$('#bpFile').click()
  },'','','large');
  if(page==='map'){
   $('#bpNumber').onchange=e=>select(+e.target.value);
   $('#bpGpio').onchange=e=>{if(e.target.value)select(+e.target.value);else draw()};
  }
  if(page==='board')$('#bpFile').onchange=async e=>{
   const el=e.target,f=el.files[0];if(!f)return;
   try{
    if(f.size>8192)throw Error('参数文件超过 8 KiB。');
    const p=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await f.arrayBuffer()));
    if(!modal.open||el!==$('#bpFile'))return;
    if(p?.schema!=='pinplan-exchange-parameters/1'||p?.revision!==a.revision)throw Error('请选择本版 mpw7-exchange-parameters.json。');
    await ioPackageReview(pin,back,'board',p);
   }catch(err){if(modal.open&&el===$('#bpFile'))showError(err)}
  };
 }
 function select(n){page='map';pin=n;draw();$('#bpNumber').focus({preventScroll:true})}
 draw();
}
