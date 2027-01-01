function ioProbeReview(){
 let serial=0,current=null;
 const names={ok:'已核对的项目相符',short:'隔离对短接',open:'当前层级分离',unknown:'资料待核',connected:'同分量',isolated:'分离'};
 const samples={'caravel-chip':'Caravel · PAD 子模块','caravel-full':'Caravel · 整片','demo-short':'演练 · 过孔跨接','demo-missing':'演练 · 缺层'};
 const render=t=>{
  const s=t.summary;
  const table=(headers,rows)=>`<div class="ioScroll"><table><thead><tr>${headers.map(x=>'<th>'+esc(x)+'</th>').join('')}</tr></thead>
  <tbody>${rows.map(r=>'<tr>'+r.map(v=>'<td>'+esc(v)+'</td>').join('')+'</tr>').join('')}</tbody></table></div>`;
  return `<div class="ioProbeTitle"><h3>${esc(t.top)} · ${names[t.status]}</h3><span>${esc(t.engine)} · DBU ${t.dbu} µm</span></div>
  <div class="ioSiteStat"><div><span>命中探点</span><b>${s.points-s.missing} / ${s.points}</b></div><div><span>网内同分量</span><b>${s.connected} / ${s.nets}</b></div><div><span>隔离对分开</span><b>${s.isolated} / ${t.isolation.length}</b></div></div>
  <p>${esc(t.source)} · 报告中的版图摘要 ${esc(t.sha256.slice(0,12))}…　命中 ${s.components} 个分量。${t.missingLayers.length?'下列层没有几何，连通性待核 '+esc(t.missingLayers.join('、'))+'。':''}${t.untestedPairs?'未声明隔离的网对 '+t.untestedPairs+' 组。':''}</p>
  ${table(['网络','端子','取点','无命中','分量','网内核对'],t.nets.slice(0,250).map(q=>[q.net,q.terminals,q.points,q.missing,q.components.join(' / ')||'—',names[q.status]]))}
  ${t.isolation.length?table(['网 A','网 B','共同分量','隔离核对'],t.isolation.slice(0,250).map(q=>[q.a,q.b,q.components.join(' / ')||'—',names[q.status]])):''}
  ${t.nets.length>250||t.isolation.length>250?'<p>每表最多预览 250 行。导出文件保留全表。</p>':''}
  <p>${esc(t.notes.join(' '))}</p>`;
 };
 function reset(){
  serial++;current=null;
  $('#probeRun').disabled=false;$('#probeSave').disabled=true;
  $('#probeResult').textContent='请选择提取时的原始请求和对应报告。';
 }
 async function start(sample){
  const out=$('#probeResult'),version=++serial;
  current=null;$('#probeSave').disabled=true;$('#probeRun').disabled=true;
  out.textContent='核对请求原文和逐点连接分量…';
  try{
   let pair;
   if(sample)pair=ppProbeSamples[sample];
   else{
    const files=[$('#probeRequest').files[0],$('#probeReport').files[0]];
    if(!files.every(Boolean))throw Error('请同时选择请求及报告两个原始文件。');
    if(files[0].size>8388608||files[1].size>33554432)throw Error('请求上限 8 MiB，报告上限 32 MiB。');
    pair=await Promise.all(files.map(f=>f.arrayBuffer()));
   }
   const a=await auditProbeFiles(...pair);
   if(version!==serial||out!==$('#probeResult'))return;
   out.innerHTML=render(a);current=a;$('#probeSave').disabled=false;
  }catch(e){if(version===serial&&out===$('#probeResult'))out.textContent=e.message}
  finally{if(version===serial&&out===$('#probeResult'))$('#probeRun').disabled=false}
 }
 show('GDS 探点复核',`<p>用离线包 gds/gds_probe.py 读取原始 GDS，生成探点报告。此处在本机核对请求文件摘要、取点坐标、层表和分量结论。也可以直接选择下方案例。</p>
 <div class="ioTools">${Object.entries(samples).map(([k,t])=>`<button class="mini" data-a="ioProbeDemo" data-probe="${k}">${t}</button>`).join('')}</div>
 <div class="ioPair"><label class="field">请求 JSON<input id="probeRequest" type="file" accept=".json"></label><label class="field">提取报告 JSON<input id="probeReport" type="file" accept=".json"></label></div>
 <div class="ioTools"><button class="mini tint" id="probeRun" data-a="ioProbeRun">复核所选文件</button><button class="mini" id="probeSave" disabled data-a="ioProbeSave">保存复算结果</button></div>
 <div class="ioChipInfo" id="probeResult" role="status"></div>`,{
  ioProbeRun:()=>start(null),ioProbeDemo:b=>start(b.dataset.probe),
  ioProbeSave:()=>{if(current)download('probe-audit.json',JSON.stringify(current,null,2)+'\n')}
 },'','','large');
 $('#probeRequest').onchange=$('#probeReport').onchange=reset;
 start('caravel-full');
}
