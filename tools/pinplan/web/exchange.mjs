// Read-only MPW7 study. All locks, limits and imports are scoped to this dialog.
async function ioExchangeReview(packagePins=null,back=null){
 const {btn,strip,table,row,state,limits}=ppElectricalUi;
 const title='MPW7 · 换位限制试算';
 show(title,'<p class="note" id="exLoading">正在核对提交、复位接点和布线副本…</p>',{},'','','large');
 const loading=$('#exLoading');
 let model;
 try{model=await prepareExchange(ppRouteData,ppEndpointData,ppProgrammed,ppRouteSearch)}
 catch(e){if(modal.open&&loading===$('#exLoading')){loading.textContent='归档核验失败，已停止试算。';showError(e)}return}
 if(!modal.open||loading!==$('#exLoading'))return;
 const initial=model.plan({basis:'signal',evidence:'estimate',limitNm:79110});
 const qfn=packagePins&&typeof packagePins==='object'&&!Array.isArray(packagePins);
 const pin=k=>esc(Object.hasOwn(packagePins,k)?packagePins[k]??'待核':'待核');
 const um=n=>n==null?'—':(n/1000).toLocaleString('en-US',{minimumFractionDigits:3,maximumFractionDigits:3});
 const delta=n=>n==null?'—':'<span class="'+(n>0?'eeBad':n<0?'exSave':'')+'">'+(n>0?'+':'')+um(n)+'</span>';
 let live=null,view='changed',serial=0;
 const threshold={signal:245830,gpio:28980};
 const fields=initial.details.map(t=>`<label title="${esc(t.port+(t.reason?' · '+t.reason:''))}"><input type="checkbox" value="${t.from}" ${t.locked?'checked disabled':''}>GPIO${t.from}</label>`).join('');
 show(title,`<div class="ppElec" id="exRoot">
  <div class="eeTop"><div><h3>用户区 · 30 个数据端口</h3>${state('neutral','只读试算')}${state('unknown','外部位序需核对')}</div>
   <div class="eeActions">${back?btn('exBack','返回'):''}${btn('exReset','恢复示例')}${btn('exImport','导入参数')}<input hidden type="file" id="exFile" accept=".json,application/json"></div>
  </div>
  <div class="eeControls">
   <label class="eeFill">比较基准<select id="exBasis"><option value="signal">同一信号</option><option value="gpio">同一管脚</option></select></label>
   <label class="eeFill">候选依据<select id="exEvidence"><option value="estimate">端点距离估算</option><option value="routed">原版与已重布线副本</option></select></label>
   <label>单条增量上限 µm<input type="text" inputmode="decimal" autocomplete="off" id="exLimit" value="79.110"></label>
   ${btn('exZero','不许变长')}${btn('exThreshold','试算布线临界值')}
  </div>
  <details id="exLocks"><summary id="exSummary"></summary>
   <div class="exPins">${fields}</div>
   <div class="eeActions">${btn('exClear','清除手动保留')}<small>勾选后保持原位。GPIO10、11、37 为独立功能，GPIO29 复位位不一致，始终保留。</small></div>
  </details>
  <div id="exTotals" aria-live="polite"></div>
  <div class="eeTop"><div id="exFilters" class="eeActions">${[['changed','换位项'],['held','保留项'],['all','全部 30 项']].map(([key,t])=>btn('exFilter',t,'data-key="'+key+'"')).join('')}</div>
   <div class="eeActions">${[['mpw7-exchange-parameters.json','保存参数'],['mpw7-exchange.csv','30 行 CSV'],['mpw7-exchange.json','完整报告']].map(([f,t])=>btn('exSave',t,'data-file="'+f+'"')).join('')}</div>
  </div>
  <div id="exTable"></div>
  <div class="eeActions">${btn('exBoard','核对当前换位与原板功能','','mini tint')}<span>TT123 · 换位可能改变 J7 外部信号</span></div>
  ${qfn?'<p class="eeMuted">公开 QFN64 参考脚号，未证实同批键合。导出使用 GPIO 编号。</p>':''}
  ${limits([...initial.limits,'估算只在同组内交换，依次最小化总距离、换位数，再按管脚升序取首个解。','试算参数仅对这一提交有效。提交 '+model.revision],'来源、算法与适用范围')}
 </div>`,{
  exBack:()=>back?.(),exReset:()=>{view='changed';apply(initial)},exImport:()=>$('#exFile').click(),
  exClear:()=>{for(const t of checks)if(!t.disabled)t.checked=false;compute()},
  exZero:()=>{$('#exLimit').value='0';compute()},
  exThreshold:()=>{$('#exEvidence').value='routed';$('#exLimit').value=(threshold[$('#exBasis').value]/1000).toFixed(3);compute()},
  exFilter:b=>{view=b.dataset.key;drawTable()},
  exBoard:()=>{if(live)ioPackageReview(60,back,'board',live.parameters)},
  exSave:b=>{if(live){const f=b.dataset.file;download(f,exchangeFiles(live)[f])}}
 },'','','large');
 const root=$('#exRoot'),checks=Array.from(root.querySelectorAll('.exPins input')),cap=$('#exLimit');
 const basis=$('#exBasis'),evidence=$('#exEvidence');
 function drawTable(){
  root.querySelector('[data-a="exBoard"]').disabled=!live;
  const target=$('#exTable');
  for(const b of root.querySelectorAll('[data-a="exFilter"]')){
   b.disabled=!live;b.setAttribute('aria-pressed',String(b.dataset.key===view));
  }
  if(!live){target.innerHTML='';return}
  const entries=live.details.filter(t=>view==='all'||(view==='held'?t.locked:t.from!==t.to));
  const rows=entries.map(t=>row([esc(t.port),t.from+' → '+t.to,...(qfn?[pin(t.from)+' → '+pin(t.to)]:[]),
    live.basis==='gpio'?esc(t.baselinePort):'GPIO'+t.baselineGPIO,
    um(t.beforeNm),um(t.afterNm),delta(t.deltaNm),um(t.wireBeforeNm),um(t.wireAfterNm),delta(t.wireDeltaNm),
    esc(t.reason||(t.from===t.to?'未变':'换位'))],t.from!==t.to)).join('');
  target.innerHTML=entries.length?table(['信号','GPIO 原 → 新',...(qfn?['QFN64 原 → 新']:[]),live.basis==='gpio'?'原占用信号':'原 GPIO',
   '估算前','估算后','估算变化','布线前','布线后','布线变化','说明'],rows):'<p class="eeMuted">本次没有换位。选择「全部 30 项」查看原管脚。</p>';
 }
 function render(){
  const t=live,actual=t.evidence==='routed',known=t.route!==null;
  const increase=actual?t.wireRiseNm:t.maxRiseNm,minimum=threshold[t.basis],blocked=t.holds.some(k=>k===22||k===24);
  const note=!t.moved?actual&&blocked?'GPIO22 或 GPIO24 已手动保留，唯一有走线副本的换位已排除。':
   actual?'保留原方案。22 与 24 号交换副本需要至少 '+um(minimum)+' µm 的单条增量上限。':'当前估算上限与锁定条件下保留原分配。':
   !known?'该换位没有对应的重布线副本，布线长度留空。':
   !t.wireWithinLimit?'估算满足上限，实线最大增量为 '+um(t.wireRiseNm)+' µm，超出 '+um(t.wireRiseNm-t.limitNm)+' µm。':
   'GPIO22 与 GPIO24 交换。strict-1 副本满足当前单条布线增量上限。';
  const scale=Math.max(1,t.maxRiseNm,t.wireRiseNm??0,t.limitNm);
  const bar=(label,n)=>`<div class="exMeter"><span>${label}</span><div><i style="width:${n===null?0:n/scale*100}%" class="${n>t.limitNm?'exOver':''}"></i><b style="left:${t.limitNm/scale*100}%"></b></div><strong>${um(n)}</strong></div>`;
  $('#exTotals').innerHTML=strip([['换位端口',t.moved,'/ 30'],['估算总距离变化',delta(t.totalNm-t.originalNm),'µm'],
   ['布线总长变化',delta(known?t.wireTotalNm-t.wireOriginalNm:null),'µm'],[actual?'最大布线增量':'最大估算增量',um(increase),'µm']])+
   `<div class="eeBox exVerdict ${!t.wireWithinLimit?'exWarn':''}"><div><b>${esc(note)}</b>
    <p class="eeMuted">${t.basis==='signal'?'跟踪同名逻辑信号，比较它换脚前后的长度。':'以目标 GPIO 为基准，换位前取该脚原占用信号的长度。'}各项单位为 µm，竖线标出上限。</p></div>
    <div>${bar('估算峰值',t.maxRiseNm)}${bar('布线峰值',t.wireRiseNm)}</div></div>`;
 }
 function compute(){
  serial++;live=null;
  const holds=checks.filter(t=>!t.disabled&&t.checked).map(t=>+t.value);
  $('#exSummary').textContent='保留管脚　固定 4 个 · 手动 '+holds.length+' 个';
  try{
   const value=cap.value.trim();
   if(!/^(?:\d+(?:\.\d{0,3})?|\.\d{1,3})$/.test(value)||Number(value)>1e6)
    throw Error('请输入 0 到 1,000,000 µm 之间的数值，最多三位小数。');
   live=model.plan({basis:basis.value,evidence:evidence.value,limitNm:Math.round(Number(value)*1000),holds});
   render();
  }catch(e){live=null;$('#exTotals').innerHTML='<p class="eeBad">'+esc(e.message)+'</p>'}
  cap.setAttribute('aria-invalid',String(!live));
  for(const b of root.querySelectorAll('[data-a="exSave"]'))b.disabled=!live;
  drawTable();
 }
 function apply(t){
  basis.value=t.basis;evidence.value=t.evidence;cap.value=(t.limitNm/1000).toFixed(3);
  for(const c of checks)c.checked=c.disabled||t.holds.includes(+c.value);
  compute();
 }
 cap.oninput=compute;basis.onchange=compute;evidence.onchange=compute;
 for(const c of checks)c.onchange=compute;
 $('#exFile').onchange=async e=>{
  const file=e.target.files[0];e.target.value='';if(!file)return;
  const id=++serial,current=()=>id===serial&&modal.open&&root===$('#exRoot');
  try{
   if(file.size>32768)throw Error('参数文件不能超过 32 KiB。');
   const input=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer()));
   if(!current())return;
   if(!input?.schema)throw Error('请导入本页保存的参数 JSON。');
   const next=model.plan(input);view='changed';apply(next);
  }catch(error){if(current())showError(Error('导入未生效，原条件保留。'+error.message))}
 };
 compute();
}
