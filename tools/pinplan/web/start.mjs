function zoom(){
 show('封装视图 · '+project.name,`<div class="zoomMap">${getDiagram().replaceAll('id="surface"','id="zoomSurface"').replaceAll('#surface','#zoomSurface')}</div><div class="note">点击管脚可返回工作台定位。管脚位置依据表中标签排列，仅作示意。</div>`,{},'','','large');
 const svg=$('.zoomMap .package');
 if(svg){svg.style.width=Math.max(570,+svg.dataset.width)+'px';svg.style.height=Math.max(550,+svg.dataset.height)+'px'}
}
function switchTab(key){mode=key;resetFilters();tableBar();drawTable(true)}
const actions={
 ...iopActions,...bondActions,...powerActions,...oaActions,...multiActions,...landActions,...regionActions,...dualActions,...tolActions,...projActions,...spActions,...swActions,...lpActions,...csActions,...amActions,...reachActions,...anActions,
 projects,undo:()=>undo(),redo:()=>undo(true),zoom,help,import:()=>physical&&bondTab==='planner'?ioInput():importDialog(),export:()=>physical&&bondTab==='planner'?ioExport():exportDialog(),audit:rtlDialog,
 ports:()=>switchTab('ports'),pins:()=>switchTab('pins'),add:()=>editRow(mode==='ports',-1),
 edit:(_,i)=>editRow(mode==='ports',i),pinEdit:()=>editRow(false,project.pins.findIndex(p=>p.pin===selectedPin)),
 lock:(_,i)=>updatePort(i,{locked:!project.ports[i].locked},project.ports[i].locked?'已解锁':'已锁定绑定'),
 bind:(_,i)=>bindDialog(i),batch:batchDialog,suggest:suggestDialog,
 prev:()=>{page--;drawTable();$('#scroll').scrollTop=0},next:()=>{page++;drawTable();$('#scroll').scrollTop=0},
 locate:b=>locate(+b.dataset.index),issuePrev:()=>{issuePage--;drawChecks()},issueNext:()=>{issuePage++;drawChecks()},
 report:()=>download('report.json',artifacts(project)['report.json'])
};
document.addEventListener('click',e=>{
 try{
  const a=e.target.closest('[data-a]'),row=e.target.closest('[data-row]'),pin=e.target.closest('[data-pin]');
  const wire=e.target.closest('[data-bond]');
  if(wire&&!a){
   if(modal.open)modal.close();
   selectBond(wire.dataset.bond,true,wire.dataset.wire);return;
  }
  if(pin){
   if(modal.open)modal.close();
   $('#tip').hidden=true;
   const pad=project.pins[+pin.dataset.pin];
   const index=project.ports.findIndex(p=>p.name===selectedPort);
   if(mode==='ports'&&index>=0&&!project.ports[index].locked&&!pinTaken(pad.pin)&&pad.kind!=='reserved'&&
      $('tbody .selected')&&filtered().includes(index))mapBinding(index,pad);
   else focusPin(pad.pin,null,mode==='pins');
   return;
  }
  if(a){
   if(a.disabled)return;
   if(a.dataset.a==='close'){modal.close();return}
   const fn=(modal.open?dialogActions:actions)[a.dataset.a];
   if(fn){if(modal.open)$('.msg').hidden=true;fn(a,row?+row.dataset.row:-1)}
  }else if(row)chooseRow(+row.dataset.row);
 }catch(e){showError(e)}
});
document.addEventListener('keydown',e=>{
 const marker=e.target.closest('[data-a="ioPick"],[data-a="powerPin"],[data-a="oaPin"],[data-a="oaRow"],[data-a="winRow"],[data-a="multiRow"],[data-a="anRow"],[data-a="amRow"],[data-a="csRow"],[data-a="lpRow"],[data-a="spRow"],[data-a="projRow"],[data-a="dualRow"],[data-a="landRow"],[data-a="landDot"]');
 if(marker&&!e.target.closest('button')&&['Enter',' '].includes(e.key)){e.preventDefault();marker.dispatchEvent(new MouseEvent('click',{bubbles:true}));return}
 const wire=e.target.closest('[data-bond]');
 if(wire&&!e.target.closest('button')&&['Enter',' '].includes(e.key)){e.preventDefault();wire.dispatchEvent(new MouseEvent('click',{bubbles:true}));return}
 const pin=e.target.closest('[data-pin]');
 if(pin&&['Enter',' '].includes(e.key)){e.preventDefault();pin.dispatchEvent(new MouseEvent('click',{bubbles:true}));return}
 if(modal.open||e.target.matches('input,textarea,select'))return;
 if((e.ctrlKey||e.metaKey)&&['z','y'].includes(e.key.toLowerCase())){
   e.preventDefault();undo(e.shiftKey||e.key.toLowerCase()==='y');
 }
});
document.addEventListener('pointermove',e=>{
 const el=e.target.closest('[data-pin]'),tip=$('#tip');
 if(!el||modal.open||e.pointerType==='touch'){tip.hidden=true;return}
 tip.textContent=pinInfo(+el.dataset.pin);tip.hidden=false;
 tip.style.left=Math.max(3,Math.min(e.clientX+16,innerWidth-tip.offsetWidth-8))+'px';
 tip.style.top=Math.max(3,Math.min(e.clientY+16,innerHeight-tip.offsetHeight-8))+'px';
});
window.addEventListener('scroll',()=>$('#tip').hidden=true,true);
window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue=true}});
for(const i of document.querySelectorAll('[data-i]'))i.outerHTML=icon(i.dataset.i);
$('#layout').onchange=e=>{layout=e.target.value;drawMap()};
for(const k of ['#query','#bank','#state'])$(k).oninput=()=>{page=0;drawTable();$('#scroll').scrollTop=0};
const smallScreen=matchMedia('(max-width:540px)');
function searchHint(){$('#query').placeholder=smallScreen.matches?'搜索端口或脚号':'搜索端口、管脚或 PAD'}
smallScreen.addEventListener('change',searchHint);searchHint();render();
if(ioStart){
 if(location.hash==='#caravel-ring')ioRealRing();
 if(['#native','#native-upload','#native-mismatch'].includes(location.hash))ioNativeReview(location.hash);
 if(pcbLaunch.has(location.hash)){
  const key=location.hash;
  if(key==='#pcb-copper')ioPCBCopper();
  else if(key==='#pcb-orange'||key==='#pcb-tt')ioPCBCase(key==='#pcb-orange'?'oc21':'qfn22');
  else if(key==='#pcb-upload'||key==='#pcb-check')ioPCBEditor(null,key==='#pcb-check'?'standalone':'project');
  else ioPCB();
 }
 if(bindingLaunch.has(location.hash))ioBindingReview();
 if(location.hash==='#exchange')ioExchangeReview();
 if(['#package','#board','#reset-chain'].includes(location.hash))ioPackageReview(location.hash==='#reset-chain'?6:60,null,location.hash==='#board'?'board':location.hash==='#reset-chain'?'reset':'map');
 if(eeLaunch.has(location.hash))ioElectrical();
 if(location.hash==='#pad-choice')ppElectricalUi.open('selection');
 if(location.hash==='#gpio-paths')ioGpioPaths();
 if(location.hash==='#gpio-model')ioGpioModel(ioSky);
 if(location.hash==='#mpw7')ioProgrammed();
 if(location.hash==='#io-sites')ioEndpointReview();
 if(location.hash==='#supply-paths')ioSupplyReview();
 if(location.hash==='#clamp-paths')ioClampReview();
 if(location.hash==='#q-top')ioUpperSupply();
 if(location.hash==='#q-rails')ioSupplyReview('rails');
 if(location.hash==='#lengths')ioLengthReview();
 if(location.hash==='#rewire')ioAccessStudy(()=>ioEndpointReview(),'strict-1',2,true);
}
