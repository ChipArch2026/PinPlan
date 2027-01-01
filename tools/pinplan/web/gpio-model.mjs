let ppReadyGpio=null;
async function ioGpioModel(back=null,startArc='tx0'){
 const {state,strip,table,row,facts,limits,btn,value}=ppElectricalUi;
 const arcTitle={tx0:'发送 · OUT → PAD · SLOW=0',tx1:'发送 · OUT → PAD · SLOW=1',rx:'接收 · PAD → IN'};
 const names={model:'范围内',outside:'超出表格',limited:'引脚受限',node:'原表点',linear:'单轴插值',bilinear:'双线性插值'};
 const reason={SLEW_LIMIT:'输入转换超过引脚限制',CAP_LIMIT:'输出负载超过引脚限制',GRID_LIMIT:'参与计算的原始节点超出引脚限制',SLEW_RANGE:'输入转换时间在表外',LOAD_RANGE:'总负载在表外'};
 const fmt=(n,d=7)=>n==null?'—':Number(n.toPrecision(d)).toString();
 let current=gpioQueryExample(),mode='grid',edge='rise',model,live;
 show('SKY130 · GPIO 时序查表','<div id="gmLoading" class="note">正在核对本地 Liberty 数据版本…</div>',{},'','','large');
 const loader=$('#gmLoading');
 try{
  model=await (ppReadyGpio??=prepareGpioModel(ppGpioCorners));
  if(!modal.open||loader!==$('#gmLoading'))return;
  const catalog=ppGpioCorners;
  current.arc=startArc;
  if(startArc==='rx')Object.assign(current,{slewNs:0.01,loadPf:0.118509});
  const list=catalog.rows.map(r=>[r.id,r.corner+' · '+r.temperature+' °C · '+r.vccd+' / '+r.vddio+' V']);
  show('SKY130 · GPIO 时序查表',`<div class="ppElec" id="gmRoot">
   <div class="eeTop"><div><h3>${esc(catalog.cell)}</h3>${state('unknown','dont_use = true')}</div><div class="eeActions">${btn('gmPaths','MPW7 控制路径')}${back?btn('gmBack','返回核对'):''}</div></div>
   <div class="eeMuted">19 个实库工况，仅供时序模型核对。时间为 ns，电容为 pF。引脚模型参数不能用于确认外部 PAD 额定电流。</div>
   <div class="eeControls"><label class="eeFill">工艺 · 温度 · VCCD / VDDIO<select id="gmCorner">${options(list,current.corner)}</select></label>
   <label class="gmPath">时序弧<select id="gmArc">${options(Object.entries(arcTitle),current.arc)}</select></label>
   <label>输入转换 ns<input id="gmSlew" type="number" step="any" min="0" value="${current.slewNs}"></label>
   <label>总负载 pF<input id="gmLoad" type="number" step="any" min="0" value="${current.loadPf}"></label>
   ${btn('gmRun','查表','','mini primary')}${btn('gmReset','表内示例')}</div>
   <div id="gmResults" aria-live="polite"></div></div>`,{
    gmPaths:()=>ioGpioPaths(29,()=>ioGpioModel(back,current.arc)),gmBack:()=>back?.(),gmRun:()=>run(),gmReset:()=>example(),gmMode:b=>{mode=b.dataset.key;draw()},
    gmEdge:b=>{edge=b.dataset.key;draw()},
    gmPoint:b=>{setFields(+b.dataset.s,+b.dataset.l);run()},
    gmChoose:b=>{$('#gmCorner').value=b.dataset.corner;mode='grid';run()},
    gmSave:b=>{const key=b.dataset.file;download(key,gpioModelFiles(live)[key])}
   },'','','large');
  function setFields(x,y){$('#gmSlew').value=x;$('#gmLoad').value=y}
  function example(){
   const arc=$('#gmArc').value;
   setFields(arc==='rx'?0.01:0.25,arc==='rx'?0.118509:5);run();
  }
  function run(){
   const q={schema:current.schema,corner:$('#gmCorner').value,arc:$('#gmArc').value,slewNs:$('#gmSlew').valueAsNumber,loadPf:$('#gmLoad').valueAsNumber};
   try{live=model.query(q);current=q;$('.msg').hidden=true;draw()}
   catch(e){live=null;$('#gmResults').innerHTML='';showError(e)}
  }
  function gridHtml(r,raw){
   const grid=raw.arcs[r.arc],used=new Set(r.points.map(n=>n.row+'/'+n.column));
   const lines=grid.slew.map((x,i)=>row(['<b>'+x+'</b>',...grid.load.map((y,j)=>{
    const over=x>r.transitionLimitNs||y>r.loadLimitPf,hit=used.has((i+1)+'/'+(j+1));
    return btn('gmPoint',grid[edge][i][j],`data-s="${x}" data-l="${y}" title="${x} ns · ${y} pF · ${over?'超过引脚限制':'表内点'}"`,(over?'gmOver ':'')+(hit?'gmUsed':''));
   })])).join('');
   return `<div class="eeActions">${[['rise','上升延迟'],['fall','下降延迟']].map(([k,t])=>btn('gmEdge',t,'data-key="'+k+'" aria-pressed="'+(k===edge)+'"',k===edge?'mini tint':'mini')).join('')}
   <span class="eeMuted">行是输入转换时间，列是总负载。绿框为参与点，浅黄为引脚受限。点数值可直接查原表。</span></div>
   ${table(['ns ＼ pF',...grid.load],lines,'gmGrid')}
   ${r.points.length?'<p class="eeMuted">非零权重　'+r.points.map(p=>'('+p.row+', '+p.column+') × '+fmt(p.weight,8)).join('　')+'</p>':''}`;
  }
  function compareHtml(s){
   return `<p>同一输入转换和总负载下，${s.model} 个工况在范围内，${s.limited} 个受限，${s.outside} 个表外。仅统计范围内工况的最大值。</p>
    ${facts([['最大上升延迟 ns',s.maxRise?fmt(s.maxRise.ns,9)+' · '+s.maxRise.corner:'—'],['最大下降延迟 ns',s.maxFall?fmt(s.maxFall.ns,9)+' · '+s.maxFall.corner:'—']])}
    ${table(['工艺','温度 °C','VCCD','VDDIO','上升 ns','下降 ns','取值','范围'],live.rows.map(x=>row([btn('gmChoose',x.corner,'data-corner="'+esc(x.id)+'"','eeLink'),x.temperatureC,x.vccd,x.vddio,fmt(x.riseNs,9),fmt(x.fallNs,9),names[x.kind],state(x.status)],x.id===current.corner)).join(''))}`;
  }
  function pins(raw,r){
   const showVolt=x=>[x.vil,x.vih,x.vol,x.voh].join(' / ')+' V';
   return `${facts([['外部 PAD 模型 · VIL / VIH / VOL / VOH',showVolt(raw.padLevels)],['内部逻辑模型 · VIL / VIH / VOL / VOH',showVolt(raw.coreLevels)]])}
    ${table(['引脚','范围','方向','供电 / 地','电容 pF','负载上限 pF','转换上限 ns'],catalog.pins.map(i=>{
     const x=raw.pins[i.name];return row([esc(i.name),i.scope==='pad'?'外部':'内部',esc(i.direction),esc(i.power)+' / '+esc(i.ground),value(x.cap),value(x.maxCap),value(x.maxTransition)]);
    }).join(''))}
    <p class="eeMuted">${esc(r.file)}<br>SHA-256　${esc(r.sha256)}<br>open_pdks　${esc(live.revision)}　·　sky130_fd_io　${esc(live.baseRevision)}</p>`;
  }
  function draw(){
   const r=live.selected,s=live.summary,raw=catalog.rows.find(x=>x.id===r.id);
   $('#gmResults').innerHTML=`<div class="eeBox">
    <div class="eeBoxHead"><h3>${esc(r.from)} → ${esc(r.to)}　${state(r.status)}　${names[r.kind]}</h3><span class="eeMuted">when　${esc(r.when)}</span></div>
    ${strip([['上升延迟',fmt(r.riseNs,9),'ns'],['下降延迟',fmt(r.fallNs,9),'ns'],[r.from+' 转换上限',r.transitionLimitNs,'ns'],[r.to+' 负载上限',r.loadLimitPf,'pF']])}
    <div class="eeMuted">原表范围　${r.minSlewNs} – ${r.maxSlewNs} ns　·　${r.minLoadPf} – ${r.maxLoadPf} pF　·　${esc(r.id)}</div>
    ${r.flags.length?'<p class="eeBad">'+r.flags.map(f=>reason[f]).join('，')+(r.status==='outside'?'。不执行外推。':'。该工况已从最大值统计中排除。')+'</p>':''}</div>
    <div class="eeSwitch">${[['grid','原表与插值'],['compare','对照 19 个工况'],['pins','引脚与来源']].map(([k,t])=>btn('gmMode',t,'data-key="'+k+'" aria-pressed="'+(k===mode)+'"','')).join('')}</div>
    ${mode==='grid'?gridHtml(r,raw):mode==='compare'?compareHtml(s):pins(raw,r)}
    ${limits(live.notes,'如何解读时序模型')}
    <div class="eeActions">${[['gpio-delays.csv','保存 19 工况 CSV'],['gpio-report.json','保存含权重报告'],['gpio-query.json','保存查询条件']].map(([f,t])=>btn('gmSave',t,'data-file="'+f+'"')).join('')}</div>`;
  }
  $('#gmCorner').onchange=run;
  $('#gmArc').onchange=()=>{mode='grid';example()};
  for(const name of ['#gmLoad','#gmSlew']){
   $(name).oninput=()=>{live=null;$('#gmResults').innerHTML='<p class="eeMuted">已更改条件。点击查表或按回车重新计算。</p>'};
   $(name).onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();run()}};
  }
  run();
 }catch(e){if(modal.open&&(loader===$('#gmLoading')||$('#gmRoot'))){if(loader===$('#gmLoading'))loader.textContent='模型未载入。';showError(e)}}
}
