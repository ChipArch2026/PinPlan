// Read only the connectivity subset of KiCad S-expressions. In particular,
// no external files, paths, symbol libraries, scripts or models are opened.
// Footprint geometry and tracks cannot establish physical continuity here.
export function parseKiCadPCB(text,options={}){
 const fail=message=>{throw Error('KiCad · '+message)};
 const check=(test,msg)=>{if(!test)fail(msg)};
 const label=(s,what,n=128)=>{
  check(typeof s==='string'&&s.length>0&&s.length<=n&&s.trim()===s&&!/[\p{C}\u2028\u2029\uFFFD]/u.test(s),what+' 为空、过长或含不可用字符。');
  return s;
 };
 const little=(s,n)=>s.length>n?s.slice(0,n)+'…':s;
 const reference=s=>{
  const r=label(s,'器件位号');
  check(!/[\s*?]/.test(r),'器件位号 '+little(r,48)+' 含空格或尚未标注。');
  return r;
 };
 check(options&&typeof options==='object'&&!Array.isArray(options)&&Object.keys(options).every(k=>k==='refs'),'可选参数仅接受 refs 位号列表。');
 const refs=Object.hasOwn(options,'refs')?options.refs:undefined;
 if(refs!==undefined)check(Array.isArray(refs)&&refs.length>0&&refs.length<=16384&&new Set(Array.from(refs,reference)).size===refs.length,'refs 必须为非空、无重复的器件位号列表。');
 const selected=refs===undefined?null:new Set(refs);
 check(typeof text==='string'&&text.length>0&&text.length<=32*1024*1024,'需提供非空的板图或网表文本，最多 32 Mi 字符。');
 check(!/[\x00-\x08\x0B\x0C\x0E-\x1F\u007F\uFFFD\p{Cs}]/u.test(text),'检测到无效字符，请按 UTF-8 重新导出。');

 // Iterative, selective parser. Empty, unterminated or trailing forms are
 // errors even inside discarded presentation data. Never use eval().
 const allowed=new Map([
  ['kicad_pcb',['version','footprint','module','net']],
  ['footprint',['fp_text','property','attr','pad']],['module',['fp_text','property','attr','pad']],
  ['pad',['net','layers','pintype']],
  ['export',['version','components','nets']],['components',['comp']],['comp',['ref']],
  ['nets',['net']],['net',['code','name','node']],['node',['ref','pin','pintype']]
 ]);
 const stack=[];
 let root=null,i=text.charCodeAt(0)===0xfeff?1:0,count=0,kept=0,atoms=0;
 const space=c=>c===32||c===9||c===10||c===13;
 const syntax=why=>fail(why+'（字符 '+(i+1)+'）。');
 while(i<text.length){
  const c=text.charCodeAt(i);
  if(space(c)){i++;continue}
  if(++count>6000000)syntax('表达式过大，请按板拆分');
  const current=stack[stack.length-1];
  if(c===40){
   if(!current&&root)syntax('只能导入一份完整文件');
   if(current&&!current.head)syntax('缺少字段名');
   if(stack.length>=128)syntax('嵌套层数超限');
   stack.push({head:null,keep:false});i++;continue;
  }
  if(c===41){
   if(!current?.head)syntax('多余右括号或空表达式');
   stack.pop();i++;continue;
  }
  if(!current)syntax('括号外存在多余内容');
  let quoted=c===34,escaped=false,start=i;
  if(quoted){
   i++;start=i;
   while(i<text.length&&text.charCodeAt(i)!==34){
    if(text.charCodeAt(i)===92){escaped=true;i++}
    i++;
   }
   if(i>=text.length)syntax('引号未闭合');
   i++;
   if(i<text.length&&!space(text.charCodeAt(i))&&text[i]!==')'&&text[i]!=='(')syntax('字符串后缺少分隔');
  }else{
   while(i<text.length&&!space(text.charCodeAt(i))&&text[i]!=='('&&text[i]!==')'){
    if(text[i]==='"')syntax('引号前缺少分隔');
    i++;
   }
  }
  if(!current.head){
   const parent=stack[stack.length-2];
   if((!parent||parent.keep)&&(quoted||i-start>256))syntax('字段名无效');
   const head=parent&&!parent.keep?'_':text.slice(start,i);
   current.head=head;
   if(!parent&&head!=='kicad_pcb'&&head!=='export')syntax('请选择 .kicad_pcb 或 KiCad S 表达式 .net 文件');
   current.keep=!parent||parent.keep&&!!allowed.get(parent.head)?.includes(head);
   if(parent?.keep&&!current.keep&&(
    parent.head==='nets'||parent.head==='components'||
    parent.head==='kicad_pcb'&&['pad','node','nets','components','export','kicad_pcb'].includes(head)||
    parent.head==='export'&&['node','net','comp','pad','export','kicad_pcb'].includes(head)||
    ['module','footprint','pad','node','net'].includes(parent.head)&&['net','pad','node','module','footprint'].includes(head)
   ))syntax('连接字段 '+head+' 出现于错误的层级');
   if(current.keep){
    if(++kept>350000)syntax('网络或触点数据过大');
    current.fields=[];current.args=[];current.quoted=[];
    if(!parent)root=current;else parent.fields.push(current);
   }
   if(parent?.keep)parent.nested=true;
  }else if(current.keep){
   // KiCad 5–7 may serialize a bare hide flag after fp_text's layer.
   if(current.nested){
    if(current.head==='fp_text'&&!quoted&&text.slice(start,i)==='hide')continue;
    syntax('子字段后存在无归属的值');
   }
   if(current.args.length>=512||++atoms>1000000)syntax('字段选项过多');
   let value=text.slice(start,i-Number(quoted));
   if(escaped&&value.length>65536)syntax('转义字段过长');
   if(escaped)value=value.replace(/\\([\s\S])/g,(_,s)=>{
    if(s==='\\'||s==='"')return s;
    if(s==='n')return '\n';
    if(s==='t')return '\t';
    if(s==='r')return '\r';
    syntax('不支持的转义，请检查原文件');
   });
   current.args.push(value);current.quoted.push(quoted);
  }
 }
 if(stack.length)syntax('文件截断或括号未闭合');
 check(root&&!root.args.length,'未找到完整板图或网表。');
 const many=(r,k)=>r.fields.filter(t=>t.head===k);
 const one=(r,k,required=true)=>{
  const a=many(r,k);
  check(a.length<=1&&(!required||a.length===1),r.head+' 的 '+k+' 缺失或重复。');
  return a[0];
 };
 const scalar=(r,k,required=true)=>{
  const t=one(r,k,required);if(!t)return null;
  check(t.args.length===1&&!t.nested,k+' 应只含一个值。');
  return t.args[0];
 };
 const version=scalar(root,'version'),pcb=root.head==='kicad_pcb',format=pcb?'kicad_pcb':'kicad_net';
 check(pcb?/^(?:[34]|20\d{6})$/.test(version):/^[DE]$/.test(version),'不支持的版本。');
 const stats={components:0,netCount:0,padCount:0,mergedPads:0,unconnected:0,ignoredFootprints:0,ignoredPads:0,stitchingVias:0,excludedComponents:0,excludedContacts:0};
 const codes=new Map(),names=new Set(),parts=new Map(),contacts=[],used=new Set(),omittedViaRefs=new Set();
 const code=s=>{
  check(typeof s==='string'&&/^(?:0|[1-9]\d{0,9})$/.test(s)&&Number(s)<=2147483647,'网络编号无效。');
  return s;
 };
 const register=(id,name)=>{
  code(id);
  check(!codes.has(id)&&!names.has(name),'网络编号或名称重复，无法确定唯一网络。');
  if(id==='0')check(pcb&&name==='','0 号网络必须为空。');
  else label(name,'网络名称',512);
  codes.set(id,name);names.add(name);
 };
 const addComponent=ref=>{
  check(!parts.has(ref)&&!omittedViaRefs.has(ref),'器件位号重复 '+little(ref,48)+'。');
  const pins=new Map();parts.set(ref,pins);
  return pins;
 };
 const addContact=(pins,ref,pin,raw,type)=>{
  label(pin,'脚号');
  if(type!==null)label(type,'引脚类型');
  const nc=raw===null||/^unconnected-\(/.test(raw)||/(?:^|\+)no_connect(?:\+|$)/.test(type||'');
  if(pins.has(pin)){
   const old=pins.get(pin);
   check(old.raw===raw&&old.nc===nc,'同一脚 '+little(ref,48)+'.'+little(pin,48)+' 重复且网络或未连接标记不同。');
   stats.mergedPads++;return;
  }
  pins.set(pin,{raw,nc});
 };
 if(pcb){
  for(const t of many(root,'net')){
   check(t.args.length===2&&!t.nested&&!t.quoted[0],'板级网络声明需包含编号与名称。');
   register(...t.args);
  }
  const parseNet=pad=>{
   const net=one(pad,'net',false);
   if(!net)return null;
   check(!net.nested,'焊盘网络声明格式无效。');
   const [id,name]=net.args;
   if(net.args.length===1){
    // KiCad 10 stores the quoted net name directly, with no net table.
    check(net.quoted[0]&&!codes.size&&Number(version)>=20250000,'焊盘网络名或编号缺失。');
    return label(id,'网络名称',512);
   }
   check(net.args.length===2&&!net.quoted[0],'焊盘网络应包含一个名称或编号与名称。');
   check(codes.has(code(id))&&codes.get(id)===name,'焊盘网络编号 '+id+' 与板级网络表不一致。');
   return id==='0'?null:name;
  };
  for(const fp of root.fields.filter(t=>t.head==='footprint'||t.head==='module')){
   const pads=many(fp,'pad'),attr=one(fp,'attr',false)?.args||[];
   const labels=fp.fields.filter(t=>t.head==='fp_text'&&t.args[0]==='reference'||t.head==='property'&&t.args[0]==='Reference');
   // The published TT carriers represent GND stitching as repeated, unannotated
   // footprints. Exclude only the explicit non-component single-hole pattern.
   const viaRef=labels[0]?.args[1];
   const stitching=labels.length===1&&labels[0].args.length===2&&/^(?:STITCH(?:SM)?[0-9]*|REF\*\*)$/.test(viaRef)&&
    pads.length===1&&pads[0].args[0]==='1'&&pads[0].args[1]==='thru_hole'&&/(?:^|:)StitchingVia[-_]/i.test(fp.args[0]||'')&&
    ['board_only','exclude_from_pos_files','exclude_from_bom'].every(k=>attr.includes(k));
   const records=[];
   for(const pad of pads){
    stats.padCount++;
    const [pin,kind]=pad.args;
    check(pad.args.length>=3&&['smd','thru_hole','np_thru_hole','connect'].includes(kind),'焊盘类型或基础字段不完整。');
    const net=parseNet(pad),layers=one(pad,'layers',false)?.args;
    check(!layers||layers.length>0&&layers.every(s=>s.length>0),'焊盘层声明为空。');
    const copper=!layers||layers.some(s=>s==='F&B.Cu'||s.endsWith('.Cu'));
    if(!pin||kind==='np_thru_hole'||!copper){
     check(net===null,'无脚号、非金属化或无铜焊盘声明了网络。');
     stats.ignoredPads++;continue;
    }
    if(stitching&&net==='GND'){
     check(!parts.has(viaRef),'缝合过孔与普通器件使用相同位号。');
     omittedViaRefs.add(viaRef);stats.ignoredPads++;stats.stitchingVias++;continue;
    }
    records.push([pin,net,scalar(pad,'pintype',false)]);
   }
   if(!records.length){stats.ignoredFootprints++;continue}
   check(labels.length===1&&labels[0].args.length>=2&&labels[0].args.slice(2).every(t=>['hide','unlocked'].includes(t)),'每个含编号焊盘的器件都需要唯一位号。');
   const ref=reference(labels[0].args[1]),pins=addComponent(ref);
   for(const r of records)addContact(pins,ref,...r);
  }
 }else{
  const catalog=one(root,'components',false),nets=one(root,'nets');
  check(!catalog?.args.length&&!nets.args.length,'器件或网络清单中有无归属的值。');
  if(catalog)for(const item of many(catalog,'comp'))addComponent(reference(scalar(item,'ref')));
  for(const t of many(nets,'net')){
   check(!t.args.length,'网络声明含额外的值。');
   const id=scalar(t,'code'),net=scalar(t,'name');register(id,net);
   const nodes=many(t,'node');
   check(nodes.length>0,'网络 '+little(net,64)+' 缺少器件节点。');
   for(const node of nodes){
    stats.padCount++;
    check(!node.args.length,'网络节点含额外的值。');
    const ref=reference(scalar(node,'ref')),pin=scalar(node,'pin');
    if(catalog)check(parts.has(ref),'节点位号 '+little(ref,48)+' 不在器件清单中。');
    const pins=parts.get(ref)||addComponent(ref);
    addContact(pins,ref,pin,net,scalar(node,'pintype',false));
   }
  }
 }
 if(selected)for(const ref of selected)check(parts.get(ref)?.size,'未找到有编号触点的器件 '+little(ref,48)+'。');
 let chars=0;
 for(const [ref,pins] of parts){
  if(!pins.size){stats.ignoredFootprints++;continue}
  if(selected&&!selected.has(ref)){stats.excludedComponents++;stats.excludedContacts+=pins.size;continue}
  stats.components++;
  for(const [pin,{raw,nc}] of pins){
   const net=nc?null:raw;
   if(nc)stats.unconnected++;else used.add(net);
   chars+=ref.length+pin.length+(net?.length||0);
   check(contacts.length<65536&&chars<=8*1024*1024,'接点超过 65536 项或标签总长超过 8 Mi 字符，请指定器件位号后再导入。');
   contacts.push({ref,pin,net});
  }
 }
 stats.netCount=used.size;
 check(contacts.length>0,'没有可用的具名器件和脚号。');
 return {format,version,contacts,stats};
}
