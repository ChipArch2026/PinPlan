let powerTab='rails',railIndex=0,pathIndex=-1,zoneIndex=-1;
const planningNames={rails:'供电预算',zones:'数模分区',paths:'ESD 声明'};
const zoneKinds={analog:'模拟',digital:'数字',mixed:'混合'};
const sideLabels=s=>[...s].map(k=>sideName[k]).join('、')||'—';
function resetPowerView(){powerTab='rails';railIndex=0;pathIndex=zoneIndex=-1}
function powerMap(net='',interactive=true){
 return powerSVG(project,{net,pin:selectedPin,interactive});
}
function powerLegend(){
 return '<div class="keyBond">'+[['#d97835','电源'],['#536881','地'],['#148a79','数字 / 时钟'],['#8059bb','模拟'],['','备用脚']].map(([color,label])=>`<span><i class="swatch" style="${color?'background:'+color:'border:1.5px dashed #7e8f91'}"></i>${label}</span>`).join('')+'</div>';
}
function powerSpread(rows){
 const sides=rows.map(r=>`<div><b>${sideName[r.side]}侧</b><div class="distBar" title="模拟 / 数字 / 电源 / 地">${[['analog','#8059bb'],['digital','#148a79'],['power','#d97835'],['ground','#536881']].map(([key,color])=>`<i style="flex:${r[key]};background:${color}"></i>`).join('')}</div><small>模拟 ${r.analog}　数字 ${r.digital}</small><small>电源 ${r.power}　地 ${r.ground}</small></div>`);
 return '<div class="spread">'+sides.join('')+'</div>';
}
function powerTable(head,rows,empty){
 return `<div class="powerTable"><table><thead><tr>${head.map(h=>'<th>'+h+'</th>').join('')}</tr></thead><tbody>${rows||`<tr><td class="empty" colspan="${head.length}">${empty}</td></tr>`}</tbody></table></div>`;
}
const planCell=(v,cls='')=>`<td class="${cls}" title="${esc(v)}">${esc(v??'—')}</td>`;
function currentPolicy(){return project.policy||{rails:[],zones:[],paths:[]}}
function railPanel(check){
 const rows=check.rails.rows,rule=currentPolicy().rails[railIndex],r=rows[railIndex];
 const total=k=>rows.reduce((s,v)=>s+(v[k]||0),0),known=rows.length&&rows.every(v=>v.required!=null);
 const stats=`<div class="bondMetrics">${bondMetric('已核实接点',total('assigned'),'根')}${bondMetric('需求下限',known?total('required'):'—','根')}${bondMetric('数量缺口',known?total('missing'):'—','根',known?(total('missing')?'error':'good'):'')}${bondMetric('分边缺口',rows.reduce((n,r)=>n+r.missingSides.length,0),'处',rows.some(r=>r.missingSides)?'error':'good')}</div>`;
 const contents=rows.map((row,i)=>{
  const flag=row.status==='ok'?'good':row.status;
  return `<tr data-a="railSelect" data-i="${i}" class="${i===railIndex?'selected':''}">
   <td class="id"><i class="railDot" style="background:${row.kind==='power'?'#d97835':'#536881'}"></i>${esc(row.net)}</td>${planCell(volt(row.voltage))}
   ${planCell((row.load??'—')+' / '+(row.limit??'—'),'mono')}${planCell(row.assigned+' / '+(row.required??'—'),'mono '+flag)}
   ${planCell(row.missing===null?'待定':row.missing?'缺 '+row.missing:'0',row.missing?'error':'')}
   ${planCell(row.missingSides?sideLabels(row.missingSides):'—',row.missingSides?'error':'')}
   <td>${ib('editRail','edit','编辑供电规则')}</td></tr>`;
 }).join('');
 const details=!r?'':`<div class="ruleDetail">
  <div class="bar"><h3 class="ellipsis">${esc(r.net)} <small>${r.kind==='power'?'电源':'地网'} · ${esc(volt(r.voltage))}</small></h3><button data-a="editCurrent" class="link mini">${icon('edit',14)}编辑规则</button></div>
  <div class="budgetLine">${r.loadPins==null?'电流折算未设置或缺资料':`⌈ ${r.load} mA ÷ ${r.limit} mA ⌉ = ${r.loadPins} 根`}　·　最少 ${r.minPins??'—'} 根　·　要求覆盖 ${sideLabels(r.requestedSides)}</div>
  <div class="netPins"><small>端口绑定</small>${rule.ports.map(n=>{
   const port=project.ports.find(o=>o.name===n);
   return `<button data-a="powerPort" data-name="${esc(n)}" class="mini ${!port?.pin?'unbound':''}">${esc(n)}　${esc(port?.pin||'未分配')}</button>`;
  }).join('')||'—'}</div>
  <div class="netPins"><small>指定备用</small>${rule.slots.map(id=>`<button data-a="powerPin" data-id="${esc(id)}" class="mini">${esc(id)} · ${pinTaken(id)?'占用':pinById.has(id)?'空闲':'缺管脚'}</button>`).join('')||'<small>未指定</small>'}</div>
 </div>`;
 return stats+`<div class="powerTools"><small>预算与每脚降额限值均为 mA</small><button data-a="addRail" class="link mini">${icon('plus',15)}添加网络</button></div>`+
 powerTable(['网络','电压','预算 / 每脚','核实 / 需求','缺口','缺边','编辑'],contents,'可先添加网络或从规则表导入。')+details;
}
function zoneTable(zones,edit=true){
 const rows=zones.map((z,i)=>`<tr ${edit?'data-a="zoneFocus" data-i="'+i+'"':''} class="${edit&&zoneIndex===i?'selected':''}">
  ${planCell(i+1)}${planCell(sideName[z.side]+'侧')}<td><span class="zoneTag ${z.kind}">${zoneKinds[z.kind]}</span></td>${planCell('NS'.includes(z.side)?'X':'Y')}${planCell(z.from??'不限','mono')}${planCell(z.to??'不限','mono')}${edit?'<td>'+ib('editZone','edit','编辑区段')+'</td>':''}</tr>`).join('');
 return powerTable(['序号','侧别','信号类型','轴','起点 µm','终点 µm',...(edit?['编辑']:[])],rows,'未划定专用区段，可从已放置的 PAD 生成建议。');
}
function pathPanel(check){
 const rows=check.paths.rows,declared=new Set(rows.map(r=>r.port)),signals=project.ports.filter(q=>['io','clock','analog'].includes(q.kind));
 const missing=signals.filter(q=>!declared.has(q.name));
 const count=s=>rows.filter(r=>r.status===s).length;
 return `<div class="bondMetrics">${bondMetric('有声明的信号',(signals.length-missing.length)+' / '+signals.length)}${bondMetric('一致',count('consistent'),'条','good')}${bondMetric('有冲突',count('error'),'条',count('error')?'error':'')}${bondMetric('待核对',count('unknown'),'条',count('unknown')?'unknown':'')}</div>
 <div class="powerTools"><small>${!rows.length?'未启用 · 添加首条声明后检查覆盖范围':'只核对声明关系，未验证实际放电通路'}</small><small>共 ${rows.length} 条声明</small></div>`+
 powerTable(['信号端口','脚号','保护单元','电源','地','声明状态','编辑'],rows.map((r,i)=>`<tr data-a="pathFocus" data-i="${i}" class="${pathIndex===i?'selected':''}">
 ${planCell(r.port,'id')}${planCell(r.pin||'—')}${planCell(r.clamp||'—','mono')}${planCell(r.supply||'—')}${planCell(r.ground||'—')}${planCell(({consistent:'一致',unknown:'待核对',error:'冲突'})[r.status],r.status==='consistent'?'good':r.status)}<td>${ib('editPath','edit','编辑连接声明')}</td></tr>`).join(''),'当前没有 ESD 声明。可添加一条或导入整表。')+
 (missing.length?`<div class="powerFoot"><small>未声明 ${missing.length} 个信号　${esc(missing.slice(0,4).map(q=>q.name).join('、'))}${missing.length>4?'…':''}</small><button class="link mini" data-a="addPath" data-port="${esc(missing[0].name)}">补充声明</button></div>`:'');
}
function renderPower(){
 const el=$('#powerSpace');
 if(!project.asic&&!project.policy){
  el.innerHTML=`<section class="panel startBond"><div>${icon('chip',36)}<h2>为工程补充 ASIC 资料</h2><p>需要 PAD 类型、中心坐标、所在边及封装落点，才能核实供电接点与数模分区。当前工程可保留原有逻辑绑定。</p><div class="group"><button data-a="powerDemo">打开供电示例</button><button data-a="setup" class="primary">添加 ASIC 资料</button></div></div></section>`;return;
 }
 const rules=currentPolicy(),check=planning||{rails:{rows:[]},zones:inspectZones(project),paths:{rows:[]}};
 if(!rules.rails[railIndex])railIndex=0;
 const rail=rules.rails[railIndex],isRail=powerTab==='rails',isZone=powerTab==='zones';
 const pin=pinById.get(selectedPin),pad=project.asic?.pads.find(p=>p.pad===pin?.pad);
 const name=pin?pinOwner(pin.pin)||'未分配':'请选择 PAD';
 const detail=[pin?.pad,pad?.cell,pad?.side?sideName[pad.side]+'侧':'',pin&&volt(pin.voltage)].filter(Boolean).join(' · ');
 const action=isRail?'planPower':isZone?'inferZones':'addPath';
 const mapNet=isRail?rail?.net||'':'';
 el.innerHTML=`<div class="bondLayout powerLayout"><section class="panel bondFront">
  <div class="bar"><h2>${icon('chip',19)}供电与分区图 <span class="tag">顶视</span></h2><div class="group"><small>PAD 中心示意</small>${ib('powerSVG','export','下载分区图')}${ib('expandPower','expand','放大分区图')}</div></div>
  <div class="board" id="powerMap">${powerMap(mapNet)}</div>${powerLegend()}
  <div class="powerFoot"><div class="leadID">${esc(pin?.pin||'—')}</div><div class="bondInfo"><b class="ellipsis">${esc(name)}</b><small class="ellipsis">${esc(detail)}</small></div><button class="link mini" data-a="seePin" ${!pin?'disabled':''}>管脚详情 ${icon('right',14)}</button></div>
 </section><section class="panel bondBack">
  <div class="bar"><div class="tabs">${Object.entries(planningNames).map(([k,v])=>`<button class="${k===powerTab?'active':''}" data-a="planTab" data-key="${k}">${v}</button>`).join('')}</div>
   <div class="group"><button class="mini" data-a="ruleCSV">规则表</button><button class="mini primary" data-a="${action}">${icon(isRail||isZone?'auto':'plus',15)}${isRail?'补齐供电':isZone?'建议分区':'添加声明'}</button></div></div>
   <div class="planningBody">${isRail?railPanel(check):isZone?powerSpread(check.zones.rows)+`<div class="powerTools"><small>区间含端点 · 电源与地不受限</small><button data-a="addZone" class="link mini">${icon('plus',15)}添加区段</button></div>`+zoneTable(rules.zones):pathPanel(check)}</div>
   <div class="powerBottom"><small>${isRail?'按三项下限取最大值，供电能力仍需实测。':isZone?'南北侧取 X，东西侧取 Y。未覆盖区间自由。':'声明一致只说明表内关系相符。'}</small><button class="link mini" data-a="tableExport">${icon('export',14)}${isRail&&planning?'预算表':'规则表'}</button></div>
 </section></div>`;
 const active=$('.powerTable tr.selected'),scroll=$('.powerTable');
 if(active&&scroll)scroll.scrollTop=active.offsetTop-scroll.offsetTop-scroll.clientHeight/2;
}
function selectPowerPin(id){
 const pos=currentPolicy().rails.findIndex(r=>r.slots.includes(id)||assignments(id).some(p=>r.ports.includes(p.name)));
 if(pos!==-1){railIndex=pos;powerTab='rails'}
 else if(powerTab==='paths')pathIndex=currentPolicy().paths.findIndex(r=>assignments(id).some(p=>p.name===r.port));
 selectedPin=id;selectedPort=assignments(id)[0]?.name||'';renderPower();
}
function locatePower(issue){
 oaMode=false;powerMode=true;physical=false;powerTab=issue.section;
 if(powerTab==='rails')railIndex=Math.max(0,currentPolicy().rails.findIndex(r=>r.net===issue.net));
 if(powerTab==='zones')zoneIndex=issue.zoneIndex;
 if(powerTab==='paths')pathIndex=issue.pathIndex;
 selectedPin=issue.pins.find(id=>pinById.has(id))||'';selectedPort=issue.ports[0]||'';
 render(true);$('#powerSpace').scrollIntoView({block:'nearest'});
 if(powerTab==='paths'&&pathIndex===-1&&issue.ports.length)editRule('paths',-1,issue.ports[0]);
}
