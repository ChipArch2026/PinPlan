// Optional, explicitly declared supply networks, physical windows and ESD links.
// Identifiers are intentionally kept smaller than a general spreadsheet dialect.
const ppPlanningTables={
 rails:['net','kind','voltage','ports','load','limit','minPins','sides','slots'],
 zones:['side','kind','from','to'],
 paths:['port','clamp','supply','ground']
};
function ppPolicyKeys(key){
 if(!Object.hasOwn(ppPlanningTables,key))throw Error('请选择 rails、zones 或 paths。');
 return ppPlanningTables[key];
}
export function normalizePolicy(raw){
 const object=(value,keys,label)=>{
  if(!value||typeof value!=='object'||Array.isArray(value))throw Error(label+'应为对象');
  for(const key of Object.keys(value))if(!keys.includes(key))throw Error(label+'含未知字段 '+key.slice(0,60));
 };
 object(raw,Object.keys(ppPlanningTables),'规划规则');
 const nets=new Set(),ports=new Set(),slots=new Set(),paths=new Set(),windows=new Map(),output={};
 for(const [key,cols] of Object.entries(ppPlanningTables)){
  const rows=Object.hasOwn(raw,key)?raw[key]:[];
  if(!Array.isArray(rows)||rows.length>4096)throw Error(key+' 应为不超过 4096 行的数组。');
  output[key]=Array.from(rows,(r,i)=>{
   const label=key+' 第 '+(i+1)+' 行';
   const fail=msg=>{throw Error(label+' · '+msg)};
   object(r,cols,label);
   const id=(s,k,optional=false)=>{
    if(s==null)s='';
    if(typeof s==='number'&&k==='slot'&&Number.isFinite(s))s=String(s);
    if(typeof s!=='string')fail(k+' 应为文本');
    s=s.trim();
    if(!s&&optional)return '';
    const pattern=k==='port'?/^[A-Za-z_][A-Za-z0-9_$]*(?:\[(?:0|[1-9]\d*)\])?$/:k==='slot'?/^[A-Za-z0-9_][A-Za-z0-9_.-]*$/:/^[\p{L}\p{N}_$][\p{L}\p{N}_.$:/\[\]!-]*$/u;
    if(s.length>128||!pattern.test(s))fail(k+' 标识符缺失或无效');
    return k==='slot'?s.toUpperCase():s;
   };
   const num=(k,min,max)=>{
    let v=r[k];if(v==null||typeof v==='string'&&!v.trim())return null;
    if(typeof v==='string'){
     v=v.trim();if(v.length>48||!(/^-?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(v)))fail(k+' 数值格式不正确');
     if(+v===0&&/[1-9]/.test(v.split(/[eE]/)[0]))fail(k+' 数值过小');
     v=Number(v);
    }
    if(!Number.isFinite(v)||v<min||v>max)fail(k+' 应在 '+min+' 至 '+max+' 之间');
    if(!['from','to'].includes(k)&&Math.round(v*1e6)/1e6!==v)fail(k+' 最多六位小数');
    return v===0?0:v;
   };
   const unique=(set,v)=>{if(set.has(v))fail('重复标识 '+v);set.add(v);return v};
   const choice=(k,options)=>{const s=id(r[k],k);if(!options.includes(s))fail(k+' 应为 '+options.join(' / '));return s};
   const list=(k,field,set)=>{
    const a=r[k]??[];if(!Array.isArray(a)||a.length+set.size>4096)fail(k+' 需要数组，全表最多 4096 项');
    return Array.from(a,s=>unique(set,id(s,field)));
   };
   if(key==='rails'){
    const net=unique(nets,id(r.net,'net')),kind=choice('kind',['power','ground']);
    const v=num('voltage',-1e6,1e6),load=num('load',0,1e6),limit=num('limit',0.000001,1e6),minPins=num('minPins',1,4096);
    if(minPins!==null&&!Number.isInteger(minPins))fail('minPins 需要正整数');
    if(v!==null&&(kind==='ground'?v!==0:v===0))fail('地网必须为 0 V，电源网必须为非零电压');
    const sides=id(r.sides,'sides',true).toUpperCase();
    if(!/^[WSEN]*$/.test(sides)||new Set(sides).size!==sides.length)fail('sides 应为不重复的 W、S、E、N 组合');
    return {net,kind,voltage:v===null?'':String(v),ports:list('ports','port',ports),load,limit,minPins,sides,slots:list('slots','slot',slots)};
   }
   if(key==='zones'){
    const side=choice('side',['W','S','E','N']),kind=choice('kind',['digital','analog','mixed']);
    const from=num('from',-1e7,1e7),to=num('to',-1e7,1e7);
    if(from!==null&&to!==null&&from>to)fail('起点不能大于终点');
    if(!windows.has(side))windows.set(side,[]);
    const z={side,kind,from,to};windows.get(side).push(z);return z;
   }
   const row={port:id(r.port,'port'),clamp:id(r.clamp,'clamp',true),supply:id(r.supply,'supply',true),ground:id(r.ground,'ground',true)};
   unique(paths,cols.map(k=>row[k]).join('|'));return row;
  });
 }
 for(const [side,ranges] of windows){
  ranges.sort((a,b)=>(a.from??-Infinity)-(b.from??-Infinity));
  for(let i=1;i<ranges.length;i++)if((ranges[i].from??-Infinity)<=(ranges[i-1].to??Infinity))throw Error('zones · '+side+' 侧存在重叠区段，含端点。');
 }
 return output;
}
export function policyCSV(key,raw){
 const cols=ppPolicyKeys(key),rows=normalizePolicy({[key]:raw})[key];
 return [cols.join(','),...rows.map(r=>cols.map(k=>Array.isArray(r[k])?r[k].join('|'):r[k]??'').join(','))].join('\r\n')+'\r\n';
}
export function parsePolicyCSV(key,source){
 const cols=ppPolicyKeys(key);
 if(typeof source!=='string'||source.length>4*1024*1024||/[\u0000\uFFFD]/.test(source))throw Error(key+' 需要不超过 4 Mi 字符的 UTF-8 文本');
 const lines=source.replace(/^\uFEFF/,'').split(/\r\n?|\n/).filter(s=>s.trim());
 if(!lines.length||lines.length>4097)throw Error(key+' 需要表头和不超过 4096 条记录');
 const sep=lines[0].includes('\t')?'\t':',';
 const fields=s=>s.split(sep).map(v=>v.trim().replace(/^"([^"]*)"$/,'$1').trim());
 const head=fields(lines.shift());
 if(cols.length!==head.length||!cols.every(k=>head.includes(k)))throw Error(key+' 表头应包含 '+cols.join(','));
 const rows=lines.map((s,i)=>{
  const cells=fields(s);
  if(cells.length!==head.length)throw Error(key+' 第 '+(i+1)+' 行列数不匹配。列表请用 | 分隔。');
  return Object.fromEntries(head.map((k,j)=>[k,['slots','ports'].includes(k)?(cells[j]?cells[j].split('|'):[]):cells[j]]));
 });
 return normalizePolicy({[key]:rows})[key];
}
