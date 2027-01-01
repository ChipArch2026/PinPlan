// Read-only audit for the 38-pad Caravel extraction contract. Reconstruct
// every word from the actual contacts, ignoring summary and advisory flags.
// Contact coordinates use the caravel frame, prior to the OAS top offset.
export function reviewProgrammed(d){
 const check=(test,msg)=>{if(!test)throw Error('复位配置复核 · '+msg)};
 const word=s=>typeof s==='string'&&/^[01][0-9a-f]{3}$/.test(s);
 const valid=s=>typeof s==='string'&&s.length>0&&s.length<=200&&!/[\p{C}\u2028\u2029]/u.test(s);
 const nm=v=>Number.isSafeInteger(v)&&Math.abs(v)<=1e9;
 const columns=['bit','value','mconX','mconY','tieX','tieY','outputX','outputY'];
 const equal=(a,b)=>Array.isArray(a)&&a.length===b.length&&a.every((t,i)=>t===b[i]);
 check(d?.schema==='pinplan-programmed/1'&&d.units==='nm'&&d.frame==='caravel'&&valid(d.name)&&
  valid(d.revision)&&/^[a-f0-9]{40}$/.test(d.revision)&&valid(d.source)&&d.source.includes(d.revision)&&
  valid(d.oasisRoot)&&Array.isArray(d.oasisOffset)&&d.oasisOffset.length===2&&d.oasisOffset.every(nm),
 '请确认同一提交、坐标系、顶层偏移和 nm 单位。');
 check(equal(d.contactColumns,columns)&&Array.isArray(d.rows)&&d.rows.length===38&&
  d.cells&&typeof d.cells==='object'&&!Array.isArray(d.cells)&&Object.keys(d.cells).length<=38,
 '需要 38 个 GPIO 和已知列顺序的接点表。');
 const cells=new Map(),warnings=[];
 for(const [code,c] of Object.entries(d.cells)){
  check(word(code)&&Array.isArray(c?.contacts)&&c.contacts.length===13,'每个编程宏须有 13 个接点。');
  const sites=new Set(),outputs=new Set(),contacts=[];
  let value=0;
  for(const a of c.contacts){
   check(Array.isArray(a)&&a.length===8&&a.every(nm)&&a[0]>=0&&a[0]<13&&!contacts[a[0]]&&
    [0,1].includes(a[1]),'接点位号、电平或坐标无效。');
   const [bit,v,x,y,tieX,tieY,outX,outY]=a;
   sites.add([x,y].join());outputs.add([outX,outY].join());
   value|=v<<bit;
   contacts[bit]={bit,value:v,x,y,tieX,tieY,outX,outY};
  }
  check(sites.size===13&&outputs.size===13,'编程接点或输出落点重复。');
  const layout=value.toString(16).padStart(4,'0');
  if(c.layout!==layout)warnings.push(code+' 宏附带码与接点逐位复算不一致。');
  cells.set(code,{layout,contacts});
 }
 const dir=code=>({
  '0402':'input','0403':'input','0801':'input','0800':'input','0c00':'input','0c01':'input',
  '1808':'output','1809':'output','1800':'bidirectional','1801':'bidirectional','1803':'conditional',
  '000a':'analog','000b':'analog'
 }[code]||'unknown');
 const modes={MGMT_STD_INPUT_NOPULL:'0403',MGMT_STD_INPUT_PULLDOWN:'0c01',MGMT_STD_INPUT_PULLUP:'0801',
  MGMT_STD_OUTPUT:'1809',MGMT_STD_BIDIRECTIONAL:'1801',MGMT_STD_ANALOG:'000b',USER_STD_INPUT_NOPULL:'0402',
  USER_STD_INPUT_PULLDOWN:'0c00',USER_STD_INPUT_PULLUP:'0800',USER_STD_OUTPUT:'1808',USER_STD_BIDIRECTIONAL:'1800',
  USER_STD_OUT_MONITORED:'1802',USER_STD_ANALOG:'000a'};
 const rows=[],seen=new Set(),used=new Set(),ctrl=new Set(),ports=new Set(),pads=new Set(),configs=new Set();
 const discrep=[],contacts=new Set();
 let gateMatches=0,layoutMatches=0,macroMatches=0,matched=0,userInputs=0,userOutputs=0,userOwned=0;
 for(const r of d.rows){
  const g=r?.gpio,area=g<19?1:2,index=g<19?g:g-19;
  check(Number.isInteger(g)&&g>=0&&g<38&&!seen.has(g),'GPIO 编号缺失、越界或重复。');
  seen.add(g);
  check(r.pin==='mprj_io['+g+']'&&r.config==='gpio_defaults_block_'+g&&
   r.area==='area'+area&&r.pad==='mprj_pads.area'+area+'_io_pad['+index+']'&&
   r.master==='sky130_ef_io__gpiov2_pad_wrapped'&&r.analogSupply==='vdda'+area&&r.analogReturn==='vssa'+area,
   'GPIO'+g+' 的管脚、实例或模拟供电区域有误。');
  check(valid(r.control)&&!ctrl.has(r.control)&&[r.x,r.y,r.configX,r.configY].every(nm)&&
   ['r0','r90','r270'].includes(r.padOrient)&&['r0','m90','r270'].includes(r.configOrient),
   'GPIO'+g+' 的控制实例、坐标或朝向无效。');
  ctrl.add(r.control);pads.add([r.x,r.y].join());configs.add([r.configX,r.configY].join());
  check([r.rtl,r.gate,r.macro,r.gateMacro].every(word)&&cells.has(r.macro)&&valid(r.mode)&&
   (r.mode==='FIXED'||r.mode.startsWith('GPIO_MODE_')&&modes[r.mode.slice(10)]===r.rtl),
   'GPIO'+g+' 请核对 13 位配置码、模式及编程宏。');
  check([0,1].includes(r.userOeb)&&((r.userPort===null&&r.userDirection===null)||
   valid(r.userPort)&&!ports.has(r.userPort)&&['input','output'].includes(r.userDirection)),
   '用户模块端口、方向或输出使能无效。');
  if(r.userPort!==null)ports.add(r.userPort);
  const c=cells.get(r.macro),rtl=parseInt(r.rtl,16),gl=parseInt(r.gate,16);
  const owner=rtl&1?'management':'user';
  const resetDirection=dir(r.rtl),layoutDirection=dir(c.layout);
  const macroMatch=r.gateMacro===r.macro&&r.gateMacro===r.gate;
  const match=macroMatch&&r.rtl===r.gate&&r.rtl===c.layout;
  const differences=[],bits=[];
  for(const p of c.contacts){
   const {bit,x,y,value:observed}=p;
   const expected=(rtl>>bit)&1,gate=(gl>>bit)&1;
   // 170 nm square MCON. Transform the entire square, then take its
   // minimum corner. The origin itself is not invariant under reflection.
   const [dx,dy]=r.configOrient==='m90'?[-x-170,y]:r.configOrient==='r270'?[y,-x-170]:[x,y];
   const box={x:r.configX+dx,y:r.configY+dy,layer:67,datatype:44,width:170,height:170};
   contacts.add([box.x,box.y].join());
   bits.push({bit,expected,gate,observed,...box});
   if(expected!==observed){differences.push(bit);discrep.push({gpio:g,bit,expected,observed,...box})}
  }
  if(r.layout!==c.layout||r.owner!==owner||r.resetDirection!==resetDirection||
     r.layoutDirection!==layoutDirection||r.match!==match||!equal(r.bitDifferences,differences))
   warnings.push('GPIO'+g+' 附带标记与逐位复算不一致。');
  used.add(r.macro);
  gateMatches+=Number(r.rtl===r.gate);layoutMatches+=Number(r.rtl===c.layout);
  macroMatches+=Number(macroMatch);matched+=Number(match);
  userInputs+=Number(r.userDirection==='input');userOutputs+=Number(r.userDirection==='output');userOwned+=Number(owner==='user');
  const {pin,pad,master,area:region,analogSupply,analogReturn,x,y,mode,config,macro,control,userPort,userDirection,userOeb}=r;
  rows.push({gpio:g,pin,pad,master,area:region,analogSupply,analogReturn,x,y,mode,config,macro,control,
   userPort,userDirection,userOeb,rtl:r.rtl,gate:r.gate,gateMacro:r.gateMacro,layout:c.layout,owner,resetDirection,layoutDirection,
   macroMatch,match,bitDifferences:differences,bits});
 }
 check(used.size===cells.size&&pads.size===38&&configs.size===38&&contacts.size===494,'存在悬空宏、重复位置或重叠接点。');
 rows.sort((a,b)=>a.gpio-b.gpio);discrep.sort((a,b)=>a.gpio-b.gpio||a.bit-b.bit);
 const summary={gpios:38,bits:494,gateMatches,layoutMatches,bitMatches:494-discrep.length,differences:discrep.length,
  userInputs,userOutputs,userOwned};
 if(Object.entries(summary).some(([k,n])=>d.summary?.[k]!==n))warnings.push('附带汇总与复算不一致。');
 if(!Array.isArray(d.discrepancies)||discrep.length!==d.discrepancies.length||
   discrep.some((a,i)=>Object.entries(a).some(([k,v])=>d.discrepancies[i]?.[k]!==v)))
  warnings.push('附带的差异坐标或期望值与接点变换不一致。');
 return {schema:'pinplan-programmed-audit/1',name:d.name,revision:d.revision,source:d.source,units:'nm',frame:d.frame,
  oasisRoot:d.oasisRoot,oasisOffset:[...d.oasisOffset],status:matched<38||warnings.length?'conflict':'review',approved:false,
  summary:{...summary,macroMatches,matched},discrepancies:discrep,warnings,rows,
  limits:['依据输入的接点连通提取值复算。原始 OASIS 须另行独立提取。','复位方向与用户逻辑端口方向分开记录。运行时状态、固件和硅后行为待核。','未覆盖顶层 LVS、ESD、噪声、驱动能力及封装。']};
}
