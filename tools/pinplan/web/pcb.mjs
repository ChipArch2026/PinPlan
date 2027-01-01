const ppPCBUI=(()=>{
 const {btn,state,strip,table,row}=ppElectricalUi;
 const cases=[['qfn22','QFN 2.2'],['wlcspA2','WLCSP A2'],['swap','交换两脚'],['qfn32','错用 3.2'],['oc21','OrangeCrab 新版'],['oc20','旧版'],['ocReplace','新表配旧板'],['ocOpen','缺串阻依据']];
 const badge=s=>s==='unlisted'?state('neutral','未列入'):state(s);
 const endpoint=t=>t?t.board+' / '+(t.ref?t.ref+'.'+t.pin:t.net):'—';
 const changeName={renamed:'换网',added:'新增',removed:'移除',connected:'接网',disconnected:'脱网'};
 const step=(title,value,sub='',className='')=>`<div class="pcStep ${className}"><small>${esc(title)}</small><b>${esc(value||'—')}</b><span>${esc(sub)}</span></div>`;
 function path(r,device,orig){
  const chain=[step('芯片端口',r.port,r.locked?'已锁定':orig?.pin!==r.pin?'原脚 '+(orig?.pin||'—'):'绑定未变'),
   step(device.board+' · 封装脚',device.ref+'.'+(r.pin||'?'),r.net||'缺少网名')];
  for(const item of r.path){
   if(item.type==='mate'){
    chain.push(step('跨板配对',item.from.ref+'.'+item.from.pin+' → '+item.to.ref+'.'+item.to.pin,item.from.board+' → '+item.to.board,'pcMate'));
   }else chain.push(step('串联 · '+item.ohm+' Ω',item.from.ref+' · '+item.from.pin+' → '+item.to.pin,item.from.net+' → '+item.to.net,'pcPart'));
  }
  if(r.matched!==true&&r.listed)chain.push(step('未证实路径',r.available.length?'可达 '+r.available.join(' / ')+' 脚':'请核对资料','','pcFail'));
  if(r.target)chain.push(step('要求到达',endpoint(r.target),r.targetNet||'未知',r.status==='error'?'pcFail':'pcGoal'));
  return '<div class="pcChain">'+chain.join('<i aria-hidden="true">→</i>')+'</div>';
 }
 function boardBar(pcb){
  return '<div class="pcBoards">'+pcb.boards.map(b=>`<span title="${esc(b.source)}"><b>${esc(b.id)}</b>　${esc(b.revision)} · ${b.contacts.length} 个触点</span>`).join('')+'<span>'+pcb.links.length+' 组跨板配对</span></div>';
 }
 function view({pcb,before,after,change,title,scope,details,focus,key,kind='project',trial,edit,back,downloadFiles,restore,resolution}){
  const sample=kind==='sample',project=kind==='project',preview=!!trial,rows=after.rows,s=after.summary;
  const old=new Map(before.rows.map(r=>[r.port,r]));
  const dirty=r=>old.get(r.port)?.pin!==r.pin||old.get(r.port)?.net!==r.net;
  const moved=rows.filter(dirty).length,active=focus||after.issues.find(i=>i.port)?.port||rows.find(t=>t.path.length>1)?.port||rows.find(t=>t.path.length)?.port;
  let index=Math.max(0,rows.findIndex(t=>t.port===active)),page=0;
  const n=change?.changes.length||0;
  const fixed=change?.fixed,impacts=fixed?.impacts||[];
  const stateNames={lost:'失配',restored:'恢复',changed:'路径或条件变化',added:'新增目标',removed:'移除目标'};
  const impactGrid=impacts.length?`<details class="pcReverse" id="pcImpact" ${fixed.counts.lost?'open':''}>
   <summary>固定旧${fixed.basis==='candidate'?'候选':'原始绑定'}复核　${fixed.before.passed} → ${fixed.after.passed}　·　失配 ${fixed.counts.lost} 个</summary>
   <p>保持原脚号复查新资料。上方的原绑定与候选统计均使用本次资料。变动超过 100 条时请下载完整影响表。</p>
   ${table(['端口','固定脚','影响','原目标网','新目标网','原因'],impacts.slice(0,100).map(t=>row([esc(t.port),esc(t.pin),esc(stateNames[t.state]),esc(t.originalTargetNet||'—'),esc(t.targetNet||'—'),esc(t.reason||'—')])).join(''))}
  </details>`:'';
  const changeGrid=n?`<details id="pcChanged"><summary>触点变化 · 共 ${n} 处</summary>
   <p>${change.versions.map(v=>esc(v.board+'　'+(v.original||'—')+' → '+(v.revision||'—')+'　'+v.changed+' 处')).join('　·　')}。按板号、位号、脚号比较。更名也计入换网。</p>
   ${table(['板号','触点','变化','原网络','新网络'],change.changes.slice(0,200).map(t=>row([esc(t.board),esc(t.ref+'.'+t.pin),esc(changeName[t.state]),esc(t.originalNet??'—'),esc(t.net??'—')])).join(''))}
   ${n>200?'<p>仅显示前 200 处。可下载完整变更表。</p>':''}</details>`:'';
  const base=sample?btn('pcExit','返回联合规划')+btn('pcUse','在独立核对中编辑','','mini tint'):btn('pcEdit','编辑板图与目标','','mini tint')+btn('pcExit',preview?'放弃试算':project?'独立核对':'返回联合规划');
  const intro=sample?`<div class="pcCases">${cases.map(([k,t])=>btn('pcCase',t,'data-case="'+k+'" aria-pressed="'+(k===key)+'"')).join('')}</div>`:'';
  const status=after.issues.length?'需复核':sample||!project?'所选信号通过':'板级预检通过';
  const actions={
   pcCase:b=>ioPCBCase(b.dataset.case,back),
   pcExit:back,pcEdit:edit,pcUse:restore,
   pcTT:()=>ioPCBCase('qfn22',()=>reopen()),pcOC:()=>ioPCBCase('oc21',()=>reopen()),
   pcCu:()=>ioPCBCopper(details?.find(t=>t.port===rows[index].port)?.gpio??22,key==='wlcspA2'?key:'qfn22',()=>reopen()),
   pcPick:b=>select(+b.dataset.i),pcNext:()=>{page++;grid()},pcPrev:()=>{page--;grid()},
   pcDownload:()=>{const name=$('#pcExport').value;download(name,files[name])},
   submit:()=>{
    if(!project||!preview||!trial.ready)throw Error('候选尚未通过，不能应用。');
    iopView='after';iopPick=rows[index]?.port||'';
    commit(trial.input.project,'已保存板级规则，原管脚不变。可另行应用候选。',{ioView:true,ioSpec:trial.input});
   }
  };
  const reopen=()=>view({pcb,before,after,change,title,scope,details,focus:rows[index]?.port,key,kind,trial,edit,back,downloadFiles,restore,resolution});
  const files=downloadFiles?downloadFiles():pcbAuditFiles(pcb,before,after,change);
  const reverse=project?null:resolution||resolvePCBSignals(pcb,rows.filter(t=>t.listed).map(({port,pin})=>({port,pin})));
  if(reverse){
   Object.assign(files,pcbResolutionFiles(reverse));
   if(resolution&&resolution.equal===null)delete files['pcb-assignments.csv'];
  }
  const inferred=!reverse?'':!reverse.complete?'存在冲突或待核，不提供完整反查表。':reverse.equal===null?'每条已列信号都有唯一可达脚号。':reverse.equal?'反查的 '+reverse.signals.length+' 条信号与原表一致。':'与反查结果有 '+reverse.difference.length+' 条差异。';
  const reviewNote=project&&preview?(trial.ready?'试算通过。保存规则只会重新规划，应用管脚仍需单独确认。':'试算未通过。请修正问题后再保存规则。'+(trial.after.issues[0]?.message||'')):scope;
  show(sample?'真实板卡 · 只读对照':project?'PCB 联合规划 · '+pcb.project:'独立信号核对 · '+pcb.project,`
   <div id="ppPCB" class="ppElec pcRoot">
   ${intro}
   <div class="eeTop"><div><h3>${esc(title)}</h3>${state(s.status,status)}</div><div class="eeActions">${base}</div></div>
   ${strip([[project?'原绑定 → 候选':'通过 / 已列',project?before.summary.passed+' → '+s.passed+' <small>/ '+s.listed+'</small>':s.passed+' / '+s.listed],['冲突 / 待核',s.errors+' / '+s.unknown],[project?'脚号或网名变化':'触点变化',project?moved:n],['板图触点',s.contacts]])}
   ${boardBar(pcb)}
   <p class="pcSummary">${esc(reviewNote)}</p>
   ${after.issues.length?`<details class="pcWarnings"><summary>${esc(after.issues[0].message)}　·　全部 ${after.issues.length} 项</summary>${after.issues.slice(0,100).map(t=>'<p>'+esc(t.code+' · '+t.message)+'</p>').join('')}${after.issues.length>100?'<p>更多项目请下载问题表。</p>':''}</details>`:''}
   ${reverse?`<details class="pcReverse" ${reverse.equal===false?'open':''}><summary>从端口目标反查　·　${esc(inferred)}</summary>
    <p>未用原脚号参与推导。${reverse.complete?'可下载 pcb-derived-signals.csv。':''}${esc(reverse.scopeNote)}</p>
    ${reverse.loops.map(c=>'<p>循环错位　'+c.map(t=>esc(t.port+'　'+t.originalPin+' → '+t.derivedPin)).join('　·　')+'</p>').join('')}
    ${reverse.difference.length?table(['端口','原脚','反查脚'],reverse.difference.slice(0,100).map(t=>row([esc(t.port),esc(t.originalPin||'—'),esc(t.derivedPin||'—')])).join('')):''}
   </details>`:''}
   ${impactGrid}${changeGrid}
   <section class="pcTrace">
    <div class="eeTop"><div><label>追踪端口 <select id="pcPort">${options(rows.map(t=>t.port),rows[index]?.port)}</select></label><span id="pcBadge"></span></div>
    <div class="eeActions">${!sample?btn('pcTT','载板对照')+btn('pcOC','OrangeCrab'):''}${!sample||['qfn22','wlcspA2','swap'].includes(key)?btn('pcCu',sample?'看原板铜线':'固定板铜线图'):''}</div></div>
    <div id="pcTraceBody"></div>
   </section>
   <div class="eeTop"><div class="eeActions"><input id="pcSearch" type="search" aria-label="搜索端口、网络或位号" placeholder="查端口、网名或位号">
   <select id="pcFilter" aria-label="筛选结果">${options([['all','全部端口'],['bad','冲突与待核'],['moved','脚号或网名变化'],['series','经过串阻'],['unlisted','未列入']],'all')}</select></div>
   <div class="eeActions"><select id="pcExport" aria-label="下载文件">${options(Object.keys(files),'pcb-connectivity.csv')}</select>${btn('pcDownload','下载')}</div></div>
   <div id="pcGrid"></div><div class="eeActions" id="pcPager"></div>
   <p>按资料核对逻辑连接。串阻不合并两侧网名，不推断固件、装配、铜线导通或电气裕量。${esc(pcb.source)}</p></div>`,
   actions,project&&preview&&trial.ready?'仅保存规则并重新规划':'','','large');
  const matches=(r,filter,q)=>(filter==='all'||filter==='bad'&&['unknown','error'].includes(r.status)||filter==='moved'&&dirty(r)||filter==='series'&&r.path.some(t=>t.type==='resistor')||filter===r.status)&&
   (!q||[r.port,r.pin,r.net,r.targetNet,endpoint(r.target),r.target?.net,...r.path.flatMap(p=>[p.from.ref,p.to.ref])].join(' ').toLowerCase().includes(q));
  function grid(){
   const f=$('#pcFilter').value,q=$('#pcSearch').value.trim().toLowerCase();
   const list=rows.map((r,i)=>[r,i]).filter(([r])=>matches(r,f,q));
   const size=60,end=Math.ceil(list.length/size);
   page=Math.min(page,Math.max(0,end-1));
   $('#pcGrid').innerHTML=table(['端口','原脚','当前脚','芯片侧网络','目标触点 / 网','可达脚','结果'],list.slice(page*size,(page+1)*size).map(([t,i])=>row([
    btn('pcPick',t.port,'data-i="'+i+'"'),esc(old.get(t.port)?.pin||'—'),esc(t.pin||'—'),esc(t.net||'—'),esc(endpoint(t.target)),esc(t.available.join(' / ')||'—'),badge(t.status)
   ],i===index)).join(''));
   $('#pcPager').innerHTML='共 '+list.length+' 条'+(end>1?btn('pcPrev','上一页',page?'':'disabled')+(page+1)+' / '+end+btn('pcNext','下一页',page+1===end?'disabled':''):'');
  }
  function select(i){
   const t=rows[i];if(!t)return;
   index=i;$('#pcPort').value=t.port;$('#pcBadge').innerHTML=badge(t.status);
   const detail=details?.find(d=>d.port===t.port),record=old.get(t.port);
   const extras=[...t.also.map(a=>[a.matched?'并接相符':'并接待查',endpoint(a.target)+' · '+(a.net||'—')])];
   if(detail?.line)extras.push(['LPF 第 '+detail.line+' 行',[detail.symbol,detail.ioType,detail.pull].filter(Boolean).join(' · ')]);
   if(detail?.gpio!=null)extras.push(['载板 GPIO',detail.gpio]);
   if(t.target?.net)extras.push(['要求网络',t.target.net]);
   if(t.allowed.length)extras.push(['板图与封装共同允许',t.allowed.join(' / ')]);
   if(t.path.some(p=>p.source))extras.push(['串阻依据',t.path.map(p=>p.source).filter(Boolean).join(' · ')]);
   $('#pcTraceBody').innerHTML=path(t,pcb.device,record)+(t.reason?'<p class="pcReason">'+esc(t.reason)+'</p>':'')+
    '<div class="pcMeta">'+extras.map(([name,v])=>'<span>'+esc(name)+' <b>'+esc(v)+'</b></span>').join('')+'</div>';
   grid();
  }
  $('#pcPort').onchange=e=>select(e.target.selectedIndex);
  $('#pcFilter').onchange=$('#pcSearch').oninput=()=>{page=0;grid()};
  select(index);
 }
 async function checked(fn){
  const owner=modal.firstChild;
  try{
   if(!globalThis.crypto?.subtle)throw Error('浏览器不支持本地数据核验。请用近期版本 Chrome 或 Edge 打开原始离线页。');
   const data=await verifyPCBData({tt:ppTTPCB,demo:ppTtDemo,orange:ppOrangeCrab,lands:ppPCBLands,copper:ppCopper},async text=>{
    const v=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));
    return Array.from(new Uint8Array(v),n=>n.toString(16).padStart(2,'0')).join('');
   });
   if(owner===modal.firstChild)fn(data);
  }catch(e){if(owner===modal.firstChild)showError(e)}
 }
 return {view,checked};
})();
function ioPCBCase(key='qfn22',back=()=>ioPCB()){
 ppPCBUI.checked(data=>{
  const r=pcbReference(key,data);
  ppPCBUI.view({...r,kind:'sample',back,downloadFiles:()=>pcbReferenceFiles(r),
   restore:()=>ioPCBEditor({pcb:r.pcb,entries:r.entries},'standalone',()=>ioPCBCase(key,back))});
 });
}
function ioPCB(trial=null,change=null,retry=null){
 const v=trial||iopResult,pcb=v.input.pcb;
 if(!pcb)return ioPCBEditor();
 const scope='按'+(pcb.scope==='all'?'全部端口':'已列端口')+'核对。'+(v.ready?'规划预检通过，可回到主界面应用候选。':'整体候选受限，请同时核对封装、库与电气要求。');
 const reference=location.hash==='#pcb-revision'&&!trial&&pcb.project==='Bridge_PCB32'&&pcb.source===pcbExample().pcb.source?pcbExample().pcb:null;
 ppPCBUI.view({pcb,before:v.before.pcb,after:v.after.pcb,title:'从芯片脚到板端接口',scope,trial,change:change||(reference?pcbRevisionImpact(reference,pcb,v.input.project,v.input.binding,v.before.rows):null),
  edit:retry||(()=>ioPCBEditor({pcb})),back:trial?()=>ioPCB():()=>ioPCBEditor(null,'standalone')});
}

// The buffer belongs to this editor session. Importing files or opening a
// reference never mutates the current planner. Only the successful preview
// can pass a normalized workspace to commit().
function ioPCBEditor(seed=null,mode='project',onExit=null){
 const {btn,table,row}=ppElectricalUi;
 const w=iopResult.input,independent=mode==='standalone',original=seed?.pcb||(!independent?w.pcb:null);
 const baseline=seed?.baseline||(!independent?w.pcb:original),baselineEntries=seed?.baselineEntries||seed?.entries;
 const entry=independent?seed?.entries:null;
 const buffer=structuredClone(original||{schema:'pinplan-pcb/1',project:independent?'':w.project.name,source:'',scope:'all',device:{board:'PCB1',ref:'U1'},boards:[],rows:[],links:[]});
 const draft={
  targets:pcbTableCSV('targets',buffer.rows),
  links:pcbTableCSV('links',buffer.links),
  assignments:pcbTableCSV('assignments',entry||[]),netlist:'',rules:''
 };
 let rowEdit=null;
 let slot=0,tab='netlist',busy=false,failed=false,refs='';
 const tabs=[['netlist','板图或触点表'],['targets','端口目标'],['links','跨板配对'],...(independent?[['assignments','信号绑定']]:[]),['rules','整份 PCB 规则']];
 const hint={
  netlist:'支持 .kicad_pcb、KiCad D/E 的 .net 以及 ref,pin,net 三列表。空网表示明确无连接。文件只在本机读取。',
  targets:'每行给出 port,board,ref,pin,net。可按位号与脚号或按网名定位。series 填电阻数组，also 填并接触点数组。按接口定义填写。',
  links:'每行给出 boardA,refA,pinA,boardB,refB,pinB。单板只留表头。不会按同名网络自动跨板。',
  assignments:'只保留表头可从板端目标反查。提供原表时只对照信号。每行给出 port,pin，脚号与端口分别唯一。电源地请改用完整规划工程。',
  rules:'导入 pinplan-pcb/1 JSON 会替换本次编辑的板表与目标。独立核对的信号绑定另行填写。'
 };
 const current=()=>buffer.boards[slot];
 const save=()=>{
  buffer.device.board=$('#pcDeviceBoard').value.trim();buffer.device.ref=$('#pcDevice').value.trim();
  buffer.source=$('#pcSource').value.trim();buffer.scope=$('#pcScope').value;
  if(independent)buffer.project=$('#pcProject').value.trim();
  draft[tab]=$('#pcText').value;
  refs=$('#pcRefs').value;
 };
 const field=(id,label,v,extra='')=>`<label>${label}<input id="${id}" value="${esc(v)}" ${extra}></label>`;
 const exit=onExit||(()=>{if(w.pcb)ioPCB();else modal.close()});
 const ensure=()=>{
  if(rowEdit)throw Error('请先写入或放弃当前行。');
  if(busy)throw Error('文件仍在读取。');
  if(failed)throw Error('上一次读取失败。请重新选择文件或手动编辑。');
 };
 function loadBoard(){
  const b=current();
  $('#pcPlateId').value=b?.id||(!buffer.boards.length?buffer.device.board:'');
  $('#pcRevision').value=b?.revision||'';
  $('#pcBoardSource').value=b?.source||'';
  $('#pcRefs').value=refs='';
  draft.netlist='';failed=false;
  if(tab==='netlist')$('#pcText').value='';
  boardList();
 }
 function boardList(){
  const b=current();
  $('#pcBoardList').innerHTML=options([...buffer.boards.map((p,i)=>[String(i),p.id+' · '+p.revision+' · '+p.contacts.length+' 触点']),[String(buffer.boards.length),'+ 添加一张板']],String(slot));
  $('#pcPlateId').readOnly=!!b;
  $('#pcBrowse').hidden=$('#pcFanControls').hidden=!b;
  $('#pcFanPanel').hidden=true;
  const devices=[...new Set(b?.contacts.map(c=>c.ref)||[])].sort((a,b)=>a.localeCompare(b,'en',{numeric:true}));
  $('#pcReference').innerHTML=options(devices,devices.includes(buffer.device.ref)?buffer.device.ref:devices[0]);
  $('#pcBoardCount').textContent='已载入 '+buffer.boards.length+' 张板，'+buffer.boards.reduce((n,t)=>n+t.contacts.length,0)+' 个触点';
  $('#pcContactPreview').innerHTML=b?table(['位号','脚号','网络'],b.contacts.slice(0,8).map(c=>row([esc(c.ref),esc(c.pin),esc(c.net??'无网')])).join('')):'';
  $('#pcBoardName').textContent=b?'将替换 '+b.id:'新增板';
 }
 let fanData=null;
 function fanout(){
  if(!current())return;
  fanData=pcbFanout(current().contacts,$('#pcReference').value);
  $('#pcFanPanel').hidden=false;
  const byNet=new Map(fanData.nets.map(g=>[g.net,g]));
  const showList=()=>{
   const q=$('#pcFanQuery').value.trim().toLowerCase(),filter=$('#pcFanFilter').value;
   const found=new Set(q?fanData.nets.filter(t=>t.peers.some(p=>(p.ref+'.'+p.pin).toLowerCase().includes(q))).map(t=>t.net):[]);
   const seen=fanData.rows.filter(t=>(filter==='all'||filter===t.state)&&(!q||found.has(t.net)||[t.pin,t.net].join(' ').toLowerCase().includes(q)));
   $('#pcFanStats').textContent=seen.length+' / '+fanData.rows.length+' 脚 · '+fanData.counts.nc+' 个无网 · 只查已载入的本板资料。表内最多显示 100 行，每行 8 个端子。';
   $('#pcFanGrid').innerHTML=table(['脚号','本板网络','本器件同网其他脚','外部数','同网端子'],seen.slice(0,100).map(t=>{
    const peers=byNet.get(t.net)?.peers||[];
    return row([esc(t.pin),esc(t.net??'无网'),t.sameDevice,t.external,esc(peers.slice(0,8).map(p=>p.ref+'.'+p.pin).join('、')+(peers.length>8?'…':''))]);
   }).join(''));
  };
  $('#pcFanFilter').onchange=$('#pcFanQuery').oninput=showList;showList();
 }
 function renderTab(){
  $('#pcText').value=draft[tab];
  $('#pcText').placeholder=hint[tab];
  $('#pcHint').textContent=hint[tab];
  $('#pcBoardArea').hidden=tab!=='netlist';
  $('#pcApplySource').hidden=!['netlist','rules'].includes(tab);
  $('#pcApplySource').textContent=tab==='netlist'?'读取并暂存板图':'载入规则到编辑器';
  $('#pcMake').hidden=tab!=='targets'||independent;
  $('#pcRow').hidden=!['targets','links','assignments'].includes(tab);
  $('#pcBoardName').hidden=tab!=='netlist';
  $('#pcErase').hidden=tab!=='rules'&&tab!=='netlist';
  $('#pcText').setAttribute('aria-label',tabs.find(v=>v[0]===tab)[1]);
  $('#pcFile').accept=tab==='netlist'?'.kicad_pcb,.net,.csv,.tsv,.txt':tab==='rules'?'.json':'.csv,.tsv,.txt';
  for(const el of modal.querySelectorAll('[data-a="pcTab"]'))el.setAttribute('aria-pressed',el.dataset.key===tab?'true':'false');
 }
 function insertBoard(){
  ensure();save();
  const id=$('#pcPlateId').value.trim(),revision=$('#pcRevision').value.trim(),source=$('#pcBoardSource').value.trim();
  if(!id||!revision||!source)throw Error('请先填好板号、版本和板图来源。');
  if(!current()&&(buffer.boards.length>=16||buffer.boards.some(b=>b.id===id)))throw Error('板号已存在或板数超过 16。');
  if(!draft.netlist.trim())throw Error('请先选择或粘贴一份新的板图。');
  const data=parsePCBSource(draft.netlist,refs.trim()?refs.split(/[,，]/).map(s=>s.trim()):undefined);
  const old=current();
  if(buffer.boards.reduce((s,b)=>s+b.contacts.length,0)-(old?.contacts.length||0)+data.contacts.length>65536)throw Error('触点合计过多，请按器件位号筛选。');
  buffer.boards[slot]={id,revision,source,format:data.format,contacts:data.contacts};
  loadBoard();
  const s=data.stats;
  $('#pcHint').textContent='暂存成功 · '+id+' / '+data.format+' · '+s.components+' 个器件 · '+data.contacts.length+' 个触点 · 无网 '+s.unconnected+' · 合并重复脚 '+(s.mergedPads||0)+' · 筛选排除 '+(s.excludedContacts||0)+' 个触点。';
  $('#pcBrowse').open=true;
 }
 function review(){
  ensure();save();
  if(draft.rules.trim()||draft.netlist.trim())throw Error('还有未暂存的板图或整份规则，请先读取，或清空对应输入框。');
  if(current()&&($('#pcRevision').value.trim()!==current().revision||$('#pcBoardSource').value.trim()!==current().source||refs.trim()))throw Error('板图版本、来源或筛选条件已修改，请载入对应板图。');
  const pcb=normalizePCB({...buffer,rows:parsePCBTable(draft.targets,'targets'),links:parsePCBTable(draft.links,'links')});
  const changes=baseline?comparePCBInputs(baseline,pcb):null;
  if(!independent){
   const v=evaluateIO({...w,pcb});
   const diff=baseline?pcbRevisionImpact(baseline,pcb,w.project,w.binding,iopResult.ready?iopResult.after.rows:iopResult.before.rows,iopResult.ready?'candidate':'original'):null;
   ioPCB(v,diff,()=>ioPCBEditor({pcb,baseline},'project',exit));
  }else{
   const infer=draft.assignments.trim()===pcbTableCSV('assignments',[]).trim();
   const entries=infer?null:parsePCBTable(draft.assignments,'assignments');
   const resolution=resolvePCBSignals(pcb,entries);
   const after=infer?resolution.audit:reviewPCBPorts(pcb,entries);
   const before=baseline&&baselineEntries?reviewPCBPorts(baseline,baselineEntries):after;
   const redo=()=>ioPCBEditor({pcb,entries,baseline,baselineEntries},'standalone',exit);
   ppPCBUI.view({pcb,before,after,resolution,change:changes,kind:'standalone',title:infer?'从板端目标反查信号脚':'逐项对照信号绑定',scope:after.scopeNote,edit:redo,back:exit});
  }
 }
 show(independent?'独立核对 · 不写入工程':'编辑 PCB 接口 · '+w.project.name,`<div class="ppElec pcRoot" id="pcEditor">
  <div class="eeTop"><div><h3>${independent?'板图、接口目标与信号表':'先定义芯片，再导入各板和接口要求'}</h3></div>
  <div class="eeActions">${btn('pcExit','返回')+btn('pcTT','载板案例')+btn('pcOC','OrangeCrab')+(!independent?btn('pcSolo','独立核对'):'')}</div></div>
  <div class="pcFields">
  ${independent?field('pcProject','对照名称',buffer.project,'placeholder="如 控制卡 A"'):''}
  ${field('pcDeviceBoard','芯片所在板号',buffer.device.board)}${field('pcDevice','芯片位号',buffer.device.ref)}
  <label>核对范围<select id="pcScope">${options([['all','全部端口'],['listed','仅列出端口']],buffer.scope)}</select></label>
  ${field('pcSource','接口依据及版本',buffer.source,'placeholder="如 接口定义 B 版"')}</div>
  <div class="pcCases">${tabs.map(([k,t])=>btn('pcTab',t,'data-key="'+k+'"')).join('')}</div>
  <div id="pcBoardArea">
   <div class="eeTop"><div><label>编辑板卡 <select id="pcBoardList"></select></label><span id="pcBoardCount"></span></div></div>
   <div class="pcFields">
    ${field('pcPlateId','板号','')+field('pcRevision','板图版本','','placeholder="如 r0.2.1"')+field('pcBoardSource','板图来源','','placeholder="文件名或图号"')+field('pcRefs','筛选位号，可留空','','placeholder="如 U1,J1,R1"')}
   </div>
   <div class="eeActions" id="pcFanControls"><label>按位号查去向 <select id="pcReference"></select></label>${btn('pcFanOpen','查同网端子')+btn('pcFanFile','去向 JSON')}</div>
   <div id="pcFanPanel" hidden><div class="eeActions"><input id="pcFanQuery" type="search" placeholder="查脚号、网名或外部端子" aria-label="查同网去向"><select id="pcFanFilter" aria-label="按连接情况筛选">${options([['all','全部脚'],['nc','明确无网'],['alone','未见其他器件'],['shared','本器件多脚共网'],['linked','已见外接端子']],'all')}</select></div><p id="pcFanStats"></p><div id="pcFanGrid"></div></div>
   <details id="pcBrowse"><summary>查看前 8 个触点</summary><div id="pcContactPreview"></div>${btn('pcContacts','下载本板全部触点')}</details>
  </div>
  <p id="pcHint" role="status"></p>
  <div class="eeTop"><div class="eeActions"><input type="file" id="pcFile" aria-label="读取文件"><span id="pcBoardName"></span></div><div class="eeActions">
   <button class="mini" id="pcErase" data-a="pcErase">清空待载入内容</button>
   <button class="mini tint" id="pcRow" data-a="pcRow">逐行编辑</button>
   <button class="mini" id="pcMake" data-a="pcMake">生成端口模板</button>
   <button class="mini tint" id="pcApplySource" data-a="pcApplySource">读取并暂存板图</button></div></div>
  <section id="pcRowBody" hidden></section>
  <textarea id="pcText" spellcheck="false" wrap="off"></textarea>
  <p>脚号按原文匹配，01 与 1 不同。导入单张板后请暂存，再切换板卡。目标和配对表在试算时一起读取。${independent?'只填目标、信号绑定保留表头可反查。此模式不生成实施脚本。':'未列端口仅在限定范围内保留原绑定。'}</p>
 </div>`,{
  pcExit:exit,pcTT:()=>ioPCBCase('qfn22',exit),pcOC:()=>ioPCBCase('oc21',exit),pcSolo:()=>ioPCBEditor(null,'standalone',exit),
  pcRow:()=>{
   ensure();save();
   const closeRow=()=>{
    rowEdit=null;$('#pcRowBody').hidden=true;$('#pcRowBody').innerHTML='';
    $('#pcText').readOnly=false;$('#pcFile').disabled=false;$('#pcMake').disabled=false;$('#pcRow').disabled=false;
   };
   rowEdit=ioPCBRow(tab,draft[tab],buffer,independent?[]:w.project.ports.map(t=>t.name),(csv,count)=>{
    draft[tab]=csv;closeRow();renderTab();$('#pcHint').textContent='已写入草稿，共 '+count+' 行。试算时统一校验。';
   },closeRow);
   $('#pcRowBody').hidden=false;$('#pcText').readOnly=true;$('#pcFile').disabled=true;$('#pcMake').disabled=true;$('#pcRow').disabled=true;
  },
  pcRowCancel:()=>rowEdit.cancel(),pcRowSave:()=>rowEdit.save(),
  pcFanOpen:fanout,pcFanFile:()=>{if(current())download('pcb-fanout.json',pcbFanoutFiles(pcbFanout(current().contacts,$('#pcReference').value))['pcb-fanout.json'])},
  pcContacts:()=>{if(current())download('pcb-contacts.csv',pcbTableCSV('contacts',current().contacts))},
  pcTab:b=>{ensure();save();tab=b.dataset.key;renderTab()},
  pcErase:()=>{if(busy)return;failed=false;draft[tab]='';$('#pcText').value='';$('#pcHint').textContent=hint[tab];if(tab==='netlist')loadBoard()},
  pcMake:()=>{
   save();
   if(draft.targets.trim()&&draft.targets.trim()!==pcbTableCSV('targets',[]).trim())throw Error('已有目标内容。请先备份并清空后再生成。');
   draft.targets=pcbTableCSV('targets',w.project.ports.map(t=>({port:t.name,target:{board:buffer.device.board}})));
   renderTab();$('#pcHint').textContent='请根据独立接口资料补充每行的目标位号与脚号，或填写相应网名。';
  },
  pcApplySource:()=>{
   if(tab==='netlist')return insertBoard();
   ensure();save();const pcb=normalizePCB(parsePlanningJSON(draft.rules));
   if(!independent&&pcb.project!==w.project.name)throw Error('板级规则与当前工程名不一致。');
   const entries=independent&&draft.assignments.trim()!==pcbTableCSV('assignments',[]).trim()?parsePCBTable(draft.assignments,'assignments'):null;
   ioPCBEditor({pcb,entries,baseline,baselineEntries},mode,exit);
  },
  submit:review
 },independent?'反查或核对信号':'试算板级候选','','large');
 loadBoard();renderTab();
 $('#pcReference').onchange=()=>{if(!$('#pcFanPanel').hidden)fanout()};
 $('#pcBoardList').onchange=e=>{
  try{
   ensure();save();
   if(draft.netlist.trim())throw Error('有未暂存的板图。请先暂存或清空。');
   slot=+e.target.value;loadBoard();
  }catch(err){e.target.value=String(slot);showError(err)}
 };
 $('#pcText').oninput=()=>{failed=false};
 $('#pcFile').onchange=async e=>{
  const owner=e.target,f=owner.files[0];if(!f)return;
  busy=true;owner.disabled=true;$('#pcText').readOnly=true;
  try{
   if(f.size>32*1024*1024)throw Error('文件超过 32 MiB，请按器件拆分。');
   const content=new TextDecoder('utf-8',{fatal:true}).decode(await f.arrayBuffer());
   if(!owner.isConnected||!modal.open)return;
   if(!content.trim())throw Error('文件为空。');
   if(tab==='netlist'){
    $('#pcBoardSource').value=f.name;
    if(current())$('#pcRevision').value='';
   }
   draft[tab]=content;$('#pcText').value=content;
   $('#pcHint').textContent=f.name+' · '+f.size.toLocaleString('zh-CN')+' 字节 · '+hint[tab];
   failed=false;$('.msg').hidden=true;
  }catch(err){failed=true;if(owner.isConnected&&modal.open)showError(err)}
  finally{busy=false;owner.disabled=false;owner.value='';if(owner.isConnected)$('#pcText').readOnly=false}
 };
}

