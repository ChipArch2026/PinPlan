// Bind the latest independent evidence to the exact candidate, including undo.
// Submitting a shorter set of checks cannot discard a failed layer.
const ppNativeGate=(()=>{
 const records=new Map();
 const key=()=>JSON.stringify([iopResult.input.project.name,iopResult.native.rows,!!iopResult.input.domains]);
 const current=()=>records.get(key());
 function output(data=current()?.data||{}){
  return ioArtifacts(ioCurrent(),data.first,data.metal,data.saved,data.stream);
 }
 function record(next){
  const k=key(),prior=records.get(k);
  const data={...prior?.data,...next};
  const out=output(data),r=out.report;
  const ok=r.readback?.ok!==false&&r.saved?.ok!==false&&r.metal?.observed?.ok!==false;
  records.set(k,{data,ok});ioRefresh();return out;
 }
 return {record,current,blocked:()=>current()?.ok===false,output};
})();
function ioNativeReview(mode=''){
 const {btn,state,strip,table,row,facts}=ppElectricalUi;
 const cached=ppNativeGate.current()?.data;
 const demo=['#native','#native-mismatch'].includes(mode);
 let result,source='',page=0,picked=0,seq=0;
 const limit=30;
 const offset=t=>t.origin.some((x,i)=>2*x!==t.box[i]+t.box[i+2]);
 function open(){
  show('原生 PAD 环交接',`<div class="ppElec" id="nrRoot">
   <div class="eeTop"><div><h3>${esc(iopResult.input.project.name)}</h3><span>放置记录　→　OA 独立复开　→　流文件</span></div>
   <div class="eeActions">${btn('nrReal','Caravel 版图对照')+btn('nrExport','导出与脚本','','mini tint')}</div></div>
   <details id="nrFiles"><summary>选择同一候选的回读文件</summary>
   <p>在独立测试单元执行 create-ring.il。退出后，用另一进程加载 verify-saved.il 并把复开结果写入新 TSV。流文件可用 stream/read_stream.py 在本地提取。</p>
   <div class="nrInputs">${[['first','1　放置 TSV'],['saved','2　复开 TSV'],['stream','3　流文件 JSON · 可选']].map(([k,v])=>`<label>${v}<input type="file" id="nr-${k}" accept=".${k==='stream'?'json':'tsv'},.txt"></label>`).join('')}</div>
   <div class="eeActions">${btn('nrRun','核对当前候选','','mini primary')}<span id="nrHint" role="status">文件留在本机。同一候选已核对的流文件会保留，选新文件可替换。</span></div></details>
   <div id="nrReport"></div>
  </div>`,{
   nrReal:()=>ioRealRing(()=>{open();if(result)render()}),nrExport:()=>ioExport(),nrRun:run,
   nrSave:b=>download(b.dataset.file,result.files[b.dataset.file]),
   nrPick:b=>{picked=+b.dataset.i;grid();$('#nrDetail').scrollIntoView({block:'nearest'})},
   nrPrev:()=>{page--;grid()},nrNext:()=>{page++;grid()}
  },'','','large');
  $('#nrFiles').open=!result;
  for(const field of document.querySelectorAll('#nrFiles input'))field.onchange=()=>{
   seq++;$('#nrReport').replaceChildren();result=null;
   $('#nrHint').textContent='已更换输入。核对后才会更新导出所用的记录。';
   $('#nrRoot [data-a="nrRun"]').disabled=false;
   $('#nrRoot [data-a="nrExport"]').disabled=true;
  };
 }
 async function run(){
  const id=++seq,root=$('#nrRoot'),button=$('#nrRoot [data-a="nrRun"]');
  const valid=()=>id===seq&&root.isConnected;
  button.disabled=true;
  try{
   const data={};
   for(const k of ['first','saved','stream']){
    const f=$('#nr-'+k).files[0];
    if(!f&&k==='stream')continue;
    if(!f||!f.size||f.size>16*1024*1024)throw Error('请选择放置与复开 TSV，每份文件需非空且不超过 16 MiB。');
    data[k]=new TextDecoder('utf-8',{fatal:true}).decode(await f.arrayBuffer());
    if(!valid())return;
   }
   accept(data,'本地文件');
  }catch(e){if(valid())$('#nrHint').textContent=e.message}
  finally{if(valid())button.disabled=false}
 }
 function accept(data,label){
  result=ppNativeGate.record(data);source=label;
  $('#nrFiles').open=false;
  $('#nrHint').textContent='重新选择文件可再次核对。';
  $('#nrRoot [data-a="nrExport"]').disabled=false;
  render();
 }
 function render(){
  const {saved:r,metal}=result.report,s=r.summary,a=r.stream;
  const bad=[...r.issues,...(metal?.observed?.issues||[])];
  const ok=!ppNativeGate.blocked();
  const byPad=new Set(bad.map(x=>x.pad));
  picked=r.rows.findIndex(t=>t.differences.length||byPad.has(t.pad));
  if(picked<0)picked=Math.max(0,r.rows.findIndex(t=>offset(t)));
  page=Math.floor(picked/limit);
  const title=r.target?[r.target.lib,r.target.cell,r.target.view].map(esc).join(' / '):'复开记录无效';
  $('#nrReport').innerHTML=`<div class="nrStatus ${ok?'':'nrBad'}"><div class="eeActions">${state(ok?'ok':'error',ok?'本次核对一致':'存在差异 · 已暂停实施')}<strong>${title}</strong></div>
    <p>${esc(source)}　·　${s.masters} 种主单元${r.dbuPerUm?'　·　网格 '+Number((1000*r.gridDBU/r.dbuPerUm).toFixed(6))+' nm':''}</p>
    ${bad.slice(0,4).map(x=>'<div>'+esc(x.message)+'</div>').join('')}
   </div>${strip([['OA 一致',s.matched+' / '+s.expected],['原点偏离中心',r.rows.filter(offset).length],['流文件匹配',a?a.matched+' / '+a.count:'未核'],['流文件有名称',a?a.named:'—']])}
   <p class="nrCaption">${!a?'未取得有效的流文件核对结果。':a.identity?'流文件保留名称，已逐实例核对变换。':'流文件名称不完整。无名引用仅按唯一几何匹配，身份以 OA 记录为准。'} 仅复核放置，未验证布线、ESD 或工艺规则。</p>
   <div id="nrDetail"></div>
   <div class="eeActions">${[['saved-audit.json','核对报告'],['saved-instances.csv','实例 CSV'],['native-plan.json','原生坐标 JSON']].filter(([k])=>result.files[k]).map(([k,v])=>btn('nrSave',v,'data-file="'+k+'"')).join('')}</div>
   <div class="eeActions nrFind"><input type="search" id="nrQuery" aria-label="搜索实例或主单元" placeholder="查实例或主单元"><select id="nrGroup" aria-label="筛选实例">${options([['all','全部实例'],['changed','有差异'],['offset','原点偏离中心'],['pad','信号与电源 PAD'],['corner','角单元'],['filler','填充单元']],'all')}</select><span id="nrCount"></span><div class="eeActions" id="nrPages"></div></div>
   <div id="nrList"></div>`;
  $('#nrQuery').oninput=$('#nrGroup').onchange=()=>{page=0;grid(true)};
  grid();
 }
 function grid(reset=false){
  const r=result.report.saved,g=$('#nrGroup').value,q=$('#nrQuery').value.toLowerCase().trim();
  const by=new Map((r.stream?.rows||[]).map(t=>[t.pad,t.by]));
  const diff=t=>t.differences.length||r.stream&&!by.has(t.pad);
  const rows=r.rows.map((t,i)=>[t,i]).filter(([t])=>(g==='all'||(g==='offset'?offset(t):g==='changed'?diff(t):t.role===g))&&[t.pad,t.master,t.lib].join(' ').toLowerCase().includes(q));
  const xy=v=>v.map(n=>Number((n/r.dbuPerUm).toFixed(9))).join(', ');
  if(reset)picked=rows[0]?.[1]??-1;
  $('#nrCount').textContent=rows.length+' 项';
  $('#nrPages').innerHTML=rows.length>limit?btn('nrPrev','上一页',page?'':'disabled')+(page+1)+' / '+Math.ceil(rows.length/limit)+btn('nrNext','下一页',(page+1)*limit>=rows.length?'disabled':''):'';
  $('#nrList').innerHTML=table(['实例','主单元','朝向','原点 µm','OA','流文件'],rows.slice(page*limit,(page+1)*limit).map(([t,i])=>row([btn('nrPick',t.pad,'data-i="'+i+'"'),esc(t.master),esc(t.orient),esc(xy(t.origin)),t.differences.length?state('error',t.differences.join(' / ')):state('ok','一致'),by.get(t.pad)==='geometry'?'几何':by.has(t.pad)?'名称':r.stream?'未匹配':'—'],i===picked)).join(''));
  const t=r.rows[picked],box=$('#nrDetail');
  if(!t){box.replaceChildren();return}
  const [x,y,X,Y]=t.box,[u,v]=t.origin,w=X-x,h=Y-y,m=Math.max(w,h,1)*.1,c=[(x+X)/2,(y+Y)/2];
  const minX=Math.min(x,u),maxY=Math.max(Y,v);
  box.innerHTML=`<div class="nrDiagram"><svg role="img" aria-label="实例外框、插入原点与中心" viewBox="${minX-m} ${-maxY-m} ${Math.max(X,u)-minX+2*m} ${maxY-Math.min(y,v)+2*m}">
   <rect x="${x}" y="${-Y}" width="${w}" height="${h}" fill="#21505a" stroke="#61c9b9" stroke-width="${m/12}"/>
   <path d="M${u} ${-v} L${c[0]} ${-c[1]}" stroke="#83a6ad" stroke-width="${m/12}" stroke-dasharray="${m*.3}"/>
   <circle cx="${c[0]}" cy="${-c[1]}" r="${m*.32}" fill="none" stroke="#92e2d4" stroke-width="${m/10}"/>
   <path d="M${u-m*.6} ${-v}h${m*1.2} M${u} ${-v-m*.6}v${m*1.2}" stroke="#ffbe72" stroke-width="${m*.15}"/></svg>
   <small>＋ 插入原点　○ 外框中心</small></div><div><h3>${esc(t.pad)}　·　${esc(t.orient)}</h3>${facts([['主单元',t.lib+' / '+t.master],['原点 µm',xy(t.origin)],['应有原点 µm',xy(t.expectedOrigin)],['中心 µm',xy(c)],['外框 µm',xy(t.box)],['偏离中心 µm',xy([u-c[0],v-c[1]])]])}</div>`;
 }
 open();
 if(demo){
  const data={...ppNativeFixture};
  if(mode==='#native-mismatch'){
   const lines=data.saved.split('\n'),row=lines[2].split('\t');row[5]=String(Number(row[5])+.005);
   lines[2]=row.join('\t');data.saved=lines.join('\n');
  }
  accept(data,mode==='#native-mismatch'?'故障演练 · 首行原点人为偏移 5 nm':'演练库 · Virtuoso 实测');
 }else if(cached?.saved){result=ppNativeGate.output();source='当前候选 · 本次会话';render();$('#nrFiles').open=mode==='#native-upload'}
}
