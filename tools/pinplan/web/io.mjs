function download(name,text){
 const csv=name.endsWith('.csv');
 const blob=new Blob([csv?'\ufeff':'',text],{type:csv?'text/csv;charset=utf-8':name.endsWith('.json')?'application/json':name.endsWith('.svg')?'image/svg+xml;charset=utf-8':'text/plain;charset=utf-8'});
 const url=URL.createObjectURL(blob),a=document.createElement('a');
 a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),20000);
}
function exportDialog(verifySpace=false){
 const extended=verifySpace===true&&!!project.assembly;
 files=extended?artifacts(project,{verifySpace:true}):artifacts(project);
 const report=JSON.parse(files['report.json']);
 const items=[['project.json','保存工程','完整保存端口、锁定状态和封装资料，可重新导入。'],['pinout.csv','管脚对照表','端口 → PAD → 封装管脚，含冲突、空闲及未分配项。'],['ports.csv','端口约束表','可用于修改电气参数和管脚绑定。'],['pins.csv','封装管脚表','包含 Bank、方向、类型、允许标准与驱动上限。'],['report.json','检查报告','按问题列出端口、管脚、原因和检查代码。'],['draft.xdc','数字 IO 约束草案',files['draft.xdc']?'包含 '+report.xdc.digitalPorts+' 个数字或时钟端口，排除 '+report.xdc.omitted+' 个其他端口。请在 Vivado 中核对器件、标准和时序。':report.xdc.reason]];
 if(project.asic){
   items.pop();
   if(project.landing)items.splice(1,0,['landing-check.csv','逐线净距','按线记录轮廓净距、余量、最近焊点、球间净距和问题代码。'],['landing.svg','落点分图','每脚一张局部顶视图，按脚独立缩放。'],['landing.csv','落点规则','内引线可用矩形、焊球直径及净距要求，可重新导入。']);
   items.splice(1,0,['bonding.svg','键合图','独立矢量图，包含二维投影、脚号、问题标记和来源。'],['bonding.csv','键合明细','端口、单元、两端坐标、投影长度、偏角、交叉数和问题代码。']);
   if(project.regions)items.splice(1,0,['shapes.csv','外轮廓与旋转角','各脚的局部多边形或旋转矩形。'],['keepouts.csv','禁入区','按脚号、禁区编号和局部坐标记录。'],['balls.csv','逐线直径','按线号覆盖封装脚默认直径，单位 µm。']);
   items.push(['cells.csv','IO 单元库','单元类型、电气能力、宽度与深度。'],['pads.csv','裸片 PAD','中心坐标、侧别、单元引用、位置锁和来源。'],['leads.csv','封装内引线','管脚号、键合落点和来源。']);
 }
 if(project.policy){
   if(project.asic)items.splice(1,0,['power.svg','供电与分区图','四边 PAD 与明确指定的分区。']);
   items.splice(1,0,['budget.csv','逐网预算结果','已核实数量、需求、缺口、侧别及管脚号。']);
   items.push(['rails.csv','电源地规则','电流预算、备用管脚和端口归属。'],['zones.csv','分区规则','沿边坐标范围与信号类型。'],['paths.csv','ESD 声明表','端口、保护单元、电源及地的声明关系。']);
 }
 if(project.oa){
   items.splice(1,0,['oa-compare.svg','位置对照图','计划中心和 OA 实例外框的顶视叠加图。'],['oa-compare.csv','端口对照表','端口、方向、管脚、实例、实际网名、位置差和检查状态。'],['oa-ports.csv','顶层端口','原理图与版图的端口及各自的网络。'],['oa-inventory.csv','主单元清单','库、单元、实例数和已有网名记录的端子。']);
   if(project.oa.openings)items.splice(1,0,['wires.csv','逐线表','线号、PAD、焊窗编号、目标管脚及落点偏移。'],['openings.csv','多窗定义','每个主单元的局部焊窗编号、偏移、尺寸与层用途。'],['window-centers.csv','焊窗坐标','按 PAD 和焊窗编号列出换算后的计划及 OA 坐标。']);
   if(project.oa.windows)items.splice(1,0,['windows.csv','焊窗定义','主单元 R0 下的焊窗偏移、宽高与图层用途。'],['window-centers.csv','焊窗坐标','按 PAD 列出朝向、旋转后偏移、计划与 OA 焊窗中心及待核对原因，单位 µm。']);
   items.push(['oa-snapshot.tsv','OA 快照','按规范化字段重新输出，不含坐标原点和映射。'],['masters.csv','主单元映射','库名、单元名、IO 单元与外端名称。'],['bindings.csv','实例映射','实例、PAD、侧别及采用后的锁定状态。']);
 }
 if(project.die)items.splice(1,0,['dual-check.csv','双端联检','按线列出两端状态、边缘和球间余量及限制项。'],['dual.svg','双端分图','每根线分别放大裸片焊点和封装落点。'],['die-check.csv','裸片焊点明细','焊窗、球心、可用范围、逐边净距及相邻线。'],['die.csv','裸片规则','按线记录裸片偏移、直径和净距要求，可重新导入。']);
 if(project.assembly)items.splice(1,0,['assembly.csv','装配公差表','结构 XY 位移上限、盖板 Z 偏差和线弧中间点 Z 偏差，可重新导入。'],['assembly-check.csv','逐线装配检查','弧高范围、线间与结构最小余量。'],['assembly-details.csv','结构净空下界','按线列出各结构的标称净空、下界、要求及余量。'+(report.assembly.summary.omitted?'保留前 8192 项。':'')],['assembly-pairs.csv','线对净距下界','逐对比较标称净距和装配公差下界。'+(report.assembly.summary.omittedPairs?'保留前 8192 对。':'')]);
 if(project.packageSpace)items.splice(1,0,['space-check.csv','逐线结构净空','列出最近结构、余量最紧的结构和冲突数量。'],['space-details.csv','结构检查明细','按线号和结构列出线段、对应面、两处最近点和净空余量。'+(report.space.summary.omitted?'仅列前 8192 项，其余 '+report.space.summary.omitted+' 项已汇总。':'')],['space.svg','封装净空图','逐线标注关键结构、最近位置和净空。'],['package-space.csv','封装结构表','腔体、盖板、普通盒、旋转盒与多边形棱柱的坐标和最小净空。']);
 if(project.wireLoops)items.splice(1,0,['loop-check.csv','逐线弧高与空间净距','逐线列出中心线路径、线长、弧高、最紧邻线和余量。'],['loop-pairs.csv','三维线对明细','列出空间最近点的 XYZ 坐标、线段编号、外缘净距和余量。'+(report.loops.summary.omittedPairs?'仅列前 8192 对，其余 '+report.loops.summary.omittedPairs+' 对已计入汇总。':'')],['loops.svg','三维线弧图','按线对照最紧邻线与最近位置，含弧高及净距。'],['wire-loops.csv','三维线弧表','按线号填写两端高度、绝对中间点、弧高上下限和来源。']);
 if(project.wireSweep)items.splice(1,0,['sweep-check.csv','逐线线扫检查','列出横向偏移上限、线扫前净距、净距下界、最紧邻线和余量。'],['sweep-pairs.csv','线扫线对明细','按线对列出偏移上限之和、计算前后净距、余量与新增风险。'+(report.sweep.summary.omittedPairs?'仅列前 8192 对，其余 '+report.sweep.summary.omittedPairs+' 对已计入汇总。':'')],['sweep.svg','线扫净距图','按线对照计入横向偏移前后的净距。'],['wire-sweep.csv','逐线线扫上限','按线号填写最大横向偏移和工艺资料来源，可重新导入。']);
 if(project.wireSpacing)items.splice(1,0,['spacing-check.csv','逐线净距','逐线列出最近邻线、最紧邻线、要求、余量和冲突次数。'],['spacing-pairs.csv','线对明细','按原始线号顺序记录标称与最坏中心距、净距及余量。'+(report.spacing.summary.omittedPairs?'仅列前 8192 对，其余 '+report.spacing.summary.omittedPairs+' 对已计入汇总。':'')],['spacing.svg','线间净距图','按线绘制最紧邻线、线身包络和净距放大图。'],['wire-spacing.csv','线径与净距规则','按线号填写最大线径、最小净距及来源，可重新导入。']);
 if(project.projection)items.splice(1,0,['projection-check.csv','投影范围明细','标称与极限长度、偏角、余量、外向距离及交叉风险。'],['projection.svg','投影范围图','逐线标注球心位移包络、范围、余量与风险邻线。']);
 if(project.tolerances)items.splice(1,0,['tolerance-check.csv','最坏净距联检','按线对照标称和最坏状态、最小余量与限制项。'],['tolerance-ends.csv','两端公差明细','位置和直径公差、来源、最坏边缘与同侧球距。'],['tolerance.svg','公差包络图','每线分别画出标称焊球及计入位置、直径偏差后的最大占用范围。'],['tolerances.csv','逐线公差表','保留逐线两端的公差和资料来源，可重新导入。']);
 if(project.anchors)items.splice(1,0,['anchors.csv','双端高度公差','裸片端和封装端的 Z 偏差上限。XY 位移半径见逐线公差表。'],['anchor-proof.csv','双端定位明细','线对与结构的固定端可达值、双端可达值、上下界和最近点。'],['anchor-proof.json','双端定位数据','含两端位移、中间点偏移、逐线弧高范围和复核结论。']);
 if(extended)items.splice(1,0,['structure-proof.csv','结构最坏位置明细','逐项列出可达净空、证明下界、位移和最近点。'],['structure-proof.json','结构复核数据','包括装配上限、汇总和原始精度的复核记录。']);
 show('导出与保存',`${project.assembly?'<div class="group dataset"><button class="mini tint" data-a="reachSwitch">'+(extended?'切回常规导出':'加入结构复核结果')+'</button><small>'+(extended?'含结构复核 CSV、JSON 和报告摘要':'常规导出保留原始预留规则')+'</small></div>':''}<div class="note">${esc(project.name)}　·　${issues.length?'当前有 '+(report.summary.errors+report.summary.unknowns)+' 项需处理，可先保存工程和核对表。':'当前表内未发现问题，输出仅供工程复核。'}</div>`+items.map(([id,label,desc])=>`<div class="fileRow">${icon('file',19)}<div><b>${label}</b>　<code>${id}</code><small>${esc(desc)}</small></div><button data-a="save" class="mini" data-id="${id}" ${Object.hasOwn(files,id)?'':'disabled'}>${icon('export',15)}下载</button></div>`).join(''),
 {reachSwitch:()=>exportDialog(!extended),save:b=>{
   const id=b.dataset.id;
   if(!Object.hasOwn(files,id))return;
   download(id,files[id]);
   if(id==='project.json'){dirty=false;render()}
   b.textContent='再次下载';
 }},'','','wide');
}
function importDialog(){
 const card=(a,name,help)=>`<button class="pick" data-a="${a}">${icon('file',21)}<div>${name}<small>${help}</small></div>${icon('right',16)}</button>`;
 show('导入本地资料',card('pair','从端口与封装表新建工程','端口 CSV 或 Verilog / SystemVerilog，配合封装 CSV')+
  (project.wireSpacing?card('lpData','导入三维线弧表','按线号指定端点 Z、中间点 XYZ 和弧高上下限'):'')+(project.wireSpacing?card('swData','导入逐线线扫上限','按线号指定最大横向偏移与来源'):'')+(project.projection?card('spData','导入线径与净距规则','按线号指定最大线径、最小线间净距与来源'):'')+(project.die?card('tolData','导入逐线公差','分别设置裸片端与封装端的位置上限和直径正公差'):'')+(project.landing&&project.oa?.openings?card('dieData','导入裸片焊点规则','按线号设置焊窗内的偏移、直径和净距，启用双端联检'):'')+(project.landing?card('regionData','导入轮廓、禁区与逐线直径','读取 shapes、keepouts、balls 三张表，可单独替换'):'')+(project.asic?card('landImport','导入封装落点规则','按脚导入可用区域、焊球直径与净距 CSV'):'')+card('oaData','导入 Virtuoso 快照','读取顶层端口、版图实例和连接声明')+card('json','恢复工程 JSON','打开此前导出的 project.json')+card('asicData','导入 ASIC 资料','IO 单元库、裸片 PAD 与封装内引线落点')+card('replace','替换当前工程的一张表','保留另一张表，按管脚号重新核对')+
  `<div class="group"><button class="link mini" data-a="portTemplate">${icon('export',15)}端口 CSV 示例</button><button class="link mini" data-a="pinTemplate">${icon('export',15)}封装 CSV 示例</button></div><p>仅在本地读取你选择的 UTF-8 文件。可以粘贴文本。检查预览后再应用，原文件保持不变。</p>`,
  {lpData:()=>lpData(),swData:()=>swData(),spData:()=>spData(),tolData:()=>tolData(),dieData:()=>dieData(),regionData:()=>regionData(),landImport:()=>landImport(),oaData:()=>oaSetup(),pair:()=>loadDialog('pair'),json:()=>loadDialog('json'),replace:()=>loadDialog('replace'),asicData:()=>bondSetup('cells'),
  portTemplate:()=>download('ports.csv',portsCSV(example().ports)),pinTemplate:()=>download('pins.csv',pinsCSV(example().pins))});
}
function loadDialog(action){
 const pair=action==='pair',json=action==='json',replace=action==='replace';
 const block=(key,title,accept,placeholder)=>`<div id="box-${key}"><div class="bar"><b>${title}</b><button class="link mini" data-a="browse" data-id="${key}">${icon('import',15)}选择文件</button></div><input type="file" id="file-${key}" accept="${accept}" hidden><textarea rows="4" id="text-${key}" spellcheck="false" aria-label="${title}" placeholder="${placeholder}"></textarea></div>`;
 const markup=json?block('json','工程 JSON','.json','粘贴工程 JSON，或选择文件'):
  (pair?'<label class="field">工程名<input id="importName" maxlength="128" value="My_IO"></label>':'<label class="field">替换对象<select id="replace"><option value="ports">替换端口约束（含已锁定绑定）</option><option value="pins">替换封装管脚表</option></select></label>')+
  '<div class="fields" id="formats"><label>端口文件格式<select id="format"><option value="csv">CSV / TSV</option><option value="rtl">Verilog / SystemVerilog</option></select></label><label>顶层模块（多模块 RTL 必填）<input id="top" placeholder="top" disabled></label></div>'+
  block('ports','端口资料','.csv,.tsv,.v,.sv,.txt','name,direction,kind,voltage,standard,pin&#10;rst_n,input,io,1.8,LVCMOS18,A2')+
  block('pins','封装管脚表','.csv,.tsv,.txt','pin,pad,bank,voltage,kind,direction,standards,maxDrive&#10;A2,PAD_2,0,1.8,io,inout,LVCMOS18,8');
 let pending=0;
 function preview(){
   if(pending)throw Error('文件仍在读取，请稍候。');
   const text=k=>$('#text-'+k).value;
   let next;
   if(json){try{next=JSON.parse(text('json'))}catch{throw Error('工程 JSON 格式无效，请检查文件内容。')}}
   else{
    const ports=pair||$('#replace').value==='ports'?($('#format').value==='rtl'?parseRTL(text('ports'),$('#top').value.trim()):parsePorts(text('ports'))):project.ports;
    const pins=pair||$('#replace').value==='pins'?parsePins(text('pins')):project.pins;
    next={...(replace?project:{}),name:pair?$('#importName').value:project.name,ports,pins};
   }
   next=normalizeProject(next);checked=next;
   const result=assessProject(next),report=result.issues;if(next.anchors)report.push(...anIssues(next,result.geometry));const s=overview(next,report);
   const box=$('#importPreview');
   box.innerHTML=`<b>${esc(next.name)}</b>　${s.ports} 个端口　${s.pins} 个管脚　${s.errors} 项${next.assembly?'冲突或风险':'冲突'}　${s.unknowns} 项待定<br>${esc(report.slice(0,3).map(i=>i.message).join('　'))}<p>${replace?'将替换所选表，另一张表保持原值。':'将切换当前工程。'}应用后可撤销。</p><button class="primary mini" data-a="apply">应用导入</button>`;
   box.hidden=false;box.scrollIntoView({block:'nearest'});
  }
 show(json?'恢复工程':pair?'从文件新建工程':'替换工程资料',markup+'<div class="note" hidden id="importPreview"></div>',
 {browse:b=>$('#file-'+b.dataset.id).click(),submit:preview,apply:()=>{
   const box=$('#importPreview');if(box.hidden||pending)return;
   changeProject(previewData(),false,!json);
 },back:importDialog},'检查预览','<button class="link" data-a="back">返回</button>','wide');
 let checked;
 function previewData(){if(!checked)throw Error('请先检查预览。');return checked}
 function invalidate(){
   checked=null;$('#importPreview').hidden=true;$('.msg').hidden=true;
   if(!json)$('#top').disabled=$('#format').value!=='rtl';
   if(replace){
    const showPorts=$('#replace').value==='ports';
    $('#box-ports').hidden=!showPorts;$('#formats').style.display=showPorts?'':'none';$('#box-pins').hidden=showPorts;
   }
 }
 for(const element of modal.querySelectorAll('input,textarea,select'))element.addEventListener('input',invalidate);
 for(const input of modal.querySelectorAll('input[type=file]'))input.onchange=async()=>{
  const file=input.files[0];if(!file)return;
  const target=input.id.slice(5),area=$('#text-'+target);
  pending++;input.disabled=true;area.disabled=true;area.value='';invalidate();
  try{
   if(file.size>(json?128:12)*1024*1024)throw Error('文件过大，请缩小后导入。');
   const text=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer());
   if(!area.isConnected)return;
   area.value=text;
   if(target==='ports'){
    $('#format').value=/\.s?v$/i.test(file.name)?'rtl':'csv';
    if(pair&&$('#importName').value==='My_IO')$('#importName').value=file.name.replace(/\.[^.]+$/,'');
   }
   invalidate();
  }catch(e){if(area.isConnected)showError(new Error('请检查文件大小与 UTF-8 编码。'+e.message))}
  finally{pending--;area.disabled=false;input.disabled=false;input.value=''}
 };
 invalidate();
}
function rtlDialog(){
 let result;
 function clear(){result=null;$('#comparison').hidden=true;$('.msg').hidden=true}
 show('核对独立 RTL 顶层',`<p>逐位比对当前工程全部数字 IO、时钟端口与 RTL 顶层的名称和方向。表中的模拟、电源和地不参与。此次比对只读，结果独立于管脚检查。</p>
 <label class="field">顶层模块（多模块必填）<input id="rtlName" placeholder="top"></label>
 <div class="bar"><b>Verilog / SystemVerilog</b><button class="link mini" data-a="browse">${icon('import',15)}选择文件</button></div>
 <input type="file" id="rtlFile" accept=".v,.sv,.txt" hidden>
 <textarea id="rtlData" rows="5" spellcheck="false" aria-label="独立 RTL" placeholder="粘贴顶层模块或选择本地文件"></textarea>
 <div id="comparison" hidden></div>`,
 {browse:()=>$('#rtlFile').click(),submit(){
   if($('#rtlData').disabled)throw Error('文件仍在读取。');
   clear();result=compareTop(project,parseRTL($('#rtlData').value,$('#rtlName').value));
   const names={TABLE_ONLY:'仅约束表',RTL_ONLY:'仅 RTL',DIRECTION:'方向不同'};
   const rows=result.differences.map(r=>names[r.code]+'    '+r.name+(r.code==='DIRECTION'?'    表中 '+(r.table||'未声明')+' / RTL '+r.rtl:''));
   const out=$('#comparison');out.hidden=false;
   out.innerHTML=`<div class="note ${rows.length?'unknown':''}">表内数字端口 ${result.digitalPorts}　RTL 端口 ${result.rtlPorts}　相符 ${result.matched}　差异 ${rows.length}</div>${rows.length?`<pre class="preview">${esc(rows.join('\n'))}</pre>`:''}<button class="link mini" data-a="auditDownload">${icon('export',15)}下载核对结果</button>`;
   out.scrollIntoView({block:'nearest'});
  },auditDownload(){if(result)download('rtl-audit.json',JSON.stringify(result,null,2)+'\n')}},'逐位核对','','wide');
 $('#rtlData').oninput=clear;$('#rtlName').oninput=clear;
 $('#rtlFile').onchange=async e=>{
   const target=$('#rtlData'),input=e.target,file=input.files[0];if(!file)return;
   clear();target.value='';target.disabled=input.disabled=true;
   try{
    if(file.size>12*1024*1024)throw Error('文件过大。');
    target.value=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer());
   }catch(e){if(target.isConnected)showError(new Error('请检查文件大小与 UTF-8 编码。'+e.message))}
   finally{target.disabled=input.disabled=false;input.value=''}
 };
}
function help(){
 if(physical&&bondTab==='planner')return ioHelp();
 if(oaMode)return oaHelp();
 if(powerMode)return powerHelp();
 if(physical&&bondTab==='anchors')return anHelp();
 if(physical&&bondTab==='assembly')return amHelp();
 if(physical&&bondTab==='space')return csHelp();
 if(physical&&bondTab==='loops')return lpHelp();
 if(physical&&bondTab==='spacing')return swOn?swHelp():spHelp();
 if(physical&&bondTab==='projection')return projHelp();
 if(physical&&bondTab==='dual')return project.tolerances?tolHelp():dualHelp();
 if(physical&&bondTab==='landing')return landHelp();
 if(physical&&project.oa?.openings)return multiHelp();
 if(physical)return bondHelp();
 show('使用 PinPlan',`<h3>1　核对端口和封装资料</h3><p>从「导入」选择 CSV 或常见 RTL 顶层声明与封装表。总线按位展开。参数位宽和宏请先展开，或直接提供逐位端口表。每张表最多 4096 行。空类型按普通数字 IO 处理，电压与标准不代填。</p>
 <h3>2　分配管脚</h3><p>点管脚号改绑，或选中端口行，再点封装图的空脚预览分配。点铅笔可改属性。可先搜索总线名再批量设置电压和标准。自动分配只填空位，锁图标可保护现有绑定。按 Ctrl+Z 撤销，Ctrl+Y 重做。点击工程名可新建工程或切换示例。</p>
 <h3>3　定位问题</h3><p>默认示例里，点击 <code>spi_cs_n</code> 的 <code>F5</code>，在空闲管脚中选择 <code>G5</code>。再点「自动分配」给 <code>spi_miso</code> 分配管脚。检查结果随修改同步更新。红色表示冲突，黄色表示证据待补。</p>
 <h3>4　保存与交接</h3><p>关闭前请导出工程 JSON，本地网页不会自动保存。管脚对照表含空闲脚和未绑定端口。全部问题解决后，可导出数字 IO 和时钟的 XDC 草案。实际器件、PAD 库、供电和时序须另行核对。</p>
 <div class="note">封装图按球位标签或连续编号推排，仅作定位示意。四边图假设顶视、左上起、逆时针编号。实际方向、缺球、间距与键合关系请对照封装图纸。两个示例均为合成数据。</div>`,{},'','','wide');
}
