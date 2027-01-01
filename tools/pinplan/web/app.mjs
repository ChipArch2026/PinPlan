const $=s=>document.querySelector(s), modal=$('#modal');
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const ib=(a,i,title,extra='',disabled=false)=>`<button class="icon ${extra}" data-a="${a}" title="${title}" aria-label="${title}" ${disabled?'disabled':''}>${icon(i,16)}</button>`;
const options=(items,selected)=>items.map(item=>{
 const [key,title]=Array.isArray(item)?item:[item,item||'未声明'];
 return `<option value="${esc(key)}" ${selected===key?'selected':''}>${esc(title)}</option>`;
}).join('');
const multiStart=!['#pins','#asic','#power','#oa','#windows'].includes(location.hash);
const landingStart=multiStart&&location.hash!=='#multi';
const dualStart=landingStart&&!['#landing','#regions'].includes(location.hash);
const projStart=dualStart&&!['#dual','#tolerance'].includes(location.hash);
const spacingStart=projStart&&location.hash!=='#projection';
const sweepStart=spacingStart&&location.hash!=='#spacing';
const loopStart=sweepStart&&location.hash!=='#sweep';
const spaceStart=loopStart&&location.hash!=='#loop';
const prismStart=spaceStart&&location.hash!=='#space';
const assemblyStart=prismStart&&location.hash!=='#prism';
const reachStart=assemblyStart&&location.hash!=='#assembly';
const anchorStart=reachStart&&location.hash!=='#reach';
const ioStart=anchorStart&&location.hash!=='#anchor';
const eeLaunch=new Map([['#electrical','checked'],['#electrical-faults','faults'],['#electrical-missing','missing'],['#electrical-reserve','reserve']]);
const pcbLaunch=new Map([['#pcb','checked'],['#pcb-missing','missing'],['#pcb-short','short'],['#pcb-locked','locked'],['#pcb-revision','revision'],['#pcb-upload','checked'],['#pcb-tt','checked'],['#pcb-orange','checked'],['#pcb-copper','checked'],['#pcb-check','checked']]);
const bindingLaunch=new Map([['#binding','checked'],['#binding-missing','missing'],['#binding-shortage','shortage']]);
let ioSpec=ioStart?(pcbLaunch.has(location.hash)?pcbExample(pcbLaunch.get(location.hash)):bindingLaunch.has(location.hash)?bindingExample(bindingLaunch.get(location.hash)):location.hash==='#pad-choice'?selectionExample():eeLaunch.has(location.hash)?electricalExample(ppBuiltinOA,eeLaunch.get(location.hash)):location.hash==='#isolation'?isolationExample(ppBuiltinOA):location.hash==='#planner'?plannerExample(ppBuiltinOA):['#broken','#unverified','#ring','#native','#native-upload','#native-mismatch','#caravel-ring'].includes(location.hash)?ringExample(ppBuiltinOA,location.hash==='#broken'?'broken':location.hash==='#unverified'?'missing':'linked'):domainExample(ppBuiltinOA,location.hash==='#bridge'?'bridged':location.hash==='#no-proof'?'missing':'linked')):null;
let swOn=sweepStart;
let oaMode=['#oa','#windows'].includes(location.hash),oaAudit=null;
let powerMode=location.hash==='#power',planning=null;
let physical=multiStart||location.hash==='#asic',geometry=null;
let selectedWire=anchorStart?'B17A':spaceStart?'B17B':sweepStart?'B17A':spacingStart?'B26A':projStart?'B08':landingStart?'B04B':multiStart?'B04A':'';
let project=ioStart?ioSpec.project:anchorStart?anchorExample(ppMultiOA,ppMultiTable):reachStart?reachExample(ppMultiOA,ppMultiTable):assemblyStart?assemblyExample(ppMultiOA,ppMultiTable):prismStart?prismExample(ppMultiOA,ppMultiTable):spaceStart?spaceExample(ppMultiOA,ppMultiTable):loopStart?loopExample(ppMultiOA,ppMultiTable):sweepStart?sweepExample(ppMultiOA,ppMultiTable):spacingStart?spacingExample(ppMultiOA,ppMultiTable):projStart?projectionExample(ppMultiOA,ppMultiTable):dualStart?(location.hash==='#dual'?dualExample(ppMultiOA,ppMultiTable):toleranceExample(ppMultiOA,ppMultiTable)):landingStart?(location.hash==='#landing'?landingExample(ppMultiOA,ppMultiTable):regionExample(ppMultiOA,ppMultiTable)):multiStart?multiExample(ppMultiOA,ppMultiTable):oaMode?(location.hash==='#oa'?oaExample(ppBuiltinOA):windowExample(ppWindowOA,ppWindowTable)):powerMode?powerExample():physical?bondExample():example(), sample=true, dirty=false, issues=[], pinById,users,wireUse,portMarks,pinMarks;
let selectedPort=sweepStart?'VDD33':spacingStart?'VSS2':projStart?'din[3]':multiStart?'VDD18':oaMode?'test_en':powerMode?'VDD18':physical?'test_en':'uart_tx',selectedPin=sweepStart?'17':spacingStart?'26':projStart?'8':multiStart?'4':oaMode?'2':powerMode?'4':physical?'2':'F5',layout='',mode='ports',page=0,issuePage=0;
let back=[],forward=[],toastTimer,dialogActions={},files={};
const pageSize=80;
function toast(message){
 clearTimeout(toastTimer);$('#toast').textContent=message;$('#toast').hidden=false;
 toastTimer=setTimeout(()=>$('#toast').hidden=true,3200);
}
function show(title,body,actions={},submit='',extra='',cls=''){
  dialogActions=actions;modal.className=cls;
  modal.innerHTML=`<div class="modalHead"><h2 id="modalTitle">${esc(title)}</h2>${ib('close','close','关闭')}</div>
    <div class="body">${body}</div><div class="msg" role="alert" hidden></div>
    ${submit||extra?`<div class="foot">${extra}<div class="group"><button data-a="close">取消</button>${submit?`<button class="primary" data-a="submit">${submit}</button>`:''}</div></div>`:''}`;
  if(!modal.open)modal.showModal();
  modal.scrollTop=0;$('#tip').hidden=true;$('#toast').hidden=true;
}
function showError(e){
 if(!modal.open)return toast(e.message);
 $('.msg').hidden=false;$('.msg').textContent=e.message;$('.msg').scrollIntoView({block:'nearest'});
}
function snapshot(){return {ioSpec,ioView:bondTab==='planner',tolWorst,swOn,anView:bondTab==='anchors',anKey,anReverse,amView:bondTab==='assembly',amMode,amPeer,csView:bondTab==='space',csPeer,lpView:bondTab==='loops',lpPeer,spView:bondTab==='spacing',spPeer,projView:bondTab==='projection',dualView:bondTab==='dual',landingView:bondTab==='landing',project,selectedPort,selectedPin,selectedWire,layout,mode,sample,dirty,physical,powerMode,powerTab,railIndex,pathIndex,zoneIndex,oaMode,oaTab,oaFilter,oaQuery}}
function restore(snap){
 ({project,selectedPort,selectedPin,selectedWire,layout,mode,sample,dirty,physical,powerMode,powerTab,railIndex,pathIndex,zoneIndex,oaMode,oaTab,oaFilter,oaQuery}=snap);
 clearBondFilters();ioSpec=snap.ioSpec;if(snap.ioView)bondTab='planner';swOn=!!(snap.swOn&&project.wireSweep);tolWorst=snap.tolWorst??true;if(snap.anView){bondTab='anchors';anReset(snap.anKey,snap.anReverse)}if(snap.amView){bondTab='assembly';resetAssembly(snap.amMode,snap.amPeer)}if(snap.csView){bondTab='space';resetSpace();csPeer=snap.csPeer||''}if(snap.lpView){bondTab='loops';resetLoops();lpPeer=snap.lpPeer||''}if(snap.spView){bondTab='spacing';resetSpacing();spPeer=snap.spPeer||''}if(snap.projView){bondTab='projection';resetProjFilters()}if(snap.dualView){bondTab='dual';resetDualFilters()}if(snap.landingView){bondTab='landing';resetLandFilters()}resetFilters();render(true);
}
function commit(raw,msg,where={},reset=false){
 const next=normalizeProject(raw);
 back.push(snapshot());if(back.length>25) back.shift();forward=[];
 project=next;dirty=true;
 swOn=!!(project.wireSweep&&(where.swOn??swOn));
 if('physical'in where||'powerMode'in where)oaMode=false;
 if('physical'in where){physical=where.physical;powerMode=false}
 if('powerMode'in where){powerMode=where.powerMode;if(powerMode)physical=false}
 if(reset)clearBondFilters();
 if(where.landingView){bondTab='landing';physical=true;oaMode=powerMode=false;resetLandFilters()}
 if(where.dualView&&project.die){tolWorst=true;bondTab='dual';physical=true;oaMode=powerMode=false;resetDualFilters()}
 if(where.projView&&project.projection){bondTab='projection';physical=true;oaMode=powerMode=false;resetProjFilters()}
 if(where.spView&&project.wireSpacing){bondTab='spacing';physical=true;oaMode=powerMode=false;resetSpacing()}
 if(where.lpView&&project.wireLoops){bondTab='loops';physical=true;oaMode=powerMode=false;resetLoops()}
 if(where.csView&&project.packageSpace){bondTab='space';physical=true;oaMode=powerMode=false;resetSpace();csPeer=where.structure||''}
 if(where.amView&&project.assembly){bondTab='assembly';physical=true;oaMode=powerMode=false;resetAssembly(where.amMode,where.amPeer)}
 if(where.anView&&project.anchors){bondTab='anchors';physical=true;oaMode=powerMode=false;anReset(where.anKey,where.anReverse)}
 if('ioSpec'in where)ioSpec=where.ioSpec;
 if(where.ioView){bondTab='planner';physical=true;oaMode=powerMode=false}
 if('oaMode'in where){oaMode=where.oaMode;if(oaMode)physical=powerMode=false}
 if(where.resetPower)resetOAView();
 if(where.oaTab){resetOAView();oaTab=where.oaTab}
 if(where.resetPower)resetPowerView();
 if(Object.hasOwn(where,'sample'))sample=where.sample;
 if(where.mode)mode=where.mode;
 if('wire'in where)selectedWire=where.wire;
 if('port'in where)selectedPort=where.port;
 if('pin'in where)selectedPin=where.pin;
 if('layout'in where)layout=where.layout;
 if('dirty'in where)dirty=where.dirty;
 if(reset)resetFilters();
 modal.close();issuePage=0;render(reset);if(msg)toast(msg);
}
function changeProject(raw,isSample=false,modified=false){
 const p=normalizeProject(raw);
 const problems=analyze(p),firstIssue=(p.assembly&&problems.find(x=>x.code.startsWith('ASSEMBLY_')&&x.wires?.length))||(p.packageSpace&&problems.find(x=>x.code.startsWith('SPACE_')&&x.wires?.length))||problems.find(x=>x.ports.length);
 const padByPin=new Map(p.pins.map(r=>[r.pin,r.pad]));
 const pick=(firstIssue?.code==='ASSEMBLY_PAIR'&&firstIssue.wires[1])||firstIssue?.wires?.[0]||p.oa?.wires?.find(w=>padByPin.get(w.pin)!==w.pad)?.wire||p.oa?.wires?.[0]?.wire||'';
 const first=p.ports.find(r=>r.name===firstIssue?.ports[0]) || p.ports[0];
 commit(p,'已打开 '+p.name,{ioSpec:null,port:first?.name||'',pin:first?.pin||p.pins[0]?.pin||'',layout:'',mode:'ports',sample:isSample,dirty:modified,wire:pick,physical:!!p.asic,landingView:!!p.landing,dualView:!!p.die,projView:!!p.projection,anView:!!p.anchors,amView:!!p.assembly,amMode:p.assembly&&(p.assembly.xy==null||p.assembly.lidZ==null||firstIssue?.structureId||p.name==='Bridge_Reach32')?'details':undefined,amPeer:firstIssue?.structureId,csView:!!p.packageSpace,lpView:!!p.wireLoops,spView:!!p.wireSpacing,swOn:!!p.wireSweep,powerMode:!p.landing&&!!p.policy&&!p.oa?.openings,oaMode:!p.landing&&!!p.oa&&(!p.asic||!p.oa.openings),oaTab:p.oa?.windows?'windows':'compare',resetPower:true},true);
}
function undo(redo=false){
 const src=redo?forward:back,dst=redo?back:forward;
 if(!src.length)return;
 dst.push(snapshot());restore(src.pop());toast(redo?'已重做':'已撤销');
}
function resetFilters(){
 $('#query').value='';$('#state').value='';$('#bank').value='';page=0;
}
function mark(map,ids,level){for(const id of ids)if(map.get(id)!=='error')map.set(id,level)}
function render(focus=false){
 ({issues,geometry,planning,oaAudit}=assessProject(project));
 if(project.anchors)issues.push(...anIssues(project,geometry));
 issues.sort((a,b)=>Number(b.level==='error')-Number(a.level==='error'));
 pinById=new Map(project.pins.map(p=>[p.pin,p]));users=new Map();pinMarks=new Map();portMarks=new Map();
 for(const r of project.ports) if(r.pin){if(!users.has(r.pin))users.set(r.pin,[]);users.get(r.pin).push(r)}
 // A wire can occupy a spare lead without creating a second logical port.
 wireUse=new Map();
 for(const w of project.oa?.wires||[]){
  if(!wireUse.has(w.pin))wireUse.set(w.pin,[]);
  wireUse.get(w.pin).push(w.wire);
 }
 for(const i of issues){mark(portMarks,i.ports,i.level);mark(pinMarks,i.pins,i.level)}
 const s=overview(project,issues);
 $('#project').innerHTML=`<div class="projectName"><button class="plain" data-a="projects" title="切换示例、新建或重命名工程"><span class="ellipsis">${esc(project.name)}</span>${icon('down')}</button>
 ${sample?'<span class="tag">示例工程</span>':''}${dirty?'<small title="导出工程 JSON 可保存进度" style="white-space:nowrap">未保存</small>':''}
 <div class="history">${ib('undo','undo','撤销 Ctrl+Z','',!back.length)}${ib('redo','redo','重做 Ctrl+Y','',!forward.length)}</div></div>
 <div class="stats"><span class="group">${physical&&bondTab==='planner'?'原方案 ':''}已分配 <b>${s.assigned} / ${s.ports}</b><span class="track"><div style="width:${100*s.assigned/(s.ports||1)}%"></div></span></span><i class="sep"></i>
 <span class="group ${s.errors?'error':''}">${icon('error',16)}${s.errors} 项${project.assembly?'冲突或风险':'冲突'}</span><span class="group ${s.unknowns?'unknown':''}">${icon('warn',16)}${s.unknowns} 项待定</span></div>`;
 $('.workspace').hidden=physical||powerMode||oaMode;$('#oaSpace').hidden=!oaMode;
 if(!oaMode)$('#oaSpace').replaceChildren();
 $('#bondSpace').hidden=!physical;$('#powerSpace').hidden=!powerMode;
 if(!powerMode)$('#powerSpace').replaceChildren();
 for(const b of document.querySelectorAll('.viewTabs button')){
   if(b.dataset.a==='landing')b.textContent=project.projection?'键合联检':project.die?'双端联检':'封装落点';
   const active=b.dataset.a===(oaMode?'oa':powerMode?'power':physical?(bondTab==='planner'?'ioPlan':['dual','landing','projection','spacing','loops','space','assembly','anchors'].includes(bondTab)?'landing':'physical'):'logical');
   b.classList.toggle('active',active);b.setAttribute('aria-pressed',String(active));
 }
 if(oaMode){$('#bondSpace').replaceChildren();renderOA()}
 else if(powerMode){$('#bondSpace').replaceChildren();renderPower()}
 else if(physical)renderBonds(focus);
 else{$('#bondSpace').replaceChildren();layoutOptions();drawMap();tableBar();drawTable(focus)}
 $('#checks').hidden=physical&&bondTab==='planner';
 if(!$('#checks').hidden)drawChecks();
}
function tableBar(){
 const ports=mode==='ports';
 $('#tabs').innerHTML=[['ports','端口约束'],['pins','封装管脚']].map(([key,title])=>`<button class="${mode===key?'active':''}" data-a="${key}">${title}<span class="count">${project[key].length}</span></button>`).join('');
 $('#tableActions').innerHTML=`${ports?`<button class="mini tint" data-a="suggest">${icon('auto',16)}自动分配</button>`:''}<button class="mini" data-a="add">${icon('plus',15)}添加${ports?'端口':'管脚'}</button>`;
 const b=$('#bank'),s=$('#state');
 b.innerHTML=options([['','全部 Bank'],...Array.from(new Set(project.pins.map(r=>r.bank).filter(Boolean))).map(n=>['bank:'+n,'Bank '+n]),['?','无 Bank']],b.value);
 s.innerHTML=options([['','全部状态'],['error','有冲突'],['unknown','待定'],['free',ports?'未分配':'空闲'],['used','已分配'],ports?['locked','已锁定']:['reserved','保留']],s.value);
}
function filtered(){
 const q=$('#query').value.trim().toLowerCase(),bank=$('#bank').value,st=$('#state').value,ports=mode==='ports';
 const out=[];
 project[mode].forEach((r,i)=>{
  const pin=ports?pinById.get(r.pin):r;
  if(bank && (bank==='?'?pin?.bank:pin?.bank!==bank.slice(5)))return;
  const used=ports?!!pin:pinTaken(r.pin);
  const flag=ports?portMarks.get(r.name):pinMarks.get(r.pin);
  if(st==='free'&&(used||r.kind==='reserved')||st==='used'&&!used||st==='locked'&&!r.locked||
    st==='reserved'&&r.kind!=='reserved'||['unknown','error'].includes(st)&&st!==flag)return;
  if(q && ![r.name,r.pin,pin?.pad,r.standard,r.standards,r.pair,labels[r.kind],!ports&&pinOwner(r.pin)].filter(Boolean).join(' ').toLowerCase().includes(q))return;
  out.push(i);
 });
 return out;
}
function drawTable(focus=false){
 const ports=mode==='ports',indices=filtered(),data=project[mode];
 const active=indices.findIndex(i=>ports?data[i].name===selectedPort:data[i].pin===selectedPin);
 if(focus && active>=0)page=Math.floor(active/pageSize);
 const pages=Math.ceil(indices.length/pageSize)||1;
 page=Math.min(page,pages-1);
 const heads=ports?['端口名','方向','管脚','Bank','IO 标准','电压','操作']:['管脚','PAD','类型','Bank','电压','绑定端口','操作'];
 $('thead').innerHTML='<tr>'+heads.map((h,i)=>`<th class="${i===3?'optional':''}">${h}</th>`).join('')+'</tr>';
 $('tbody').innerHTML=indices.slice(page*pageSize,(page+1)*pageSize).map(i=>{
  const r=data[i],p=ports?pinById.get(r.pin):r,name=ports?r.name:r.pin;
  const flag=(ports?portMarks:pinMarks).get(name)||(!ports&&!pinTaken(name)?'idle':'');
  const selected=ports?selectedPort===name:selectedPin===name;
  const cell=(value,cls='')=>`<td class="${cls}" title="${esc(value)}">${esc(value||'—')}</td>`;
  const pinButton=`<button class="binding ${flag}" data-a="bind" title="${r.locked?'请先解锁':'修改管脚分配'}" ${r.locked?'disabled':''}><span class="ellipsis">${esc(r.pin||'未分配')}</span>${icon(r.locked?'lock':'down',12)}</button>`;
  return `<tr data-row="${i}" class="${selected?'selected':''}" aria-selected="${selected}"><td class="id" title="${esc(name)}"><i class="dot ${flag}"></i>${esc(name)}</td>
   ${ports?`<td><span class="dir ${r.direction||r.kind}">${r.direction?role(r):['power','ground'].includes(r.kind)?labels[r.kind]:'—'}</span></td><td>${pinButton}</td>`:cell(r.pad,'mono')+cell(labels[r.kind])}
   ${cell(p?.bank,'optional mono')}${ports?cell(r.standard||(!['io','clock'].includes(r.kind)?labels[r.kind]:''),'mono')+cell(volt(r.voltage)):cell(volt(r.voltage))+cell(pinOwner(r.pin),'mono')}
   <td><div class="group">${ports?ib('lock',r.locked?'lock':'unlock',r.locked?'解锁绑定':'锁定绑定',r.locked?'locked':'unlocked'):''}${ib('edit','edit',ports?'编辑端口':'编辑管脚')}</div></td></tr>`;
 }).join('')||'<tr><td class="empty" colspan="7">没有匹配项，请调整筛选或添加记录。</td></tr>';
 $('#pages').innerHTML=`<span>${indices.length===data.length?'共 '+data.length+' 个'+(ports?'端口':'管脚'):'匹配 '+indices.length+' / '+data.length+' 项'}</span>
 <div class="group">${ports?'<button class="link" data-a="audit" style="font-size:12px">核对 RTL</button><button class="link" data-a="batch" style="font-size:12px">批量设置</button>':''}${pages>1?ib('prev','left','上一页','',!page)+`${page+1} / ${pages}`+ib('next','right','下一页','',page===pages-1):''}</div>`;
 if(focus){
  const sc=$('#scroll'),row=$('tbody .selected');
  sc.scrollTop=row?row.offsetTop-$('thead').offsetTop-sc.clientHeight/2:0;
 }
}
function drawChecks(){
 const {errors:err,unknowns:pending}=overview(project,issues);
 const count=40;
 issuePage=Math.min(issuePage,Math.max(0,Math.ceil(issues.length/count)-1));
 $('#checks').innerHTML=`<div class="bar"><div class="group"><h2>${icon('list',19)}约束检查</h2>${err?`<span class="pill error">${project.assembly?'冲突或风险':'冲突'} ${err}</span>`:''}${pending?`<span class="pill unknown">待定 ${pending}</span>`:''}</div>
 <div class="group">${issues.length>count?ib('issuePrev','left','上一组','',issuePage===0)+`<small>${issuePage+1}/${Math.ceil(issues.length/count)}</small>`+ib('issueNext','right','下一组','',(issuePage+1)*count>=issues.length):''}<button class="link mini" data-a="report">${icon('export',15)}检查报告</button></div></div>
 <div class="issueList">${issues.slice(issuePage*count,(issuePage+1)*count).map((i,n)=>`<div class="issue"><span class="pill ${i.level}">${icon(i.level==='error'?'error':'warn',14)}${i.level==='error'?((i.originalCode||i.code).startsWith('ASSEMBLY_')?'风险':'冲突'):'待定'}</span><span>${esc(i.message)}</span><span class="mono ellipsis" title="${esc(i.ports.join(' / ')||i.pins.join(' / '))}">${esc(i.ports.join(' / ')||i.pins.join(' / '))}</span><button class="link" data-a="locate" data-index="${issuePage*count+n}">定位${icon('right',14)}</button></div>`).join('')||`<div class="success">${icon('ok')} 当前表内未发现冲突或待定项。请继续核对目标器件与封装手册。</div>`}</div>`;
}
function focusPin(id,port,preferPins=false){
 const p=port||assignments(id)[0];
 mode=p&&!preferPins?'ports':'pins';selectedPort=p?.name||'';selectedPin=id;
 resetFilters();drawMap();tableBar();drawTable(true);
 if(innerWidth<=880) $('.grid').scrollIntoView({block:'nearest'});
}
function chooseRow(i){
 const p=project[mode][i];selectedPort=p.name||'';selectedPin=p.pin;
 drawMap();drawTable();
}
function locate(index){
 const issue=issues[index];
 const code=issue.originalCode||issue.code;
 if(code.startsWith('ANCHOR_'))return anOpen(issue.anchorKey,issue.heightWire);
 if(project.assembly&&code.startsWith('ASSEMBLY_')){
  const pair=code==='ASSEMBLY_PAIR'&&issue.wires?.length===2;
  const wire=issue.wires?.[pair?1:0];
  if(code==='ASSEMBLY_INCOMPLETE'&&wire)amLocateMissing(wire);
  else openAssembly(wire,pair?'pairs':issue.structureId?'details':'rows',pair?issue.wires[0]:issue.structureId);
  $('#amFocus').scrollIntoView({block:'nearest'});return;
 }
 if(project.packageSpace&&code.startsWith('SPACE_')){
  openSpace(issue.wires?.[0],issue.structureId||'');$('#csFocus').scrollIntoView({block:'nearest'});return;
 }
 if(project.wireLoops&&code.startsWith('LOOP_')){
  if(code==='LOOP_ORPHAN')return lpData();
  openLoops(issue.wires?.[0],issue.code==='BOND_TRUNCATED'?'':issue.wires?.[1]);$('#lpFocus').scrollIntoView({block:'nearest'});return;
 }
 if(project.wireSweep&&code.startsWith('SWEEP_')){
  if(code==='SWEEP_ORPHAN')return swData();
  swOn=true;openSpacing(issue.wires?.[0],issue.code==='BOND_TRUNCATED'?'':issue.wires?.[1]);$('#spFocus').scrollIntoView({block:'nearest'});return;
 }
 if(project.wireSpacing&&code.startsWith('SPACING_')){
  swOn=false;
  if(code==='SPACING_ORPHAN')return spData();
  openSpacing(issue.wires?.[0],issue.code==='BOND_TRUNCATED'?'':issue.wires?.[1]);$('#spFocus').scrollIntoView({block:'nearest'});return;
 }
 if(project.projection&&code.startsWith('PROJ_')){
  openProjection(issue.wires?.[0]);$('#projFocus').scrollIntoView({block:'nearest'});return;
 }
 if(project.tolerances&&code.startsWith('TOL_')){
  if(code==='TOL_RULE_ORPHAN')return tolData();
  tolWorst=true;return locateDual(issue);
 }
 if(project.die&&(code.startsWith('DIE_')||code.startsWith('LAND_')&&issue.wires?.some(w=>geometry.dual.rows.some(r=>r.wire===w))))return locateDual(issue);
 if((issue.originalCode||issue.code).startsWith('LAND_'))return locateLanding(issue);
 if(project.oa?.openings&&geometry&&issue.scope==='asic'&&(issue.wires?.length||/^(WIRE_|MULTI_|WINDOW_|OPENING_)/.test(issue.code)))return locateMulti(issue);
 if(issue.code.startsWith('WINDOW_')&&project.oa)return locateWindow(issue);
 if(issue.scope==='oa')return locateOA(issue);
 if(issue.scope==='policy')return locatePower(issue);
 if(issue.scope==='asic')return locateBond(issue);
 if(physical||powerMode||oaMode){oaMode=physical=powerMode=false;render(true)}
 if(!issue.ports.length&&!issue.pins.length)return importDialog();
 const r=project.ports.find(p=>issue.ports.includes(p.name));
 const pinIssue=['PAD_CONFLICT','BANK_VOLTAGE'].includes(issue.code)||issue.message.startsWith('管脚 ')&&issue.code.endsWith('_MISSING');
 focusPin(r?.pin||issue.pins[0],r,pinIssue);
 if(issue.code==='PIN_CONFLICT'){
  $('#state').value='error';$('#query').value=issue.pins[0];drawTable(true);
 }
 $('.grid').scrollIntoView({block:'nearest'});
}
