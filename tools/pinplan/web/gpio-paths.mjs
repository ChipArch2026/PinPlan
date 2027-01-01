async function ioGpioPaths(focus=29,back=null){
 const {state,strip,facts,table,row,limits,btn}=ppElectricalUi;
 show('MPW7 · 控制路径与时序条件','<div class="note" id="gpLoading">核对门级网络、复位接点和模型版本…</div>',{},'','','large');
 const loader=$('#gpLoading');
 try{
  const result=await reviewGpioPaths(ppGpioPaths,ppProgrammed,ppGpioCorners);
  if(!modal.open||loader!==$('#gpLoading'))return;
  const s=result.summary,sourceNames={rtl:'RTL',gate:'门级',layout:'版图接点'};
  const tag=k=>k==='conditional'?state('neutral','条件符合'):k==='no'?state('neutral','不符合'):state('unknown','待核');
  const v=x=>x==null?'待核':String(x);
  let page='conditions';
  function draw(){
   const item=result.rows[focus],diff=item.differences.length>0;
   const srows=Object.entries(sourceNames).map(([k,name])=>{
    const t=item.scenarios[k];
    return row([name,t.word,t.reg,v(t.oe),t.dm,t.slow,t.ib,t.trip,t.disabled,tag(t.tx0),tag(t.tx1),tag(t.rx)]);
   }).join('');
   const totals=Object.entries(sourceNames).map(([k,label])=>{
    const a=s.scenarios[k];
    return row([label,a.oeLow+' / '+a.oeHigh+' / '+a.oeUnknown,a.when.tx0.conditional+' / '+a.when.tx0.unknown,a.when.tx1.conditional,
     a.when.rx.conditional,a.rxInput,a.userInput]);
   }).join('');
   const paths=item.paths.map((t,i)=>{
    const a=result.aliases[i];return row([esc(a.ctrlPin),esc(t.net),esc(a.padPin),a.kind==='data'?'数据':'控制',t.endpoints,t.shapes,t.cuts,t.controlPoint.join(', '),t.padPoint.join(', ')]);
   }).join('');
   const ports=item.bus.map(t=>row([t.bit,esc(t.net),t.endpoints,t.gate,t.observed,t.gate===t.observed?'一致':state('error','不符')])).join('');
   const main=page==='paths'?`<h3>控制器至 PAD · 局部路径</h3>
    ${table(['控制器引脚','顶层网络','PAD 引脚','用途','引用数','图形','切孔','控制器坐标 nm','PAD 坐标 nm'],paths)}
    <p class="eeMuted">仅核对两端的宏引脚与已提取的布线。顶层端口的引用数无法证明宏内电容和运行状态。</p>`:
    page==='bus'?`<h3>复位编程宏至控制器 · 13 位</h3>${table(['位号','顶层网络','引用数','门级','接点复算','对照'],ports)}
    ${facts([['复位网',item.resetNet],['串行装载网',item.loadNet],['门级实例行号',item.gateLine]])}`:
    `${table(['依据','码值','OEB 位','假设 OE_N','DM','SLOW','IB','TRIP','INP_DIS','发送 0','发送 1','接收'],srows)}
    <p class="eeMuted">${diff?'GPIO29 第 3 位影响输入禁用条件。三条时序弧的 when 表达式均未使用该位，接收功能仍需单独核对。':'OE_N 由控制器选择用户或管理请求。OEB 配置位不能直接代替实际输出使能。'}</p>
    <h3>全部 38 脚 · 假设复位字生效</h3>
    ${table(['依据','OE_N 低 / 高 / 待核','发送 0 符合 / 待核','发送 1 符合','接收 when','且输入未禁用','且为用户输入'],totals)}
    <div class="eeBox">${result.arcs.map(a=>`<div>${btn('gpArc',a.id==='rx'?'接收':a.id==='tx0'?'发送 0':'发送 1','data-arc="'+a.id+'"','eeLink')}　${a.from} → ${a.to}　${esc(a.when)}</div>`).join('')}
    <div class="eeMuted">点击弧名称进入独立模型查表。查表示例不代表这颗芯片的工作点。</div></div>`;
   show('MPW7 · 控制路径与时序条件',`<div class="ppElec" id="gpRoot">
    <div class="eeTop"><div><h3>TinyTapeout MPW7</h3>${state('unknown','跨版本参考')}${state('neutral','实际激活均待核')}</div><div class="eeActions">${btn('gpWord','查看复位接点')}${back?btn('gpBack','返回'):''}</div></div>
    ${strip([['GPIO',s.gpios],['复位位线',s.bits],['控制器至 PAD',s.paths],['门级与版图差异',s.differences,'位']])}
    <p class="eeMuted">顶层网络与局部布线来自 MPW7 同一提交。内部解码取自其他版本的 RTL。流片 open_pdks ${result.openPdks.slice(0,8)}，查表库 ${result.modelRevision.slice(0,8)}。</p>
    <div class="eeControls"><label class="eeFill">GPIO 与用户端口<select id="gpPort">${options(result.rows.map(r=>[String(r.gpio),'GPIO'+r.gpio+' · '+(r.userPort||'无数据端')+(r.differences.length?' · 码值有差异':'')]),String(focus))}</select></label>
    ${btn('gpDiff','定位差异')}${btn('gpManagement','查看管理侧待核')}</div>
    ${facts([['PAD 实例',item.pad],['控制器',item.control],['管理侧请求网',item.mgmtOebNet],['用户侧请求网',item.userOebNet],['用户请求值',item.userOeb],['实际 OE_N','未测']])}
    <div class="eeSwitch">${[['conditions','条件对照'],['paths','14 条 PAD 路径'],['bus','13 位复位线']].map(([k,t])=>btn('gpTab',t,'data-key="'+k+'" aria-pressed="'+(k===page)+'"','')).join('')}</div>
    ${main}
    ${limits([...result.limits,'控制器参考提交 '+result.reference.revision,'复用表达式 '+result.reference.oeFormula,'芯片提交 '+result.revision,'查表库提交 '+result.modelRevision],'来源、假设与待核项目')}
    <div class="eeActions">${[['gpio-path-report.json','完整报告'],['gpio-conditions.csv','114 行条件对照'],['gpio-net-paths.csv','532 条路径']].map(([f,t])=>btn('gpSave',t,'data-file="'+f+'"')).join('')}</div>
   </div>`,{
    gpBack:()=>back?.(),gpDiff:()=>{focus=result.rows.find(t=>t.differences.length).gpio;page='conditions';draw()},
    gpWord:()=>ioProgrammed(focus,item.differences[0]??0),gpTab:b=>{page=b.dataset.key;draw()},
    gpManagement:()=>{focus=result.rows.find(t=>t.scenarios.gate.oe==null).gpio;page='conditions';draw()},
    gpArc:b=>ioGpioModel(draw,b.dataset.arc),gpSave:b=>{const f=b.dataset.file;download(f,gpioPathFiles(result)[f])}
   },'','','large');
   $('#gpPort').onchange=e=>{focus=+e.target.value;draw()};
  }
  draw();
 }catch(e){if(modal.open&&loader===$('#gpLoading')){loader.textContent='证据未通过核验。';showError(e)}}
}
