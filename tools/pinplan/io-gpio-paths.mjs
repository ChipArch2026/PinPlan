import { reviewProgrammed } from './io-programmed.mjs';
import { prepareGpioModel } from './io-gpio-model.mjs';

// This is a fixed, reproducible cross-revision study, never an assertion
// that the historical MPW7 tapeout used this later Liberty release.
export async function reviewGpioPaths(data,programmed,catalog){
 const check=(condition,message)=>{if(!condition)throw Error('GPIO 路径对照 · '+message)};
 const snapshot=async(value,sha)=>{
  const raw=JSON.stringify(value);
  check(raw&&raw.length<200000,'输入表格大小异常。');
  check(globalThis.crypto?.subtle,'请使用支持本地 SHA-256 的环境。');
  const bytes=await globalThis.crypto.subtle.digest('SHA-256',new TextEncoder().encode(raw));
  check(Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('')===sha,'证据与随附版本不一致，请使用本版原始资料。');
  return JSON.parse(raw);
 };
 const model=structuredClone(catalog);
 const [d,p]=await Promise.all([
  snapshot(data,'5767d0eeab1c600058202a5dfaf3e2218163255e97db71c65ffa55296cf0fa7f'),
  snapshot(programmed,'6f3ca4c22fa8fd3e540e87448dfa0a8c893e640ad04ddc912ec308d8253de3c7'),
  prepareGpioModel(model)
 ]);
 const evidence=reviewProgrammed(p);
 check(evidence.revision===d.revision&&model.revision===d.modelRevision&&model.baseRevision===d.baseRevision,'芯片或时序库版本不一致。');
 check(!evidence.warnings.length&&d.rows.length===38&&d.aliases.length===14,'复位接点基准或路径规模异常。');
 const modes=['rtl','gate','layout'];
 const decode=(hex,r)=>{
  const x=parseInt(hex,16),bit=k=>(x>>d.reference.bits[k])&1;
  const management=bit('MGMT_EN')===1,reg=bit('OEB'),one=r.mgmtSource==='one';
  // With the external enable unobserved, an OEB register of zero makes
  // both branches of the reference management mux zero.
  const oe=management?(one||reg===0?reg:null):r.userOeb;
  const dm=x>>d.reference.bits.DM&7,slow=bit('SLOW'),ib=bit('MOD_SEL'),trip=bit('TRIP'),disabled=bit('INP_DIS');
  const tx=s=>dm!==6||slow!==s||oe===1?'no':oe===0?'conditional':'unknown';
  const rx=ib===0&&trip===0?'conditional':'no';
  return {word:hex,management,reg,oe,dm:dm.toString(2).padStart(3,'0'),slow,ib,trip,disabled,tx0:tx(0),tx1:tx(1),rx,
   rxInput:rx==='conditional'&&!disabled,userInput:!management&&!disabled&&rx==='conditional'&&r.userDirection==='input'};
 };
 const rows=[],nets=new Set(),bits=new Set();
 let shapes=0,cuts=0;
 for(const r of d.rows){
  const match=evidence.rows[r.gpio];
  check(['gpio','pad','master','control','config','rtl','gate','layout','userPort','userDirection','userOeb'].every(k=>match[k]===r[k])&&
   r.master===model.cell&&r.effectiveOe===null,'实例、逻辑角色、码值或单元映射不符。');
  check(r.paths.length===14&&r.bus.length===13,'每脚应有 14 条 PAD 路径和 13 条复位线。');
  for(const [i,t] of r.bus.entries()){
   const k=r.gpio*13+i,b=match.bits[i];
   check(t.bit===i&&t.index===k&&t.net==='gpio_defaults['+k+']'&&t.gate===b.gate&&t.observed===b.observed&&t.endpoints===2&&!bits.has(t.net),'复位位端点、逻辑或版图接点不符。');
   bits.add(t.net);
  }
  for(const [i,t] of r.paths.entries()){
   const a=d.aliases[i],offset=a.width===1?0:Number(a.role.at(-2));
   check(t.role===a.role&&t.net===a.bus+'['+(a.width*r.gpio+offset)+']'&&t.endpoints===2&&!nets.has(t.net),'控制器至 PAD 的别名、位号或端点不符。');
   nets.add(t.net);shapes+=t.shapes;cuts+=t.cuts;
  }
  const scenarios=Object.fromEntries(modes.map(k=>[k,decode(match[k],r)]));
  rows.push({...r,scenarios,differences:match.bitDifferences,activation:'unverified'});
 }
 const scenarios={};
 for(const mode of modes){
  const items=rows.map(r=>r.scenarios[mode]),count=fn=>items.filter(fn).length;
  const when=Object.fromEntries(['tx0','tx1','rx'].map(k=>[k,Object.fromEntries(['conditional','no','unknown'].map(s=>[s,count(t=>t[k]===s)]))]));
  scenarios[mode]={when,oeLow:count(t=>t.oe===0),oeHigh:count(t=>t.oe===1),oeUnknown:count(t=>t.oe==null),
   rxInput:count(t=>t.rxInput),userInput:count(t=>t.userInput)};
 }
 return {schema:'pinplan-gpio-path-report/1',status:'review',approved:false,revision:d.revision,openPdks:d.openPdks,
  skywaterPdk:d.skywaterPdk,modelRevision:d.modelRevision,baseRevision:d.baseRevision,reference:d.reference,
  sources:d.sources,aliases:d.aliases,arcs:model.arcs,summary:{gpios:rows.length,bits:bits.size,paths:nets.size,shapes,cuts,
   differences:evidence.summary.differences,verifiedActivations:0,scenarios},rows,
  limits:['MPW7 同版顶层门级网、复位接点与局部布线仅核对到宏边界。每条网的两个顶层端口引用不能换算成电容或扇出保证。',
   '控制器内部解码取自其他版本的 RTL。假设复位字已装入、没有串行改写、one 为高，且用户请求有效。管理侧未给定的使能仍待核。',
   '发送条件核对 OE_N、DM 和 SLOW。接收时序弧的 when 仅检查 IB_MODE_SEL 和 VTRIP_SEL，另列 INP_DIS 与用户输入角色。',
   'conditionalUserInput 表示用户控制、具有扫描输入角色且参考条件允许接收三者同时成立。assumedOeN 留空表示未知。十六进制复位字和 DM 位串按文本读取。',
   '实际芯片与查表库的 open_pdks 版本不同。未测实际使能、数据翻转、负载、时序或工艺可靠性，所有映射仅供复核。']};
}
export function gpioPathFiles(result){
 const quote=t=>'"'+String(t??'').replaceAll('"','""')+'"';
 const csv=(headers,rows)=>[headers,...rows.map(r=>r.map(quote).join(','))].join('\r\n')+'\r\n';
 const conditions=result.rows.flatMap(r=>['rtl','gate','layout'].map(src=>{
  const t=r.scenarios[src];
  return [r.gpio,src,t.word,r.userPort,r.userDirection,r.mgmtSource,t.management,t.reg,t.oe,t.dm,t.slow,t.ib,t.trip,t.disabled,t.tx0,t.tx1,t.rx,t.rxInput,t.userInput,r.activation];
 }));
 const paths=result.rows.flatMap(r=>r.paths.map((t,i)=>{
  const a=result.aliases[i];
  return [r.gpio,r.control,a.ctrlPin,t.net,r.pad,a.padPin,a.kind,t.endpoints,t.shapes,t.cuts,...t.controlPoint,...t.padPoint];
 }));
 return {'gpio-path-report.json':JSON.stringify(result,null,2)+'\n',
  'gpio-conditions.csv':csv('gpio,source,wordHex,userPort,userDirection,mgmtSource,management,oebBit,assumedOeN,dmBits,slow,ibModeSel,vtripSel,inpDis,tx0When,tx1When,rxWhen,rxInputAllowed,conditionalUserInput,activation',conditions),
  'gpio-net-paths.csv':csv('gpio,controller,controlPin,net,pad,padPin,kind,topEndpoints,shapes,cuts,controlXnm,controlYnm,padXnm,padYnm',paths)};
}
