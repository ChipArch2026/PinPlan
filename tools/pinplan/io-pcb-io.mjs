import { parseKiCadPCB } from './io-kicad.mjs';
import { normalizePCB, pcbContacts, preparePCB, parsePlanningJSON } from './io-pcb.mjs';

// PinPlan input tables are lossless even for a supply called +3V3 or a
// literal leading apostrophe. An explicit marker distinguishes our escaped
// text from third-party CSV, whose net names must never be silently changed.
const ppPCBTable=(()=>{
 const protection='#pinplan-pcb-csv/1';
 const dangerous=x=>/^[=+\-@']/.test(String(x).normalize('NFKC').trimStart());
 const headers={
  contacts:['ref','pin','net'],targets:['port','board','ref','pin','net','series','also'],
  links:['boardA','refA','pinA','boardB','refB','pinB'],assignments:['port','pin']
 };
 const aliases={ref:['位号','器件位号','reference','refdes'],pin:['脚号','管脚','封装脚','触点','pad'],net:['网络','网名','网络名','netname'],
  board:['板号','目标板'],port:['端口','端口名','信号'],series:['串联电阻'],also:['并接目标']};
 function fail(msg){throw Error('PCB 表格 · '+msg)}
 const unquote=s=>{
  if(!s.startsWith("'")||!dangerous(s.slice(1)))return s;
  return s.slice(1);
 };
 function parse(text,key){
  const fields=headers[key];
  if(!Object.hasOwn(headers,key))fail('未知表名。');
  if(typeof text!=='string'||text.length>16*1024*1024||/[\0\uFFFD]/.test(text))fail('请检查 UTF-8 文件和表格大小。');
  let first=true,escaped=false,columns=null,delim=',',lineNo=0;
  const rows=[];
  const max=key==='contacts'?65536:key==='links'?8192:4096;
  const names=new Map();
  for(const name of fields)for(const h of [name.toLowerCase(),...(aliases[name]||[])])names.set(h,name);
  const csv=text.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n');
  for(let offset=0;offset<csv.length;){
   const next=csv.indexOf('\n',offset),line=csv.slice(offset,next<0?csv.length:next);
   offset=next<0?csv.length:next+1;
   lineNo++;
   if(!line.trim()&&!line.includes('\t'))continue;
   if(first&&line===protection){first=false;escaped=true;continue}
   first=false;
   const bad=s=>fail('第 '+lineNo+' 行'+s);
   if(line.length>131072)bad('过长。');
   if(!columns)delim=line.includes('\t')&&!line.includes(',')?'\t':',';
   const cells=[];
   for(let i=0;;){
    if(cells.length>=fields.length)bad('多出列。');
    while(line[i]===' ')i++;
    let cell='';
    if(line[i]==='"'){
     i++;
     while(true){
      if(i>=line.length)bad('有未闭合的引号。');
      if(line[i]!=='"'){cell+=line[i++];continue}
      i++;
      if(line[i]!=='"')break;
      cell+='"';i++;
     }
     while(line[i]===' ')i++;
     if(i<line.length&&line[i]!==delim)bad('引号外有多余字符。');
    }else{
     const end=line.indexOf(delim,i),raw=line.slice(i,end<0?line.length:end);
     if(raw.includes('"'))bad('字段引号错误。');
     cell=raw.replace(/ +$/,'');i=end<0?line.length:end;
    }
    cells.push(escaped?unquote(cell):cell);
    if(i===line.length)break;
    i++;
   }
   if(!columns){
    columns=cells.map(c=>names.get(c.toLowerCase().replace(/[\s_-]+/g,'')));
    if(columns.some(k=>!k)||new Set(columns).size!==columns.length)bad('有未知或重复的表头，请使用 '+fields.join(', ')+'。');
    const required=key==='targets'?['port','board']:fields;
    for(const k of required)if(!columns.includes(k))bad('缺少列 '+k+'。');
    if(key==='targets'&&(columns.includes('ref')!==columns.includes('pin')||!columns.includes('ref')&&!columns.includes('net')))bad('目标必须有位号与脚号，或网名。');
    continue;
   }
   if(columns.length!==cells.length)bad('列数不一致。');
   const data=Object.fromEntries(columns.map((h,i)=>[h,cells[i]]));
   if(key==='contacts')rows.push({...data,net:data.net||null});
   else if(key==='links')rows.push({a:{board:data.boardA,ref:data.refA,pin:data.pinA},b:{board:data.boardB,ref:data.refB,pin:data.pinB}});
   else if(key==='targets'){
    const {board,port,ref,pin,net}=data;
    const target={board,...(ref||pin?{ref,pin}:{}),...(net?{net}:{})};
    const r={port,target};
    for(const name of ['series','also'])if(data[name]){
     try{r[name]=parsePlanningJSON(data[name])}catch{bad('的 '+name+' 必须是 JSON 数组。')}
     if(!Array.isArray(r[name]))bad('的 '+name+' 必须是 JSON 数组。');
    }
    rows.push(r);
   }else rows.push(data);
   if(rows.length>max)bad('超过表格容量。');
  }
  if(!columns||key!=='links'&&!rows.length)fail('缺少表头或数据。');
  return key==='contacts'?pcbContacts(rows):rows;
 }
 function write(fields,items,roundtrip=false){
  let marker=false;
  const cell=v=>{
   let x=String(v??'');
   if(typeof v==='string'&&dangerous(x)){marker=true;x="'"+x}
   return /[",\t\r\n]/.test(x)?'"'+x.replaceAll('"','""')+'"':x;
  };
  const lines=items.map(t=>fields.map(k=>cell(t[k])).join(','));
  return (roundtrip&&marker?protection+'\r\n':'')+[fields.join(','),...lines].join('\r\n')+'\r\n';
 }
 function exportTable(key,rows){
  if(!Object.hasOwn(headers,key))fail('未知表名。');
  const items=key==='targets'?rows.map(t=>({port:t.port,...t.target,series:t.series?JSON.stringify(t.series):'',also:t.also?JSON.stringify(t.also):''})):
   key==='links'?rows.map(t=>({boardA:t.a.board,refA:t.a.ref,pinA:t.a.pin,boardB:t.b.board,refB:t.b.ref,pinB:t.b.pin})):rows;
  return write(headers[key],items,true);
 }
 return {parse,write,exportTable};
})();
export function parsePCBTable(text,key){return ppPCBTable.parse(text,key)}
export function pcbTableCSV(key,rows){return ppPCBTable.exportTable(key,rows)}

export function parsePCBSource(text,refs){
 if(typeof text!=='string')throw Error('需要 UTF-8 板图或表格。');
 if(text.trimStart().startsWith('('))return parseKiCadPCB(text,refs===undefined?{}:{refs});
 const all=parsePCBTable(text,'contacts'),components=new Set(all.map(c=>c.ref));
 if(refs!==undefined&&(!Array.isArray(refs)||!refs.length||new Set(refs).size!==refs.length||refs.some(ref=>!components.has(ref))))
  throw Error('器件筛选应为表内不重复的位号列表。');
 const allowed=refs?new Set(refs):components,contacts=all.filter(t=>allowed.has(t.ref));
 return {format:text.includes('\t')?'tsv':'csv',version:'',contacts,stats:{components:allowed.size,netCount:new Set(contacts.filter(t=>t.net!==null).map(t=>t.net)).size,
  padCount:all.length,mergedPads:0,unconnected:contacts.filter(t=>t.net===null).length,ignoredFootprints:0,ignoredPads:0,stitchingVias:0,
  excludedComponents:components.size-allowed.size,excludedContacts:all.length-contacts.length}};
}

export function comparePCBInputs(left,right){
 // Compare contacts by board and exact reference designator, including the
 // distinction between a missing contact and a present no-net pad.
 const index=spec=>{
  const result=new Map();
  if(spec)for(const b of spec.boards)for(const c of b.contacts)result.set(JSON.stringify([b.id,c.ref,c.pin]),{board:b.id,...c});
  return result;
 };
 const before=index(left),after=index(right),changes=[],counts={added:0,removed:0,renamed:0,disconnected:0,connected:0,unchanged:0};
 for(const id of new Set([...before.keys(),...after.keys()])){
  const a=before.get(id),b=after.get(id);
  const state=!a?'added':!b?'removed':a.net===b.net?'unchanged':a.net===null?'connected':b.net===null?'disconnected':'renamed';
  counts[state]++;
  if(state!=='unchanged'){
   const {board,ref,pin}=b||a;
   changes.push({board,ref,pin,state,originalNet:a?.net??null,net:b?.net??null});
  }
 }
 const versions=[...new Set([...(left?.boards||[]),...(right?.boards||[])].map(b=>b.id))].map(id=>{
  const a=left?.boards.find(b=>b.id===id),b=right?.boards.find(b=>b.id===id);
  return {board:id,original:a?.revision??null,revision:b?.revision??null,changed:changes.filter(c=>c.board===id).length};
 });
 return {counts,versions,changes};
}
export function updatePCBInputs(base,edits={}){
 if(!base)throw Error('请先提供含工程名、芯片位号和接口约定的 PCB JSON。');
 const next=structuredClone(base);
 if(edits.netlist!==undefined){
  const id=edits.id||next.device?.board,board=next.boards?.find(b=>b.id===id);
  if(!board)throw Error('找不到待替换的 PCB 板号。');
  if(!edits.revision||!edits.source)throw Error('替换板图时须声明资料来源和版本。');
  const parsed=parsePCBSource(edits.netlist,edits.refs);
  Object.assign(board,{source:edits.source,revision:edits.revision,format:parsed.format,contacts:parsed.contacts});
 }else if(['source','revision','refs','id'].some(k=>edits[k]!==undefined))throw Error('板号、来源、版本或筛选位号须与板图文件一起提供。');
 if(edits.targets!==undefined)next.rows=parsePCBTable(edits.targets,'targets');
 if(edits.links!==undefined)next.links=parsePCBTable(edits.links,'links');
 return normalizePCB(next);
}
export function pcbAuditFiles(spec,before,after,change=null){
 const json=t=>JSON.stringify(t,null,2)+'\n';
 const table=(fields,rows)=>ppPCBTable.write(fields.split(' '),rows);
 const old=new Map(before.rows.map(r=>[r.port,r]));
 const ports=after.rows.map(r=>({...r,originalPin:old.get(r.port)?.pin,originalNet:old.get(r.port)?.net,originalStatus:old.get(r.port)?.status,
  targetBoard:r.target?.board,targetRef:r.target?.ref,targetPin:r.target?.pin,expectedNet:r.target?.net,
  allowed:JSON.stringify(r.allowed),available:JSON.stringify(r.available),codes:r.codes.join('|'),also:JSON.stringify(r.also)}));
 const steps=after.rows.flatMap(r=>r.path.map((v,i)=>({port:r.port,pin:r.pin,step:i+1,type:v.type,
  fromBoard:v.from.board,fromRef:v.from.ref,fromPin:v.from.pin,fromNet:v.from.net,
  toBoard:v.to.board,toRef:v.to.ref,toPin:v.to.pin,toNet:v.to.net,ohm:v.ohm,source:v.source})));
 const files={'pcb.json':json(spec),'pcb-audit.json':json({before,after}),
  'pcb-targets.csv':pcbTableCSV('targets',spec.rows),'pcb-links.csv':pcbTableCSV('links',spec.links),
  ...(after.rows.some(t=>t.listed&&(!t.pin||['power','ground'].includes(t.kind)))?{}:{'pcb-assignments.csv':pcbTableCSV('assignments',after.rows.filter(t=>t.listed))}),
  'pcb-connectivity.csv':table('port kind originalPin originalNet originalStatus pin net targetBoard targetRef targetPin expectedNet targetNet nearBoard nearNet available allowed matched locked status codes reason also',ports),
  'pcb-steps.csv':table('port pin step type fromBoard fromRef fromPin fromNet toBoard toRef toPin toNet ohm source',steps),
  'pcb-issues.csv':table('level code port message',after.issues)};
 spec.boards.forEach((b,i)=>{files['pcb-contacts-'+(i+1)+'.csv']=pcbTableCSV('contacts',b.contacts)});
 if(change){
  files['pcb-revision.json']=json(change);
  if(change.fixed)files['pcb-impacts.csv']=table('port pin state originalStatus status originalNet net originalTargetNet targetNet reason originalTarget target originalPath path',
   change.fixed.impacts.map(t=>({...t,...Object.fromEntries(['originalTarget','target','originalPath','path'].map(k=>[k,JSON.stringify(t[k])]))})));
  files['pcb-changes.csv']=table('board ref pin state originalNet net',change.changes);
 }
 return files;
}

// Standalone review requires an explicit original port-to-ball table. Only
// signal assignments are interpreted here, never power intent or IO types.
export function reviewPCBPorts(raw,entries){
 const pcb=normalizePCB(raw);
 if(!Array.isArray(entries)||!entries.length||entries.length>4096)throw Error('板级对照需要 1 至 4096 条信号绑定。');
 const names=new Set(),used=new Set();
 const signal=x=>typeof x==='string'&&x.trim()===x&&x.length>0&&x.length<=128&&!/[\p{C}\u2028\u2029\uFFFD]/u.test(x);
 const ports=entries.map(t=>{
  if(!t||typeof t!=='object'||Array.isArray(t)||Object.keys(t).some(k=>!['port','pin'].includes(k))||
   !signal(t.port)||!signal(t.pin)||names.has(t.port)||used.has(t.pin))throw Error('信号表仅接受 port、pin 两列，端口和脚号均须为非空且唯一的字符串。');
  names.add(t.port);used.add(t.pin);return {name:t.port,pin:t.pin,kind:'io'};
 });
 const pins=pcb.boards.find(b=>b.id===pcb.device.board)?.contacts.filter(t=>t.ref===pcb.device.ref).map(t=>({pin:t.pin,kind:'io'}))||[];
 const input={name:pcb.project,pins,ports};
 const a=preparePCB(pcb,input).audit(ports.map(t=>({port:t.name,pin:t.pin,locked:false,reason:'',status:'ok'})));
 return {...a,approved:false,scopeNote:'只对照声明的信号、触点与网络。不判定 IO 电气、供电、真实铜线、固件或实物连通。'};
}

export function pcbImportFiles(parsed){
 const json=v=>JSON.stringify(v,null,2)+'\n';
 const {contacts,...summary}=parsed;
 return {'pcb-contacts.csv':pcbTableCSV('contacts',contacts),'pcb-contacts.json':json(contacts),'pcb-import.json':json(summary)};
}

// Resolve each *signal* from its independently supplied board-side goal. Do
// not seed the resolver with the historical pin map, even as a tie breaker.
export function resolvePCBSignals(raw,comparison=null){
 const pcb=normalizePCB(raw);
 const pins=pcb.boards.find(b=>b.id===pcb.device.board)?.contacts.filter(t=>t.ref===pcb.device.ref).map(t=>({pin:t.pin,kind:'io'}))||[];
 const ports=pcb.rows.map(r=>({name:r.port,pin:'',kind:'io'}));
 const check=preparePCB(pcb,{name:pcb.project,pins,ports});
 const trial=ports.map(t=>({port:t.name,pin:check.uniquePin(t.name),locked:false,reason:'',status:'ok'}));
 const audit=check.audit(trial);
 audit.approved=false;
 audit.scopeNote='仅按声明反查信号脚。需另核单元电气、封装功能、供电、复位、装配和固件。';
 const complete=audit.summary.status==='ok'&&audit.summary.passed===ports.length;
 const signals=complete?trial.map(({port,pin})=>({port,pin})):[];
 const loops=[],difference=[];
 let equal=null;
 if(comparison!==null){
  // Validate exact identifiers and uniqueness even when resolution failed.
  reviewPCBPorts(pcb,comparison);
  const old=new Map(comparison.map(t=>[t.port,t.pin])),derived=new Map(signals.map(t=>[t.port,t.pin]));
  if(complete){
   const next=new Map();
   for(const port of new Set([...old.keys(),...derived.keys()])){
    const a=old.get(port),b=derived.get(port);
    if(a===b)continue;
    const change={port,originalPin:a??null,derivedPin:b??null};
    difference.push(change);
    if(a&&b)next.set(a,change);
   }
   equal=difference.length===0;
   const seen=new Set();
   for(const first of next.keys()){
    if(seen.has(first))continue;
    let at=first;const chain=[];
    while(next.has(at)&&!seen.has(at)){
     seen.add(at);
     const item=next.get(at);chain.push(item);at=item.derivedPin;
    }
    if(at===first)loops.push(chain);
   }
  }
 }
 return {schema:'pinplan-pcb-resolution/1',complete,approved:false,scopeNote:audit.scopeNote,signals,audit,equal,difference,loops};
}

export function pcbResolutionFiles(result){
 const {audit,...meta}=result;
 const files={'pcb-resolution.json':JSON.stringify({...meta,issues:audit.issues},null,2)+'\n'};
 if(result.complete){
  files['pcb-derived-signals.csv']=pcbTableCSV('assignments',result.signals);
  if(result.equal!==null)files['pcb-difference.csv']=ppPCBTable.write(['port','originalPin','derivedPin'],result.difference);
 }
 return files;
}

// Index once per net; don't materialize all terminal pairs of a large rail.
export function pcbFanout(contacts,ref){
 const list=pcbContacts(contacts),byNet=new Map();
 for(const t of list){
  if(t.net===null)continue;
  if(!byNet.has(t.net))byNet.set(t.net,{net:t.net,pins:[],peers:[]});
  const g=byNet.get(t.net);
  if(t.ref===ref)g.pins.push(t.pin);else g.peers.push({ref:t.ref,pin:t.pin});
 }
 const rows=list.filter(t=>t.ref===ref).map(t=>{
  const g=byNet.get(t.net);
  return {pin:t.pin,net:t.net,sameDevice:g?g.pins.length-1:0,external:g?.peers.length||0,state:!g?'nc':!g.peers.length?'alone':g.pins.length>1?'shared':'linked'};
 });
 if(!rows.length)throw Error('本板没有位号 '+ref+'。');
 const counts={nc:0,alone:0,shared:0,linked:0};
 for(const t of rows)counts[t.state]++;
 return {schema:'pinplan-pcb-fanout/1',ref,rows,nets:[...byNet.values()].filter(g=>g.pins.length),counts,approved:false};
}
export function pcbFanoutFiles(fanout){
 return {'pcb-fanout.json':JSON.stringify(fanout,null,2)+'\n',
  'pcb-pin-nets.csv':ppPCBTable.write(['pin','net','sameDevice','external','state'],fanout.rows)};
}


// Hold all chip assignments fixed while changing board evidence. This view
// is separate from before/after optimization on the new revision.
export function pcbRevisionImpact(left,right,project,binding,rows,basis='original'){
 const change=comparePCBInputs(left,right);
 const inspect=spec=>preparePCB(spec,project,binding).audit(rows.map(({port,pin,locked})=>({port,pin,locked,status:'ok',reason:''})));
 const before=inspect(left),after=inspect(right);
 const counts={lost:0,restored:0,added:0,removed:0,changed:0,unchanged:0};
 const impacts=[];
 const sig=t=>JSON.stringify([t.net,t.target,t.targetNet,t.also,t.path,t.status,t.codes,t.allowed]);
 for(const [i,t] of after.rows.entries()){
  const a=before.rows[i];
  const state=a.listed&&!t.listed?'removed':!a.listed&&t.listed?'added':
   a.status==='ok'&&t.status!=='ok'?'lost':a.status!=='ok'&&t.status==='ok'?'restored':sig(a)!==sig(t)?'changed':'unchanged';
  counts[state]++;
  if(state==='unchanged')continue;
  impacts.push({port:t.port,pin:t.pin,state,originalStatus:a.status,status:t.status,originalNet:a.net,net:t.net,
   originalTargetNet:a.targetNet,targetNet:t.targetNet,originalPath:a.path,path:t.path,reason:t.reason||a.reason,
   originalTarget:a.target,target:t.target});
 }
 const fixed={basis,before:before.summary,after:after.summary,counts,impacts,issues:after.issues,approved:false};
 return {...change,fixed};
}

