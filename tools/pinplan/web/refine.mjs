function ioTune(){
 const original=ioCurrent(),previous=original.refine||{step:0.25,radius:100};
 if(!original.kit)throw Error('请先提供角单元与填充单元资料，再优化沿边位置。');
 const initial=structuredClone(original);
 delete initial.refine;delete initial.connections;
 let cache=null;
 const fmt=x=>Number.isFinite(x)?Number(x.toFixed(3)).toLocaleString('en-US',{maximumFractionDigits:3}):'—';
 const decide=type=>{
  const c=cache?.[type];if(!c||!c.plan.refinement.accepted||!c.plan.nativeReady)return;
  ioLoad(c.raw);
 };
 function compare(){
  cache=null;
  const step=Number($('#ioShiftStep').value),radius=Number($('#ioShiftRadius').value),fillCost=Number($('#ioShiftCost').value),preserveReturn=$('#ioShiftReturn').checked,preserveBond=$('#ioShiftBond').checked;
  const target=$('#ioShiftResults');
  target.innerHTML='';
  try{refineLimits({step,radius,objective:'tradeoff',fillCost,preserveReturn,preserveBond})}catch(e){target.textContent=e.message;return}
  const base=evaluateIO(initial);
  if(!base.nativeReady){
   target.textContent='初排需先核对。'+(base.after.issues.find(q=>q.code!=='RNET_MISSING')?.message||'请确认单元映射及填充完整。');return;
  }
  const specs=[['fillers','填充优先'],['tradeoff','折中'],['distance','距离优先']];
  const result={};
  for(const [objective] of specs){
   const raw={...initial,refine:{step,radius,objective,preserveReturn,...(preserveBond?{preserveBond:true}:{}),...(objective==='tradeoff'?{fillCost}:{})}};
   result[objective]={raw,plan:evaluateIO(raw)};
  }
  cache=result;
  const wireTotal=bondProjection(base.after)?.total;
  const signed=x=>x>1e-8?'+'+fmt(x):Math.abs(x)<1e-8?'0':fmt(x);
  const block=(v,title,id)=>{
   const s=v.after.summary,r=v.refinement,b=v.after.bonding;
   const total=r?.after?.bondTotal??wireTotal,extra=total-wireTotal;
   const longer=(r?.changes||[]).filter(q=>q.bondAfter>q.bondBefore+1e-8).length;
   return `<article class="ioShiftCard"><h3>${title}</h3>
    <div><span>内部总距离</span><strong>${fmt(s.distance)} µm</strong></div>
    <div><span>填充单元</span><strong>${fmt(v.perimeter?.summary.fillers)} 个</strong></div>
    <div><span>加权总距离</span><b>${fmt(s.weightedDistance)}</b></div>
    <div><span>键合投影总长</span><b>${fmt(total)} µm</b></div>
    <div><span>总长变化 / 变长根数</span><b class="${longer?'ioBondCost':''}">${signed(extra)} µm / ${longer}</b></div>
    <div><span>最长键合投影</span><b>${fmt(b?.longest)} µm</b></div>
    <div><span>最大角度</span><b>${fmt(b?.maxAngle)}°</b></div>
    <div><span>最远回流</span><b>${fmt(v.after.returns.length?Math.max(...v.after.returns.map(q=>q.distance)):null)} µm</b></div>
    <div><span>最小隔离</span><b>${fmt(v.after.isolation.length?Math.min(...v.after.isolation.map(q=>q.distance)):null)} µm</b></div>
    <div><span>移动 / 交叉</span><b>${r?.changes.length||0} / ${b?.crossings??'—'}</b></div>
    ${id?`<button class="mini tint" data-a="ioShiftUse" data-type="${id}" ${r?.accepted&&v.nativeReady?'':'disabled'}>预览${title}方案</button>`:'<small>固定绑定与电源地位置</small>'}
    </article>`;
  };
  const hints=specs.filter(([id])=>!result[id].plan.refinement.accepted).map(([id,label])=>label+' · '+result[id].plan.refinement.reason);
  for(const [id,label] of specs){
   const q=result[id].plan.refinement.isolationRetry;
   if(q)hints.push(label+' · 首次试排最小隔离 '+fmt(q.observed)+' µm，门槛 '+fmt(q.minimum)+' µm。限制 '+q.restricted+' 对可能过近的端口后重新试排。'+(q.ports.length?'涉及 '+q.ports.join('、')+'。':''));
  }
  const details=specs.map(([id,label])=>{
   const r=result[id].plan.refinement;
   if(!r.accepted)return '';
   return `<details><summary>${label} · ${r.changes.length} 个 PAD 移动明细</summary><div class="ioScroll"><table><thead><tr><th>端口</th><th>管脚</th><th>方向</th><th>初排</th><th>候选</th><th>移动</th><th>内部缩短</th><th>键合投影变化</th></tr></thead><tbody>
   ${r.changes.map(q=>`<tr><td>${esc(q.port)}</td><td>${esc(q.pin)}</td><td>${q.axis.toUpperCase()}</td><td>${fmt(q.from)}</td><td>${fmt(q.to)}</td><td>${fmt(q.shift)}</td><td>${fmt(q.before-q.after)}</td><td class="${q.bondAfter>q.bondBefore+1e-8?'ioBondCost':''}">${signed(q.bondAfter-q.bondBefore)}</td></tr>`).join('')}</tbody></table></div></details>`;
  }).join('');
  target.innerHTML=`<div class="ioShiftGrid">${block(base,'固定绑定初排')}${specs.map(([id,title])=>block(result[id].plan,title,id)).join('')}</div>
  ${hints.map(q=>'<p>'+esc(q)+'</p>').join('')}${details}
  <p>内部距离按模块中心与 PAD 中心的曼哈顿距离估算。折中方案把每个填充单元折算为 ${fmt(fillCost)} µm 加权距离，用于比较偏好。回流和隔离为直线距离，不能用于判断实际阻抗。沿各边按给定步长搜索，保留差分间距、管脚顺序、手动坐标和锁定项。每个端口的内部估算距离均不增加。键合投影指 PAD 中心至封装端的平面直线距离，正值表示变长，不包含弧高。完整复核后再保留方案。</p>
  <div class="note">预览会载入新候选并移除旧连接记录，可撤销。当前工程、原生单元和外部文件均不会自动写入。请对新布局重新提取连接证据。</div>`;
 }
 show('优化沿边位置',`<div class="ioTools ioShiftSetup">
 <label class="field">步长 µm<input type="number" step="0.001" min="0.001" id="ioShiftStep" value="${previous.step}"></label>
 <label class="field">最大移动 µm<input type="number" step="0.001" min="0.001" max="250" id="ioShiftRadius" value="${previous.radius}"></label>
 <label class="field">每个填充折合 µm<input type="number" step="0.001" min="0.001" max="10000" id="ioShiftCost" value="${previous.fillCost??10}"></label>
 <div class="ioShiftProtect"><label class="tick"><input id="ioShiftReturn" type="checkbox" ${previous.preserveReturn!==false?'checked':''}>最远回流与最小隔离不退步</label>
 <label class="tick"><input id="ioShiftBond" type="checkbox" ${previous.preserveBond===true?'checked':''}>每根键合投影均不增长</label></div>
 <button class="mini tint" data-a="ioShiftCompare">重新比较</button></div>
 <div id="ioShiftResults" role="status">正在核对初排…</div>`,{
  ioShiftCompare:compare,ioShiftUse:b=>{if(cache?.[b.dataset.type]){modal.close();decide(b.dataset.type)}}
 },'','','large');
 const changed=()=>{cache=null;$('#ioShiftResults').textContent='参数已更改，点击「重新比较」生成新候选。'};
 $('#ioShiftStep').oninput=$('#ioShiftRadius').oninput=$('#ioShiftCost').oninput=$('#ioShiftReturn').onchange=$('#ioShiftBond').onchange=changed;
 compare();
}
