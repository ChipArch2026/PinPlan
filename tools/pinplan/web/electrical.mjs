// Dialog-local state. Trials and separate samples never modify the workspace.
const ppElectricalUi=(()=>{
 const value=(n,unit='')=>n==null?'—':esc(n)+(unit?' '+unit:'');
 const state=(s,t)=>`<span class="eeState ${s}">${esc(t||({ok:'通过',error:'冲突',unknown:'待核',model:'模型范围内',limited:'引脚受限',outside:'表外'})[s]||'待核')}</span>`;
 const number=(n,limit=null)=>n==null&&limit!=null&&limit<0?'≤ '+value(limit):value(n);
 const slack=(n,limit=null)=>`<span class="${(n??limit)<0?'eeBad':''}">${number(n,limit)}</span>`;
 const strip=items=>'<div class="eeStrip">'+items.map(([name,n,unit])=>`<div><span>${esc(name)}</span><b>${n}${unit?' <small>'+esc(unit)+'</small>':''}</b></div>`).join('')+'</div>';
 const table=(headers,rows,cls='')=>`<div class="eeTable ${cls}" tabindex="0"><table><thead><tr>${headers.map(x=>'<th scope="col">'+esc(x)+'</th>').join('')}</tr></thead><tbody>${rows||'<tr><td colspan="'+headers.length+'">没有匹配项</td></tr>'}</tbody></table></div>`;
 const row=(items,selected=false)=>'<tr aria-selected="'+selected+'">'+items.map(x=>'<td>'+x+'</td>').join('')+'</tr>';
 const facts=list=>'<div class="eeFacts">'+list.map(([k,v])=>`<div><span>${esc(k)}</span>${esc(v??'—')}</div>`).join('')+'</div>';
 const limits=(notes,title='核算方法与适用范围')=>`<details><summary>${esc(title)}</summary>${notes.map(t=>'<p>'+esc(t)+'</p>').join('')}</details>`;
 const btn=(a,t,attrs='',cls='mini')=>`<button class="${cls}" data-a="${a}" ${attrs}>${esc(t)}</button>`;
 const pages=(page,count,size)=>count<=size?'':`<div class="eeNav">${btn('eePrev','上一页',page?'':'disabled')}${page+1} / ${Math.ceil(count/size)}${btn('eeNext','下一页',(page+1)*size<count?'':'disabled')}</div>`;
 const trouble=r=>r.status==='error'?0:r.status==='unknown'?1:2;
 function open(tab='levels',source='current',ctx=null){
  const main=iopResult;
  const samples=[['current','当前工程'],['selection','演练 · PAD 改选'],['checked','演练 · 条件齐全'],['faults','演练 · 电平、供电和钳位故障'],['missing','演练 · 缺少资料'],['reserve','演练 · 单脚失效']];
  const views=[['levels','接口余量'],['selection','PAD 选型'],['rails','供电与回流'],['esd','ESD 路径']];
  let v=ctx||main,active=source,filter='',status='all',page=0,picked=null,trial=null;
  const size=80;
  function reset(){picked=null;page=0;filter='';status='all'}
  function load(k){active=k;trial=null;reset();v=k==='current'?main:evaluateIO(k==='selection'?selectionExample():electricalExample(ppBuiltinOA,k));if(k==='selection')tab='selection';render()}
  function pickButton(r,t){return btn('eePick',t,'data-idx="'+r._id+'"','eeLink')}
  function selectFacts(r){
   if(!r)return '';
   const head=`<div class="eeBoxHead"><h3>${esc(r.port||r.net)}　${esc(r.cell||r.clamp||'')}</h3>${state(r.status)}</div>`;
   let extra='';
   if(tab==='selection'){
    const metrics=[['低电平 mV','LowSlackMv'],['高电平 mV','HighSlackMv'],['灌电流 µA','SinkSlackUa'],['拉电流 µA','SourceSlackUa'],['负载余量 fF','CapSlackFf'],['内部距离 µm','Distance']];
    const detail=metrics.map(([label,field])=>[label,(r['before'+field]??'—')+' → '+(r[field[0].toLowerCase()+field.slice(1)]??'—')]);
    extra=facts([['原单元 → 候选',(r.beforeCell||'未分配')+' → '+(r.cell||'未选定')],['脚号',(r.beforePin||'—')+' → '+(r.pin||'—')],['工况 / 方向',r.corner+' · '+(r.mode==='output'?'输出':r.mode==='input'?'输入':'—')],...detail]);
    extra+='<p class="eeMuted">'+esc((r.beforeCodes.join(' · ')||'—')+' → '+(r.codes.join(' · ')||'—'))+'</p>';
   }else if(tab==='levels'){
    const expr=(a,b,c,d,unit)=>[a,b,c,d].map(n=>n??'—').join(' − ')+' '+unit;
    extra=facts([
     ['工艺 / 温度 / 实际供电',[r.process??'—',(r.temperatureC??'—')+' °C',(r.supplyMv??'—')+' mV'].join(' · ')],
     ['标准 / 标称电压 / 输出档位',(r.standard||'—')+' · '+(r.nominalMv??'—')+' mV · '+(r.driveUa==null?'—':r.driveUa+' µA')],
     ['管脚 / PAD 位置',(r.pin||'—')+' · '+(r.pad||'—')],
     ['VIL − VOL − 扰动 − 保留',expr(r.vilMaxMv,r.volMaxMv,r.noiseLowMv,r.reserveMv,'mV')],
     ['VOH − VIH − 扰动 − 保留',expr(r.vohMinMv,r.vihMinMv,r.noiseHighMv,r.reserveMv,'mV')],
     ['驱动上限 − 输入 − 互连',(r.maxLoadFf??'—')+' − '+(r.inputFf??'—')+' − '+(r.traceFf??'—')+' fF'],
     ['灌电流 / 需求',(r.iolUa??'—')+' / '+(r.iilUa??'—')+' µA'],
     ['拉电流 / 需求',(r.iohUa??'—')+' / '+(r.iihUa??'—')+' µA'],
     ['PAD 资料',r.primary],['对端资料',r.peer]
    ])+(r.codes.length?'<p>'+esc(r.codes.join(' · '))+'</p>':'');
   }else if(tab==='rails'){
    extra=facts([['已分配管脚',r.pins.join('、')||'—'],['有效 / 最少 / 缺口',[r.usable,r.required,r.missing].map(n=>n??'待核').join(' / ')],
     ['西 / 南 / 东 / 北 脚数',[...'WSEN'].map(s=>r.sideCounts?.[s]??'—').join(' / ')],
     ['按边缺口 W / S / E / N',[...'WSEN'].map(s=>r.sideDeficits?.[s]??'—').join(' / ')],
     ['PAD / 键合 / 封装额定值',[r.padMa,r.bondMa,r.packageMa].map(n=>n??'—').join(' / ')+' mA'],
     ['工程限值 / 瓶颈',(r.policyLimitMa??'—')+' mA · '+(r.bottlenecks.join('、')||'待核')],
     ['峰值工况',r.worstModes.join('、')||'待核'],['来源',r.source]]);
   }else{
    const trace=(arr,mark)=>arr?.length?arr.join(' → '):mark==='error'?'连接冲突':'证据不足';
    extra=facts([['管脚 / PAD 位置',(r.pin||'—')+' · '+(r.pad||'—')],['正向支路',trace(r.positivePath,r.positive)],['负向支路',trace(r.negativePath,r.negative)],
     ['信号节点',r.signalNode],['域内供电节点',r.supplyNode],['回流节点',r.groundNode]]);
    const ids=new Set([...r.positivePath,...r.negativePath]);
    const branches=v.input.electrical.esd.branches;
    const bs=ids.size&&Array.isArray(branches)?branches.filter(t=>t&&ids.has(t.id)):[];
    if(bs.length)extra+=bs.map(b=>`<div><b>${esc(b.id)}</b> · ${esc(b.instance)}　${esc(b.fromPin)} → ${esc(b.toPin)}　<span class="eeMuted">${esc(b.from)} → ${esc(b.to)}</span></div>`).join('');
   }
   if(['levels','selection'].includes(tab)&&v.input.electrical.levels.links.some(t=>t.mode===r.mode&&t.corner===r.corner&&t.ports.includes(r.port)))
    extra+='<div class="eeActions">'+btn('eePeer','试算对端和负载','data-row="'+r._id+'"','mini tint')+'</div>';
   return '<div class="eeBox">'+head+extra+'</div>';
  }
  function filtered(){
   const data=v.electrical[tab],needle=filter.trim().toLowerCase();
   const replaced=r=>r.beforeStatus!=='unbound'&&r.beforeCell&&r.pin&&r.cell&&r.beforeCell!==r.cell;
   const sortBy=r=>tab!=='selection'?trouble(r):r.beforeStatus==='error'&&r.status==='ok'?-2:replaced(r)?-1:trouble(r);
   const all=data.rows.map((r,i)=>({...r,_id:i})).filter(r=>(status==='all'||status===r.status||status==='changed'&&replaced(r)||status==='new'&&r.beforeStatus==='unbound'&&r.pin&&r.cell||status==='corrected'&&r.beforeStatus==='error'&&r.status==='ok')&&(!needle||[r.port,r.cell,r.beforeCell,r.pin,r.clamp,r.corner,r.supply,r.ground,r.pad,r.mode].some(z=>z!=null&&String(z).toLowerCase().includes(needle)))).sort((a,b)=>sortBy(a)-sortBy(b));
   const part=all.slice(page*size,(page+1)*size),target=part.find(q=>q._id===picked)||part[0];
   picked=target?._id;
   const level=tab==='levels';
   if(tab==='selection'){
    const compare=(x,y)=>slack(x)+' → '+slack(y);
    const lines=part.map(r=>row([pickButton(r,r.port),esc(r.corner),value(r.beforeCell),value(r.cell),compare(r.beforeHighSlackMv,r.highSlackMv),compare(r.beforeCapSlackFf,r.capSlackFf),
     r.beforeStatus==='unbound'?state('neutral','未绑定'):state(r.beforeStatus),state(r.status)],r._id===picked)).join('');
    $('#eeCount').textContent=all.length+' / '+data.rows.length+' 行';
    $('#eeList').innerHTML=table(['端口','工况','原单元','候选','高电平 mV','负载余量 fF','原结果','候选结果'],lines)+pages(page,all.length,size)+selectFacts(target);
    return;
   }
   const headers=level?['端口','方向','工况','PAD 单元','低 mV','高 mV','灌 µA','拉 µA','总负载 fF','余量 fF','结果']:['端口','脚号','钳位实例','电源','地','正向','负向','双向'];
   const lines=part.map(r=>row(level?[pickButton(r,r.port),r.mode==='output'?'输出':r.mode==='input'?'输入':'—',esc(r.corner),value(r.cell),slack(r.lowSlackMv,r.lowUpperMv),slack(r.highSlackMv,r.highUpperMv),slack(r.sinkSlackUa),slack(r.sourceSlackUa),value(r.loadFf),slack(r.capSlackFf,r.capUpperFf),state(r.status)]:
    [pickButton(r,r.port),value(r.pin),value(r.clamp),value(r.supply),value(r.ground),state(r.positive),state(r.negative),state(r.status)],r._id===picked)).join('');
   $('#eeCount').textContent=all.length+' / '+data.rows.length+' 行';
   $('#eeList').innerHTML=table(headers,lines)+pages(page,all.length,size)+selectFacts(target);
  }
  function railView(data){
   const s=data.summary,original=v.electrical.rails.summary;
   const items=data.rows.map((r,i)=>({...r,_id:i})),target=items.find(r=>r._id===picked)||items[0];picked=target?._id;
   const amt=(n,min)=>n??(min>0?'≥ '+min:'—');
   const lines=items.map(r=>{
    const bar=r.capacityMa>0&&r.budgetMa!=null?`<div class="eeMeter"><i class="${r.headroomMa<0?'excess':''}" style="width:${Math.min(100,100*r.budgetMa/r.capacityMa)}%"></i></div>`:'';
    return row([pickButton(r,r.net),value(r.sides),value(amt(r.peakMa,r.peakFloorMa)),value(amt(r.budgetMa,r.budgetFloorMa))+bar,value(r.limitMa),value(r.capacityMa),slack(r.headroomMa),r.assigned+' / '+value(amt(r.required,r.requiredFloor)),value(amt(r.missing,r.missingFloor)),state(r.status)],r._id===picked);
   }).join('');
   const modes=v.input.electrical.rails.modes;
   return `<div class="eeControls"><label>需求裕量 %<input id="eeMargin" type="number" step=".01" min="0" max="100" value="${s.marginPct}"></label>
   <label>额定值保留 %<input id="eeDerate" type="number" step=".01" min=".01" max="100" value="${s.deratePct}"></label>
   <label class="tick"><input id="eeN1" type="checkbox" ${s.nMinusOne?'checked':''}>单脚失效 N−1</label>
   ${btn('eeTrial','重新试算','','mini primary')}${btn('eeReset','还原条件')}${trial?btn('eeTrialSave','保存试算规则'):''}</div>
   <p class="eeMuted">${trial?'顶部为原工程结果。试算未写入工程。原条件缺脚 '+value(original.missing)+'，试算缺脚 '+value(s.missing)+'。':'每个工况分别累加，回流网按同一时刻负载合计。'} 电流单位 mA，选择网络查看限值和分边。</p>
   ${table(['网络','所在边','峰值','需求','单脚限值','可用容量','余量','已配 / 需要','缺脚','结果'],lines)}
   ${selectFacts(target)}
   <h3>各工况电流 · mA</h3>${table(['工况',...items.map(r=>r.net)],modes.map(m=>row([esc(m.name),...items.map(r=>{const x=r.modes.find(t=>t.name===m.name);return x?.complete?value(x.loadMa):'待核 · 已知 '+value(x?.knownMa)})])).join(''))}`;
  }
  function display(){
   const e=v.electrical,d=tab==='rails'&&trial?trial.review:e?.[tab],s=d?.summary;
   if(!d){
    $('#eeBody').innerHTML=`<div class="eeBox"><h3>${e?'此项缺少资料':'当前工程还没有电气检查资料'}</h3>
    <p>可从规划输入导入 electrical.json，或先打开独立演练，查看电平、回流和双向支路的输入与结果。</p>
    <div class="eeActions">${btn('eeImport','导入电气资料','','mini primary')}${btn('eeDemo','查看独立演练')}</div></div>`;return;
   }
   const level=tab==='levels',rail=tab==='rails';
   const cards=tab==='selection'?[['改选 / 数字端口',s.reselected+' / '+s.ports],['新绑定',s.newBindings],['冲突工况',s.beforeErrors+' → '+s.afterErrors],['待核工况',s.beforeUnknown+' → '+s.afterUnknown],['由冲突转为通过',s.corrected]]:level?[['通过 / 工况检查',s.matched+' / '+s.checks],['低电平最小余量',slack(s.lowSlackMv),'mV'],['高电平最小余量',slack(s.highSlackMv),'mV'],['最小灌 / 拉余量',slack(s.sinkSlackUa)+' / '+slack(s.sourceSlackUa),'µA'],['最小负载余量',slack(s.capSlackFf),'fF']]:
    rail?[[trial?'试算结果':'规划条件',state(s.status)],['负载 / 工况',s.loads+' / '+s.modes],['已配脚',value(s.assigned)],['需要脚数',value(s.required)],['缺脚',s.missing==null?'待核':value(s.missing)]]:
    [['双向通过',s.verified+' / '+s.ports],['正向通过',s.positive+' / '+s.ports],['负向通过',s.negative+' / '+s.ports],['提取支路',value(s.branches)]];
   const errs=d.issues.length?' <div class="eeFlags" role="status">'+d.issues.slice(0,40).map(i=>'<div>'+state(i.level)+' '+esc(i.message)+'</div>').join('')+(d.issues.length>40?'<p>已显示前 40 条，完整内容见核对报告。</p>':'')+'</div>':'';
   $('#eeBody').innerHTML=strip(cards)+errs+(rail?railView(d):`<p class="eeMuted">${tab==='selection'?'同一端口、方向和工况逐行对照。原来未绑定的端口不计为消除违规。点击端口查看五项余量与距离。':level?'方向以芯片为准。电平已扣除扰动和保留量，最小值只统计已知值。≤ 表示缺项时已能证明的上界。仅参考的模型或内部引脚记录 '+s.ignored+' 条。':'正向检查信号至本域电源及钳位到地，负向检查地到信号。选择端口查看支路编号与提取节点。'}</p>
   <div class="eeControls"><label class="eeFill">查找端口或单元<input id="eeSearch" value="${esc(filter)}" type="search" placeholder="${tab!=='esd'?'端口、PAD、工况或脚号':'端口、钳位、电源或脚号'}"></label>
   <label>检查结果<select id="eeFilter">${options([['all','全部'],...(tab==='selection'?[['changed','更换单元'],['new','新绑定'],['corrected','消除冲突']]:[]),['error','冲突'],['unknown','待核'],['ok','通过']],status)}</select></label><span id="eeCount" class="eeMuted"></span></div>
   <div class="eeBlock" id="eeList"></div>`)+limits([...d.notes,...e.notes])+
   `<div class="eeActions">${trial&&rail?btn('eeTrialReport','保存供电试算 JSON')+btn('eeSave','试算 CSV','data-file="rail-budget.csv"'):btn('eeSave','保存核对 JSON','data-file="electrical-audit.json"')+btn('eeSave','保存当前项 CSV','data-file="'+({levels:'interface-margins',selection:'pad-choice',rails:'rail-budget',esd:'esd-loops'})[tab]+'.csv"')}
   ${rail?btn('eeSave','工况电流 CSV','data-file="rail-modes.csv"'):''}${btn('eeRules','原始电气资料')}${btn('eeImport','编辑当前工程资料','', 'mini eeRight')}</div>`;
   if(rail){
    const changed=()=>{
     trial=null;
     const controls=$('#eeBody .eeControls');
     const prompt=document.createElement('p');prompt.className='eeMuted';
     prompt.textContent='试算条件已更改。请重新试算，或还原工程条件。';
     controls.querySelector('[data-a="eeTrialSave"]')?.remove();
     for(const node of [...$('#eeBody').children])if(node!==controls)node.remove();
     $('#eeBody').append(prompt);
     $('.msg').hidden=true;
    };
    for(const k of ['#eeMargin','#eeDerate','#eeN1'])$(k).oninput=changed;
   }else{
    filtered();
    $('#eeSearch').oninput=e=>{filter=e.target.value;picked=null;page=0;filtered()};
    $('#eeFilter').onchange=e=>{status=e.target.value;picked=null;page=0;filtered()};
   }
  }
  function render(){
   const e=v.electrical;
   show('电气预检',`<div class="ppElec" id="eeRoot">
    <div class="eeTop"><div><h3>${esc(v.input.project.name)}</h3>${e?state(e.summary.status,e.summary.errors+' 冲突 · '+e.summary.unknown+' 待核'):state('unknown','未启用')}${e?.summary.synthetic?state('unknown','合成演练'):''}</div>
    <div class="eeActions"><select id="eeSource" aria-label="资料来源">${options(samples,active)}</select>${btn('eeModel','真实库查表')}</div></div>
    ${active!=='current'?'<p class="eeMuted">独立演练，不会改动当前工程。所示数值仅供检查流程演练。</p>':''}
    <div class="eeSwitch">${views.map(([k,t])=>`<button data-a="eeTab" data-key="${k}" aria-pressed="${k===tab}">${t}${state(e?.[k]?.summary.status||'unknown')}</button>`).join('')}</div>
    <div id="eeBody"></div></div>`,{
    eeTab:b=>{tab=b.dataset.key;reset();render()},eeDemo:()=>load('checked'),eeImport:()=>ioInput('electrical'),
    eePeer:b=>ioPeerTrial(v,v.electrical[tab].rows[+b.dataset.row],active==='current',render),
    eeModel:()=>ioGpioModel(()=>render()),eeRules:()=>download('electrical.json',JSON.stringify(v.input.electrical,null,2)+'\n'),
    eeSave:b=>{const f=b.dataset.file,report=tab==='rails'&&trial?{rails:trial.review}:v.electrical;download(f,electricalFiles(report)[f])},
    eePick:b=>{
     picked=Number(b.dataset.idx);
     const box=$('#eeBody .eeTable'),top=box.scrollTop,left=box.scrollLeft;
     if(tab==='rails')display();else filtered();
     const next=$('#eeBody .eeTable');next.scrollTop=top;next.scrollLeft=left;
     next.querySelector('[aria-selected=true] button')?.focus({preventScroll:true});
    },
    eePrev:()=>{page--;picked=null;filtered()},eeNext:()=>{page++;picked=null;filtered()},
    eeTrial:()=>{
     const rules={...v.input.electrical.rails,marginPct:$('#eeMargin').valueAsNumber,deratePct:$('#eeDerate').valueAsNumber,nMinusOne:$('#eeN1').checked};
     const review=auditRailBudget(v.after.project,v.after,rules);
     trial={rules,review};display();
    },
    eeTrialSave:()=>download('electrical-trial.json',JSON.stringify({...v.input.electrical,rails:trial.rules},null,2)+'\n'),
    eeTrialReport:()=>download('rail-trial.json',JSON.stringify({name:v.input.project.name,synthetic:v.electrical.summary.synthetic,...trial},null,2)+'\n'),
    eeReset:()=>{trial=null;display()}
   },'','','large');
   $('#eeSource').onchange=e=>load(e.target.value);
   display();
  }
  render();
 }
 return {open,value,state,strip,table,row,facts,limits,btn};
})();
function ioElectrical(){ppElectricalUi.open()}
function ioPeerTrial(v,target,editable,back){
 const {port,mode,corner}=target,{state,strip,facts,btn}=ppElectricalUi;
 const source=v.input.electrical.levels.links.find(t=>t.mode===mode&&t.corner===corner&&t.ports.includes(port));
 const fields=[['traceFf','互连电容 fF'],['noiseLowMv','低电平扰动 mV'],['noiseHighMv','高电平扰动 mV'],['reserveMv','要求保留 mV'],...(mode==='input'?
  [['volMaxMv','VOL 上限 mV'],['vohMinMv','VOH 下限 mV'],['iolUa','灌电流能力 µA'],['iohUa','拉电流能力 µA'],['maxLoadFf','总负载上限 fF']]:
  [['vilMaxMv','VIL 上限 mV'],['vihMinMv','VIH 下限 mV'],['iilUa','低电平电流 µA'],['iihUa','高电平电流 µA'],['inputFf','接收电容 fF']])];
 const result=t=>t.electrical.levels.rows.find(r=>r.port===port&&r.mode===mode&&r.corner===corner),before=result(v);
 let live=null;
 function clear(){
  live=null;
  $('#epResult').innerHTML='<p class="eeMuted">点击重新规划，对比当前候选与试算结果。未修改工作台。</p>';
 }
 function calculate(){
  clear();
  const values={};
  for(const [k] of fields){
   const el=$('#ep-'+k);
   if(el.validity.badInput||!el.checkValidity())throw Error('请填写非负整数，缺少资料时留空。');
   values[k]=el.value===''?null:el.valueAsNumber;
  }
  const changed=fields.some(([k])=>(source[k]??null)!==values[k]);
  values.source=$('#epSource').value.trim()||(changed?null:source.source);
  live=trialPeer(v.input,target,values);
  const a=result(live);
  const compare=k=>esc(before[k]??'—')+' → '+esc(a[k]??'—');
  const summary=live.after.summary;
  $('#epResult').innerHTML=`<div class="eeBox">
   <div class="eeBoxHead"><h3>${compare('cell')}　${state(a.status)}</h3><span>全工程 ${summary.errors} 冲突 · ${summary.unknown} 待核</span></div>
   ${strip([['低电平 mV',compare('lowSlackMv')],['高电平 mV',compare('highSlackMv')],['灌电流 µA',compare('sinkSlackUa')],['拉电流 µA',compare('sourceSlackUa')],['负载余量 fF',compare('capSlackFf')]])}
   ${facts([['脚号',(before.pin||'—')+' → '+(a.pin||'—')],['同组其他端口保持原值',source.ports.length-1],['原生放置',live.nativeReady?'可导出':'已拦截']])}
   ${a.codes.length?'<div>'+esc(a.codes.join(' · '))+'</div>':''}
   <p class="eeMuted">${esc(live.after.issues.slice(0,3).map(i=>i.message).join(' '))}</p>
   <div class="eeActions">${btn('epRules','保存试算规则')}${btn('epReport','保存核对 JSON')}${editable?btn('epApply','将试算条件载入工作台','','mini primary'):''}</div></div>`;
 }
 show('对端与负载试算',`<div class="ppElec" id="epRoot">
  <div class="eeTop"><div><h3>${esc(port)} · ${esc(corner)} · ${mode==='input'?'芯片输入':'芯片输出'}</h3>${state(before.status,'当前候选 · '+(before.cell||'未选型'))}</div>${btn('epBack','返回电气预检')}</div>
  <p>只改变所选端口的这一项工况，重新检查整个 PAD 环。表内数值为绝对值，电容包括接收端与互连两部分。</p>
  <div class="eeControls">${fields.map(([k,t])=>`<label>${t}<input id="ep-${k}" type="number" step="1" min="0" value="${esc(source[k]??'')}"></label>`).join('')}</div>
  <div class="eeControls"><label class="eeFill">新资料来源<input id="epSource" maxlength="512" placeholder="条件更改后留空会标为待核，旧来源不会沿用"></label>
  ${btn('epRun','重新规划','','mini primary')}${btn('epReset','还原')}</div>
  <div class="eeMuted">原始资料　${esc(source.source||'待核')}。绑定或单元变化后，必须重新核对相应提取证据。</div>
  <div id="epResult" aria-live="polite"></div></div>`,{
  epRun:calculate,epReset:()=>ioPeerTrial(v,target,editable,back),epBack:back,
  epRules:()=>download('electrical-peer-trial.json',JSON.stringify(live.input.electrical,null,2)+'\n'),
  epReport:()=>download('electrical-peer-audit.json',JSON.stringify(live.electrical,null,2)+'\n'),
  epApply:()=>{if(!live||!editable)return;ioLoad(live.input)}
 },'','','large');
 $('#epRoot').oninput=clear;clear();
}
