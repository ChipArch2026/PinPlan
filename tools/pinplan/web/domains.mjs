let ioTraceNet='',ioLayerView=false;
function ioDomainDetails(v,host,group){
 const t=v.topology,plan=v.metal,g=v.geometry,summary=g?.summary;
 const controls=`<div class="ioTools ioEdgeTools">
 <button class="mini" data-a="ioOpenTable" data-kind="domains">编辑供电分区</button>
 <button class="mini" data-a="ioOpenTable" data-kind="connections">导入连接证据</button>
 <button class="mini" data-a="ioRead" ${plan?.ok?'':'disabled'}>核对实例与金属</button>
 <button class="mini" data-a="ioExport">导出测试方案</button></div>`;
 if(!t?.ok||!summary){
  const reason=t?.issues[0]?.message||plan?.issues[0]?.message||g?.issues[0]?.message||'请先完成外围实例放置，并提供分区声明。';
  host.innerHTML=controls+'<div class="ioMessage">'+esc(reason)+'</div>';return;
 }
 const status=new Map((v.connectivity?.rails||[]).map(r=>[r.net,ioRingStatus(r.status)]));
 host.innerHTML=controls+`<div class="ioMessage">独立试验用 ${t.summary.tracks} 条轨道，其中 ${t.summary.loops} 条整圈供电或回流网、${t.summary.arcs} 个分区。计划图形得到 ${summary.components} 个分量，${summary.tapped} / ${summary.taps} 个测试探针接入。下表区分计划图形和导入的连接证据。选择「核对实例与金属」可检查实际回读。${esc(g.issues[0]?.message)}</div>`+
 group('分区边界 · 按西、南、东、北的顺序排列',['轨道','网络','形态','首实例','末实例','段数','下一区','连接证据'],
 t.regions.map(r=>[r.track,r.net,r.loop?'整圈':'分区',r.start,r.end,r.count,r.loop?'自身':r.nextNet,status.get(r.net)]))+
 (t.cuts.length?group('隔断 · 宽度从后一个实例的入口扣除',['标号','轨道','前一网','后一网','前一实例','后一实例','间隙 µm','计划图形'],
 g.breaks.map((b,i)=>[i+1,b.track,b.from,b.to,b.after,b.before,b.gap,b.isolated?'已分开':'需核对'])):'')+
 group('测试几何 · M5 轨道与 M6 探针',['网络','分量','局部段','接入探针','计划图形'],
 g.nets.map(q=>[q.net,q.nodes.join(' / ')||'—',q.matched+' / '+q.segments,q.tapped+' / '+q.taps,ioRingStatus(q.status)]))+
 group('轨道参数 · µm',['标识','中心距边带外缘','线宽','隔断','网络数量'],t.tracks.map(q=>[q.id,q.offset/1000,q.width/1000,q.gap/1000,q.regions.length]));
}
function ioPairDialog(){
 const v=iopResult;
 let inFlight=0,accepted=null;
 const slot=(k,title)=>`<label class="field">${title}<input id="${k}File" type="file" accept=".tsv,.txt"><textarea id="${k}" placeholder="可直接粘贴 TSV 内容" aria-label="${title}"></textarea></label>`;
 show('核对 Virtuoso 原生回读',`<p>独立放置可只核对实例。运行 create-metal-test.il 后，请一并载入同一单元的两份 TSV，按实际图形重建分量并核对隔断。</p>
 <div class="ioPair">${slot('ioReadText','实例 · PINPLAN_RING')}${slot('ioMetalText','金属 · PINPLAN_METAL')}</div>
 <div id="ioReadResult" role="status" class="note">仅读取本地文件，不启动 EDA。</div><div id="ioPhysicalSummary"></div>`,{
  submit:()=>{
   if(inFlight)throw Error('本地文件仍在读取。');
   const placement=$('#ioReadText').value,text=$('#ioMetalText').value;
   const c=text?verifyMetalPair(v,placement,text):compareNativeRing(v.after.project,v.input.masters,placement,v.input.kit);
   ppNativeGate.record({first:placement,...(text?{metal:text}:{})});
   accepted={file:text?'metal-report.json':'readback-report.json',result:c};
   const s=c.summary,pass=text?c.lib+'/'+c.cell+' · '+c.instances+' 个实例、'+s?.matched+' 个金属图形一致。'+s?.components+' 个连接分量，'+s?.tapped+' 个探针，'+s?.isolated+' 处隔断。':c.lib+'/'+c.cell+' · '+c.rows.length+' 个实例逐项一致，未核对金属。';
   $('#ioReadResult').textContent=c.ok?pass+(ppNativeGate.blocked()?'其他回读仍有差异，实施已暂停。':''):c.issues.slice(0,8).map(t=>t.message).join(' ');
   $('#ioReadResult').className='note '+(c.ok&&!ppNativeGate.blocked()?'good':'error');
   $('#ioPhysicalSummary').innerHTML=c.nets?c.nets.map(t=>`<div class="ioProof"><b>${esc(t.net)}</b><span>${esc(t.nodes.join(' / ')||'—')} · ${t.matched}/${t.segments} 段 · ${t.tapped}/${t.taps} 探针 · ${ioRingStatus(t.status)}</span></div>`).join('')+'<p>只核对独立单元中的顶层测试图形。未验证主单元内部接入和 ESD 放电能力。</p>':'';
   $('#ioReadSave').disabled=false;
  },ioReadSave:()=>{if(accepted)download(accepted.file,JSON.stringify(accepted.result,null,2)+'\n')}
 },'逐项核对','<button id="ioReadSave" disabled data-a="ioReadSave">保存核对结果</button>','large');
 const invalidate=()=>{accepted=null;$('#ioReadSave').disabled=true;$('#ioPhysicalSummary').innerHTML='';$('#ioReadResult').className='note';$('#ioReadResult').textContent='输入已更新，请重新核对。'};
 for(const k of ['ioReadText','ioMetalText']){
  const field=$('#'+k),upload=$('#'+k+'File');
  let serial=0;
  field.oninput=()=>{serial++;invalidate()};
  upload.onchange=async e=>{
   const f=e.target.files[0];if(!f)return;
   inFlight++;const ticket=++serial;
   field.value='';invalidate();
   try{
    if(f.size>8*1024*1024)throw Error('回读文件超过 8 MiB。');
    const text=new TextDecoder('utf-8',{fatal:true}).decode(await f.arrayBuffer());
    if(!text.trim())throw Error('回读文件为空。');
    if(field===$('#'+k)&&ticket===serial){field.value=text;invalidate()}
   }catch(err){if(field===$('#'+k)&&ticket===serial)showError(err)}
   finally{inFlight--}
  };
 }
}
const ioDomainActions={
 ioTrace:b=>{ioTraceNet=ioTraceNet===b.dataset.tracknet?'':b.dataset.tracknet;ioRefresh()},
 ioLayer:b=>{ioLayerView=b.dataset.layer==='metal';iopView='after';ioTraceNet='';iopTab=ioLayerView?'domains':'bindings';iopSearch='';ioRefresh()}
};
